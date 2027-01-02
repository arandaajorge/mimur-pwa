-- Public-safe musician map coordinates and musician-facing maximum payout.
-- Apply only to MiMuR TEST (hzkaiqurrzqngzanmppg).

ALTER TABLE public.musicians
  ADD COLUMN IF NOT EXISTS public_latitude double precision,
  ADD COLUMN IF NOT EXISTS public_longitude double precision;

CREATE OR REPLACE FUNCTION mimur_private.set_musician_public_location()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_distance_km double precision;
  v_angle double precision;
  v_lat_offset double precision;
  v_lon_offset double precision;
BEGIN
  IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
    NEW.public_latitude := NULL;
    NEW.public_longitude := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.latitude IS NOT DISTINCT FROM OLD.latitude
     AND NEW.longitude IS NOT DISTINCT FROM OLD.longitude
     AND OLD.public_latitude IS NOT NULL
     AND OLD.public_longitude IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- A fresh, non-reversible public point 1.5–3.5 km away from the private base.
  v_distance_km := 1.5 + random() * 2.0;
  v_angle := random() * 2.0 * pi();
  v_lat_offset := (v_distance_km * cos(v_angle)) / 111.32;
  v_lon_offset := (v_distance_km * sin(v_angle))
    / greatest(111.32 * abs(cos(radians(NEW.latitude))), 15.0);

  NEW.public_latitude := greatest(-89.9, least(89.9, NEW.latitude + v_lat_offset));
  NEW.public_longitude := greatest(-179.9, least(179.9, NEW.longitude + v_lon_offset));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS musicians_public_location_trigger ON public.musicians;
CREATE TRIGGER musicians_public_location_trigger
BEFORE INSERT OR UPDATE OF latitude, longitude
ON public.musicians
FOR EACH ROW
EXECUTE FUNCTION mimur_private.set_musician_public_location();
REVOKE ALL ON FUNCTION mimur_private.set_musician_public_location() FROM PUBLIC, anon, authenticated;

UPDATE public.musicians
SET latitude = latitude
WHERE latitude IS NOT NULL AND longitude IS NOT NULL
  AND (public_latitude IS NULL OR public_longitude IS NULL);

CREATE OR REPLACE FUNCTION public.mimur_musician_map()
RETURNS TABLE (
  id uuid,
  artist_name text,
  genres text[],
  zone text,
  photo_urls text[],
  availability text,
  approximate_latitude double precision,
  approximate_longitude double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.id, m.artist_name, m.genres, m.zone, m.photo_urls,
         m.availability::text, m.public_latitude, m.public_longitude
  FROM public.musicians AS m
  WHERE m.approved IS TRUE
    AND m.public_latitude IS NOT NULL
    AND m.public_longitude IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.mimur_musician_map() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mimur_musician_map() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.mimur_limite_recibir_oferta(p_offer_id uuid)
RETURNS TABLE (max_musician_payout_mxn integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_musician_user_id uuid;
  v_musician_zone text;
  v_event_zone text;
  v_travel_pricing jsonb;
  v_budget integer;
  v_budget_includes_all boolean;
  v_offer_status public.offer_status;
  v_request_status public.request_status;
  v_event_date timestamptz;
  v_travel integer;
  v_policy record;
  v_low integer := 0;
  v_high integer := 1000000;
  v_mid integer;
  v_totals record;
  v_best integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión.';
  END IF;

  SELECT m.user_id, m.zone, m.travel_pricing, er.zone, er.budget_mxn,
         er.budget_includes_all_costs, o.status, er.status, er.event_date
  INTO v_musician_user_id, v_musician_zone, v_travel_pricing, v_event_zone,
       v_budget, v_budget_includes_all, v_offer_status, v_request_status, v_event_date
  FROM public.offers o
  JOIN public.musicians m ON m.id = o.musician_id
  JOIN public.event_requests er ON er.id = o.event_request_id
  WHERE o.id = p_offer_id;

  IF NOT FOUND OR v_musician_user_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'La solicitud no existe o no te pertenece.';
  END IF;
  IF v_budget_includes_all IS DISTINCT FROM TRUE OR v_budget IS NULL OR v_budget < 1 THEN
    RETURN QUERY SELECT NULL::integer;
    RETURN;
  END IF;

  SELECT (e.value)::integer INTO v_travel
  FROM jsonb_each_text(coalesce(v_travel_pricing, '{}'::jsonb)) AS e(key, value)
  WHERE mimur_private.zona_normalizada(e.key) = mimur_private.zona_normalizada(v_event_zone)
  LIMIT 1;

  IF v_travel IS NULL THEN
    IF mimur_private.zona_normalizada(v_musician_zone) = mimur_private.zona_normalizada(v_event_zone) THEN
      v_travel := 0;
    ELSE
      RETURN QUERY SELECT NULL::integer;
      RETURN;
    END IF;
  END IF;

  SELECT * INTO v_policy
  FROM mimur_private.commercial_policy
  WHERE policy_key = 'default' AND policy_status IN ('draft','active');

  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::integer;
    RETURN;
  END IF;

  -- Binary search the greatest musician fee whose fee + travel + commission + VAT
  -- does not exceed the customer's total budget. Return fee + travel only.
  WHILE v_low <= v_high LOOP
    v_mid := (v_low + v_high) / 2;
    IF v_mid < 10 THEN
      v_low := 10;
      EXIT WHEN v_high < 10;
      CONTINUE;
    END IF;

    SELECT * INTO v_totals
    FROM mimur_private.calculate_quote_totals(
      v_mid, v_travel, v_policy.commission_bps,
      v_policy.commission_vat_bps, v_budget
    );

    IF v_totals.within_budget THEN
      v_best := v_mid;
      v_low := v_mid + 1;
    ELSE
      v_high := v_mid - 1;
    END IF;
  END LOOP;

  IF v_best < 10 THEN
    RETURN QUERY SELECT NULL::integer;
  ELSE
    RETURN QUERY SELECT v_best + v_travel;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mimur_limite_recibir_oferta(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimur_limite_recibir_oferta(uuid) TO authenticated;


-- Exact event coordinates are retained for server-side matching/chat workflows,
-- but are not selectable by browser users (including assigned musicians).
REVOKE SELECT ON TABLE public.event_requests FROM authenticated;
GRANT SELECT (id,customer_id,event_type,event_date,zone,genre,duration_minutes,budget_mxn,details,status,created_at,customer_name,event_timezone,budget_includes_all_costs)
ON TABLE public.event_requests TO authenticated;

REVOKE SELECT (customer_phone, latitude, longitude) ON TABLE public.event_requests FROM authenticated;


-- Preserve musician profile writes; row ownership remains enforced by existing RLS policies.
GRANT INSERT, UPDATE ON TABLE public.musicians TO authenticated;
