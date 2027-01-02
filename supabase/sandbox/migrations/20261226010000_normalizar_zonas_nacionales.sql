CREATE OR REPLACE FUNCTION mimur_private.zona_normalizada(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
SELECT regexp_replace(
 replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(trim(coalesce(p,''))), 'á','a'),'é','e'),'í','i'),'ó','o'),'ú','u'),'ü','u'),'ñ','n'), ', ciudad de mexico', ', cdmx'), ', estado de mexico', ', edomex'), ', mexico', ', edomex'), '\s*,\s*', ', ', 'g')
$function$
;

CREATE OR REPLACE FUNCTION public.distribuir_solicitud_musical(p_event_request_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE

v_user_id uuid := auth.uid();
v_customer_id uuid;
v_status public.request_status;
v_genre text;
v_zone text;
v_fecha_evento timestamptz;
v_generacion_at timestamptz;
v_insertadas integer := 0;

BEGIN

-- 1. Verificar autenticacion.

IF v_user_id IS NULL THEN

RAISE EXCEPTION
'Debes iniciar sesión.';

END IF;


-- 2. Validar identificador.

IF p_event_request_id IS NULL THEN

RAISE EXCEPTION
'Selecciona una solicitud válida.';

END IF;


-- 3. Consultar y bloquear la solicitud.

SELECT
er.customer_id,
er.status,
er.genre,
er.zone,
er.event_date

INTO
v_customer_id,
v_status,
v_genre,
v_zone,
v_fecha_evento

FROM public.event_requests er

WHERE er.id = p_event_request_id

FOR UPDATE;


-- 4. Verificar existencia y propiedad.

IF NOT FOUND
OR v_customer_id IS DISTINCT FROM v_user_id
THEN

RAISE EXCEPTION
'La solicitud no está disponible.';

END IF;


-- 5. Validar estado de solicitud.

IF v_status NOT IN (
'open'::public.request_status,
'matching'::public.request_status,
'offers_received'::public.request_status
) THEN

RAISE EXCEPTION
'La solicitud ya no recibe ofertas.';

END IF;


-- 6. Validar fecha del evento.

IF v_fecha_evento IS NULL
OR v_fecha_evento <= clock_timestamp()
THEN

RAISE EXCEPTION
'La fecha del evento ya venció.';

END IF;


-- 7. Validar genero y zona.

IF NULLIF(trim(v_genre), '') IS NULL
OR NULLIF(trim(v_zone), '') IS NULL
THEN

RAISE EXCEPTION
'La solicitud debe tener género y zona.';

END IF;


-- 8. Verificar que no exista una reserva.

IF EXISTS (

SELECT 1
FROM public.bookings b

WHERE b.event_request_id = p_event_request_id
AND b.status NOT IN (
'expired',
'cancelled',
'canceled'
)

) THEN

RAISE EXCEPTION
'Esta solicitud ya tiene una reserva registrada.';

END IF;


-- 9. Generar ofertas para musicos compatibles.

v_generacion_at := clock_timestamp();

INSERT INTO public.offers (

event_request_id,
musician_id,
musician_price_mxn,
commission_bps,
created_at,
status

)

SELECT

p_event_request_id,
m.id,
NULL, mimur_private.obtener_comision_por_evento_mimur(v_fecha_evento, v_generacion_at),
v_generacion_at,
'pending'::public.offer_status

FROM public.musicians m

WHERE m.approved IS TRUE

AND m.availability = 'available'

AND m.user_id <> v_customer_id

AND EXISTS (

SELECT 1

FROM unnest(m.genres) AS g(genre)

WHERE lower(trim(g.genre)) =
lower(trim(v_genre))

)

AND mimur_private.zona_normalizada(m.zone) = mimur_private.zona_normalizada(v_zone)

ON CONFLICT (
event_request_id,
musician_id
)
WHERE status IN (
'pending'::public.offer_status,
'accepted'::public.offer_status
)
DO NOTHING;


-- 10. Obtener cantidad de ofertas generadas.

GET DIAGNOSTICS
v_insertadas = ROW_COUNT;


-- 11. Comprobar nuevamente la vigencia.

IF v_fecha_evento <= clock_timestamp() THEN

RAISE EXCEPTION
'La fecha del evento ya venció.';

END IF;


-- 12. Actualizar estado de solicitud.

IF v_insertadas > 0
AND v_status = 'open'
THEN

UPDATE public.event_requests

SET status = 'matching'

WHERE id = p_event_request_id

AND customer_id = v_user_id

AND status = 'open';

END IF;


-- 13. Devolver cantidad de ofertas nuevas.

RETURN v_insertadas;

END;

$function$
;
