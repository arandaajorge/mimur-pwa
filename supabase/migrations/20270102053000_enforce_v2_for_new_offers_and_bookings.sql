CREATE OR REPLACE FUNCTION mimur_private.require_v2_for_new_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM 'accepted'::public.offer_status
     AND NEW.status IS NOT DISTINCT FROM 'accepted'::public.offer_status
     AND NEW.pricing_model IS DISTINCT FROM 'v2' THEN
    RAISE EXCEPTION 'Las cotizaciones antiguas ya no pueden aceptarse. Genera una nueva solicitud con el esquema de cotización vigente.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION mimur_private.require_v2_for_new_booking()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=''
AS $$
DECLARE
  v_offer_model text;
  v_budget_includes_all boolean;
BEGIN
  SELECT o.pricing_model,er.budget_includes_all_costs
    INTO v_offer_model,v_budget_includes_all
  FROM public.offers o
  JOIN public.event_requests er ON er.id=o.event_request_id
  WHERE o.id=NEW.accepted_offer_id
    AND er.id=NEW.event_request_id;

  IF NOT FOUND OR v_offer_model IS DISTINCT FROM 'v2'
     OR v_budget_includes_all IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'No se pueden crear reservas nuevas con cotizaciones antiguas o presupuestos no validados. Se requiere una cotización vigente MiMuR.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS offers_require_v2_for_new_acceptance ON public.offers;
CREATE TRIGGER offers_require_v2_for_new_acceptance
BEFORE UPDATE OF status ON public.offers
FOR EACH ROW EXECUTE FUNCTION mimur_private.require_v2_for_new_acceptance();

DROP TRIGGER IF EXISTS bookings_require_v2_quote ON public.bookings;
CREATE TRIGGER bookings_require_v2_quote
BEFORE INSERT ON public.bookings
FOR EACH ROW EXECUTE FUNCTION mimur_private.require_v2_for_new_booking();

COMMENT ON FUNCTION mimur_private.require_v2_for_new_acceptance() IS
'Prevents newly accepted offers from using the retired legacy pricing model; existing accepted records are preserved.';
COMMENT ON FUNCTION mimur_private.require_v2_for_new_booking() IS
'Requires current v2 quote model and all-in customer budget for every new booking; existing bookings are not modified.';
