CREATE OR REPLACE FUNCTION public.proteger_aprobacion_musico()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.approved IS DISTINCT FROM OLD.approved
     AND (select auth.uid()) IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.profiles p
       WHERE p.id = (select auth.uid())
         AND p.role = 'admin'::public.app_role
     )
  THEN
    RAISE EXCEPTION 'Solo un administrador autorizado puede cambiar la aprobación del músico';
  END IF;

  RETURN NEW;
END;
$function$;
