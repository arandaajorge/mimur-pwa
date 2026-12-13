-- Service-only finalizer for a sandbox booking whose provider references were checked.
CREATE FUNCTION public.cerrar_anticipo_sandbox_vencido(p_booking_id uuid, p_attempt_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $sandbox$
DECLARE
v_candidata record;
v_reserva record;
v_pago record;
v_total integer := 0;
v_attempt uuid;
v_refs uuid[];
BEGIN
FOR v_candidata IN
SELECT b.id, b.event_request_id
FROM public.bookings b
WHERE b.id = p_booking_id
AND b.status = 'pending_confirmation'
AND b.payment_deadline_at IS NOT NULL
AND b.payment_deadline_at <= clock_timestamp()
ORDER BY b.event_request_id, b.id
LOOP

-- 1. Bloquear primero la solicitud.
PERFORM er.id
FROM public.event_requests er
WHERE er.id = v_candidata.event_request_id
FOR UPDATE OF er SKIP LOCKED;

IF NOT FOUND THEN
CONTINUE;
END IF;

-- 2. Bloquear y revalidar la reserva.
SELECT b.*
INTO v_reserva
FROM public.bookings b
WHERE b.id = v_candidata.id
AND b.status = 'pending_confirmation'
AND b.payment_deadline_at IS NOT NULL
AND b.payment_deadline_at <= clock_timestamp()
FOR UPDATE OF b SKIP LOCKED;

IF NOT FOUND THEN
CONTINUE;
END IF;

-- 3. Bloquear el anticipo.
SELECT *
INTO v_pago
FROM public.booking_payments
WHERE booking_id = v_reserva.id
AND payment_type = 'deposit'
FOR UPDATE;

IF NOT FOUND THEN
CONTINUE;
END IF;

IF v_pago.status <> 'processing' OR v_pago.payment_provider IS DISTINCT FROM 'mercadopago_sandbox'
OR v_pago.provider_payment_id IS NOT NULL THEN
  RETURN 0;
END IF;

SELECT array_agg(a.id ORDER BY a.id) INTO v_refs FROM public.booking_payment_attempts a
WHERE a.booking_payment_id = v_pago.id;
IF v_refs IS NULL OR v_refs IS DISTINCT FROM (SELECT array_agg(ref ORDER BY ref) FROM unnest(p_attempt_ids) AS t(ref))
OR EXISTS (
  SELECT 1 FROM public.booking_payment_attempts a WHERE a.booking_payment_id = v_pago.id
  AND (a.payment_provider IS DISTINCT FROM 'mercadopago_sandbox' OR a.provider_payment_id IS NOT NULL
       OR a.status NOT IN ('processing','failed','cancelled'))
) THEN
  RETURN 0;
END IF;

SELECT a.id INTO v_attempt FROM public.booking_payment_attempts a
WHERE a.booking_payment_id = v_pago.id AND a.status = 'processing';
IF v_attempt IS NULL THEN RETURN 0; END IF;

IF public.registrar_anticipo_fallido_mimur(p_booking_id, v_attempt, 'mercadopago_sandbox',
  'Checkout de prueba vencido, sin pagos ni ordenes en Mercado Pago.') IS DISTINCT FROM 'failed' THEN
  RAISE EXCEPTION 'El intento de prueba requiere conciliacion.';
END IF;
SELECT * INTO v_pago FROM public.booking_payments WHERE id = v_pago.id;

IF v_pago.status NOT IN ('pending', 'failed') THEN
CONTINUE;
END IF;

IF v_pago.provider_payment_id IS NOT NULL THEN
CONTINUE;
END IF;

-- 4. Proteger intentos pendientes de conciliacion.
IF EXISTS (
SELECT 1
FROM public.booking_payment_attempts a
WHERE a.booking_payment_id = v_pago.id
AND a.status NOT IN ('failed', 'cancelled')
) THEN
CONTINUE;
END IF;

-- 5. Proteger otros pagos asociados.
IF EXISTS (
SELECT 1
FROM public.booking_payments p
WHERE p.booking_id = v_reserva.id
AND (
p.status IN ('processing', 'paid', 'refunded')
OR p.provider_payment_id IS NOT NULL
)
) THEN
CONTINUE;
END IF;

-- 6. Cancelar obligaciones de pago pendientes.
UPDATE public.booking_payments
SET status = 'cancelled'
WHERE booking_id = v_reserva.id
AND payment_type IN ('deposit', 'balance')
AND status IN ('pending', 'failed')
AND provider_payment_id IS NULL;

-- 7. Vencer la reserva.
UPDATE public.bookings
SET status = 'expired'
WHERE id = v_reserva.id
AND status = 'pending_confirmation';

IF FOUND THEN




UPDATE public.offers
SET status = 'expired'::public.offer_status
WHERE id = v_reserva.accepted_offer_id
AND event_request_id = v_reserva.event_request_id
AND status = 'accepted'::public.offer_status;

UPDATE public.event_requests er


SET status = 'open'::public.request_status
WHERE er.id = v_reserva.event_request_id
AND er.status = 'booked'
AND er.event_date > clock_timestamp()
AND NOT EXISTS (
SELECT 1
FROM public.bookings b
WHERE b.event_request_id = er.id
AND b.status NOT IN (
'expired',
'cancelled',
'canceled'
)
);

v_total := v_total + 1;


END IF;

END LOOP;

IF v_attempt IS NOT NULL AND v_total <> 1 THEN
  RAISE EXCEPTION 'No se pudo cerrar la reserva de prueba.';
END IF;
RETURN v_total;
END;
$sandbox$;
REVOKE ALL ON FUNCTION public.cerrar_anticipo_sandbox_vencido(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_anticipo_sandbox_vencido(uuid, uuid[]) TO service_role;
