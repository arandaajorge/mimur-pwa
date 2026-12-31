-- MiMuR TEST: musician substitutions, monthly commission tiers, private musician chat and video gallery.
-- Apply only to project hzkaiqurrzqngzanmppg (TEST). Production is intentionally untouched.

ALTER TABLE public.musicians
  ADD COLUMN IF NOT EXISTS offers_substitutions boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS substitute_fee_mxn integer,
  ADD COLUMN IF NOT EXISTS substitute_travel_fee_mxn integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.musicians
  DROP CONSTRAINT IF EXISTS musicians_substitute_fee_check,
  ADD CONSTRAINT musicians_substitute_fee_check
    CHECK (substitute_fee_mxn IS NULL OR substitute_fee_mxn BETWEEN 1 AND 1000000),
  DROP CONSTRAINT IF EXISTS musicians_substitute_travel_fee_check,
  ADD CONSTRAINT musicians_substitute_travel_fee_check
    CHECK (substitute_travel_fee_mxn BETWEEN 0 AND 1000000),
  DROP CONSTRAINT IF EXISTS musicians_video_urls_count_check,
  ADD CONSTRAINT musicians_video_urls_count_check
    CHECK (cardinality(video_urls) <= 5);

CREATE TABLE IF NOT EXISTS public.musician_substitute_requests (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  requester_musician_id uuid NOT NULL REFERENCES public.musicians(id) ON DELETE CASCADE,
  substitute_musician_id uuid NOT NULL REFERENCES public.musicians(id) ON DELETE RESTRICT,
  event_date timestamptz NOT NULL,
  event_timezone text NOT NULL DEFAULT 'America/Mexico_City',
  event_zone text NOT NULL,
  event_details text,
  musician_fee_mxn integer NOT NULL CHECK (musician_fee_mxn BETWEEN 1 AND 1000000),
  travel_fee_mxn integer NOT NULL DEFAULT 0 CHECK (travel_fee_mxn BETWEEN 0 AND 1000000),
  commission_bps integer CHECK (commission_bps IN (1000,1300)),
  commission_vat_bps integer NOT NULL DEFAULT 1600 CHECK (commission_vat_bps BETWEEN 0 AND 3000),
  commission_mxn integer CHECK (commission_mxn >= 0),
  commission_vat_mxn integer CHECK (commission_vat_mxn >= 0),
  provider_fee_mxn integer CHECK (provider_fee_mxn >= 0),
  total_due_mxn integer CHECK (total_due_mxn > 0),
  musician_payout_mxn integer CHECK (musician_payout_mxn >= 0),
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment','paid','accepted','declined','cancelled','completed','disputed')),
  payment_provider text,
  provider_payment_id text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_musician_id <> substitute_musician_id)
);

CREATE INDEX IF NOT EXISTS musician_substitute_requests_requester_month_idx
  ON public.musician_substitute_requests (requester_musician_id, created_at DESC)
  WHERE status IN ('paid','accepted','completed','disputed');
CREATE INDEX IF NOT EXISTS musician_substitute_requests_substitute_idx
  ON public.musician_substitute_requests (substitute_musician_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.musician_substitute_messages (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.musician_substitute_requests(id) ON DELETE CASCADE,
  sender_musician_id uuid NOT NULL REFERENCES public.musicians(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS musician_substitute_messages_request_created_idx
  ON public.musician_substitute_messages (request_id, created_at);

ALTER TABLE public.musician_substitute_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.musician_substitute_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Substitute requests visible to participants" ON public.musician_substitute_requests;
CREATE POLICY "Substitute requests visible to participants"
ON public.musician_substitute_requests FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.musicians m
          WHERE m.id IN (requester_musician_id, substitute_musician_id)
            AND m.user_id = (SELECT auth.uid()))
);

DROP POLICY IF EXISTS "Musicians create own substitute requests" ON public.musician_substitute_requests;
CREATE POLICY "Musicians create own substitute requests"
ON public.musician_substitute_requests FOR INSERT TO authenticated
WITH CHECK (
  status = 'pending_payment'
  AND commission_bps IS NULL
  AND paid_at IS NULL
  AND EXISTS (SELECT 1 FROM public.musicians m
              WHERE m.id = requester_musician_id
                AND m.user_id = (SELECT auth.uid())
                AND m.approved IS TRUE)
  AND EXISTS (SELECT 1 FROM public.musicians m
              WHERE m.id = substitute_musician_id
                AND m.approved IS TRUE
                AND m.offers_substitutions IS TRUE)
);

DROP POLICY IF EXISTS "Messages visible after substitute payment" ON public.musician_substitute_messages;
CREATE POLICY "Messages visible after substitute payment"
ON public.musician_substitute_messages FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.musician_substitute_requests r
    JOIN public.musicians requester ON requester.id = r.requester_musician_id
    JOIN public.musicians substitute ON substitute.id = r.substitute_musician_id
    WHERE r.id = request_id
      AND r.status IN ('paid','accepted','completed','disputed')
      AND (requester.user_id = (SELECT auth.uid()) OR substitute.user_id = (SELECT auth.uid()))
  )
);

