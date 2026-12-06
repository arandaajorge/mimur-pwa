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
