CREATE OR REPLACE FUNCTION public.responder_oferta_musico(p_offer_id uuid, p_decision text, p_precio_mxn integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE
v_user_id uuid := auth.uid();
v_solicitud_id uuid;
v_estado_solicitud public.request_status;
v_fecha_evento timestamptz;
v_aprobado boolean;
v_presupuesto integer;
v_comision_bps integer;
v_estado_oferta public.offer_status;

BEGIN

-- 1. Verificar autenticación.

IF v_user_id IS NULL THEN
RAISE EXCEPTION 'Debes iniciar sesión.';
END IF;


-- 2. Validar decisión.

IF p_decision IS NULL
OR p_decision NOT IN ('accepted', 'declined')
THEN
RAISE EXCEPTION 'Decisión no válida.';
END IF;


-- 3. Validar honorarios.

IF p_decision = 'accepted' AND (
p_precio_mxn IS NULL
OR p_precio_mxn < 10
OR p_precio_mxn > 1000000
) THEN

RAISE EXCEPTION
'Los honorarios deben estar entre $10 y $1,000,000 MXN.';

END IF;


-- 4. Identificar la solicitud y verificar titularidad.

SELECT o.event_request_id
INTO v_solicitud_id
FROM public.offers o
JOIN public.musicians m
ON m.id = o.musician_id
WHERE o.id = p_offer_id
AND m.user_id = v_user_id;

IF NOT FOUND THEN
RAISE EXCEPTION
'La oferta no existe o no te pertenece.';
END IF;


-- 5. Bloquear la solicitud para evitar
-- conflictos con otras contrataciones.

SELECT er.status, er.event_date, er.budget_mxn
INTO v_estado_solicitud, v_fecha_evento, v_presupuesto
FROM public.event_requests er
WHERE er.id = v_solicitud_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION 'La solicitud no existe.';
END IF;


-- 6. Validar estado de la solicitud.

IF v_estado_solicitud NOT IN (
'open',
'matching',
'offers_received'
) THEN

RAISE EXCEPTION
'Esta solicitud ya no admite respuestas.';

END IF;


-- 7. Impedir respuestas a eventos vencidos.

IF v_fecha_evento IS NULL
OR v_fecha_evento <= now()
THEN

RAISE EXCEPTION
'La fecha del evento ya venció.';

END IF;


-- 8. Bloquear la oferta y verificar nuevamente
-- la titularidad y aprobación del músico.

SELECT o.status, m.approved, o.commission_bps
INTO v_estado_oferta, v_aprobado, v_comision_bps
FROM public.offers o
JOIN public.musicians m
ON m.id = o.musician_id
WHERE o.id = p_offer_id
AND o.event_request_id = v_solicitud_id
AND m.user_id = v_user_id
FOR UPDATE OF o, m;

IF NOT FOUND THEN
RAISE EXCEPTION
'La oferta no existe o no te pertenece.';
END IF;


-- 9. Verificar que siga pendiente.

IF v_estado_oferta IS DISTINCT FROM
'pending'::public.offer_status
THEN

RAISE EXCEPTION
'Esta oferta ya fue respondida.';

END IF;


-- 10. Verificar aprobación para aceptar.

IF p_decision = 'accepted'
AND v_aprobado IS DISTINCT FROM true
THEN

RAISE EXCEPTION
'Tu perfil de músico no está aprobado.';

END IF;



-- El presupuesto de la solicitud limita el total que verá el cliente.
IF p_decision = 'accepted' AND (
  v_presupuesto IS NULL OR v_comision_bps IS NULL OR
  p_precio_mxn::bigint + p_precio_mxn::bigint * v_comision_bps / 10000 > v_presupuesto
) THEN
  RAISE EXCEPTION 'El total con comisión supera el presupuesto del cliente. Ajusta tus honorarios.';
END IF;

-- MiMuR: validar disponibilidad al aceptar.
IF p_decision = 'accepted' THEN
IF EXISTS (
SELECT 1
FROM public.bookings b
JOIN public.offers o_existente
ON o_existente.id = b.accepted_offer_id
JOIN public.event_requests er_existente
ON er_existente.id = b.event_request_id
WHERE o_existente.musician_id = (
SELECT o_actual.musician_id
FROM public.offers o_actual
WHERE o_actual.id = p_offer_id
)
AND b.status NOT IN ('cancelled', 'canceled', 'expired')
AND (
er_existente.duration_minutes IS NULL
OR (
er_existente.event_date <
(
SELECT er_actual.event_date
+ er_actual.duration_minutes * INTERVAL '1 minute'
FROM public.event_requests er_actual
WHERE er_actual.id = v_solicitud_id
)
AND v_fecha_evento <
er_existente.event_date
+ er_existente.duration_minutes * INTERVAL '1 minute'
)
)
) THEN
RAISE EXCEPTION
'Ya tienes una reserva en ese horario. No puedes aceptar esta oferta.';
END IF;
END IF;


-- 11. Registrar la respuesta.

UPDATE public.offers
SET
status = p_decision::public.offer_status,

musician_price_mxn = CASE
WHEN p_decision = 'accepted'
THEN p_precio_mxn
ELSE NULL
END

WHERE id = p_offer_id;

END;

$function$;
