/**
 * Send the browser to a payment page (JazzCash, Easypaisa) with the form the
 * server signed: { action, method, fields }. The gateway's page then takes
 * the payment and sends the browser back to IlmForge.
 */
const ALLOWED = [
  'https://sandbox.jazzcash.com.pk/',
  'https://payments.jazzcash.com.pk/',
  'https://easypaystg.easypaisa.com.pk/',
  'https://easypay.easypaisa.com.pk/',
];

export function goToGateway(form) {
  if (!form?.action || !ALLOWED.some((a) => String(form.action).startsWith(a))) {
    throw new Error('The payment page address is not a JazzCash or Easypaisa address.');
  }
  const f = document.createElement('form');
  f.method = form.method || 'POST';
  f.action = form.action;
  f.style.display = 'none';
  for (const [name, value] of Object.entries(form.fields || {})) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value == null ? '' : String(value);
    f.appendChild(input);
  }
  document.body.appendChild(f);
  f.submit();
}

/** "?pay=REF&result=paid" after coming back from a payment page. */
export function paymentReturn(search) {
  const q = new URLSearchParams(search);
  const ref = q.get('pay');
  if (!ref) return null;
  return { ref, result: q.get('result') || 'unknown' };
}

export const RESULT_TEXT = {
  paid: { tone: 'ok', text: 'Payment received. The fee is recorded and a receipt was made.' },
  waiting: { tone: 'wait', text: 'The payment is not confirmed yet (for example a voucher to pay at a shop). It is recorded by itself as soon as it is paid.' },
  failed: { tone: 'bad', text: 'The payment did not go through. No money was taken for the fee; you can try again.' },
  unknown: { tone: 'wait', text: 'The result of the payment is not known yet. Check again in a few minutes.' },
};
