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
  const example = box.querySelector('.lease-example');
  const clear = box.querySelector('.clear-example');
  function clearResult() {
    result.textContent = '';
    review.hidden = true;
  }
  const empty = () => inputs.every(input => input.value === '' && !input.validity.badInput);
  function refresh() {
    clearResult();
    example.hidden = !empty();
    clear.hidden = true;
  }
  box.addEventListener('input', refresh);
  example.addEventListener('click', () => {
    if (!empty()) return;
    const values = {
      'lease-months': 36,
      'a-area': 2000, 'a-rent': 4000, 'a-works': 18000,
      'b-area': 2000, 'b-rent': 4350, 'b-works': 0,
    };
    for (const [id, value] of Object.entries(values)) box.querySelector('#' + id).value = value;
    refresh();
    clear.hidden = false;
    box.requestSubmit();
  });
  clear.addEventListener('click', () => {
    if (clear.hidden) return;
    box.reset();
    refresh();
    inputs[0].focus();
  });
  box.addEventListener('submit', event => {
    event.preventDefault();
    clearResult();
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
    // Enter can submit from the first field. Wait for the browser's own
    // focus scroll before revealing the answer, unless focus has moved.
    const submit = box.querySelector('[type="submit"]');
    submit.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (document.activeElement === submit && !review.hidden) {
        submit.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    });
  });
  refresh();
  box.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('[data-industrial-compare]').forEach(setup);
