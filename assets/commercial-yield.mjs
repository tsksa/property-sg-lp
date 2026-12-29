import { comparisonValues, revealComparison } from './calculator-input.mjs';

// Full-year rent and vacancy-adjusted income use the same purchase price.
export function rentalYield({price, rent, unpaid, expenses}) {
  if (![price, rent, unpaid, expenses].every(Number.isFinite) || price < 0.01 ||
      rent < 0 || expenses < 0 || unpaid < 0 || unpaid > 12 || !Number.isInteger(2 * unpaid)) return null;
  const [cost, monthly, annual] = [price, rent, expenses].map(value => Math.round(value * 100));
  const potential = monthly * 12;
  const income = Math.round(monthly * (12 - unpaid)) - annual;
  if (![cost, potential, annual, income].every(Number.isSafeInteger)) return null;
  return {gross: potential / cost * 100, adjusted: income / cost * 100, income: income / 100};
}

function setup(form) {
  const result = form.querySelector('[role="status"]');
  const format = new Intl.NumberFormat('en-SG', {minimumFractionDigits:2, maximumFractionDigits:2});
  form.addEventListener('input', () => { result.textContent = ''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const inputs = comparisonValues(form);
    if (!inputs) return;
    const values = rentalYield(inputs);
    if (!values) {
      result.textContent = 'Check your price, rent, expenses and unpaid months.';
      return;
    }
    const {gross, adjusted, income} = values;
    result.textContent = [
      `Yield after vacancy and expenses: ${format.format(adjusted)}%`,
      `Gross yield at full occupancy: ${format.format(gross)}%`,
      `Annual ${income < 0 ? 'loss' : 'income'} before financing and income tax: S$${format.format(Math.abs(income))}`,
    ].join('\n');
    revealComparison(form);
  });
  form.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('[data-yield]').forEach(setup);
