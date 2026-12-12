const preferencesEndpoint = 'https://api.mercadopago.com/checkout/preferences';
const sandboxHosts = new Set(['sandbox.mercadopago.com', 'sandbox.mercadopago.com.mx']);
const preferenceRejectionStatuses = new Set([400, 401, 403, 422]);

export class SandboxPreferenceRejected extends Error {
  constructor(status, code) {
    super('Mercado Pago rechazó la preferencia de prueba.');
    this.status = status;
    this.code = code;
  }
}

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
        title: payment.balance ? 'Saldo de reserva MiMuR' : payment.urgent ? 'Pago único de reserva MiMuR' : 'Anticipo de reserva MiMuR',
        quantity: 1,
        currency_id: 'MXN',
        unit_price: payment.amountMxn
      }]
    })
  });

  if (preferenceRejectionStatuses.has(response.status)) {
    const details = await response.json().catch(() => null);
    const code = [details?.error, details?.code, details?.cause?.[0]?.code]
      .find(value => typeof value === 'string' && /^[a-z][a-z0-9_]{1,63}$/.test(value));
    throw new SandboxPreferenceRejected(response.status, code);
  }
  if (!response.ok) throw new Error('No se pudo verificar la creación de la preferencia de prueba.');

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

async function readSandboxPayment(paymentId, { accessToken, collectorId, request }, merchantOrder = null) {
  const id = providerId(paymentId);
  const merchant = providerId(collectorId);
  if (typeof accessToken !== 'string' || !accessToken.trim() || !merchant || typeof request !== 'function') {
    throw new Error('La verificación de pruebas no está configurada.');
  }
  if (!id) throw new Error('Los datos del intento de pago no son válidos.');

  const response = await request('https://api.mercadopago.com/v1/payments/' + id, {
    method: 'GET',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error('No se pudo consultar el pago de prueba en Mercado Pago.');

  const payment = await response.json();
  if (!payment || providerId(payment.id) !== id ||
      providerId(payment.collector_id) !== merchant || typeof payment.external_reference !== 'string' ||
      !uuid.test(payment.external_reference) || payment.currency_id !== 'MXN') {
    throw new Error('El pago de prueba no coincide con el intento registrado.');
  }
  if (payment.live_mode !== false) {
    if (!merchantOrder || payment.external_reference !== merchantOrder.external_reference ||
        providerId(payment.order?.id) !== providerId(merchantOrder.id)) {
      throw new Error('El pago no tiene una orden comercial de prueba vinculada.');
    }
    await verifySandboxMerchantPreference(merchantOrder, payment, { accessToken, collectorId, request });
  }
  return payment;
}

async function verifySandboxMerchantPreference(order, payment, { accessToken, collectorId, request }) {
  const id = order.preference_id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(id)) {
    throw new Error('La orden comercial no tiene una preferencia válida.');
  }
  const response = await request('https://api.mercadopago.com/checkout/preferences/' + id, {
    method: 'GET',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error('No se pudo consultar la preferencia de prueba.');

  const preference = await response.json();
  const sandboxUrl = URL.parse(preference?.sandbox_init_point ?? '');
  const [item] = Array.isArray(preference?.items) ? preference.items : [];
  if (preference?.id !== id || providerId(preference.collector_id) !== providerId(collectorId) ||
      preference.external_reference !== order.external_reference || preference.items?.length !== 1 ||
      item?.currency_id !== 'MXN' || item.quantity !== 1 || item.unit_price !== payment.transaction_amount ||
      !sandboxUrl || !sandboxHosts.has(sandboxUrl.hostname) || sandboxUrl.protocol !== 'https:' ||
      sandboxUrl.port || sandboxUrl.username || sandboxUrl.password) {
    throw new Error('La preferencia de prueba no coincide con el pago.');
  }
}

async function readSandboxMerchantOrderPayments(orderId, options) {
  const id = providerId(orderId);
  const collector = providerId(options.collectorId);
  if (!id || !collector) throw new Error('Orden comercial inválida.');

  const response = await options.request('https://api.mercadopago.com/merchant_orders/' + id, {
    method: 'GET',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + options.accessToken }
  });
  if (!response.ok) throw new Error('No se pudo consultar la orden comercial.');

  const order = await response.json();
  if (providerId(order?.id) !== id || providerId(order?.collector?.id) !== collector ||
      !uuid.test(order?.external_reference ?? '') || !Array.isArray(order.payments)) {
    throw new Error('La orden comercial no coincide con la integración de prueba.');
  }

  const payments = [];
  for (const entry of order.payments) {
    if (entry.status !== 'approved') continue;
    const payment = await readSandboxPayment(entry.id, options, order);
    if (payment.external_reference !== order.external_reference || providerId(payment.order?.id) !== id) {
      throw new Error('El pago no pertenece a la orden comercial.');
    }
    payments.push(payment);
  }
  return payments;
}

function assessSandboxPayment(payment, expected) {
  const deadline = Date.parse(expected.deadline);
  if (!Number.isSafeInteger(expected.amountMxn) || expected.amountMxn <= 0 || !Number.isFinite(deadline) ||
      payment.external_reference !== expected.attemptId || payment.transaction_amount !== expected.amountMxn) {
    throw new Error('El pago de prueba no coincide con el intento registrado.');
  }

  const paymentId = String(payment.id);
  if (payment.status !== 'approved') return { paymentId, eligible: false, reason: 'not_approved' };

  const approvedAt = Date.parse(payment.date_approved);
  if (!Number.isFinite(approvedAt)) return { paymentId, eligible: false, reason: 'missing_approval_date' };
  if (approvedAt >= deadline) return { paymentId, eligible: false, reason: 'late_approval' };
  return { paymentId, eligible: true, approvedAt: new Date(approvedAt).toISOString() };
}

// The expected amount, deadline and attempt ID come from the stored reservation.
export async function verifySandboxPayment(paymentId, expected, options) {
  return assessSandboxPayment(await readSandboxPayment(paymentId, options), expected);
}

const sandboxOrderId = /^ORDTST[A-Z0-9]{16,40}$/;
const orderPaymentId = /^PAY[A-Z0-9]{16,40}$/;

async function readSandboxOrder(id, { accessToken, collectorId, request }) {
  const merchant = providerId(collectorId?.trim?.() ?? collectorId);
  if (!accessToken?.trim() || !merchant || !sandboxOrderId.test(id)) {
    throw new Error('La consulta de órdenes de prueba no está configurada.');
  }

  const response = await request('https://api.mercadopago.com/v1/orders/' + id, {
    method: 'GET',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error('No se pudo consultar la orden de prueba.');

  const order = await response.json();
  if (order?.id !== id || providerId(order.user_id) !== merchant ||
      order.currency !== 'MXN' || typeof order.external_reference !== 'string' ||
      !uuid.test(order.external_reference)) {
    throw new Error('La orden de prueba no coincide con el vendedor o el intento.');
  }
  return order;
}

function assessSandboxOrder(order, expected) {
  const deadline = Date.parse(expected.deadline);
  const amount = expected.amountMxn;
  if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isFinite(deadline) ||
      order.external_reference !== expected.attemptId) {
    throw new Error('Los datos del intento de pago no son válidos.');
  }

  const amountMatches = value => [String(amount), amount + '.0', amount + '.00'].includes(String(value));
  const payments = order.transactions?.payments;
  if (order.status !== 'processed' || order.status_detail !== 'accredited' ||
      !amountMatches(order.total_amount) || !amountMatches(order.total_paid_amount) ||
      order.transactions?.refunds?.length || order.transactions?.chargebacks?.length ||
      !Array.isArray(payments) || payments.length !== 1) return { eligible: false };

  const [transaction] = payments;
  // An update after the deadline may be unrelated to approval. Leave it for review.
  const updatedAt = Date.parse(order.last_updated_date);
  if (!transaction || typeof transaction.id !== 'string' || !orderPaymentId.test(transaction.id) ||
      transaction.status !== 'processed' || transaction.status_detail !== 'accredited' ||
      !amountMatches(transaction.paid_amount) || !Number.isFinite(updatedAt) || updatedAt >= deadline) {
    return { eligible: false };
  }

  return { eligible: true, paymentId: transaction.id };
}

// Use only the signed query parameter as the resource identifier.
// The notification body is not part of Mercado Pago's signed manifest.
export async function authenticatePaymentWebhook(request, secret, onRejection = () => {}) {
  const reject = reason => {
    onRejection(reason);
    return null;
  };
  if (request.method !== 'POST' || typeof secret !== 'string' || !secret.trim()) return null;

  const ids = new URL(request.url).searchParams.getAll('data.id');
  const id = ids.length === 1 ? providerId(ids[0]) || (sandboxOrderId.test(ids[0]) ? ids[0] : null) : null;
  const requestId = request.headers.get('x-request-id');
  const signature = request.headers.get('x-signature');
  if (!id) return reject('invalid_resource_id');
  if (!signature) return reject('missing_signature');
  if (!requestId) return reject('missing_request_id');
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(requestId)) return reject('invalid_request_id');

  const fields = new Map();
  for (const part of signature.split(',')) {
    const match = /^(ts|v1)=([^=\s]+)$/.exec(part.trim());
    if (!match || fields.has(match[1])) return reject('invalid_signature_format');
    fields.set(match[1], match[2]);
  }
  const timestamp = fields.get('ts') || '';
  const digest = fields.get('v1') || '';
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(digest)) return reject('invalid_signature_format');

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
  );
  const manifest = encoder.encode(`id:${id.toLowerCase()};request-id:${requestId};ts:${timestamp};`);
  const bytes = Uint8Array.from(digest.match(/../g), pair => Number.parseInt(pair, 16));
  return await crypto.subtle.verify('HMAC', key, bytes, manifest) ? id : reject('signature_mismatch');
}

