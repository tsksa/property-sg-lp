import { commissionEstimate } from './decision-calculations.mjs';

const money = cents => (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const form = document.getElementById('commissionForm');
const output = document.getElementById('commissionOutput');
const error = document.getElementById('commissionError');
// Extra text fields (including a previously cached honeypot) are not amounts.
const fields = [...form.querySelectorAll('input[type="number"]')];
const differenceLabel = document.getElementById('commissionDifference');

function clearResult() {
  output.hidden = true;
  error.textContent = '';
  for (const field of fields) {
    if (!field.hasAttribute('aria-invalid')) continue;
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-errormessage');
  }
}
form.addEventListener('input', clearResult);
form.addEventListener('change', clearResult);
form.addEventListener('submit', event => {
  event.preventDefault();
  clearResult();
  const invalid = fields.find(field => !field.validity.valid || field.value.trim() === '' || !Number.isFinite(field.valueAsNumber));
  if (invalid) {
    const label = invalid.labels[0].textContent;
    const maximum = Number(invalid.max).toLocaleString('en-SG');
    invalid.after(error);
    invalid.setAttribute('aria-invalid', 'true');
    invalid.setAttribute('aria-errormessage', error.id);
    error.textContent = `${label} must be between 0 and ${maximum} with up to two decimal places.`;
    invalid.focus({ preventScroll: true });
    invalid.scrollIntoView({ block: 'center' });
    return;
  }
  const salePrice = document.getElementById('commissionPrice').valueAsNumber;
  const results = ['A', 'B'].map(quote => {
    const result = commissionEstimate({
      salePrice,
      ratePercent: document.getElementById(`commissionRate${quote}`).valueAsNumber,
      gstTreatment: document.getElementById(`commissionGst${quote}`).value,
      extras: document.getElementById(`commissionExtras${quote}`).valueAsNumber,
    });
    for (const [field, key] of [['Fee', 'feeCents'], ['Tax', 'gstCents'], ['ExtrasTotal', 'extrasCents'], ['Total', 'totalCents']]) {
      document.getElementById(`commission${field}${quote}`).textContent = money(result[key]);
    }
    return result;
  });
  const difference = results[0].totalCents - results[1].totalCents;
  differenceLabel.textContent = difference === 0
    ? `Both quotes cost S$${money(results[0].totalCents)} each.`
    : `Quote ${difference < 0 ? 'A' : 'B'} costs S$${money(Math.abs(difference))} less.`;
  output.hidden = false;
  differenceLabel.focus({ preventScroll: true });
  output.scrollIntoView({ block: 'start' });
});

form.hidden = false;
const fallback = document.getElementById('commissionFallback');
if (fallback) fallback.hidden = true;
