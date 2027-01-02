CREATE OR REPLACE FUNCTION mimur_private.guard_musician_review_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := false;
  v_profile_changed boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.approved := false;
    NEW.review_status := 'pending';
    NEW.review_note := NULL;
    NEW.reviewed_at := NULL;
    NEW.reviewed_by := NULL;
    RETURN NEW;
  END IF;

  IF v_actor IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_actor
        AND p.role = 'admin'::public.app_role
    ) INTO v_is_admin;
  END IF;

  IF v_actor IS NOT NULL AND v_actor = OLD.user_id THEN
    v_profile_changed :=
      ROW(
        NEW.artist_name, NEW.genres, NEW.zone, NEW.service_radius_km,
        NEW.video_url, NEW.video_urls, NEW.bio, NEW.experience,
        NEW.instruments, NEW.repertoire, NEW.members, NEW.equipment,
        NEW.services, NEW.photo_urls, NEW.event_price_mxn,
        NEW.hourly_price_mxn, NEW.pricing_notes, NEW.latitude,
        NEW.longitude, NEW.offers_substitutions,
        NEW.substitute_fee_mxn, NEW.substitute_travel_fee_mxn
      )
      IS DISTINCT FROM
      ROW(
        OLD.artist_name, OLD.genres, OLD.zone, OLD.service_radius_km,
        OLD.video_url, OLD.video_urls, OLD.bio, OLD.experience,
        OLD.instruments, OLD.repertoire, OLD.members, OLD.equipment,
        OLD.services, OLD.photo_urls, OLD.event_price_mxn,
        OLD.hourly_price_mxn, OLD.pricing_notes, OLD.latitude,
        OLD.longitude, OLD.offers_substitutions,
        OLD.substitute_fee_mxn, OLD.substitute_travel_fee_mxn
      );

    IF v_profile_changed THEN
      NEW.approved := false;
      NEW.review_status := 'pending';
      NEW.review_note := NULL;
      NEW.reviewed_at := NULL;
      NEW.reviewed_by := NULL;
    ELSIF NOT v_is_admin THEN
      NEW.approved := OLD.approved;
      NEW.review_status := OLD.review_status;
      NEW.review_note := OLD.review_note;
      NEW.reviewed_at := OLD.reviewed_at;
      NEW.reviewed_by := OLD.reviewed_by;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
