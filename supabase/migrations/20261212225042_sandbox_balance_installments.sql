-- Sandbox balance installments. The initial deposit and reservation state stay intact.

CREATE FUNCTION public.confirmar_saldo_mimur(p_booking_id uuid, p_attempt_id uuid, p_provider text, p_provider_payment_id text, p_amount_mxn integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $balance$
DECLARE
v_reserva record;
v_pago record;
v_intento record;
v_fecha_confirmacion timestamptz;
BEGIN
IF p_provider IS DISTINCT FROM 'mercadopago_sandbox'
OR p_provider_payment_id IS NULL
OR trim(p_provider_payment_id) = ''
OR p_amount_mxn IS NULL
OR p_amount_mxn <= 0 THEN
RAISE EXCEPTION
'Datos de pago invalidos.';
END IF;

SELECT *
INTO v_reserva
FROM public.bookings
WHERE id = p_booking_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'La reserva no existe.';
END IF;

SELECT *
INTO v_pago
FROM public.booking_payments
WHERE booking_id = p_booking_id
AND payment_type = 'balance'
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'No existe un saldo registrado.';
END IF;

SELECT *
INTO v_intento
FROM public.booking_payment_attempts
WHERE id = p_attempt_id
AND booking_payment_id = v_pago.id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'El intento de pago no existe.';
END IF;

IF v_pago.amount_mxn
IS DISTINCT FROM p_amount_mxn
OR v_intento.amount_mxn
IS DISTINCT FROM p_amount_mxn THEN
RAISE EXCEPTION
'El importe del pago no coincide.';
END IF;

IF v_intento.payment_provider
IS DISTINCT FROM trim(p_provider)
OR v_pago.payment_provider
IS DISTINCT FROM trim(p_provider) THEN
RAISE EXCEPTION
'El proveedor no coincide.';
END IF;

IF v_pago.status = 'paid' THEN
IF v_intento.status = 'paid'
AND v_pago.provider_payment_id =
trim(p_provider_payment_id)
AND v_intento.provider_payment_id =
trim(p_provider_payment_id) THEN
RETURN p_booking_id;
END IF;

RAISE EXCEPTION
'El saldo ya fue pagado.';
END IF;

IF v_reserva.status
IS DISTINCT FROM 'confirmed' THEN
RAISE EXCEPTION
'La reserva no permite confirmar pagos.';
END IF;

IF v_pago.status IS DISTINCT FROM 'processing'
OR v_intento.status IS DISTINCT FROM 'processing'
THEN
RAISE EXCEPTION
'El pago no se encuentra en procesamiento.';
END IF;

IF v_intento.provider_payment_id IS NOT NULL
AND v_intento.provider_payment_id
IS DISTINCT FROM trim(p_provider_payment_id)
THEN
RAISE EXCEPTION
'La transaccion del intento no coincide.';
END IF;

IF v_pago.provider_payment_id IS NOT NULL
AND v_pago.provider_payment_id
IS DISTINCT FROM trim(p_provider_payment_id)
THEN
RAISE EXCEPTION
'La transaccion del pago no coincide.';
END IF;

v_fecha_confirmacion := clock_timestamp();

UPDATE public.booking_payment_attempts
SET
status = 'paid',
provider_payment_id = trim(p_provider_payment_id),
finished_at = v_fecha_confirmacion
WHERE id = v_intento.id;

UPDATE public.booking_payments
SET
status = 'paid',
payment_provider = trim(p_provider),
provider_payment_id = trim(p_provider_payment_id),
paid_at = v_fecha_confirmacion
WHERE id = v_pago.id;

RETURN p_booking_id;
END;
$balance$;
REVOKE ALL ON FUNCTION public.confirmar_saldo_mimur(uuid,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_saldo_mimur(uuid,uuid,text,text,integer) TO service_role;

CREATE FUNCTION public.iniciar_saldo_mimur(p_booking_id uuid, p_provider text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $balance$
DECLARE
v_deadline timestamptz;
v_reserva record;
v_pago record;
v_intento_id uuid;
v_numero_intento integer;
BEGIN
IF p_provider IS DISTINCT FROM 'mercadopago_sandbox' THEN
RAISE EXCEPTION
'Proveedor de pago invalido.';
END IF;

SELECT *
INTO v_reserva
FROM public.bookings
WHERE id = p_booking_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'La reserva no existe.';
END IF;
SELECT event_date - interval '72 hours' INTO v_deadline
FROM public.event_requests WHERE id = v_reserva.event_request_id;

IF v_reserva.status IS DISTINCT FROM 'confirmed' OR v_reserva.payment_mode IS DISTINCT FROM 'normal'
OR NOT EXISTS (SELECT 1 FROM public.booking_payments WHERE booking_id = p_booking_id
 AND payment_type = 'deposit' AND status = 'paid' AND payment_provider = 'mercadopago_sandbox') THEN
RAISE EXCEPTION
'La reserva no permite iniciar pagos.';
END IF;

IF v_deadline IS NULL THEN
RAISE EXCEPTION
'La reserva no tiene plazo de pago.';
END IF;

IF v_deadline
<= clock_timestamp() THEN
RAISE EXCEPTION
'El plazo para realizar el pago ha vencido.';
END IF;

SELECT *
INTO v_pago
FROM public.booking_payments
WHERE booking_id = p_booking_id
AND payment_type = 'balance'
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'No existe un saldo registrado.';
END IF;

IF v_pago.status = 'processing' THEN
RAISE EXCEPTION
'Ya existe un pago en procesamiento.';
END IF;

IF v_pago.status IS DISTINCT FROM 'pending'
OR v_pago.provider_payment_id IS NOT NULL THEN
RAISE EXCEPTION
'El pago requiere revision.';
END IF;

SELECT COALESCE(MAX(attempt_number), 0) + 1
INTO v_numero_intento
FROM public.booking_payment_attempts
WHERE booking_payment_id = v_pago.id;

INSERT INTO public.booking_payment_attempts (
booking_payment_id,
attempt_number,
amount_mxn,
status,
payment_provider
)
VALUES (
v_pago.id,
v_numero_intento,
v_pago.amount_mxn,
'processing',
trim(p_provider)
)
RETURNING id INTO v_intento_id;

UPDATE public.booking_payments
SET
status = 'processing',
payment_provider = trim(p_provider),
processing_started_at = clock_timestamp(),
failed_at = NULL,
failure_reason = NULL
WHERE id = v_pago.id;

RETURN v_intento_id;
END;
$balance$;
REVOKE ALL ON FUNCTION public.iniciar_saldo_mimur(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iniciar_saldo_mimur(uuid,text) TO service_role;

CREATE FUNCTION public.registrar_saldo_fallido_mimur(p_booking_id uuid, p_attempt_id uuid, p_provider text, p_failure_reason text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $balance$
DECLARE
v_deadline timestamptz;
v_reserva record;
v_pago record;
v_intento record;
v_fecha timestamptz;
v_nuevo_estado text;
BEGIN
IF p_provider IS DISTINCT FROM 'mercadopago_sandbox'
OR p_failure_reason IS NULL
OR trim(p_failure_reason) = '' THEN
RAISE EXCEPTION
'Datos del rechazo invalidos.';
END IF;

SELECT *
INTO v_reserva
FROM public.bookings
WHERE id = p_booking_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'La reserva no existe.';
END IF;
SELECT event_date - interval '72 hours' INTO v_deadline
FROM public.event_requests WHERE id = v_reserva.event_request_id;

SELECT *
INTO v_pago
FROM public.booking_payments
WHERE booking_id = p_booking_id
AND payment_type = 'balance'
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'No existe un saldo registrado.';
END IF;

SELECT *
INTO v_intento
FROM public.booking_payment_attempts
WHERE id = p_attempt_id
AND booking_payment_id = v_pago.id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION
'El intento de pago no existe.';
END IF;

IF v_intento.payment_provider
IS DISTINCT FROM trim(p_provider) THEN
RAISE EXCEPTION
'El proveedor no coincide.';
END IF;

IF v_intento.status = 'failed' THEN
RETURN 'already_failed';
END IF;

IF v_reserva.status
IS DISTINCT FROM 'confirmed' THEN
RAISE EXCEPTION
'La reserva no permite registrar el rechazo.';
END IF;

IF v_pago.status IS DISTINCT FROM 'processing'
OR v_intento.status IS DISTINCT FROM 'processing'
THEN
RAISE EXCEPTION
'El pago no se encuentra en procesamiento.';
END IF;

IF v_pago.payment_provider
IS DISTINCT FROM trim(p_provider) THEN
RAISE EXCEPTION
'El proveedor del pago no coincide.';
END IF;

IF v_pago.provider_payment_id IS NOT NULL
AND v_pago.provider_payment_id
IS DISTINCT FROM v_intento.provider_payment_id
THEN
RAISE EXCEPTION
'La transaccion requiere conciliacion.';
END IF;

v_fecha := clock_timestamp();

UPDATE public.booking_payment_attempts
SET
status = 'failed',
failure_reason = trim(p_failure_reason),
finished_at = v_fecha
WHERE id = v_intento.id;

IF v_deadline IS NOT NULL
AND v_deadline > v_fecha
THEN
v_nuevo_estado := 'pending';
ELSE
v_nuevo_estado := 'failed';
END IF;

UPDATE public.booking_payments
SET
status = v_nuevo_estado,
failed_at = v_fecha,
failure_reason = trim(p_failure_reason),
processing_started_at = NULL,
payment_provider = NULL,
provider_payment_id = NULL
WHERE id = v_pago.id;

RETURN v_nuevo_estado;
END;
$balance$;
REVOKE ALL ON FUNCTION public.registrar_saldo_fallido_mimur(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_saldo_fallido_mimur(uuid,uuid,text,text) TO service_role;
