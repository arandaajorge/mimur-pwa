-- Preserve the IANA zone selected for each event. event_date remains the UTC instant.
ALTER TABLE public.event_requests
  ADD COLUMN IF NOT EXISTS event_timezone text NOT NULL DEFAULT 'America/Mexico_City';

UPDATE public.event_requests
SET event_timezone = 'America/Mexico_City'
WHERE event_timezone IS NULL OR btrim(event_timezone) = '';

ALTER TABLE public.event_requests
  DROP CONSTRAINT IF EXISTS event_requests_event_timezone_nonempty;

ALTER TABLE public.event_requests
  ADD CONSTRAINT event_requests_event_timezone_nonempty
  CHECK (btrim(event_timezone) <> '');

COMMENT ON COLUMN public.event_requests.event_timezone IS
  'IANA time zone selected for the event local date and time; event_date remains the UTC instant.';

-- Normalize only the final state/territory component. Do not turn arbitrary
-- places ending in ", Mexico" into Estado de México.
CREATE OR REPLACE FUNCTION mimur_private.zona_normalizada(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  WITH limpio AS (
    SELECT regexp_replace(
      replace(replace(replace(replace(replace(replace(replace(lower(trim(coalesce(p, ''))),
        'á','a'),'é','e'),'í','i'),'ó','o'),'ú','u'),'ü','u'),'ñ','n'),
      '\\s*,\\s*', ', ', 'g'
    ) AS valor
  )
  SELECT CASE
    WHEN valor ~ ', (ciudad de mexico|distrito federal|df)$'
      THEN regexp_replace(valor, ', (ciudad de mexico|distrito federal|df)$', ', cdmx')
    WHEN valor ~ ', (estado de mexico|mexico|edomex)$'
      THEN regexp_replace(valor, ', (estado de mexico|mexico|edomex)$', ', edomex')
    ELSE valor
  END
  FROM limpio
$function$;
