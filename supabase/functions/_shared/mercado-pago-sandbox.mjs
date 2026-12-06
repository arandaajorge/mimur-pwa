const preferencesEndpoint = 'https://api.mercadopago.com/checkout/preferences';
const sandboxHosts = new Set(['sandbox.mercadopago.com', 'sandbox.mercadopago.com.mx']);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// The caller supplies an authorized booking and a stored payment attempt.
// Keep the token on the server and use the application's test credentials.
export async function createSandboxPreference(payment, { accessToken, request, now = Date.now() }) {
  if (typeof accessToken !== 'string' || !accessToken.trim() || typeof request !== 'function') {
    throw new Error('El ambiente de pruebas no está configurado.');
  }
  if (!uuid.test(payment.attemptId) || !Number.isSafeInteger(payment.amountMxn) || payment.amountMxn <= 0) {
    throw new Error('El intento de pago no tiene referencia o monto válido.');
  }

  const deadline = Date.parse(payment.deadline);
  if (!Number.isFinite(deadline) || deadline <= now) {
    throw new Error('El plazo de pago venció o no está disponible.');
  }

  const response = await request(preferencesEndpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      external_reference: payment.attemptId,
      expires: true,
      expiration_date_from: new Date(now).toISOString(),
      expiration_date_to: new Date(deadline).toISOString(),
      items: [{
        title: payment.urgent ? 'Pago único de reserva MiMuR' : 'Anticipo de reserva MiMuR',
        quantity: 1,
        currency_id: 'MXN',
        unit_price: payment.amountMxn
      }]
    })
  });

  if (!response.ok) throw new Error('Mercado Pago rechazó la preferencia de prueba.');

  const result = await response.json();
  if (typeof result?.id !== 'string' || !result.id.trim() || typeof result.sandbox_init_point !== 'string') {
    throw new Error('Mercado Pago no devolvió un checkout de prueba.');
  }

  const url = URL.parse(result.sandbox_init_point);
  if (!url || !sandboxHosts.has(url.hostname) || url.protocol !== 'https:' || url.port || url.username || url.password) {
    throw new Error('La URL de checkout de prueba no es válida.');
  }

  return { preferenceId: result.id, checkoutUrl: url.href };
}

function providerId(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  const id = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

// Read the provider's payment record before deciding whether a reservation can be confirmed.
// The expected amount, deadline and attempt ID come from the stored reservation.
export async function verifySandboxPayment(paymentId, expected, { accessToken, collectorId, request }) {
  const id = providerId(paymentId);
  const merchant = providerId(collectorId);
  if (typeof accessToken !== 'string' || !accessToken.trim() || !merchant || typeof request !== 'function') {
    throw new Error('La verificación de pruebas no está configurada.');
  }

  const deadline = Date.parse(expected.deadline);
  if (!id || !uuid.test(expected.attemptId) || !Number.isSafeInteger(expected.amountMxn) ||
      expected.amountMxn <= 0 || !Number.isFinite(deadline)) {
    throw new Error('Los datos del intento de pago no son válidos.');
  }

  const response = await request('https://api.mercadopago.com/v1/payments/' + id, {
    method: 'GET',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error('No se pudo consultar el pago de prueba en Mercado Pago.');

  const payment = await response.json();
  if (payment?.live_mode !== false || providerId(payment.id) !== id ||
      providerId(payment.collector_id) !== merchant || payment.external_reference !== expected.attemptId ||
      payment.currency_id !== 'MXN' || payment.transaction_amount !== expected.amountMxn) {
    throw new Error('El pago de prueba no coincide con el intento registrado.');
  }

  if (payment.status !== 'approved') return { paymentId: id, eligible: false, reason: 'not_approved' };

  const approvedAt = Date.parse(payment.date_approved);
  if (!Number.isFinite(approvedAt)) return { paymentId: id, eligible: false, reason: 'missing_approval_date' };
  if (approvedAt >= deadline) return { paymentId: id, eligible: false, reason: 'late_approval' };
  return { paymentId: id, eligible: true, approvedAt: new Date(approvedAt).toISOString() };
}

// Use only the signed query parameter as the payment identifier.
// The notification body is not part of Mercado Pago's signed manifest.
export async function authenticatePaymentWebhook(request, secret) {
  if (request.method !== 'POST' || typeof secret !== 'string' || !secret.trim()) return null;

  const ids = new URL(request.url).searchParams.getAll('data.id');
  const id = ids.length === 1 ? providerId(ids[0]) : null;
  const requestId = request.headers.get('x-request-id');
  const signature = request.headers.get('x-signature');
  if (!id || !requestId || !/^[A-Za-z0-9._-]{1,128}$/.test(requestId) || !signature) return null;

  const fields = new Map();
  for (const part of signature.split(',')) {
    const match = /^(ts|v1)=([^=\s]+)$/.exec(part.trim());
    if (!match || fields.has(match[1])) return null;
    fields.set(match[1], match[2]);
  }
  const timestamp = fields.get('ts') || '';
  const digest = fields.get('v1') || '';
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(digest)) return null;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
  );
  const manifest = encoder.encode(`id:${id};request-id:${requestId};ts:${timestamp};`);
  const bytes = Uint8Array.from(digest.match(/../g), pair => Number.parseInt(pair, 16));
  return await crypto.subtle.verify('HMAC', key, bytes, manifest) ? id : null;
}
