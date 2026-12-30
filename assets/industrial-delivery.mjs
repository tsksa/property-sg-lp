import { comparisonValues, revealComparison } from './calculator-input.mjs';

// Work in tenths of a minute and cents. Round once for the monthly comparison.
export function deliveryCost({ minutes, trips, days, hourly, premium }) {
  if (![minutes, trips, days, hourly, premium].every(Number.isFinite)
    || minutes < 0 || minutes > 1440 || hourly < 0 || premium < 0
    || !Number.isSafeInteger(trips) || trips < 1
    || !Number.isInteger(days) || days < 1 || days > 31) return null;
  const tenths = Math.round(minutes * 10) * trips * days;
  const weightedTime = tenths * Math.round(hourly * 100);
  const rent = Math.round(premium * 100);
  if (![tenths, weightedTime, rent].every(Number.isSafeInteger)) return null;
  const cost = Math.round(weightedTime / 600);
  return { hours: tenths / 600, timeValue: cost / 100, balance: (cost - rent) / 100 };
}

function setup(form) {
  const result = form.querySelector('[role="status"]');
  const money = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  form.addEventListener('input', () => { result.textContent = ''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = comparisonValues(form);
    if (!values) return;
    const comparison = deliveryCost(values);
    if (!comparison) {
      result.textContent = 'Check the trip counts, times and costs and try again.';
      return;
    }
    const { hours, timeValue, balance } = comparison;
    const difference = money.format(Math.abs(balance));
    const verdict = balance === 0 ? 'The value of time saved matches the extra rent.'
      : balance > 0 ? `Time saved is worth S$${difference} more than the extra rent each month.`
      : `Extra rent exceeds the value of time saved by S$${difference} each month.`;
    result.textContent = `${verdict}\nMonthly time saved: ${money.format(hours)} hours, worth S$${money.format(timeValue)}.`;
    revealComparison(form);
  });
  form.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('[data-delivery-cost]').forEach(setup);
