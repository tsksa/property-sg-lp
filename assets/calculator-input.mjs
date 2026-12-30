import { dollarCents } from './property-amount.mjs';

// Number inputs can silently discard the suffix in a pasted amount like 30k.
// Only marked dollar fields use text. Rates, terms and areas keep native steps.
export function calculatorValue(input) {
  const { sgdMin, sgdMax } = input.dataset;
  if (sgdMin === undefined) return input.valueAsNumber;
  const cents = dollarCents(input.value);
  if (cents === null) return NaN;
  const dollars = cents / 100;
  if (dollars < Number(sgdMin) || (sgdMax !== undefined && dollars > Number(sgdMax))
    || Math.round(dollars * 100) !== cents) return NaN;
  return dollars;
}

// The industrial comparisons use native form validation. Point to the exact
// amount in error, including when the user submits with Enter.
export function comparisonValues(form) {
  const values = {};
  for (const input of form.querySelectorAll('input[type="number"], input[data-sgd-min]')) {
    const value = calculatorValue(input);
    if (!Number.isFinite(value)) {
      input.setCustomValidity(input.dataset.sgdMin === '0'
        ? 'Enter 0 or a dollar amount such as 1,500 or 1.5k.'
        : 'Enter a positive dollar amount such as 1,500 or 1.5k.');
      input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
      input.reportValidity();
      return null;
    }
    values[input.id] = value;
  }
  return values;
}

// Enter can submit from the first field. Wait for the browser's focus scroll
// before revealing the answer, unless the visitor has already moved on.
export function revealComparison(form) {
  const submit = form.querySelector('[type="submit"]');
  const result = form.querySelector('[role="status"]');
  submit.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    if (document.activeElement === submit && result.textContent) {
      submit.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  });
}
