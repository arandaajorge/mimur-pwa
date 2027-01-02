CREATE OR REPLACE FUNCTION mimur_private.distancia_km(
  p_lat1 double precision,
  p_lon1 double precision,
  p_lat2 double precision,
  p_lon2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path TO ''
AS $function$
  SELECT 6371.0088 * 2 * asin(
    sqrt(
      power(sin(radians(p_lat2 - p_lat1) / 2), 2)
      + cos(radians(p_lat1)) * cos(radians(p_lat2))
      * power(sin(radians(p_lon2 - p_lon1) / 2), 2)
    )
  );
$function$;

REVOKE ALL ON FUNCTION mimur_private.distancia_km(double precision,double precision,double precision,double precision) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.musicians
  DROP CONSTRAINT IF EXISTS musicians_geo_coordinates_pair,
  ADD CONSTRAINT musicians_geo_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  );

ALTER TABLE public.event_requests
  DROP CONSTRAINT IF EXISTS event_requests_geo_coordinates_pair,
  ADD CONSTRAINT event_requests_geo_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  );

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
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión.';
  END IF;
  IF p_event_request_id IS NULL THEN
    RAISE EXCEPTION 'Selecciona una solicitud válida.';
  END IF;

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
  IF v_status NOT IN (
    'open'::public.request_status,
    'matching'::public.request_status,
    'offers_received'::public.request_status
  ) THEN
    RAISE EXCEPTION 'La solicitud ya no recibe ofertas.';
  END IF;
  IF v_fecha_evento IS NULL OR v_fecha_evento <= clock_timestamp() THEN
    RAISE EXCEPTION 'La fecha del evento ya venció.';
  END IF;
  IF NULLIF(trim(v_genre), '') IS NULL OR NULLIF(trim(v_zone), '') IS NULL THEN
    RAISE EXCEPTION 'La solicitud debe tener género y zona.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.event_request_id = p_event_request_id
      AND b.status NOT IN ('expired','cancelled','canceled')
  ) THEN
    RAISE EXCEPTION 'Esta solicitud ya tiene una reserva registrada.';
  END IF;

  v_generacion_at := clock_timestamp();
  INSERT INTO public.offers (
    event_request_id, musician_id, musician_price_mxn,
    commission_bps, created_at, status
  )
  SELECT
    p_event_request_id, m.id, NULL,
    mimur_private.obtener_comision_por_evento_mimur(v_fecha_evento, v_generacion_at),
    v_generacion_at, 'pending'::public.offer_status
  FROM public.musicians m
  WHERE m.approved IS TRUE
    AND m.availability = 'available'
    AND m.user_id <> v_customer_id
    AND EXISTS (
      SELECT 1 FROM unnest(m.genres) AS g(genre)
      WHERE lower(trim(g.genre)) = lower(trim(v_genre))
    )
    AND (
      (
        v_latitude IS NOT NULL AND v_longitude IS NOT NULL
        AND m.latitude IS NOT NULL AND m.longitude IS NOT NULL
        AND mimur_private.distancia_km(v_latitude,v_longitude,m.latitude,m.longitude)
            <= m.service_radius_km
      )
      OR (
        (v_latitude IS NULL OR v_longitude IS NULL
         OR m.latitude IS NULL OR m.longitude IS NULL)
        AND mimur_private.zona_normalizada(m.zone) = mimur_private.zona_normalizada(v_zone)
      )
    )
  ON CONFLICT (event_request_id, musician_id)
  WHERE status IN ('pending'::public.offer_status,'accepted'::public.offer_status)
  DO NOTHING;

  GET DIAGNOSTICS v_insertadas = ROW_COUNT;
  IF v_fecha_evento <= clock_timestamp() THEN
    RAISE EXCEPTION 'La fecha del evento ya venció.';
  END IF;
  IF v_insertadas > 0 AND v_status = 'open' THEN
    UPDATE public.event_requests
    SET status = 'matching'
    WHERE id = p_event_request_id
      AND customer_id = v_user_id
      AND status = 'open';
  END IF;
  RETURN v_insertadas;
END;
$function$;
