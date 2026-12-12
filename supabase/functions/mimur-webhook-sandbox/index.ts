import { handleSandboxPaymentWebhook } from '../_shared/mercado-pago-sandbox.mjs';

const provider = 'mercadopago_sandbox';
const productionRef = 'ozsqcrwjcwkuukbbnpur';
const projectRef = Deno.env.get('MIMUR_SANDBOX_PROJECT_REF') ?? '';
const databaseOrigin = URL.parse(Deno.env.get('SUPABASE_URL') ?? '')?.origin;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const accessToken = Deno.env.get('MIMUR_MP_TEST_ACCESS_TOKEN');
const collectorId = Deno.env.get('MIMUR_MP_TEST_COLLECTOR_ID');
const secret = Deno.env.get('MIMUR_MP_TEST_WEBHOOK_SECRET');

interface StoredAttempt {
  id: string;
  amount_mxn: number;
  booking_payments: {
    booking_id: string;
    payment_type: 'deposit' | 'balance';
    bookings: { payment_deadline_at: string; event_requests: { event_date: string } };
  };
}

async function database(path: string, method = 'GET', body?: object) {
  const response = await fetch(databaseOrigin + '/rest/v1/' + path, {
    method,
    redirect: 'error',
    headers: {
      apikey: serviceKey!,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new Error('Supabase rechazó la operación.');
  return response;
}

async function findAttempt(id: string) {
  const params = new URLSearchParams({
    select: 'id,amount_mxn,booking_payments!inner(booking_id,payment_type,bookings!inner(payment_deadline_at,event_requests!inner(event_date)))',
    id: 'eq.' + id,
    payment_provider: 'eq.' + provider,
    'booking_payments.payment_type': 'in.(deposit,balance)',
    limit: '1'
  });
  const response = await database('booking_payment_attempts?' + params);
  const [row]: StoredAttempt[] = await response.json();
  if (!row) return null;
  const payment = row.booking_payments;
  const isBalance = payment.payment_type === 'balance';
  const balanceDeadline = Date.parse(payment.bookings.event_requests.event_date) - 72 * 3600000;
  return {
    isBalance,
    attemptId: row.id,
    bookingId: row.booking_payments.booking_id,
    amountMxn: row.amount_mxn,
    deadline: isBalance && Number.isFinite(balanceDeadline) ? new Date(balanceDeadline).toISOString() : (isBalance ? '' : payment.bookings.payment_deadline_at)
  };
}

async function confirmPayment(attempt: NonNullable<Awaited<ReturnType<typeof findAttempt>>>, paymentId: string) {
  await database('rpc/' + (attempt.isBalance ? 'confirmar_saldo_mimur' : 'confirmar_anticipo_mimur'), 'POST', {
    p_booking_id: attempt.bookingId,
    p_attempt_id: attempt.attemptId,
    p_provider: provider,
    p_provider_payment_id: paymentId,
    p_amount_mxn: attempt.amountMxn
  });
}

Deno.serve(request => {
  if (!/^[a-z0-9]{20}$/.test(projectRef) || projectRef === productionRef ||
      databaseOrigin !== 'https://' + projectRef + '.supabase.co' ||
      !serviceKey || !accessToken || !collectorId || !secret) {
    return new Response(null, { status: 503 });
  }

  return handleSandboxPaymentWebhook(request, {
    accessToken, collectorId, secret, request: fetch, findAttempt, confirmPayment,
    onAuthenticationRejection: (reason: string) => console.warn("Mercado Pago sandbox webhook authentication rejected:", reason)
  });
});
