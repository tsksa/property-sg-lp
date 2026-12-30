import { resaleCashReadiness } from './resale-cash-readiness.mjs';
import { dollarCents } from './property-amount.mjs';

const form = document.getElementById('resaleCashForm');
const output = document.getElementById('resaleCashOutput');
const error = document.getElementById('resaleCashError');
const fields = [...form.querySelectorAll('input')];
const bankMinimum = document.getElementById('resaleBankMinimum');
const bankNote = document.getElementById('resaleBankNote');
const money = cents => 'S$' + (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const copyButton = document.getElementById('copyResaleCashSummary');
const copyStatus = document.getElementById('resaleCashCopyStatus');
const booking = document.getElementById('resaleCashBooking');
let lastSummaryText = '';
let resultRevision = 0;

function resetResultActions() {
  resultRevision += 1;
  lastSummaryText = '';
  if (copyStatus) {
    copyStatus.hidden = true;
    copyStatus.textContent = '';
  }
}

// Fail closed if the calculation module cannot load: never submit these amounts.
form.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
    event.preventDefault();
    form.requestSubmit();
  }
});

form.addEventListener('input', () => {
  window.jtTrackCalculator?.('resale_cash_readiness', 'start');
  output.hidden = true;
  error.textContent = 'Inputs changed. Calculate again to update the breakdown.';
  fields.forEach(field => field.removeAttribute('aria-invalid'));
  resetResultActions();
});

form.addEventListener('submit', event => {
  event.preventDefault();
  output.hidden = true;
  resetResultActions();
  fields.forEach(field => field.removeAttribute('aria-invalid'));
  const values = {};
  const invalid = fields.find(field => {
    const cents = dollarCents(field.value);
    if (cents === null || !field.validity.valid) return true;
    const dollars = cents / 100;
    if (dollars < Number(field.dataset.min) || dollars > Number(field.dataset.max)) return true;
    values[field.name] = dollars;
    return false;
  });
  if (invalid) {
    error.textContent = invalid.name === 'deposit'
      ? 'Enter the deposit already paid, from S$0 to S$5,000.'
      : `Enter ${money(Number(invalid.dataset.min) * 100)} to S$100,000,000. For example, enter S$280,000 or 280k.`;
    invalid.setAttribute('aria-invalid', 'true');
    invalid.focus();
    return;
  }
  try {
    values.bankCashPercent = bankMinimum.value === '' ? NaN : Number(bankMinimum.value);
    const result = resaleCashReadiness(values);
    for (const [key, value] of Object.entries(result)) {
      const target = document.getElementById('resale-' + key);
      if (target) target.textContent = money(value);
    }
    let minimumNote = 'No bank minimum applied. For a bank loan, select the cash percentage your bank confirmed.';
    if (values.bankCashPercent) {
      minimumNote = `The breakdown includes the ${values.bankCashPercent}% bank minimum of ${money(result.bankMinimum)}.`;
      if (result.cov) {
        minimumNote += ` With ${money(result.cov)} above valuation, that’s ${money(result.bankMinimum + result.cov)} in cash before deducting your deposit.`;
      }
    }
    bankNote.textContent = minimumNote;
    const status = document.getElementById('resaleCashStatus');
    status.textContent = result.shortfall > 0
      ? `Additional cash needed: ${money(result.shortfall)}`
      : 'No cash shortfall for the amounts entered — not a loan or purchase approval.';
    lastSummaryText = [
      'Joe Tay resale cash-readiness estimate',
      `Purchase price: ${money(result.price)}`,
      `Confirmed loan: ${money(result.loan)}`,
      minimumNote,
      `Deposit already paid: ${money(result.deposit)}`,
      `CPF applied: ${money(result.cpfApplied)}`,
      `Cash needed from now: ${money(result.cashRequired)}`,
      `Additional cash shortfall: ${money(result.shortfall)}`,
      'Planning estimate only. Confirm the financing, CPF allocation, grants, costs and payment dates with HDB, your lender or solicitor.'
    ].join('\n');
    error.textContent = '';
    output.hidden = false;
    // Let the browser finish scrolling to the last edited field on Enter.
    status.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (document.activeElement === status && !output.hidden) {
        output.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
    if (typeof window.jtTrackCalculator === 'function') {
      window.jtTrackCalculator('resale_cash_readiness', 'result');
    }
  } catch (cause) {
    error.textContent = cause.message;
    error.focus();
  }
});

copyButton?.addEventListener('click', async () => {
  if (!lastSummaryText) return;
  const copiedRevision = resultRevision;
  const summary = lastSummaryText;
  copyButton.disabled = true;
  try {
    await navigator.clipboard.writeText(summary);
  } catch {
    if (resultRevision === copiedRevision) {
      copyStatus.textContent = 'Could not copy automatically. Please try again.';
      copyStatus.hidden = false;
    }
    return;
  } finally {
    copyButton.disabled = false;
  }
  if (resultRevision !== copiedRevision) return;
  copyStatus.textContent = 'Private result copied. You decide where to paste it.';
  copyStatus.hidden = false;
  try {
    window.jtTrackConversion?.('calculator_result_copied', { calculator: 'resale_cash_readiness' });
  } catch {
    // Analytics must not change the copy result.
  }
});

booking?.addEventListener('click', () => {
  if (typeof window.jtTrackConversion === 'function') {
    window.jtTrackConversion('calculator_result_action', { calculator: 'resale_cash_readiness', action: 'book_call' });
  }
});

document.getElementById('resaleCashSubmit').disabled = false;
