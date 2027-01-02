import { comparisonValues, revealComparison } from './calculator-input.mjs';

// Flat base rent, with the separate monthly charge payable throughout the lease.
export function effectiveRent({ area, unit, rent, charge, months, free }) {
  if (!['sqft', 'sqm'].includes(unit) || !Number.isFinite(area) || area < 0.01 ||
      !Number.isInteger(months) || months < 1 || months > 1200 ||
      !Number.isInteger(free) || free < 0 || free > months ||
      !Number.isFinite(rent) || rent <= 0 || !Number.isFinite(charge) || charge < 0) return null;

  const base = Math.round(rent * 100);
  const fee = Math.round(charge * 100);
  if (base / 100 !== rent || fee / 100 !== charge || !Number.isSafeInteger((base + fee) * months)) return null;
  const total = (base * (months - free) + fee * months) / 100;
  const monthly = total / months;
  const feet = unit === 'sqm' ? area / 0.3048 ** 2 : area;
  return { total, monthly, psf: monthly / feet, savings: base * free / 100 };
}

function setup(form) {
  const result = form.querySelector('[role="status"]');
  const fields = form.elements;
  const money = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function validate() {
    result.textContent = '';
    fields.free.setCustomValidity(fields.free.valueAsNumber > fields.months.valueAsNumber
      ? 'Rent-free months cannot exceed the lease length.' : '');
  }
  form.addEventListener('input', validate);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const inputs = comparisonValues(form);
    if (!inputs) return;
    const values = effectiveRent({ ...inputs, unit: fields.unit.value });
    if (!values) {
      result.textContent = 'Check the amounts and lease months before calculating again.';
      return;
    }
    const { monthly, psf, total, savings } = values;
    result.textContent = [
      `S$${money.format(monthly)} a month on average`,
      `S$${money.format(psf)} per sq ft per month, including the service charge`,
      `S$${money.format(total)} over the lease`,
      `S$${money.format(savings)} saved compared with paying rent every month`,
    ].join('\n');
    revealComparison(form);
  });
  form.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('[data-industrial-rent]').forEach(setup);
