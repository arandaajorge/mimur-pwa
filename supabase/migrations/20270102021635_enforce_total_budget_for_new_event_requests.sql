-- Enforce the current total-budget quote model for newly created requests.
-- Existing legacy requests remain untouched so their historical bookings can be preserved.

CREATE OR REPLACE FUNCTION mimur_private.require_total_budget_for_new_event_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.budget_includes_all_costs IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Las solicitudes nuevas deben utilizar el presupuesto máximo total de MiMuR.';
  END IF;

  IF NEW.budget_mxn IS NULL OR NEW.budget_mxn < 1 THEN
    RAISE EXCEPTION 'Indica un presupuesto máximo total válido.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION mimur_private.require_total_budget_for_new_event_requests() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS event_requests_require_total_budget_on_insert ON public.event_requests;
CREATE TRIGGER event_requests_require_total_budget_on_insert
BEFORE INSERT ON public.event_requests
FOR EACH ROW
EXECUTE FUNCTION mimur_private.require_total_budget_for_new_event_requests();
