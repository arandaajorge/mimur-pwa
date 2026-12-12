import { createSandboxPreference, SandboxPreferenceRejected } from '../_shared/mercado-pago-sandbox.mjs';

const provider = 'mercadopago_sandbox';
const productionRef = 'ozsqcrwjcwkuukbbnpur';
const projectRef = Deno.env.get('MIMUR_SANDBOX_PROJECT_REF') ?? '';
const databaseOrigin = URL.parse(Deno.env.get('SUPABASE_URL') ?? '')?.origin;
const allowedOrigin = URL.parse(Deno.env.get('MIMUR_SANDBOX_WEB_ORIGIN') ?? '')?.origin;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const accessToken = Deno.env.get('MIMUR_MP_TEST_ACCESS_TOKEN');
const collectorId = Deno.env.get('MIMUR_MP_TEST_COLLECTOR_ID')?.trim();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function database(path: string, bearer: string, body?: object) {
  return fetch(databaseOrigin + '/' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      apikey: serviceKey!,
      Authorization: 'Bearer ' + bearer,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
}

async function resumeCheckout(paymentId: string, amountMxn: number) {
  if (!collectorId) throw new Error('Comercio de prueba sin configurar.');
  const params = new URLSearchParams({
    select: 'id',
    booking_payment_id: 'eq.' + paymentId,
    payment_provider: 'eq.' + provider,
    status: 'eq.processing',
    limit: '2'
  });
  const attempts = await database('rest/v1/booking_payment_attempts?' + params, serviceKey!);
  if (!attempts.ok) throw new Error('No se pudo consultar el intento.');
  const rows = await attempts.json();
  if (rows.length !== 1 || !uuid.test(rows[0].id)) return null;
  const attemptId = rows[0].id;

  const providerGet = (path: string) => fetch('https://api.mercadopago.com/checkout/preferences/' + path, {
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  const search = await providerGet('search?' + new URLSearchParams({ external_reference: attemptId }));
  if (!search.ok) throw new Error('No se pudo buscar la preferencia de prueba.');
  const results = await search.json();
  const matches = (results.elements ?? []).filter((entry: { external_reference: string; id: string }) =>
    entry.external_reference === attemptId && /^[a-zA-Z0-9-]{1,100}$/.test(entry.id));
  if (matches.length !== 1) return null;

  const read = await providerGet(matches[0].id);
  if (!read.ok) throw new Error('No se pudo consultar la preferencia de prueba.');
  const preference = await read.json();
  const [item] = Array.isArray(preference.items) ? preference.items : [];
  const url = URL.parse(preference.sandbox_init_point ?? '');
  if (preference.id !== matches[0].id || preference.external_reference !== attemptId ||
      String(preference.collector_id) !== collectorId || preference.items?.length !== 1 ||
      item?.currency_id !== 'MXN' || item.quantity !== 1 || item.unit_price !== amountMxn ||
      !url || !['https://sandbox.mercadopago.com', 'https://sandbox.mercadopago.com.mx'].includes(url.origin) ||
      url.username || url.password) return null;
  return url.href;
}

Deno.serve(async request => {
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  const origin = request.headers.get('Origin');
  const trustedOrigin = origin === allowedOrigin || origin === 'https://mimur-pruebas-checkout.stonyheather129.chatgpt.site';
  if (origin && trustedOrigin) headers.set('Access-Control-Allow-Origin', origin);
  const json = (body: object, status: number) => Response.json(body, { status, headers });
  if (!/^[a-z0-9]{20}$/.test(projectRef) || projectRef === productionRef ||
      databaseOrigin !== 'https://' + projectRef + '.supabase.co' || !serviceKey || !accessToken?.trim()) {
    return json({ error: 'El ambiente de pruebas no está configurado.' }, 503);
  }
  if (origin && !trustedOrigin) return json({ error: 'Origen no autorizado.' }, 403);

  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  const token = /^Bearer (\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return json({ error: 'Inicia sesión para continuar.' }, 401);

  let bookingId: unknown;
  let paymentType: unknown;
  try {
    const body = await request.json();
    bookingId = body?.booking_id;
    paymentType = body?.payment_type ?? 'deposit';
  } catch {
    return json({ error: 'Solicitud inválida.' }, 400);
  }
  if (typeof bookingId !== 'string' || !uuid.test(bookingId)) return json({ error: 'Reserva inválida.' }, 400);

  if (paymentType !== 'deposit' && paymentType !== 'balance') return json({ error: 'Tipo de pago inválido.' }, 400);
  const isBalance = paymentType === 'balance';
  try {
    const auth = await database('auth/v1/user', token);
    if (auth.status === 401 || auth.status === 403) return json({ error: 'Sesión inválida.' }, 401);
    if (!auth.ok) throw new Error('No se pudo verificar la sesión.');
    const { id: customerId } = await auth.json();
    if (typeof customerId !== 'string' || !uuid.test(customerId)) return json({ error: 'Sesión inválida.' }, 401);

    const params = new URLSearchParams({
      select: 'id,amount_mxn,status,bookings!inner(payment_deadline_at,payment_mode,status,event_requests!inner(customer_id,event_date))',
      booking_id: 'eq.' + bookingId,
      payment_type: 'eq.' + paymentType,
      'bookings.event_requests.customer_id': 'eq.' + customerId,
      limit: '1'
    });
    const read = await database('rest/v1/booking_payments?' + params, serviceKey);
    if (!read.ok) throw new Error('No se pudo verificar el anticipo.');
    const [payment] = await read.json();
    if (!payment || payment.bookings?.event_requests?.customer_id !== customerId) return json({ error: 'Reserva no disponible.' }, 404);

    const booking = payment.bookings;
    const now = Date.now();
    const deadline = isBalance ? Date.parse(booking?.event_requests?.event_date) - 72 * 3600000 : Date.parse(booking?.payment_deadline_at);
    if (booking?.status !== (isBalance ? 'confirmed' : 'pending_confirmation') || (isBalance && booking.payment_mode !== 'normal') || !['pending', 'processing'].includes(payment.status) ||
        !Number.isFinite(deadline) || deadline <= now ||
        !Number.isSafeInteger(payment.amount_mxn) || payment.amount_mxn <= 0) {
      return json({ error: 'El pago no está disponible para iniciar.' }, 409);
    }

    if (payment.status === 'processing') {
      const checkoutUrl = await resumeCheckout(payment.id, payment.amount_mxn);
      if (!checkoutUrl) return json({ error: 'Todavía no se puede retomar el pago. Actualiza la reserva para revisar su estado.' }, 409);
      return json({ checkout_url: checkoutUrl, mode: 'sandbox' }, 200);
    }

    const args = { p_booking_id: bookingId, p_provider: provider };
    const begin = await database('rest/v1/rpc/' + (isBalance ? 'iniciar_saldo_mimur' : 'iniciar_anticipo_mimur'), serviceKey, args);
    if (!begin.ok) {
      if (begin.status === 400 || begin.status === 409) return json({ error: 'No se pudo iniciar el anticipo. Actualiza la reserva.' }, 409);
      throw new Error('No se pudo registrar el intento.');
    }
    const attemptId = await begin.json();
    if (typeof attemptId !== 'string' || !uuid.test(attemptId)) throw new Error('Identificador de intento inválido.');

    try {
      const preference = await createSandboxPreference({
        attemptId,
        amountMxn: payment.amount_mxn,
        deadline: new Date(deadline).toISOString(),
        balance: isBalance,
        urgent: booking.payment_mode === 'urgent'
      }, { accessToken, request: fetch, now });
      return json({ checkout_url: preference.checkoutUrl, mode: 'sandbox' }, 201);
    } catch (error) {
      if (!(error instanceof SandboxPreferenceRejected)) throw error;
      const failed = await database('rest/v1/rpc/' + (isBalance ? 'registrar_saldo_fallido_mimur' : 'registrar_anticipo_fallido_mimur'), serviceKey, {
        ...args,
        p_attempt_id: attemptId,
        p_failure_reason: 'Mercado Pago rechazó la preferencia de prueba.'
      });
      if (!failed.ok) throw new Error('No se pudo registrar el rechazo.');
      return json({
        error: 'Mercado Pago rechazó el checkout de prueba.',
        provider_status: error.status,
        provider_code: error.code
      }, 502);
    }
  } catch {
    return json({ error: 'No se pudo verificar el inicio del checkout. Actualiza el estado de la reserva.' }, 503);
  }
});
