// Seller's Stamp Duty from a purchase date, a sale date and a price (JOE-504).
// Rates and counting follow IRAS's "Seller's Stamp Duty (SSD) for Residential
// Property" and "Stamp Duty" rates pages, checked 30 Dec 2026.
// Dates are plain calendar dates held at midnight UTC, so the reader's own time
// zone never moves one by a day.

import { priceCents } from './property-amount.mjs';

const NEW_RULES = Date.UTC(2025, 6, 4); // bought on or after 4 Jul 2025
const OLD_RULES = Date.UTC(2017, 2, 11); // bought 11 Mar 2017 to 3 Jul 2025
const day = new Intl.DateTimeFormat('en-SG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Accept pasted Singapore amounts. Reject broken digit groups and partial cents. */
export function ssdAmount(value) {
  const cents = priceCents(value);
  return cents >= 100 && cents <= 100_000_000 * 100 ? cents / 100 : null;
}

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

function leapDay(ms) {
  const date = new Date(ms);
  return date.getUTCMonth() === 1 && date.getUTCDate() === 29;
}

/** Use the same anniversary and rate bands as the full estimate. */
export function ssdPeriodHint(bought) {
  if (!Number.isFinite(bought)) return 'Enter this date to see when SSD ends.';
  if (bought < OLD_RULES) return 'Older rules apply. Sales from 11 March 2021 fall outside the SSD period.';
  if (leapDay(bought)) return 'For a 29 February purchase, ask your lawyer to confirm the exact anniversary.';
  const years = ssdRates(bought).length;
  return `No SSD from ${day.format(anniversary(bought, years))} (${years} years).`;
}

/**
 * IRAS charges no SSD on a sale "on or after" the last anniversary, so an
 * anniversary starts the next year. `onAnniversary` marks a sale on an earlier
 * anniversary, a case IRAS's page gives no example for.
 */
export function sellerStampDuty({ bought, sold, price, marketValue = null }) {
  if (![bought, sold, price].every(Number.isFinite) || price <= 0) throw new RangeError('Enter both dates and a price.');
  if (marketValue !== null && (!Number.isFinite(marketValue) || marketValue <= 0)) throw new RangeError('Check the market value.');
  if (sold < bought) throw new RangeError('The sale date must be on or after the purchase date.');
  const basis = Math.max(price, marketValue ?? price);
  const rates = ssdRates(bought);
  if (!rates) {
    // Older rules ran for four years at most, so any sale from 11 Mar 2021 is clear.
    if (sold >= Date.UTC(2021, 2, 11)) return { basis, rate: 0, duty: 0, freeFrom: null, next: null, onAnniversary: false };
    throw new RangeError('This calculator covers homes bought from 11 March 2017. See the IRAS page for older rates.');
  }
  let years = 0;
  while (years < rates.length && sold >= anniversary(bought, years + 1)) years += 1;
  // A positive duty has a S$1 minimum. An out-of-period sale still has no SSD.
  const dutyAt = (rate) => rate ? Math.max(1, Math.floor(Math.round(basis * 100) * rate / 10000)) : 0;
  const rate = rates[years] ?? 0;
  const duty = dutyAt(rate);
  const nextRate = rates[years + 1] ?? 0;
  return {
    basis,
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
  const money = (n) => 'S$' + n.toLocaleString('en-SG', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
  const fields = [$('ssdBought'), $('ssdSold'), $('ssdPrice'), $('ssdMarket')];
  const [bought, sold, price, market] = fields;
  const error = $('ssdError');
  const output = $('ssdOutput');
  const period = $('ssdPeriod');
  const showPeriod = () => {
    if (!period) return; // Older copies of the guide still support the full estimate.
    const hint = ssdPeriodHint(bought.validity.valid ? bought.valueAsNumber : null);
    if (period.textContent !== hint) period.textContent = hint;
  };
  bought.addEventListener('input', showPeriod);
  window.addEventListener('pageshow', showPeriod);
  showPeriod();
  const help = (field) => field.id + 'Help' + (field === bought && period ? ' ssdPeriod' : '');
  const clear = () => {
    output.hidden = true;
    error.textContent = '';
    fields.forEach((f) => {
      f.removeAttribute('aria-invalid');
      f.setAttribute('aria-describedby', help(f));
    });
  };
  const fail = (field, message) => {
    field.after(error);
    error.textContent = message;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'ssdError ' + help(field));
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center' });
  };
  form.addEventListener('input', clear);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clear();
    const invalid = [bought, sold].find((f) => !f.validity.valid || f.value === '');
    if (invalid) return fail(invalid, 'Enter a complete date from 1960 to 2100.');
    if (sold.valueAsNumber < bought.valueAsNumber) return fail(sold, 'The sale date must be on or after the purchase date.');
    const salePrice = ssdAmount(price.value);
    const marketValue = ssdAmount(market.value);
    const amountHelp = 'Enter S$1 to S$100,000,000, for example 950k or 1.5m.';
    if (salePrice === null) return fail(price, amountHelp);
    if (market.value.trim() && marketValue === null) return fail(market, amountHelp + ' Leave blank if unknown.');
    let result;
    try {
      result = sellerStampDuty({ bought: bought.valueAsNumber, sold: sold.valueAsNumber, price: salePrice, marketValue });
    } catch (err) {
      return fail(bought, err.message);
    }
    $('ssdBasis').textContent = money(result.basis);
    $('ssdBasisLabel').textContent = result.basis > salePrice ? 'Market value used' : 'Sale price used';
    $('ssdRate').textContent = result.rate ? `${result.rate}%` : 'No SSD';
    $('ssdDuty').textContent = money(result.duty);
    const notes = [];
    if (result.next) {
      if (result.next.rate) {
        notes.push(`The next rate is ${result.next.rate}% from ${day.format(result.next.from)}.`);
        notes.push(result.next.saves
          ? `At the same value, SSD falls by ${money(result.next.saves)}.`
          : 'At the same value, the rounded duty stays the same.');
        notes.push(`No SSD applies from ${day.format(result.freeFrom)}.`);
      } else {
        notes.push(`No SSD applies from ${day.format(result.next.from)}. At the same value, that saves ${money(result.next.saves)}.`);
      }
      if (marketValue === null) notes.push('This assumes market value is no higher than your sale price.');
    } else {
      notes.push('This sale date falls outside the holding period.');
    }
    if (leapDay(bought.valueAsNumber) && result.freeFrom) {
      notes.push('This estimate uses 1 March in years without 29 February. Confirm the exact dates with your lawyer.');
    } else if (result.onAnniversary) {
      notes.push('Your sale date falls exactly on an anniversary. IRAS gives no example for that day, so ask your lawyer to confirm the rate.');
    }
    $('ssdNote').textContent = notes.join(' ');
    output.hidden = false;
    output.scrollIntoView({ block: 'nearest' });
  });
  // The guide keeps a usable manual method until the module is ready.
  form.hidden = false;
  $('ssdManual').hidden = true;
}