// The confirmation callback must use the atomic, idempotent reservation RPC.
export async function handleSandboxPaymentWebhook(request, options) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (!options.secret) return new Response(null, { status: 503 });

  try {
    const resourceId = await authenticatePaymentWebhook(request, options.secret, options.onAuthenticationRejection);
    if (!resourceId) return new Response(null, { status: 401 });

    const topic = new URL(request.url).searchParams.get('type');
    if (topic === 'topic_merchant_order_wh' || topic === 'merchant_order') {
      const payments = await readSandboxMerchantOrderPayments(resourceId, options);
      for (const payment of payments) {
        const attempt = await options.findAttempt(payment.external_reference);
        if (!attempt) continue;
        const result = assessSandboxPayment(payment, attempt);
        if (result.eligible) await options.confirmPayment(attempt, result.paymentId);
      }
      return new Response(null, { status: 200 });
    }

    const isOrder = sandboxOrderId.test(resourceId);
    const resource = isOrder
      ? await readSandboxOrder(resourceId, options)
      : await readSandboxPayment(resourceId, options);
    const attempt = await options.findAttempt(resource.external_reference);
    if (!attempt) return new Response(null, { status: 200 });

    const result = isOrder ? assessSandboxOrder(resource, attempt) : assessSandboxPayment(resource, attempt);
    if (result.eligible) await options.confirmPayment(attempt, result.paymentId);
    return new Response(null, { status: 200 });
  } catch {
    // Return a retryable status. Never send provider payloads or secrets to the caller.
    return new Response(null, { status: 503 });
  }
}
