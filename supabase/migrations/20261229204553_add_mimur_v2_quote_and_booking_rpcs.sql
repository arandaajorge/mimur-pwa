ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS musician_fee_mxn integer,
  ADD COLUMN IF NOT EXISTS travel_fee_mxn integer,
  ADD COLUMN IF NOT EXISTS commission_vat_mxn integer,
  ADD COLUMN IF NOT EXISTS commission_bps integer,
  ADD COLUMN IF NOT EXISTS commission_vat_bps integer,
  ADD COLUMN IF NOT EXISTS pricing_model text NOT NULL DEFAULT 'legacy';

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_v2_amounts_nonnegative
  CHECK (
    (musician_fee_mxn IS NULL OR musician_fee_mxn >= 0) AND
    (travel_fee_mxn IS NULL OR travel_fee_mxn >= 0) AND
    (commission_vat_mxn IS NULL OR commission_vat_mxn >= 0) AND
    (commission_bps IS NULL OR commission_bps BETWEEN 0 AND 3000) AND
    (commission_vat_bps IS NULL OR commission_vat_bps BETWEEN 0 AND 3000) AND
    pricing_model IN ('legacy','v2')
  ) NOT VALID;

CREATE OR REPLACE FUNCTION public.previsualizar_cotizacion_mimur(p_offer_id uuid,p_precio_mxn integer)
RETURNS TABLE(musician_fee_mxn integer,travel_fee_mxn integer,commission_bps integer,commission_mxn integer,commission_vat_bps integer,commission_vat_mxn integer,quoted_total_mxn integer,budget_mxn integer,within_budget boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid(); v_musician_user_id uuid; v_musician_id uuid;
  v_approved boolean; v_musician_zone text; v_event_zone text; v_travel_pricing jsonb;
  v_request_status public.request_status; v_event_date timestamptz; v_budget integer;
  v_budget_includes_all boolean; v_offer_status public.offer_status; v_travel integer;
  v_policy record; v_totals record;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión.'; END IF;
  IF p_offer_id IS NULL OR p_precio_mxn IS NULL OR p_precio_mxn < 10 OR p_precio_mxn > 1000000 THEN
    RAISE EXCEPTION 'Los honorarios deben estar entre $10 y $1,000,000 MXN.';
  END IF;
  SELECT m.id,m.user_id,m.approved,m.zone,m.travel_pricing,er.zone,er.status,er.event_date,er.budget_mxn,er.budget_includes_all_costs,o.status
  INTO v_musician_id,v_musician_user_id,v_approved,v_musician_zone,v_travel_pricing,v_event_zone,v_request_status,v_event_date,v_budget,v_budget_includes_all,v_offer_status
  FROM public.offers o JOIN public.musicians m ON m.id=o.musician_id JOIN public.event_requests er ON er.id=o.event_request_id
  WHERE o.id=p_offer_id;
  IF NOT FOUND OR v_musician_user_id IS DISTINCT FROM v_user_id THEN RAISE EXCEPTION 'La oferta no existe o no te pertenece.'; END IF;
  IF v_offer_status IS DISTINCT FROM 'pending'::public.offer_status OR v_request_status NOT IN ('open','matching','offers_received')
     OR v_event_date IS NULL OR v_event_date<=clock_timestamp() OR v_approved IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Esta solicitud ya no admite cotizaciones.';
  END IF;
  IF v_budget_includes_all IS DISTINCT FROM true OR v_budget IS NULL OR v_budget<1 THEN
    RAISE EXCEPTION 'La solicitud no tiene un presupuesto máximo total válido.';
  END IF;
  SELECT (e.value)::integer INTO v_travel
  FROM jsonb_each_text(coalesce(v_travel_pricing,'{}'::jsonb)) AS e(key,value)
  WHERE mimur_private.zona_normalizada(e.key)=mimur_private.zona_normalizada(v_event_zone) LIMIT 1;
  IF v_travel IS NULL THEN
    IF mimur_private.zona_normalizada(v_musician_zone)=mimur_private.zona_normalizada(v_event_zone) THEN v_travel:=0;
    ELSE RAISE EXCEPTION 'Configura una tarifa de traslado para la zona % antes de cotizar.',v_event_zone; END IF;
  END IF;
  SELECT * INTO v_policy FROM mimur_private.commercial_policy WHERE policy_key='default' AND policy_status IN ('draft','active');
  IF NOT FOUND THEN RAISE EXCEPTION 'La política comercial de MiMuR no está disponible.'; END IF;
  SELECT * INTO v_totals FROM mimur_private.calculate_quote_totals(p_precio_mxn,v_travel,v_policy.commission_bps,v_policy.commission_vat_bps,v_budget);
  RETURN QUERY SELECT p_precio_mxn,v_travel,v_policy.commission_bps,v_totals.commission_mxn,v_policy.commission_vat_bps,v_totals.commission_vat_mxn,v_totals.customer_total_mxn,v_budget,v_totals.within_budget;
END;
$function$;

CREATE OR REPLACE FUNCTION public.responder_oferta_musico_v2(p_offer_id uuid,p_precio_mxn integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid:=auth.uid(); v_event_request_id uuid; v_preview record;
  v_status public.request_status; v_event_date timestamptz; v_musician_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión.'; END IF;
  SELECT o.event_request_id,o.musician_id INTO v_event_request_id,v_musician_id
  FROM public.offers o JOIN public.musicians m ON m.id=o.musician_id WHERE o.id=p_offer_id AND m.user_id=v_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'La oferta no existe o no te pertenece.'; END IF;
  SELECT er.status,er.event_date INTO v_status,v_event_date FROM public.event_requests er WHERE er.id=v_event_request_id FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('open','matching','offers_received') OR v_event_date IS NULL OR v_event_date<=clock_timestamp() THEN
    RAISE EXCEPTION 'Esta solicitud ya no admite respuestas.';
  END IF;
  SELECT * INTO v_preview FROM public.previsualizar_cotizacion_mimur(p_offer_id,p_precio_mxn);
  IF v_preview.within_budget IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Tu cotización total de $% supera el presupuesto máximo de $%. Ajusta tus honorarios para poder enviarla.',v_preview.quoted_total_mxn,v_preview.budget_mxn;
  END IF;
  UPDATE public.offers SET status='accepted'::public.offer_status,musician_price_mxn=p_precio_mxn,
    commission_bps=v_preview.commission_bps,travel_fee_mxn=v_preview.travel_fee_mxn,
    commission_vat_mxn=v_preview.commission_vat_mxn,quoted_total_mxn=v_preview.quoted_total_mxn,pricing_model='v2'
  WHERE id=p_offer_id AND musician_id=v_musician_id AND status='pending'::public.offer_status;
  IF NOT FOUND THEN RAISE EXCEPTION 'La oferta ya fue respondida. Actualiza tus solicitudes.'; END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirmar_contratacion_cliente_v2(p_offer_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid:=auth.uid(); v_request_id uuid; v_customer_id uuid;
  v_request_status public.request_status; v_event_date timestamptz; v_duration integer;
  v_offer public.offers%ROWTYPE; v_musician_user_id uuid; v_approved boolean;
  v_commission integer; v_total integer; v_payout integer; v_booking_id uuid; v_now timestamptz;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión.'; END IF;
  IF p_offer_id IS NULL THEN RAISE EXCEPTION 'Selecciona una cotización válida.'; END IF;
  SELECT o.event_request_id INTO v_request_id FROM public.offers o WHERE o.id=p_offer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'La cotización no está disponible.'; END IF;
  SELECT er.customer_id,er.status,er.event_date,er.duration_minutes INTO v_customer_id,v_request_status,v_event_date,v_duration
  FROM public.event_requests er WHERE er.id=v_request_id FOR UPDATE;
  IF NOT FOUND OR v_customer_id IS DISTINCT FROM v_user_id THEN RAISE EXCEPTION 'La cotización no está disponible.'; END IF;
  IF v_request_status NOT IN ('open','matching','offers_received') OR v_event_date IS NULL OR v_event_date<=clock_timestamp()
     OR v_duration IS NULL OR v_duration<=0 THEN RAISE EXCEPTION 'Esta solicitud ya no admite contrataciones.'; END IF;
  SELECT o.* INTO v_offer FROM public.offers o WHERE o.id=p_offer_id AND o.event_request_id=v_request_id FOR UPDATE;
  IF NOT FOUND OR v_offer.status IS DISTINCT FROM 'accepted'::public.offer_status OR v_offer.pricing_model IS DISTINCT FROM 'v2' THEN
    RAISE EXCEPTION 'La cotización no está disponible para confirmar.';
  END IF;
  SELECT m.user_id,m.approved INTO v_musician_user_id,v_approved FROM public.musicians m WHERE m.id=v_offer.musician_id FOR UPDATE;
  IF NOT FOUND OR v_approved IS DISTINCT FROM true OR v_musician_user_id IS NULL OR v_musician_user_id=v_user_id THEN
    RAISE EXCEPTION 'El músico ya no está disponible para contratación.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bookings b JOIN public.offers old_offer ON old_offer.id=b.accepted_offer_id
    JOIN public.event_requests old_request ON old_request.id=b.event_request_id
    WHERE old_offer.musician_id=v_offer.musician_id AND b.status NOT IN ('cancelled','canceled','expired')
      AND (old_request.duration_minutes IS NULL OR (old_request.event_date<v_event_date+v_duration*INTERVAL '1 minute'
      AND v_event_date<old_request.event_date+old_request.duration_minutes*INTERVAL '1 minute'))
  ) THEN RAISE EXCEPTION 'El músico ya tiene una reserva en ese horario.'; END IF;
  IF v_offer.musician_price_mxn IS NULL OR v_offer.musician_price_mxn<10 OR v_offer.travel_fee_mxn IS NULL OR v_offer.travel_fee_mxn<0
     OR v_offer.commission_bps IS NULL OR v_offer.commission_bps NOT BETWEEN 0 AND 3000
     OR v_offer.commission_vat_mxn IS NULL OR v_offer.commission_vat_mxn<0 OR v_offer.quoted_total_mxn IS NULL OR v_offer.quoted_total_mxn<=0 THEN
    RAISE EXCEPTION 'Los importes de la cotización son inválidos.';
  END IF;
  v_commission:=round(v_offer.musician_price_mxn::numeric*v_offer.commission_bps/10000)::integer;
  v_payout:=v_offer.musician_price_mxn+v_offer.travel_fee_mxn;
  v_total:=v_payout+v_commission+v_offer.commission_vat_mxn;
  IF v_offer.quoted_total_mxn IS DISTINCT FROM v_total THEN RAISE EXCEPTION 'El desglose de la cotización no coincide con el total. Solicita una nueva cotización.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE (b.event_request_id=v_request_id AND b.status NOT IN ('expired','cancelled','canceled')) OR b.accepted_offer_id=p_offer_id) THEN
    RAISE EXCEPTION 'Esta solicitud ya tiene una reserva registrada.';
  END IF;
  v_now:=clock_timestamp(); IF v_event_date<=v_now THEN RAISE EXCEPTION 'La fecha del evento ya venció.'; END IF;
  INSERT INTO public.bookings(event_request_id,accepted_offer_id,agreed_total_mxn,commission_mxn,musician_payout_mxn,created_at,status,
    musician_fee_mxn,travel_fee_mxn,commission_vat_mxn,commission_bps,commission_vat_bps,pricing_model)
  VALUES(v_request_id,p_offer_id,v_total,v_commission,v_payout,v_now,'pending_confirmation',v_offer.musician_price_mxn,
    v_offer.travel_fee_mxn,v_offer.commission_vat_mxn,v_offer.commission_bps,v_offer.commission_vat_bps,'v2')
  RETURNING id INTO v_booking_id;
  PERFORM public.preparar_pagos_reserva(v_booking_id);
  UPDATE public.event_requests SET status='booked'::public.request_status WHERE id=v_request_id;
  RETURN v_booking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.previsualizar_cotizacion_mimur(uuid,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.responder_oferta_musico_v2(uuid,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.confirmar_contratacion_cliente_v2(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.previsualizar_cotizacion_mimur(uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.responder_oferta_musico_v2(uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_contratacion_cliente_v2(uuid) TO authenticated;