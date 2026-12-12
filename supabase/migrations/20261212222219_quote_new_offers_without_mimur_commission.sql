-- Offer totals use the artist's quoted price for new quotes.
-- Preserve existing quotes and bookings, including their original totals.
ALTER TABLE public.offers
  ALTER COLUMN commission_bps SET DEFAULT 0,
  DROP CONSTRAINT offers_commission_bps_check,
  ADD CONSTRAINT offers_commission_bps_check CHECK (commission_bps IN (0, 1000, 1500));

CREATE OR REPLACE FUNCTION mimur_private.obtener_comision_por_evento_mimur(p_event_date timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

v_normal integer;
v_urgent integer;
v_threshold integer;
v_now timestamptz := statement_timestamp();

BEGIN

IF p_event_date IS NULL THEN
RAISE EXCEPTION
'La fecha del evento es obligatoria';
END IF;

IF p_event_date <= v_now THEN
RAISE EXCEPTION
'El evento debe tener una fecha futura';
END IF;

SELECT
commission_normal_bps,
commission_urgent_bps,
urgent_threshold_hours

INTO
v_normal,
v_urgent,
v_threshold

FROM mimur_private.mimur_settings
WHERE id = 1;

IF NOT FOUND
OR v_normal IS DISTINCT FROM 1000
OR v_urgent IS DISTINCT FROM 1500
OR v_threshold IS DISTINCT FROM 72
THEN
RAISE EXCEPTION
'Configuracion de comisiones invalida';
END IF;

IF p_event_date - v_now <
make_interval(hours => v_threshold)
THEN
RETURN 0;
END IF;

RETURN 0;

END;

$function$;

CREATE OR REPLACE FUNCTION mimur_private.obtener_comision_por_evento_mimur(p_event_date timestamp with time zone, p_reference_time timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$

DECLARE

v_normal integer;

v_urgent integer;

v_threshold integer;

BEGIN

-- 1. Validar fecha del evento.

IF p_event_date IS NULL THEN

RAISE EXCEPTION
'La fecha del evento es obligatoria';

END IF;

-- 2. Validar referencia temporal.

IF p_reference_time IS NULL THEN

RAISE EXCEPTION
'La referencia temporal es obligatoria';

END IF;

IF NOT isfinite(p_event_date)
OR NOT isfinite(p_reference_time)
THEN

RAISE EXCEPTION
'Las fechas deben ser finitas';

END IF;

-- 3. Validar que el evento sea posterior
-- al momento de referencia.

IF p_event_date <= p_reference_time THEN

RAISE EXCEPTION
'El evento debe tener una fecha futura';

END IF;

-- 4. Consultar configuracion oficial.

SELECT

commission_normal_bps,

commission_urgent_bps,

urgent_threshold_hours

INTO

v_normal,

v_urgent,

v_threshold

FROM mimur_private.mimur_settings

WHERE id = 1;

-- 5. Validar configuracion.

IF NOT FOUND

OR v_normal IS DISTINCT FROM 1000

OR v_urgent IS DISTINCT FROM 1500

OR v_threshold IS DISTINCT FROM 72

THEN

RAISE EXCEPTION
'Configuracion de comisiones invalida';

END IF;

-- 6. Clasificar utilizando la referencia
-- temporal proporcionada.

IF p_event_date - p_reference_time
< make_interval(hours => v_threshold)

THEN

RETURN 0;

END IF;

RETURN 0;

END;

$function$;

CREATE OR REPLACE FUNCTION public.confirmar_contratacion_cliente(p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE

v_usuario uuid := auth.uid();
v_solicitud_id uuid;
v_estado public.request_status;
v_cliente_id uuid;
v_fecha_evento timestamptz;
v_duracion_minutos integer;
v_oferta public.offers%ROWTYPE;
v_musico_aprobado boolean;
v_musico_usuario uuid;
v_booking_id uuid;
v_comision integer;
v_total_esperado integer;
v_confirmacion_at timestamptz;

BEGIN

-- 1. Verificar autenticacion.

IF v_usuario IS NULL THEN
RAISE EXCEPTION 'Debes iniciar sesión.';
END IF;

IF p_offer_id IS NULL THEN
RAISE EXCEPTION
'Selecciona una cotización válida.';
END IF;


-- 2. Identificar la solicitud asociada.

SELECT o.event_request_id
INTO v_solicitud_id
FROM public.offers o
WHERE o.id = p_offer_id;

IF NOT FOUND THEN
RAISE EXCEPTION
'La cotización no está disponible.';
END IF;


-- 3. Bloquear y validar la solicitud.

SELECT
er.customer_id,
er.status,
er.event_date,
er.duration_minutes

INTO
v_cliente_id,
v_estado,
v_fecha_evento,
v_duracion_minutos

FROM public.event_requests er
WHERE er.id = v_solicitud_id
FOR UPDATE;

IF NOT FOUND
OR v_cliente_id IS DISTINCT FROM v_usuario
THEN
RAISE EXCEPTION
'La cotización no está disponible.';
END IF;

IF v_estado NOT IN (
'open'::public.request_status,
'matching'::public.request_status,
'offers_received'::public.request_status
) THEN

RAISE EXCEPTION
'Esta solicitud ya no admite contrataciones.';

END IF;

IF v_fecha_evento IS NULL
OR v_fecha_evento <= clock_timestamp()
THEN

RAISE EXCEPTION
'La fecha del evento ya venció.';

END IF;


IF v_duracion_minutos IS NULL
OR v_duracion_minutos <= 0 THEN
RAISE EXCEPTION
'La solicitud debe tener una duración válida antes de contratar.';
END IF;

-- 4. Bloquear y validar la cotizacion.

SELECT o.*
INTO v_oferta
FROM public.offers o
WHERE o.id = p_offer_id
AND o.event_request_id = v_solicitud_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'La cotización no está disponible.';
END IF;

IF v_oferta.status IS DISTINCT FROM
'accepted'::public.offer_status
THEN

RAISE EXCEPTION
'La cotización no está disponible para confirmar.';

END IF;


-- 5. Bloquear y validar el perfil musical.

SELECT
m.approved,
m.user_id

INTO
v_musico_aprobado,
v_musico_usuario

FROM public.musicians m
WHERE m.id = v_oferta.musician_id
FOR UPDATE;

IF NOT FOUND
OR v_musico_aprobado IS DISTINCT FROM true
THEN

RAISE EXCEPTION
'El músico ya no está disponible para contratación.';

END IF;

IF v_musico_usuario IS NULL
OR v_musico_usuario = v_usuario
THEN

RAISE EXCEPTION
'No puedes contratar tu propio perfil musical.';

END IF;



-- MiMuR: bloqueo de horarios empalmados.
IF EXISTS (
SELECT 1
FROM public.bookings b
JOIN public.offers o
ON o.id = b.accepted_offer_id
JOIN public.event_requests er
ON er.id = b.event_request_id
WHERE o.musician_id = v_oferta.musician_id
AND b.status NOT IN ('cancelled', 'canceled', 'expired')
AND (
er.duration_minutes IS NULL
OR (
er.event_date <
v_fecha_evento
+ v_duracion_minutos * INTERVAL '1 minute'
AND v_fecha_evento <
er.event_date
+ er.duration_minutes * INTERVAL '1 minute'
)
)
) THEN
RAISE EXCEPTION
'El músico ya tiene una reserva en ese horario. Selecciona otro horario.';
END IF;


-- 6. Validar los importes financieros.

IF v_oferta.musician_price_mxn IS NULL
OR v_oferta.musician_price_mxn < 10
OR v_oferta.musician_price_mxn > 1000000
THEN

RAISE EXCEPTION
'Los honorarios del músico son inválidos.';

END IF;

IF (v_oferta.commission_bps IS NULL OR v_oferta.commission_bps NOT IN (0, 1000, 1500))
THEN

RAISE EXCEPTION
'La comisión de la cotización es inválida.';

END IF;

v_comision :=
((v_oferta.musician_price_mxn::bigint * v_oferta.commission_bps) / 10000)::integer;

v_total_esperado :=
v_oferta.musician_price_mxn + v_comision;

IF v_oferta.customer_total_mxn
IS DISTINCT FROM v_total_esperado
THEN

RAISE EXCEPTION
'Los importes de la cotización son inválidos.';

END IF;


-- 7. Evitar reservas duplicadas.

IF EXISTS (
SELECT 1
FROM public.bookings b
WHERE (
b.event_request_id = v_solicitud_id
AND b.status NOT IN (
'expired',
'cancelled',
'canceled'
)
)
OR b.accepted_offer_id = p_offer_id
) THEN

RAISE EXCEPTION
'Esta solicitud ya tiene una reserva registrada.';

END IF;


-- 8. Comprobar nuevamente la fecha.

IF v_fecha_evento <= clock_timestamp() THEN

RAISE EXCEPTION
'La fecha del evento ya venció.';

END IF;


-- 9. Crear la reserva.

v_confirmacion_at := clock_timestamp();
IF v_fecha_evento <= v_confirmacion_at THEN
RAISE EXCEPTION 'La fecha del evento ya venció.';
END IF;

INSERT INTO public.bookings (
event_request_id,
accepted_offer_id,
agreed_total_mxn,
commission_mxn,
musician_payout_mxn,
created_at,
status
)

VALUES (
v_solicitud_id,
p_offer_id,
v_total_esperado,
v_comision,
v_oferta.musician_price_mxn,
v_confirmacion_at,
'pending_confirmation'
)

RETURNING id INTO v_booking_id;


-- 10. Preparar los pagos.

PERFORM public.preparar_pagos_reserva(
v_booking_id
);


-- 11. Marcar la solicitud como contratada.

UPDATE public.event_requests
SET status = 'booked'::public.request_status
WHERE id = v_solicitud_id;


-- 12. Devolver el identificador.

RETURN v_booking_id;

END;

$function$;

UPDATE public.offers
SET commission_bps = 0
WHERE status = 'pending' AND commission_bps <> 0;
