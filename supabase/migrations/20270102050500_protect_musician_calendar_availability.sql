CREATE OR REPLACE FUNCTION public.musician_busy_hours_own(p_from timestamptz,p_to timestamptz)
RETURNS TABLE(starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_musician_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<=p_from OR p_to>p_from+interval '45 days' THEN RAISE EXCEPTION 'Invalid date range'; END IF;
 SELECT m.id INTO v_musician_id FROM public.musicians m WHERE m.user_id=auth.uid() LIMIT 1;
 IF v_musician_id IS NULL THEN RAISE EXCEPTION 'Musician profile not found'; END IF;
 RETURN QUERY
 SELECT greatest(s.starts_at,p_from),least(s.ends_at,p_to) FROM (
  SELECT b.starts_at,b.ends_at FROM public.musician_schedule_blocks b WHERE b.musician_id=v_musician_id
  UNION ALL
  SELECT e.event_date,e.event_date+make_interval(mins=>greatest(1,coalesce(e.duration_minutes,1440)))
  FROM public.bookings b JOIN public.offers o ON o.id=b.accepted_offer_id JOIN public.event_requests e ON e.id=b.event_request_id
  WHERE o.musician_id=v_musician_id AND b.status IN ('pending_confirmation','confirmed','disputed')
 ) s WHERE s.starts_at<p_to AND s.ends_at>p_from;
END; $$;

CREATE OR REPLACE FUNCTION public.musician_has_conflict(p_musician_id uuid,p_from timestamptz,p_to timestamptz)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_conflict boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 IF p_musician_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_to<=p_from OR p_to>p_from+interval '45 days' THEN RAISE EXCEPTION 'Invalid date range'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.musicians m WHERE m.id=p_musician_id AND m.approved) THEN RETURN true; END IF;
 SELECT EXISTS(SELECT 1 FROM (
  SELECT b.starts_at,b.ends_at FROM public.musician_schedule_blocks b WHERE b.musician_id=p_musician_id
  UNION ALL
  SELECT e.event_date,e.event_date+make_interval(mins=>greatest(1,coalesce(e.duration_minutes,1440)))
  FROM public.bookings b JOIN public.offers o ON o.id=b.accepted_offer_id JOIN public.event_requests e ON e.id=b.event_request_id
  WHERE o.musician_id=p_musician_id AND b.status IN ('pending_confirmation','confirmed','disputed')
 ) s WHERE s.starts_at<p_to AND s.ends_at>p_from) INTO v_conflict;
 RETURN v_conflict;
END; $$;

CREATE OR REPLACE FUNCTION public.musician_busy_dates(p_musician_id uuid,p_from timestamptz,p_to timestamptz,p_timezone text)
RETURNS TABLE(busy_date date) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 IF p_musician_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_to<=p_from OR p_to>p_from+interval '45 days' OR p_timezone IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=p_timezone) THEN RAISE EXCEPTION 'Invalid date range or timezone'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.musicians m WHERE m.id=p_musician_id AND m.approved) THEN RETURN; END IF;
 RETURN QUERY WITH busy AS (
  SELECT b.starts_at,b.ends_at FROM public.musician_schedule_blocks b WHERE b.musician_id=p_musician_id
  UNION ALL
  SELECT e.event_date,e.event_date+make_interval(mins=>greatest(1,coalesce(e.duration_minutes,1440)))
  FROM public.bookings b JOIN public.offers o ON o.id=b.accepted_offer_id JOIN public.event_requests e ON e.id=b.event_request_id
  WHERE o.musician_id=p_musician_id AND b.status IN ('pending_confirmation','confirmed','disputed')
 ), days AS (
  SELECT g::date AS local_date FROM generate_series((p_from AT TIME ZONE p_timezone)::date::timestamp,((p_to-interval '1 microsecond') AT TIME ZONE p_timezone)::date::timestamp,interval '1 day') g
 )
 SELECT DISTINCT d.local_date FROM days d JOIN busy b
 ON b.starts_at<((d.local_date+1)::timestamp AT TIME ZONE p_timezone) AND b.ends_at>(d.local_date::timestamp AT TIME ZONE p_timezone)
 ORDER BY d.local_date;
END; $$;

REVOKE ALL ON FUNCTION public.musician_busy_hours(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.musician_busy_hours_own(timestamptz,timestamptz) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.musician_has_conflict(uuid,timestamptz,timestamptz) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.musician_busy_dates(uuid,timestamptz,timestamptz,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.musician_busy_hours_own(timestamptz,timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.musician_has_conflict(uuid,timestamptz,timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.musician_busy_dates(uuid,timestamptz,timestamptz,text) TO authenticated;
