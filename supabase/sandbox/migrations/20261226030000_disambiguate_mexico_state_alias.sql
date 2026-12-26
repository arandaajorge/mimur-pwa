-- "Mexico" alone is ambiguous; only explicit Estado de México aliases map to Edomex.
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
    WHEN valor ~ ', (estado de mexico|edomex)$'
      THEN regexp_replace(valor, ', (estado de mexico|edomex)$', ', edomex')
    ELSE valor
  END
  FROM limpio
$function$;
