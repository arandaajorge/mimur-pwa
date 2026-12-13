-- Select only installments that have actually reached their checkout deadline.
CREATE FUNCTION public.listar_pagos_sandbox_vencidos(p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $job$
  SELECT COALESCE(jsonb_agg(to_jsonb(candidate) ORDER BY candidate.booking_id), '[]'::jsonb)
  FROM (
    SELECT p.booking_id, p.payment_type, p.amount_mxn,
      CASE WHEN p.payment_type = 'balance' THEN r.event_date - interval '72 hours'
           ELSE b.payment_deadline_at END AS deadline,
      (SELECT jsonb_agg(to_jsonb(attempt) ORDER BY attempt.id)
       FROM (SELECT a.id, a.amount_mxn, a.status, a.payment_provider, a.provider_payment_id
             FROM public.booking_payment_attempts a WHERE a.booking_payment_id = p.id) attempt)
      AS booking_payment_attempts
    FROM public.booking_payments p
    JOIN public.bookings b ON b.id = p.booking_id
    JOIN public.event_requests r ON r.id = b.event_request_id
    WHERE p.status = 'processing'
      AND p.payment_provider = 'mercadopago_sandbox'
      AND p.provider_payment_id IS NULL
      AND (p_after IS NULL OR p.booking_id > p_after)
      AND ((p.payment_type = 'deposit' AND b.status = 'pending_confirmation'
            AND b.payment_deadline_at <= statement_timestamp())
        OR (p.payment_type = 'balance' AND b.status = 'confirmed' AND b.payment_mode = 'normal'
            AND r.event_date - interval '72 hours' <= statement_timestamp()))
    ORDER BY p.booking_id
    LIMIT 10
  ) candidate;
$job$;

CREATE FUNCTION public.cerrar_saldo_sandbox_vencido(p_booking_id uuid, p_attempt_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $job$
DECLARE
  booking public.bookings%ROWTYPE;
  payment public.booking_payments%ROWTYPE;
  deadline timestamptz;
  active_attempt uuid;
  refs uuid[];
BEGIN
  SELECT * INTO booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR booking.status IS DISTINCT FROM 'confirmed' OR booking.payment_mode IS DISTINCT FROM 'normal' THEN
    RETURN 0;
  END IF;
  SELECT r.event_date - interval '72 hours' INTO deadline
  FROM public.event_requests r WHERE r.id = booking.event_request_id;
  IF deadline IS NULL OR deadline > clock_timestamp() THEN RETURN 0; END IF;

  SELECT * INTO payment FROM public.booking_payments
  WHERE booking_id = p_booking_id AND payment_type = 'balance' FOR UPDATE;
  IF NOT FOUND OR payment.status IS DISTINCT FROM 'processing'
     OR payment.payment_provider IS DISTINCT FROM 'mercadopago_sandbox'
     OR payment.provider_payment_id IS NOT NULL THEN RETURN 0; END IF;

  SELECT array_agg(a.id ORDER BY a.id) INTO refs FROM public.booking_payment_attempts a
  WHERE a.booking_payment_id = payment.id;
  IF refs IS NULL OR refs IS DISTINCT FROM (SELECT array_agg(ref ORDER BY ref) FROM unnest(p_attempt_ids) AS t(ref))
  OR EXISTS (
    SELECT 1 FROM public.booking_payment_attempts a WHERE a.booking_payment_id = payment.id
    AND (a.amount_mxn IS DISTINCT FROM payment.amount_mxn
         OR a.payment_provider IS DISTINCT FROM 'mercadopago_sandbox' OR a.provider_payment_id IS NOT NULL
         OR a.status NOT IN ('processing','failed','cancelled'))
  ) THEN RETURN 0; END IF;

  SELECT a.id INTO active_attempt FROM public.booking_payment_attempts a
  WHERE a.booking_payment_id = payment.id AND a.status = 'processing';
  IF active_attempt IS NULL THEN RETURN 0; END IF;
  IF public.registrar_saldo_fallido_mimur(p_booking_id, active_attempt, 'mercadopago_sandbox',
    'Checkout del saldo de prueba vencido, sin pagos ni ordenes en Mercado Pago.') IS DISTINCT FROM 'failed' THEN
    RAISE EXCEPTION 'El saldo de prueba requiere conciliacion.';
  END IF;
  RETURN 1;
END;
$job$;
REVOKE ALL ON FUNCTION public.listar_pagos_sandbox_vencidos(uuid), public.cerrar_saldo_sandbox_vencido(uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listar_pagos_sandbox_vencidos(uuid), public.cerrar_saldo_sandbox_vencido(uuid,uuid[]) TO service_role;
