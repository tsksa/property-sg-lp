import { commissionEstimate } from './decision-calculations.mjs';
import { calculatorValue } from './calculator-input.mjs';

const money = cents => (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const form = document.getElementById('commissionForm');
const output = document.getElementById('commissionOutput');
const error = document.getElementById('commissionError');
// Extra text fields (including a previously cached honeypot) are not amounts.
const fields = [...form.querySelectorAll('input[type="number"], input[data-sgd-min]')];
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
// Focusing the answer after Enter can fire a late change on a text input.
form.addEventListener('change', event => {
  if (event.target.tagName === 'SELECT') clearResult();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  clearResult();
  const invalid = fields.find(field => !field.validity.valid || field.value.trim() === '' || !Number.isFinite(calculatorValue(field)));
  if (invalid) {
    const label = invalid.labels[0].textContent;
    const maximum = Number(invalid.dataset.sgdMax ?? invalid.max).toLocaleString('en-SG');
    invalid.after(error);
    invalid.setAttribute('aria-invalid', 'true');
    invalid.setAttribute('aria-errormessage', error.id);
    error.textContent = `${label} must be between 0 and ${maximum} with up to two decimal places.`;
    invalid.focus({ preventScroll: true });
    invalid.scrollIntoView({ block: 'center' });
    return;
  }
  const salePrice = calculatorValue(document.getElementById('commissionPrice'));
  const results = ['A', 'B'].map(quote => {
    const result = commissionEstimate({
      salePrice,
      ratePercent: document.getElementById(`commissionRate${quote}`).valueAsNumber,
      gstTreatment: document.getElementById(`commissionGst${quote}`).value,
      extras: calculatorValue(document.getElementById(`commissionExtras${quote}`)),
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
  requestAnimationFrame(() => {
    if (document.activeElement === differenceLabel && !output.hidden) {
      output.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  });
});

form.hidden = false;
const fallback = document.getElementById('commissionFallback');
if (fallback) fallback.hidden = true;
