CREATE OR REPLACE FUNCTION public.distribuir_solicitud_musical(p_event_request_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_customer_id uuid;
  v_status public.request_status;
  v_genre text;
  v_zone text;
  v_fecha_evento timestamptz;
  v_generacion_at timestamptz;
  v_latitude double precision;
  v_longitude double precision;
  v_insertadas integer := 0;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión.'; END IF;
  IF p_event_request_id IS NULL THEN RAISE EXCEPTION 'Selecciona una solicitud válida.'; END IF;

  SELECT er.customer_id, er.status, er.genre, er.zone, er.event_date,
         er.latitude, er.longitude
  INTO v_customer_id, v_status, v_genre, v_zone, v_fecha_evento,
       v_latitude, v_longitude
  FROM public.event_requests er
  WHERE er.id = p_event_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_customer_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'La solicitud no está disponible.';
  END IF;
  IF v_status NOT IN ('open'::public.request_status,'matching'::public.request_status,'offers_received'::public.request_status) THEN
    RAISE EXCEPTION 'La solicitud ya no recibe ofertas.';
  END IF;
  IF v_fecha_evento IS NULL OR v_fecha_evento <= clock_timestamp() THEN
    RAISE EXCEPTION 'La fecha del evento ya venció.';
  END IF;
  IF NULLIF(trim(v_genre), '') IS NULL OR NULLIF(trim(v_zone), '') IS NULL THEN
    RAISE EXCEPTION 'La solicitud debe tener género y zona.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.event_request_id=p_event_request_id
      AND b.status NOT IN ('expired','cancelled','canceled')) THEN
    RAISE EXCEPTION 'Esta solicitud ya tiene una reserva registrada.';
  END IF;

  v_generacion_at := clock_timestamp();

  INSERT INTO public.offers (event_request_id, musician_id, musician_price_mxn, commission_bps, created_at, status)
  SELECT p_event_request_id, m.id, NULL,
    mimur_private.obtener_comision_por_evento_mimur(v_fecha_evento, v_generacion_at),
    v_generacion_at, 'pending'::public.offer_status
  FROM public.musicians m
  WHERE m.approved IS TRUE
    AND m.video_url IS NOT NULL AND btrim(m.video_url) <> ''
    AND m.availability = 'available'
    AND m.user_id <> v_customer_id
    AND EXISTS (SELECT 1 FROM unnest(m.genres) AS g(genre)
      WHERE lower(trim(g.genre)) = lower(trim(v_genre)))
    AND (
      (v_latitude IS NOT NULL AND v_longitude IS NOT NULL
       AND m.latitude IS NOT NULL AND m.longitude IS NOT NULL
       AND mimur_private.distancia_km(v_latitude,v_longitude,m.latitude,m.longitude) <= m.service_radius_km)
      OR
      ((v_latitude IS NULL OR v_longitude IS NULL OR m.latitude IS NULL OR m.longitude IS NULL)
       AND mimur_private.zona_normalizada(m.zone) = mimur_private.zona_normalizada(v_zone))
    )
  ON CONFLICT (event_request_id, musician_id)
  WHERE status IN ('pending'::public.offer_status,'accepted'::public.offer_status)
  DO NOTHING;

  GET DIAGNOSTICS v_insertadas = ROW_COUNT;
  IF v_fecha_evento <= clock_timestamp() THEN RAISE EXCEPTION 'La fecha del evento ya venció.'; END IF;

  IF v_insertadas > 0 AND v_status = 'open' THEN
    UPDATE public.event_requests SET status='matching'
    WHERE id=p_event_request_id AND customer_id=v_user_id AND status='open';
  END IF;
  RETURN v_insertadas;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mimur_substitute_directory()
RETURNS TABLE(
  id uuid, artist_name text, genres text[], instruments text[], zone text,
  service_radius_km integer, repertoire text[], photo_urls text[], video_urls text[],
  availability text, approximate_latitude double precision, approximate_longitude double precision,
  substitute_fee_mxn integer, substitute_travel_fee_mxn integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.musicians own
    WHERE own.user_id=(SELECT auth.uid()) AND own.approved IS TRUE
  ) THEN
    RAISE EXCEPTION 'Esta sección es exclusiva para músicos aprobados.';
  END IF;

  RETURN QUERY
  SELECT m.id,m.artist_name,m.genres,m.instruments,m.zone,m.service_radius_km,
    m.repertoire,m.photo_urls,m.video_urls,m.availability::text,
    m.public_latitude,m.public_longitude,m.substitute_fee_mxn,m.substitute_travel_fee_mxn
  FROM public.musicians m
  WHERE m.approved IS TRUE
    AND m.video_url IS NOT NULL AND btrim(m.video_url) <> ''
    AND m.offers_substitutions IS TRUE
    AND m.user_id <> (SELECT auth.uid())
    AND m.substitute_fee_mxn IS NOT NULL;
END;
$function$;
