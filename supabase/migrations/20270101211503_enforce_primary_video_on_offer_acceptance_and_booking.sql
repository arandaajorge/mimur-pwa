CREATE OR REPLACE FUNCTION mimur_private.require_approved_musician_video_for_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_approved boolean;
  v_video_url text;
BEGIN
  IF NEW.status IS DISTINCT FROM 'accepted'::public.offer_status THEN
    RETURN NEW;
  END IF;

  SELECT m.approved, m.video_url
    INTO v_approved, v_video_url
  FROM public.musicians m
  WHERE m.id = NEW.musician_id
  FOR UPDATE;

  IF NOT FOUND OR v_approved IS DISTINCT FROM true
     OR NULLIF(btrim(v_video_url), '') IS NULL THEN
    RAISE EXCEPTION 'Para aceptar cotizaciones necesitas un perfil aprobado y un video principal válido.';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION mimur_private.require_approved_musician_video_for_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_musician_id uuid;
  v_approved boolean;
  v_video_url text;
BEGIN
  IF NEW.status NOT IN ('pending_confirmation', 'confirmed', 'disputed') THEN
    RETURN NEW;
  END IF;

  SELECT o.musician_id, m.approved, m.video_url
    INTO v_musician_id, v_approved, v_video_url
  FROM public.offers o
  JOIN public.musicians m ON m.id = o.musician_id
  WHERE o.id = NEW.accepted_offer_id
    AND o.event_request_id = NEW.event_request_id
  FOR UPDATE OF m;

  IF NOT FOUND OR v_approved IS DISTINCT FROM true
     OR NULLIF(btrim(v_video_url), '') IS NULL THEN
    RAISE EXCEPTION 'No se puede confirmar la reserva: el músico necesita un perfil aprobado y un video principal válido.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS offers_require_approved_primary_video ON public.offers;
CREATE TRIGGER offers_require_approved_primary_video
BEFORE INSERT OR UPDATE OF status, musician_id
ON public.offers
FOR EACH ROW
EXECUTE FUNCTION mimur_private.require_approved_musician_video_for_acceptance();

DROP TRIGGER IF EXISTS bookings_require_approved_primary_video ON public.bookings;
CREATE TRIGGER bookings_require_approved_primary_video
BEFORE INSERT OR UPDATE OF status, accepted_offer_id, event_request_id
ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION mimur_private.require_approved_musician_video_for_booking();

REVOKE ALL ON FUNCTION mimur_private.require_approved_musician_video_for_acceptance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION mimur_private.require_approved_musician_video_for_booking() FROM PUBLIC, anon, authenticated;
