import * as pricing from './decision-calculations.mjs';
import { calculatorValue } from './calculator-input.mjs';

const money = cents => (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const form = document.getElementById('commissionForm');
const output = document.getElementById('commissionOutput');
const error = document.getElementById('commissionError');
const quotes = ['A', 'B'].map(id => {
  const field = part => document.getElementById(`commission${part}${id}`);
  const basis = field('Basis');
  const rate = field('Rate');
  const fixed = field('Fixed');
  // Preserve percentage comparisons when the browser has an earlier page or module.
  const supportsFixed = basis && fixed && typeof pricing.fixedCommissionEstimate === 'function';
  if (supportsFixed) {
    // A cached percentage-only script must ignore the unused text box.
    fixed.dataset.sgdMin = '0';
    field('Choice').hidden = false;
  }
  function sync() {
    if (!supportsFixed) return;
    const flat = basis.value === 'fixed';
    field('RateBox').hidden = rate.disabled = flat;
    field('FixedBox').hidden = fixed.disabled = !flat;
  }
  return { field, rate, fixed, sync };
});
const price = document.getElementById('commissionPrice');
function syncQuotes() {
  for (const quote of quotes) quote.sync();
  const priceBox = document.getElementById('commissionPriceBox');
  if (!priceBox) return;
  const bothFixed = quotes.every(quote => quote.rate.disabled);
  price.disabled = priceBox.hidden = bothFixed;
  document.getElementById('commissionEdit').href = bothFixed ? '#commissionBasisA' : '#commissionPrice';
}
syncQuotes();
// Extra text fields (including a previously cached honeypot) are not amounts.
const fields = [...form.querySelectorAll('input[type="number"], input[data-sgd-min]')];
const controls = [...fields, ...form.querySelectorAll('select')];
const differenceLabel = document.getElementById('commissionDifference');
let comparedValues;

function clearResult() {
  comparedValues = null;
  output.hidden = true;
  error.textContent = '';
  for (const field of fields) {
    if (!field.hasAttribute('aria-invalid')) continue;
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-errormessage');
  }
}
form.addEventListener('input', clearResult);
// Browsers can restore the fee type after setup without a change event.
// Keep an existing comparison or error only if the same inputs still apply.
window.addEventListener('pageshow', () => {
  syncQuotes();
  if (comparedValues && controls.some((field, i) => field.value !== comparedValues[i])) clearResult();
});
// Focusing the answer after Enter can fire a late change on a text input.
form.addEventListener('change', event => {
  if (event.target.tagName === 'SELECT') {
    clearResult();
    syncQuotes();
  }
});
form.addEventListener('submit', event => {
  event.preventDefault();
  clearResult();
  syncQuotes();
  comparedValues = controls.map(field => field.value);
  const invalid = fields.find(field => !field.disabled &&
    (!field.validity.valid || field.value.trim() === '' || !Number.isFinite(calculatorValue(field))));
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
  const salePrice = price.disabled ? null : calculatorValue(price);
  const results = quotes.map(({ field, rate, fixed }) => {
    const costs = {
      gstTreatment: field('Gst').value,
      extras: calculatorValue(field('Extras')),
    };
    const result = rate.disabled
      ? pricing.fixedCommissionEstimate({ ...costs, fee: calculatorValue(fixed) })
      : pricing.commissionEstimate({ ...costs, salePrice, ratePercent: rate.valueAsNumber });
    const type = field('Type');
    if (type) type.textContent = rate.disabled ? 'Fixed fee' : rate.valueAsNumber + '%';
    for (const [part, key] of [['Fee', 'feeCents'], ['Tax', 'gstCents'], ['ExtrasTotal', 'extrasCents'], ['Total', 'totalCents']]) {
      field(part).textContent = money(result[key]);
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