DROP POLICY IF EXISTS "Participants send messages after substitute payment" ON public.musician_substitute_messages;
CREATE POLICY "Participants send messages after substitute payment"
ON public.musician_substitute_messages FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.musician_substitute_requests r
    JOIN public.musicians sender ON sender.id = sender_musician_id
    JOIN public.musicians requester ON requester.id = r.requester_musician_id
    JOIN public.musicians substitute ON substitute.id = r.substitute_musician_id
    WHERE r.id = request_id
      AND r.status IN ('paid','accepted','completed','disputed')
      AND sender.user_id = (SELECT auth.uid())
      AND sender.id IN (r.requester_musician_id, r.substitute_musician_id)
      AND (requester.user_id = (SELECT auth.uid()) OR substitute.user_id = (SELECT auth.uid()))
  )
);

GRANT SELECT, INSERT ON public.musician_substitute_requests TO authenticated;
GRANT SELECT, INSERT ON public.musician_substitute_messages TO authenticated;
REVOKE ALL ON public.musician_substitute_requests FROM anon;
REVOKE ALL ON public.musician_substitute_messages FROM anon;

CREATE OR REPLACE FUNCTION public.mimur_substitute_commission_quote(p_requester_musician_id uuid)
RETURNS TABLE (completed_this_month integer, commission_bps integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.musicians m
    WHERE m.id = p_requester_musician_id AND m.user_id = (SELECT auth.uid()) AND m.approved IS TRUE
  ) THEN
    RAISE EXCEPTION 'Solo el músico solicitante autenticado puede consultar esta tarifa.';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.musician_substitute_requests r
  WHERE r.requester_musician_id = p_requester_musician_id
    AND r.status IN ('paid','accepted','completed','disputed')
    AND r.created_at >= (
      date_trunc('month', now() AT TIME ZONE 'America/Mexico_City')
      AT TIME ZONE 'America/Mexico_City'
    );

  RETURN QUERY SELECT v_count, CASE WHEN v_count < 3 THEN 1000 ELSE 1300 END;
