const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Values come from the stored attempt, authenticated customer, and server configuration.
// Each retry must reuse the same attempt ID and the same payload.
export function buildSandboxCheckoutOrder({ attemptId, amountMxn, urgent, buyerEmail, returnPage }) {
  if (!uuid.test(attemptId) || !Number.isSafeInteger(amountMxn) || amountMxn <= 0) {
    throw new Error('El intento de pago no tiene referencia o monto válido.');
  }

  if (typeof buyerEmail !== 'string' || buyerEmail.length > 254 || !email.test(buyerEmail)) {
    throw new Error('La cuenta de prueba del comprador debe tener un correo válido.');
  }

  const destination = URL.parse(returnPage);
  if (!destination || destination.protocol !== 'https:' || destination.username ||
      destination.password || destination.hash || destination.search) {
    throw new Error('La página de retorno de pruebas debe ser una URL HTTPS sin parámetros.');
  }

  const returnUrl = result => {
    const url = new URL(destination);
    url.searchParams.set('checkout', result);
    return url.href;
  };
  const amount = String(amountMxn) + '.00';
  const title = urgent ? 'Pago único de reserva MiMuR' : 'Anticipo de reserva MiMuR';

  return {
    idempotencyKey: attemptId,
    payload: {
      type: 'online',
      processing_mode: 'manual',
      total_amount: amount,
      external_reference: attemptId,
      payer: { email: buyerEmail },
      items: [{ title, quantity: 1, unit_price: amount }],
      config: {
        statement_descriptor: 'MIMUR',
        online: {
          success_url: returnUrl('success'),
          failure_url: returnUrl('failure'),
          pending_url: returnUrl('pending')
        }
      }
    }
  };
}
