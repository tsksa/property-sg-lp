// Keep quotes local. Compare unrounded term costs in cents before formatting.
export function compareLease(months, a, b) {
  if (!Number.isInteger(months) || months < 1 || months > 1200) return null;
  function cost({ area, rent, works }) {
    if (![area, rent, works].every(Number.isFinite) || area <= 0 || rent <= 0 || works < 0) return null;
    const total = Math.round(rent * 100) * months + Math.round(works * 100);
    if (!Number.isSafeInteger(total)) return null;
    return { monthly: total / (100 * months), psf: rent / area, total };
  }
  const first = cost(a);
  const second = cost(b);
  if (!first || !second) return null;
  return { first, second, difference: (first.total - second.total) / 100 };
}

const money = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function setup(box) {
  const inputs = [...box.querySelectorAll('input')];
  const result = box.querySelector('[role="status"]');
  const review = box.querySelector('.lease-review');
  const field = id => box.querySelector('#' + id).valueAsNumber;
  const quote = id => ({ area: field(id + '-area'), rent: field(id + '-rent'), works: field(id + '-works') });
  const summary = (name, cost) => `${name} costs S$${money.format(cost.psf)} per sq ft each month before fit-out, or S$${money.format(cost.monthly)} a month including fit-out.`;
  box.addEventListener('input', () => {
    result.textContent = '';
    review.hidden = true;
  });
  box.querySelector('button').addEventListener('click', () => {
    if (!inputs.every(input => input.reportValidity())) return;
    const months = field('lease-months');
    const data = compareLease(months, quote('a'), quote('b'));
    if (!data) {
      result.textContent = 'Check the lease length, area and costs for both units.';
      return;
    }
    review.hidden = false;
    const { first, second, difference } = data;
    const verdict = difference === 0 ? 'Both units cost the same over the lease.'
      : `Unit ${difference < 0 ? 'A' : 'B'} costs S$${money.format(Math.abs(difference))} less over ${months} ${months === 1 ? 'month' : 'months'}.`;
    result.textContent = [verdict, summary('Unit A', first), summary('Unit B', second)].join('\n');
  });
  box.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('[data-industrial-compare]').forEach(setup);