END;
$$;
REVOKE ALL ON FUNCTION public.mimur_substitute_commission_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimur_substitute_commission_quote(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mimur_substitute_directory()
RETURNS TABLE (
  id uuid,
  artist_name text,
  genres text[],
  zone text,
  service_radius_km integer,
  repertoire text[],
  photo_urls text[],
  video_urls text[],
  availability text,
  approximate_latitude double precision,
  approximate_longitude double precision,
  substitute_fee_mxn integer,
  substitute_travel_fee_mxn integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.musicians own
    WHERE own.user_id = (SELECT auth.uid()) AND own.approved IS TRUE
  ) THEN
    RAISE EXCEPTION 'Esta sección es exclusiva para músicos aprobados.';
  END IF;

  RETURN QUERY
  SELECT m.id, m.artist_name, m.genres, m.zone, m.service_radius_km,
         m.repertoire, m.photo_urls, m.video_urls, m.availability::text,
         m.public_latitude, m.public_longitude,
         m.substitute_fee_mxn, m.substitute_travel_fee_mxn
  FROM public.musicians m
  WHERE m.approved IS TRUE
    AND m.offers_substitutions IS TRUE
    AND m.user_id <> (SELECT auth.uid())
    AND m.substitute_fee_mxn IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.mimur_substitute_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimur_substitute_directory() TO authenticated;

-- Public video playback; uploads and deletes are restricted to the owning musician folder.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('musician-videos', 'musician-videos', true, 31457280,
        ARRAY['video/mp4','video/webm','video/quicktime'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Musicians upload own videos" ON storage.objects;
CREATE POLICY "Musicians upload own videos"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'musician-videos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND EXISTS (SELECT 1 FROM public.musicians m WHERE m.user_id = (SELECT auth.uid()))
);
DROP POLICY IF EXISTS "Musicians update own videos" ON storage.objects;
CREATE POLICY "Musicians update own videos"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'musician-videos' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
WITH CHECK (bucket_id = 'musician-videos' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
DROP POLICY IF EXISTS "Musicians delete own videos" ON storage.objects;
CREATE POLICY "Musicians delete own videos"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'musician-videos' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);


-- Keep the public catalog synchronized with the musician's multi-video gallery.
ALTER TABLE public.musicians_catalog
  ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}';

UPDATE public.musicians_catalog
SET video_urls = CASE WHEN video_url IS NULL OR btrim(video_url) = '' THEN '{}'::text[] ELSE ARRAY[video_url] END
WHERE cardinality(video_urls) = 0;

CREATE OR REPLACE FUNCTION mimur_private.sincronizar_catalogo_musico()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_comision_normal_bps integer;
BEGIN
  IF TG_TABLE_SCHEMA <> 'public'
    OR TG_TABLE_NAME <> 'musicians'
    OR TG_OP NOT IN ('INSERT', 'UPDATE')
    OR TG_WHEN <> 'AFTER'
    OR TG_LEVEL <> 'ROW'
  THEN
    RAISE EXCEPTION 'Origen de sincronizacion no autorizado';
  END IF;
  IF NEW.approved IS DISTINCT FROM true THEN
    DELETE FROM public.musicians_catalog WHERE id = NEW.id;
    RETURN NEW;
  END IF;
  SELECT commission_normal_bps INTO v_comision_normal_bps
  FROM mimur_private.mimur_settings WHERE id = 1;
  IF NOT FOUND OR v_comision_normal_bps IS DISTINCT FROM 1000 THEN
    RAISE EXCEPTION 'Configuracion de comision normal invalida';
  END IF;
  INSERT INTO public.musicians_catalog (
    id, artist_name, genres, zone, service_radius_km, minimum_price_mxn,
    video_url, video_urls, bio, availability, emergency_opt_in, approved,
    experience, repertoire, members, equipment, services, photo_urls,
    event_price_mxn, hourly_price_mxn
  )
  VALUES (
    NEW.id, NEW.artist_name, NEW.genres, NEW.zone, NEW.service_radius_km,
    CASE WHEN NEW.minimum_price_mxn >= 10
      THEN NEW.minimum_price_mxn::bigint + trunc((NEW.minimum_price_mxn::numeric * v_comision_normal_bps / 10000)::numeric)::bigint
      ELSE NULL END,
    NEW.video_url, NEW.video_urls, NEW.bio, NEW.availability, NEW.emergency_opt_in,
    true, NEW.experience, NEW.repertoire, NEW.members, NEW.equipment, NEW.services,
    NEW.photo_urls,
    CASE WHEN NEW.event_price_mxn >= 10
      THEN NEW.event_price_mxn::bigint + trunc((NEW.event_price_mxn::numeric * v_comision_normal_bps / 10000)::numeric)::bigint
      ELSE NULL END,
    CASE WHEN NEW.hourly_price_mxn >= 10
      THEN NEW.hourly_price_mxn::bigint + trunc((NEW.hourly_price_mxn::numeric * v_comision_normal_bps / 10000)::numeric)::bigint
      ELSE NULL END
  )
  ON CONFLICT (id) DO UPDATE SET
    artist_name = EXCLUDED.artist_name, genres = EXCLUDED.genres, zone = EXCLUDED.zone,
    service_radius_km = EXCLUDED.service_radius_km, minimum_price_mxn = EXCLUDED.minimum_price_mxn,
    video_url = EXCLUDED.video_url, video_urls = EXCLUDED.video_urls, bio = EXCLUDED.bio,
    availability = EXCLUDED.availability, emergency_opt_in = EXCLUDED.emergency_opt_in,
    approved = EXCLUDED.approved, experience = EXCLUDED.experience, repertoire = EXCLUDED.repertoire,
    members = EXCLUDED.members, equipment = EXCLUDED.equipment, services = EXCLUDED.services,
    photo_urls = EXCLUDED.photo_urls, event_price_mxn = EXCLUDED.event_price_mxn,
    hourly_price_mxn = EXCLUDED.hourly_price_mxn;
  RETURN NEW;
END;
$function$;

CREATE INDEX IF NOT EXISTS musician_substitute_messages_sender_idx ON public.musician_substitute_messages (sender_musician_id);


-- Count only payments actually captured in the current Mexico City calendar month.
DROP INDEX IF EXISTS public.musician_substitute_requests_requester_month_idx;
CREATE INDEX IF NOT EXISTS musician_substitute_requests_requester_paid_month_idx
  ON public.musician_substitute_requests (requester_musician_id, paid_at DESC)
  WHERE paid_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.mimur_substitute_commission_quote(p_requester_musician_id uuid)
RETURNS TABLE (completed_this_month integer, commission_bps integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.musicians m
    WHERE m.id = p_requester_musician_id
      AND m.user_id = (SELECT auth.uid())
      AND m.approved IS TRUE
  ) THEN
    RAISE EXCEPTION 'Solo el músico solicitante autenticado puede consultar esta tarifa.';
  END IF;
  SELECT count(*)::integer INTO v_count
  FROM public.musician_substitute_requests r
  WHERE r.requester_musician_id = p_requester_musician_id
    AND r.paid_at IS NOT NULL
    AND r.paid_at >= (
      date_trunc('month', now() AT TIME ZONE 'America/Mexico_City')
      AT TIME ZONE 'America/Mexico_City'
    );
  RETURN QUERY SELECT v_count, CASE WHEN v_count < 3 THEN 1000 ELSE 1300 END;
END;
$$;
REVOKE ALL ON FUNCTION public.mimur_substitute_commission_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimur_substitute_commission_quote(uuid) TO authenticated;

-- Paid conversations remain readable for records after cancellation.
DROP POLICY IF EXISTS "Messages visible after substitute payment" ON public.musician_substitute_messages;
CREATE POLICY "Messages visible after substitute payment"
ON public.musician_substitute_messages FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.musician_substitute_requests r
    JOIN public.musicians requester ON requester.id = r.requester_musician_id
    JOIN public.musicians substitute ON substitute.id = r.substitute_musician_id
    WHERE r.id = request_id
      AND r.paid_at IS NOT NULL
      AND (requester.user_id = (SELECT auth.uid()) OR substitute.user_id = (SELECT auth.uid()))
  )
);


