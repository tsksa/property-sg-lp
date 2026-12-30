import { priceCents } from './property-amount.mjs';
import { dollars } from './listing-comparison.mjs';

// HDB's open-market rental regulations and URA's minimum stay, checked 30 Dec 2026.
// Describe the limits without collecting any tenant's citizenship or pass details.
function wholeMonths(value) {
  const text = value.trim();
  const months = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(months) && months > 0 ? months : null;
}

export function leaseTermHint(value) {
  const months = wholeMonths(value);
  if (!months) return 'Enter whole months to check the rental period.';
  if (months < 3) return 'Too short for a private home (3 consecutive months) or an HDB flat or room (6 months).';
  if (months < 6) return 'This meets the private home minimum. HDB requires at least 6 months per tenant, including for bedrooms.';
  if (months <= 24) return 'This fits the usual HDB duration limits for a flat or bedroom. The owner still needs HDB approval.';
  if (months <= 36) return 'For one HDB approval, every tenant must be Singaporean or Malaysian for this term. Otherwise the maximum is 24 months.';
  return 'This exceeds the 36-month maximum for a single HDB approval. The owner must reapply for a renewal.';
}

// IRAS, Renting a Property. For fixed monthly rent on a new lease, four times
// the annual rent is 48 months. Work in cents and truncate once, after applying
// the 0.4% rate, to avoid rounding a fraction up to the next whole dollar.
export function leaseStampDuty({ months, rent, market = '' }) {
  const term = wholeMonths(months);
  if (!term || term < 3) return { invalid: 'months' };
  const contract = priceCents(rent);
  if (!contract) return { invalid: 'rent' };
  const comparable = market.trim() ? priceCents(market) : null;
  if (market.trim() && !comparable) return { invalid: 'market' };

  const monthly = BigInt(Math.max(contract, comparable ?? contract));
  const basis = monthly * BigInt(Math.min(term, 48));
  const exempt = monthly * 12n <= 100_000n;
  const duty = exempt ? 0n : (basis * 4n / 100_000n || 1n);
  return { basis, duty, capped: term > 48, higherMarket: comparable !== null && comparable > contract };
}

function setup(form) {
  const get = key => form.querySelector('#lease-' + key);
  const inputs = ['months', 'rent', 'market'].map(get);
  const [months, rent, market] = inputs;
  const hint = get('months-hint');
  const error = get('error');
  const result = get('result');
  const summary = get('summary');

  function update() {
    const next = leaseTermHint(months.value);
    if (hint.textContent !== next) hint.textContent = next;
    error.textContent = '';
    result.hidden = true;
    for (const input of inputs) {
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', input.id + '-hint');
    }
  }

  form.addEventListener('input', update);
  form.addEventListener('submit', event => {
    event.preventDefault();
    update();
    const { invalid, basis, duty, capped, higherMarket } = leaseStampDuty({
      months: months.value, rent: rent.value, market: market.value,
    });
    if (invalid) {
      const input = get(invalid);
      input.after(error);
      error.textContent = invalid === 'months' ? 'Enter at least 3 whole months, for example 24.'
        : invalid === 'rent' ? 'Enter the monthly rent, for example 3,400 or 3.4k.'
          : 'Enter the monthly market rent or leave it blank.';
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id + ' ' + input.id + '-hint');
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center' });
      return;
    }

    const notes = [
      higherMarket ? 'The higher market rent applies.' : market.value.trim()
        ? 'The agreed rent applies.' : 'This assumes market rent is no higher than the agreed rent.',
    ];
    if (capped) notes.push('For a lease over four years at fixed rent, use 48 months of rent.');
    notes.push(duty === 0n ? 'Average annual rent is S$1,000 or less, so the lease is exempt.'
      : `0.4% of ${dollars(basis)}, rounded down to whole dollars with a S$1 minimum.`);
    summary.textContent = 'Estimated lease duty ' + dollars(duty * 100n);
    get('explanation').textContent = notes.join(' ');
    result.hidden = false;
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: 'nearest' });
  });
  update();
  form.hidden = false;
}

const form = globalThis.document?.getElementById('lease-form');
if (form) setup(form);
