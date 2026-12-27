import { priceCents } from './property-amount.mjs';

// Whole thousandths keep decimal areas exact. An international foot is 0.3048 m.
const SQFT = 9290304n;
const SQM = 100000000n;
export function areaThousandths(value) {
  const match = value.trim().match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,3}))?$/);
  if (!match) return null;
  const area = Number(match[1].replaceAll(',', '') + (match[2] || '').padEnd(3, '0'));
  return Number.isSafeInteger(area) && area > 0 ? area : null;
}

// Work in cents and round each displayed rate once.
export function listingRates({ price, area, unit }) {
  const amount = priceCents(price);
  const size = areaThousandths(area);
  if (!amount || !size || !['sqm', 'sqft'].includes(unit)) return null;
  const cents = BigInt(amount);
  const scaled = BigInt(size) * (unit === 'sqm' ? SQM : SQFT);
  const rate = factor => (cents * 1000n * factor + scaled / 2n) / scaled;
  return { cents, perSqft: rate(SQFT), perSqm: rate(SQM) };
}

export function dollars(cents) {
  const decimal = cents % 100n;
  return 'S$' + (cents / 100n).toLocaleString('en-SG') +
    (decimal ? '.' + String(decimal).padStart(2, '0') : '');
}

export function priceDifference(a, b) {
  const gap = a.cents - b.cents;
  const total = gap === 0n ? 'Both homes have the same asking price.' :
    'Home ' + (gap < 0n ? 'A' : 'B') + ' costs ' + dollars(gap < 0n ? -gap : gap) + ' less overall.';
  const unit = a.perSqft === b.perSqft ? 'The prices per sq ft are equal to the nearest cent.' :
    'Home ' + (a.perSqft < b.perSqft ? 'A' : 'B') + ' costs less per square foot.';
  return total + ' ' + unit;
}

function setup(form) {
  const fields = ['A', 'B'].map(key => ({
    key, price: form.querySelector('#home-' + key + '-price'),
    area: form.querySelector('#home-' + key + '-area'),
    unit: form.querySelector('#home-' + key + '-unit'),
  }));
  const answer = form.querySelector('#listing-answer');
  const error = form.querySelector('#listing-error');

  const example = form.querySelector('#listing-example');
  let previous;
  function clear() {
    answer.replaceChildren();
    error.textContent = '';
    for (const field of form.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }
  function invalid(field, message) {
    error.textContent = message;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', error.id);
    field.focus();
  }

  function compare(isExample) {
    clear();
    const values = [];
    for (const { key, price, area, unit } of fields) {
      if (!priceCents(price.value)) {
        return invalid(price, 'Enter a positive asking price for Home ' + key + ', such as 600000 or 600k.');
      }
      const rates = listingRates({ price: price.value, area: area.value, unit: unit.value });
      if (!rates) {
        return invalid(area, 'Enter a positive floor area for Home ' + key + ', such as 93 or 1,001.5. Select the unit below it.');
      }
      values.push(rates);
    }
    const summary = document.createElement('strong');
    summary.textContent = (isExample ? 'Example. ' : '') + priceDifference(...values);
    const grid = document.createElement('div');
    grid.className = 'listing-pair';
    values.forEach((row, i) => {
      const group = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = 'Home ' + fields[i].key;
      group.append(label);
      for (const [cents, unit] of [[row.perSqft, 'sq ft'], [row.perSqm, 'sq m']]) {
        const line = document.createElement('span');
        const amount = document.createElement('b');
        amount.textContent = cents ? dollars(cents) : 'Under S$0.01';
        line.append(amount, ' per ' + unit);
        group.append(line);
      }
      grid.append(group);
    });
    answer.append(summary, grid);
    if (answer.getBoundingClientRect().bottom > innerHeight - 85) answer.scrollIntoView({ block: 'center' });
  }

  function edit() {
    clear();
    previous = null;
    example.textContent = 'Use example';
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    compare(!!previous);
  });
  form.addEventListener('input', edit);
  fields.forEach(({ unit }) => unit.addEventListener('change', edit));
  example.addEventListener('click', () => {
    if (previous) {
      fields.forEach(({ price, area, unit }, i) => {
        price.value = previous[i].price;
        area.value = previous[i].area;
        unit.value = previous[i].unit;
      });
      edit();
      fields[0].price.focus();
      return;
    }
    previous = fields.map(({ price, area, unit }) => ({
      price: price.value, area: area.value, unit: unit.value,
    }));
    example.textContent = 'Undo example';
    fields.forEach(({ price, area, unit }, i) => {
      price.value = i ? '630,000' : '600,000';
      area.value = i ? '100' : '90';
      unit.value = 'sqm';
    });
    compare(true);
  });
  form.hidden = false;
}

if (typeof document !== 'undefined') {
  const form = document.querySelector('.listing-check');
  if (form) setup(form);
}