-- Expose an accurate name for the monthly paid-operation count.
DROP FUNCTION IF EXISTS public.mimur_substitute_commission_quote(uuid);
CREATE FUNCTION public.mimur_substitute_commission_quote(p_requester_musician_id uuid)
RETURNS TABLE (paid_this_month integer, commission_bps integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.musicians m
    WHERE m.id = p_requester_musician_id
      AND m.user_id = (SELECT auth.uid())
      AND m.approved IS TRUE
  ) THEN
    RAISE EXCEPTION 'Solo el músico solicitante autenticado puede consultar esta tarifa.';
  END IF;
  SELECT count(*)::integer INTO v_count
  FROM public.musician_substitute_requests r
  WHERE r.requester_musician_id = p_requester_musician_id
    AND r.paid_at IS NOT NULL
    AND r.paid_at >= (
      date_trunc('month', now() AT TIME ZONE 'America/Mexico_City')
      AT TIME ZONE 'America/Mexico_City'
    );
  RETURN QUERY SELECT v_count, CASE WHEN v_count < 3 THEN 1000 ELSE 1300 END;
END;
$$;
REVOKE ALL ON FUNCTION public.mimur_substitute_commission_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimur_substitute_commission_quote(uuid) TO authenticated;


-- The public-facing profile must always have one primary sample video URL.
-- NOT VALID preserves legacy rows while enforcing the rule on future inserts/updates.
ALTER TABLE public.musicians
  DROP CONSTRAINT IF EXISTS musicians_primary_social_video_required,
  ADD CONSTRAINT musicians_primary_social_video_required
  CHECK (
    video_url IS NOT NULL
    AND video_url ~* '^https://([a-z0-9-]+[.])*(youtube[.]com|youtu[.]be|instagram[.]com|facebook[.]com|fb[.]watch|tiktok[.]com)(/|$)'
  ) NOT VALID;


-- Musicians without a primary sample video are not eligible for the public map.
CREATE OR REPLACE FUNCTION public.mimur_musician_map()
RETURNS TABLE(
  id uuid, artist_name text, genres text[], zone text, photo_urls text[],
  availability text, approximate_latitude double precision, approximate_longitude double precision
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT m.id, m.artist_name, m.genres, m.zone, m.photo_urls,
         m.availability::text, m.public_latitude, m.public_longitude
  FROM public.musicians AS m
  WHERE m.approved IS TRUE
    AND m.video_url IS NOT NULL AND btrim(m.video_url) <> ''
    AND m.public_latitude IS NOT NULL AND m.public_longitude IS NOT NULL;
$function$;


-- Stop accepting new video file uploads; legacy public video objects remain readable.
DROP POLICY IF EXISTS "Musicians upload own videos" ON storage.objects;
DROP POLICY IF EXISTS "Musicians update own videos" ON storage.objects;
DROP POLICY IF EXISTS "Musicians delete own videos" ON storage.objects;
