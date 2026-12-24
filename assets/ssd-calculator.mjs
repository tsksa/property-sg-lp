// Seller's Stamp Duty from a purchase date, a sale date and a price (JOE-504).
// Rates and counting follow IRAS's "Seller's Stamp Duty (SSD) for Residential
// Property" page, read 24 Dec 2026. IRAS's three examples are in the tests.
// Dates are plain calendar dates held at midnight UTC, so the reader's own time
// zone never moves one by a day.

const NEW_RULES = Date.UTC(2025, 6, 4); // bought on or after 4 Jul 2025
const OLD_RULES = Date.UTC(2017, 2, 11); // bought 11 Mar 2017 to 3 Jul 2025

/** The date `years` years after `ms`; 29 Feb becomes 1 Mar in an ordinary year. */
export function anniversary(ms, years) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate());
}

/** Percentage rates by completed year, or null for purchases before 11 Mar 2017. */
export function ssdRates(bought) {
  if (bought >= NEW_RULES) return [16, 12, 8, 4];
  if (bought >= OLD_RULES) return [12, 8, 4];
  return null;
}

/**
 * IRAS charges no SSD on a sale "on or after" the last anniversary, so an
 * anniversary starts the next year. `onAnniversary` marks a sale on an earlier
 * anniversary, a case IRAS's page gives no example for.
 */
export function sellerStampDuty({ bought, sold, price }) {
  if (![bought, sold, price].every(Number.isFinite) || price <= 0) throw new RangeError('Enter both dates and a price.');
  if (sold < bought) throw new RangeError('The sale date must be on or after the purchase date.');
  const rates = ssdRates(bought);
  if (!rates) {
    // Older rules ran for four years at most, so any sale from 11 Mar 2021 is clear.
    if (sold >= Date.UTC(2021, 2, 11)) return { rate: 0, duty: 0, freeFrom: null, next: null, onAnniversary: false };
    throw new RangeError('This calculator covers homes bought from 11 March 2017. See the IRAS page for older rates.');
  }
  let years = 0;
  while (years < rates.length && sold >= anniversary(bought, years + 1)) years += 1;
  const dutyAt = (rate) => Math.floor(Math.round(price * 100) * rate / 10000);
  const rate = rates[years] ?? 0;
  const duty = dutyAt(rate);
  const nextRate = rates[years + 1] ?? 0;
  return {
    rate,
    duty,
    freeFrom: anniversary(bought, rates.length),
    next: rate ? { from: anniversary(bought, years + 1), rate: nextRate, saves: duty - dutyAt(nextRate) } : null,
    onAnniversary: years > 0 && years < rates.length && sold === anniversary(bought, years),
  };
}

const form = globalThis.document?.getElementById('ssdForm');
if (form) {
  const $ = (id) => document.getElementById(id);
  const money = (n) => 'S$' + n.toLocaleString('en-SG');
  const day = new Intl.DateTimeFormat('en-SG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fields = [$('ssdBought'), $('ssdSold'), $('ssdPrice')];
  const clear = () => {
    $('ssdOutput').hidden = true;
    $('ssdError').textContent = '';
    fields.forEach((f) => f.removeAttribute('aria-invalid'));
  };
  const fail = (field, message) => {
    $('ssdError').textContent = message;
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  };
  form.addEventListener('input', clear);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clear();
    const invalid = fields.find((f) => !f.validity.valid || f.value === '');
    if (invalid) {
      fail(invalid, invalid === $('ssdPrice') ? 'Enter a price from S$1 to S$100,000,000.' : 'Enter a complete date.');
      return;
    }
    let result;
    try {
      result = sellerStampDuty({ bought: $('ssdBought').valueAsNumber, sold: $('ssdSold').valueAsNumber, price: $('ssdPrice').valueAsNumber });
    } catch (error) {
      fail($('ssdSold').valueAsNumber < $('ssdBought').valueAsNumber ? $('ssdSold') : $('ssdBought'), error.message);
      return;
    }
    $('ssdRate').textContent = result.rate ? `${result.rate}%` : 'No SSD';
    $('ssdDuty').textContent = money(result.duty);
    const notes = [];
    if (result.next) {
      notes.push(result.next.rate
        ? `Selling on or after ${day.format(result.next.from)} lowers the rate to ${result.next.rate}% and saves ${money(result.next.saves)} at this price.`
        : `Selling on or after ${day.format(result.next.from)} means no SSD, which saves ${money(result.next.saves)} at this price.`);
      if (result.next.rate) notes.push(`No SSD applies from ${day.format(result.freeFrom)}.`);
    } else {
      notes.push('This sale date falls outside the holding period.');
    }
    if (result.onAnniversary) notes.push('Your sale date falls exactly on an anniversary. IRAS gives no example for that day, so ask your lawyer to confirm the rate.');
    $('ssdNote').textContent = notes.join(' ');
    $('ssdOutput').hidden = false;
  });
}
