-- Restore the configured MiMuR rates for offers that have not been quoted.
-- Keep offered and booked totals historically consistent.
ALTER TABLE public.offers ALTER COLUMN commission_bps SET DEFAULT 1000;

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
RETURN v_urgent;
END IF;

RETURN v_normal;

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

RETURN v_urgent;

END IF;

RETURN v_normal;

END;

$function$;

UPDATE public.offers AS o
SET commission_bps = mimur_private.obtener_comision_por_evento_mimur(r.event_date, o.created_at)
FROM public.event_requests AS r
WHERE o.event_request_id = r.id AND o.status = 'pending' AND o.commission_bps = 0
  AND r.event_date > statement_timestamp() AND r.event_date > o.created_at;
