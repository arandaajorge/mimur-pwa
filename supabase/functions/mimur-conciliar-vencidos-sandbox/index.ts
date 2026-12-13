const sandboxOrigin = 'https://hzkaiqurrzqngzanmppg.supabase.co';
const provider = 'mercadopago_sandbox';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sandboxCheckoutOrigins = new Set(['https://sandbox.mercadopago.com', 'https://sandbox.mercadopago.com.mx']);

async function getProviderJson(path: string, token: string) {
  const result = await fetch('https://api.mercadopago.com' + path, {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (!result.ok) throw new Error('Mercado Pago no pudo verificar el intento.');
  return result.json();
}

async function hasNoProviderActivity(ref: string, active: boolean, amount: number, deadline: number,
  token: string, collector: string) {
  const query = '?' + new URLSearchParams({ external_reference: ref });
  const [preferences, payments, orders] = await Promise.all([
    getProviderJson('/checkout/preferences/search' + query, token),
    getProviderJson('/v1/payments/search' + query, token),
    getProviderJson('/merchant_orders/search' + query, token)
  ]);
  if (payments.paging?.total !== 0 || orders.total !== 0 ||
      !Array.isArray(payments.results) || payments.results.length ||
      (orders.elements !== null && (!Array.isArray(orders.elements) || orders.elements.length)) ||
      !Array.isArray(preferences.elements)) {
    console.info('Sandbox expiry provider search retained', {paymentTotal: payments.paging?.total, orderTotal: orders.total, paymentRows: Array.isArray(payments.results) ? payments.results.length : null, orderRows: Array.isArray(orders.elements) ? orders.elements.length : null, orderElementsPresent: Object.hasOwn(orders,'elements'), preferenceRows: Array.isArray(preferences.elements) ? preferences.elements.length : null});
    return false;
  }

  const elements = preferences.elements;
  if (elements.length !== (active ? 1 : 0)) {
    console.info('Sandbox expiry preference count retained', {active, count:elements.length});
    return false;
  }
  if (!active) return true;
  const item = elements[0];
  if (item.external_reference !== ref || typeof item.id !== 'string' ||
      !/^[a-z0-9-]{1,100}$/i.test(item.id)) return false;

  const pref = await getProviderJson('/checkout/preferences/' + item.id, token);
  const end = Date.parse(pref.expiration_date_to);
  const url = URL.parse(pref.sandbox_init_point ?? '');
  const [line] = Array.isArray(pref.items) ? pref.items : [];
  const checks = {
    reference: pref.id === item.id && pref.external_reference === ref && String(pref.collector_id) === collector,
    expiration: pref.expires === true && end === deadline && end <= Date.now(),
    sandboxUrl: !!url && sandboxCheckoutOrigins.has(url.origin) && !url.username && !url.password,
    amount: pref.items?.length === 1 && line?.currency_id === 'MXN' && line.quantity === 1 && line.unit_price === amount
  };
  if (!Object.values(checks).every(Boolean)) {
    console.info('Sandbox expiry preference retained', {...checks, end, deadline});
    return false;
  }
  return true;
}

Deno.serve(async req => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const token = Deno.env.get('MIMUR_MP_TEST_ACCESS_TOKEN');
  const collector = Deno.env.get('MIMUR_MP_TEST_COLLECTOR_ID')?.trim();
  if (Deno.env.get('SUPABASE_URL') !== sandboxOrigin || !serviceKey || !token || !collector) {
    return new Response(null, { status: 503 });
  }
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const input = await req.text();
  let after: unknown;
  try { after = input ? JSON.parse(input)?.after : undefined; }
  catch { return new Response(null, { status: 400 }); }
  if (after !== undefined && (typeof after !== 'string' || !uuid.test(after))) return new Response(null, { status: 400 });

  const database = (path: string, body?: object) => fetch(sandboxOrigin + '/rest/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (req.headers.get('Authorization') !== 'Bearer ' + serviceKey) {
    const schedulerToken = req.headers.get('x-mimur-scheduler-token');
    if (!schedulerToken || !/^[a-f0-9]{64}$/.test(schedulerToken)) return new Response(null, { status: 403 });
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(schedulerToken)));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    const authorized = await database('rpc/autorizar_conciliacion_sandbox', { p_digest: hex }).catch(() => null);
    if (!authorized?.ok) return new Response(null, { status: 503 });
    if (await authorized.json() !== true) return new Response(null, { status: 403 });
  }

  const filters = new URLSearchParams({
    select: 'booking_id,amount_mxn,bookings!inner(status,payment_deadline_at),booking_payment_attempts(id,amount_mxn,status,payment_provider,provider_payment_id)',
    payment_type: 'eq.deposit',
    payment_provider: 'eq.' + provider,
    provider_payment_id: 'is.null',
    status: 'eq.processing',
    'bookings.status': 'eq.pending_confirmation',
    'bookings.payment_deadline_at': 'lte.' + new Date().toISOString(),
    order: 'booking_id.asc',
    limit: '10'
  });
  if (after) filters.set('booking_id', 'gt.' + after);
  const response = await database('booking_payments?' + filters).catch(() => null);
  if (!response?.ok) return new Response(null,{ status: 503 });

  const rows = await response.json();
  let closed = 0;
  let retained = 0;
  let errors = 0;
  for (const row of rows) {
    try {
      const attempts = row.booking_payment_attempts;
      const deadline = Date.parse(row.bookings.payment_deadline_at);
      if (!Array.isArray(attempts) || attempts.length > 10 ||
          attempts.filter(a => a.status === 'processing').length !== 1 ||
          !Number.isSafeInteger(row.amount_mxn) || row.amount_mxn <= 0 || !Number.isFinite(deadline) ||
          !attempts.every(a => uuid.test(a.id) && a.amount_mxn === row.amount_mxn &&
            a.payment_provider === provider && a.provider_payment_id === null &&
            ['processing', 'failed', 'cancelled'].includes(a.status))) {
        retained++;
        continue;
      }
      const checks = await Promise.all(attempts.map(a =>
        hasNoProviderActivity(a.id, a.status === 'processing', row.amount_mxn, deadline, token, collector)));
      if (!checks.every(Boolean)) {
        retained++;
        continue;
      }
      const finish = await database('rpc/cerrar_anticipo_sandbox_vencido', {
        p_booking_id: row.booking_id,
        p_attempt_ids: attempts.map(a => a.id)
      });
      if (!finish.ok) throw new Error('La reserva requiere conciliación.');
      if (await finish.json() === 1) closed++;
      else retained++;
    } catch {
      errors++;
    }
  }
  return Response.json({ checked: rows.length, closed, retained, errors, next_after: rows.length === 10 ? rows.at(-1).booking_id : null }, { status: errors ? 503 : 200 });
});
