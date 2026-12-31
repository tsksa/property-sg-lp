// Pure logic for the "what did flats in your block sell for?" estimate
// (JOE-392). Browser-local, no network, no DOM: assets/block-estimate.js does
// the fetching and rendering, tests/block-estimate.test.mjs pins this file.
//
// The range uses quartiles for four or more matching sales and both extremes
// for exactly three. These are past transactions, not a valuation.

const SQM_TO_SQFT = 10.7639;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MEDIAN_ROUNDING_LABEL = 'Median (nearest $1,000)';

// HDB reports the model separately from the flat type. A single Executive
// median can include both apartments and maisonettes.
export function flatModelLabel(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// Only describe a mix when every sale behind the median has a known model.
export function modelBreakdown(sampleSales) {
  const counts = new Map();
  for (const sale of sampleSales) {
    const model = flatModelLabel(sale.flat_model);
    if (!model) return '';
    counts.set(model, (counts.get(model) || 0) + 1);
  }
  if (counts.size < 2) return '';
  const models = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
  return 'Flat models · ' + models.map(([name, count]) => name + ' (' + count + ')').join(' · ');
}

// HDB records the lease remaining at registration, sometimes in whole years.
// Keep the reported months so an older sale always shows the same lease.
export function leaseAtSale(value) {
  if (typeof value !== 'string') return '';
  const match = /^(\d{1,2}) years?(?: (0?\d|1[01]) months?)?$/.exec(value.trim());
  if (!match) return '';
  const years = Number(match[1]), months = Number(match[2] || 0);
  return [years && years + ' yr', months && months + ' mo'].filter(Boolean).join(' ');
}

// The monthly count and most sale prices are positive whole numbers. Group
// their digits without loading a locale formatter on every page visit.
export function groupedAmount(value) {
  return Number.isSafeInteger(value) && value > 0
    ? String(value).replace(/\B(?=(\d{3})+$)/g, ',')
    : value.toLocaleString('en-SG');
}

// A registered price can contain cents. Only round calculated estimates.
export function salePriceLabel(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) return '—';
  return '$' + (Number.isInteger(price) ? groupedAmount(price) : price.toLocaleString('en-SG', { minimumFractionDigits: 2 }));
}

// OneMap returns full road names ("ANG MO KIO AVENUE 3"); the HDB dataset
// stores the abbreviated form ("ANG MO KIO AVE 3"). Same mapping the
// neighbour-prices page has used since launch.
const ROAD_ABBREV = {
  AVENUE: 'AVE', BUKIT: 'BT', CENTRAL: 'CTRL', CLOSE: 'CL', COMMONWEALTH: "C'WEALTH",
  CRESCENT: 'CRES', DRIVE: 'DR', GARDENS: 'GDNS', HEIGHTS: 'HTS', JALAN: 'JLN',
  KAMPONG: 'KG', LORONG: 'LOR', NORTH: 'NTH', PARK: 'PK', PLACE: 'PL', ROAD: 'RD',
  SOUTH: 'STH', STREET: 'ST', TANJONG: 'TG', TERRACE: 'TER', UPPER: 'UPP', SAINT: 'ST.',
};

export function abbrevRoad(road) {
  return String(road).toUpperCase().split(/\s+/).map((tok) => ROAD_ABBREV[tok] || tok).join(' ');
}

export function normalisePostal(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

// Both manual searches must reject unit numbers and postcodes before sending
// the block and street filters to the public HDB dataset.
export function blockAddress(blockValue, streetValue) {
  const block = blockValue.trim().toUpperCase();
  const road = streetValue.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!/^\d{1,4}[A-Z]?$/.test(block)) {
    return { field: 'block', error: 'Enter a block number, for example 640 or 123A.' };
  }
  const privateDetails = /\d{3} ?\d{3}|\d{1,2} ?- ?\d{1,4}\b|\b(?:UNIT|FLOOR) ?\d/;
  if (!/^[A-Z][A-Z0-9 .’'-]{1,63}$/.test(road) || privateDetails.test(road)) {
    return { field: 'street', error: 'Enter the street name only, for example Ang Mo Kio Avenue 6.' };
  }
  return { block, road, building: '' };
}

export function median(values) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Linear-interpolated quantile, the same definition spreadsheets use (type 7).
export function quantile(values, q) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

const roundTo = (value, step) => Math.round(value / step) * step;

function monthIndex(month) {
  const text = String(month);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return null;
  const year = Number(text.slice(0, 4));
  return year > 0 ? year * 12 + Number(text.slice(5)) - 1 : null;
}

function currentMonthIndex(now) {
  // Singapore has used UTC+8 since 1 Jan 1982, before the resale series.
  // Read the shifted date in UTC so a visitor's timezone cannot move a sale.
  const local = new Date(Number(now) + 8 * 3600000);
  const year = local.getUTCFullYear();
  if (year >= 1982) return year * 12 + local.getUTCMonth();
  // Earlier dates need the historical timezone rules.
  const singaporeMonth = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' });
  const parts = Object.fromEntries(singaporeMonth.formatToParts(now).map(({ type, value }) => [type, value]));
  return Number(parts.year) * 12 + Number(parts.month) - 1;
}

const monthAt = (index) => `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
export const monthLabel = (month) => { const [year, number] = month.split('-'); return `${MONTH_NAMES[Number(number) - 1]} ${year}`; };

export function monthsBetween(month, now = new Date()) {
  const index = monthIndex(month);
  return index === null ? Infinity : currentMonthIndex(now) - index;
}

/** Inclusive registration months, independent of the day or visitor timezone. */
export function registrationWindow(months, now = new Date(), offset = 0) {
  const end = currentMonthIndex(now) - offset;
  return { startMonth: monthAt(end - months + 1), endMonth: monthAt(end) };
}

export function validSalesRecords(records, now = new Date()) {
  const current = currentMonthIndex(now);
  return records.filter((record) => {
    const month = monthIndex(record?.month);
    const price = Number(record?.resale_price);
    return month !== null && month <= current && Number.isFinite(price) && price > 0;
  });
}

export function psf(rec) {
  const price = Number(rec.resale_price);
  const sqm = Number(rec.floor_area_sqm);
  return Number.isFinite(price) && price > 0 && Number.isFinite(sqm) && sqm > 0 ? price / (sqm * SQM_TO_SQFT) : null;
}

// Validated YYYY-MM values sort directly. Keep the source order within a month.
const byNewest = (a, b) => a.month < b.month ? 1 : a.month > b.month ? -1 : 0;

/** Flat types sold in the block (else street), most-traded first. */
export function flatTypesByVolume(records, now = new Date()) {
  const counts = new Map();
  for (const r of validSalesRecords(records, now)) counts.set(r.flat_type, (counts.get(r.flat_type) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([t]) => t);
}

const MIN_FOR_RANGE = 3;

/**
 * Summarise sales for one flat type.
 *
 * Range basis, first that has at least three sales of the type:
 *   block, last 12 months → block, last 24 months → street, last 12 months →
 *   street, last 24 months. Anything thinner shows the sales but no range.
 * Change: street median (block included) for the last 12 months against the
 * 12 before, only when each window has at least five sales.
 */
export function summarise({ blockRecords, streetRecords, flatType, now = new Date() }) {
  const block = validSalesRecords(blockRecords, now).filter((r) => r.flat_type === flatType);
  const street = validSalesRecords(streetRecords, now).filter((r) => r.flat_type === flatType);
  const current = currentMonthIndex(now);
  const within = (recs, months, offset = 0) => recs.filter((r) => {
    const age = current - monthIndex(r.month);
    return age >= offset && age < offset + months;
  });
  const bases = [
    { scope: 'block', months: 12, recs: within(block, 12) },
    { scope: 'block', months: 24, recs: within(block, 24) },
    { scope: 'street', months: 12, recs: within(street, 12) },
    { scope: 'street', months: 24, recs: within(street, 24) },
  ];
  const basis = bases.find((b) => b.recs.length >= MIN_FOR_RANGE) || null;
  // Keep the rows in the exact order used for the median. Each basis is
  // already a filtered copy, so the recent sales stay in date order.
  const sampleSales = basis ? basis.recs.sort((a, b) => Number(a.resale_price) - Number(b.resale_price)) : [];
  const prices = sampleSales.map((r) => Number(r.resale_price));
  const medianPsf = basis ? median(basis.recs.map(psf)) : null;
  const range = basis
    ? {
        low: roundTo(basis.recs.length >= 4 ? quantile(prices, 0.25) : Math.min(...prices), 1000),
        high: roundTo(basis.recs.length >= 4 ? quantile(prices, 0.75) : Math.max(...prices), 1000),
        median: roundTo(median(prices), 1000),
        psf: medianPsf === null ? null : Math.round(medianPsf),
        count: basis.recs.length,
        scope: basis.scope,
        months: basis.months,
        flatType,
        ...registrationWindow(basis.months, now),
      }
    : null;

  const recent12 = within(street, 12).map((r) => Number(r.resale_price));
  const prior12 = within(street, 12, 12).map((r) => Number(r.resale_price));
  const change = recent12.length >= 5 && prior12.length >= 5
    ? Math.round((median(recent12) / median(prior12) - 1) * 1000) / 10
    : null;

  const pool = block.length ? block : street;
  const recent = [...pool].sort(byNewest).slice(0, 5);
  return {
    flatType,
    range,
    // Use the same scope and months as the range. The five recent rows below
    // can cover a different period or just the block. Keep these prices out
    // of the range object passed to valuation forms.
    sampleSales,
    sample: basis ? {
      lowest: prices[0],
      middle: prices.slice(Math.floor((prices.length - 1) / 2), Math.floor(prices.length / 2) + 1),
      highest: prices[prices.length - 1],
    } : null,
    change,
    latest: recent[0] || null,
    recent,
    recentScope: block.length ? 'block' : 'street',
    blockCount: block.length,
    streetCount: street.length,
  };
}

// Editable example figures for the 4-room flat in the selling-after-MOP guide.
export const PROCEEDS_DEFAULTS = Object.freeze({ commissionRate: 2, gstRate: 9, legalFees: 2500, hdbFee: 80 });

export function hdbApplicationFee(flatType) {
  return /^(1|2)[ -]ROOM$/i.test(String(flatType).trim()) ? 40 : PROCEEDS_DEFAULTS.hdbFee;
}

// Avoid interpreting an empty input or a partial value as a zero deduction.
export function proceedsInput(value, rate = false, allowCents = false) {
  const text = String(value).trim();
  if (rate) return /^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(text) && Number(text) <= 10 ? Number(text) : NaN;
  if (allowCents && text.includes('.')) {
    const parts = text.match(/^(\d+|\d{1,3}(?:,\d{3})+)?\.(\d{1,2})$/);
    if (!parts) return NaN;
    const cents = Number((parts[1] || '0').replaceAll(',', '') + parts[2].padEnd(2, '0'));
    return Number.isSafeInteger(cents) && Math.round(cents / 100 * 100) === cents ? cents / 100 : NaN;
  }
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return NaN;
  const n = Number(text.replaceAll(',', ''));
  return Number.isSafeInteger(n * 100) ? n : NaN;
}

// Compare loan and CPF balances and subtract fees in whole cents. A one-cent
// shortfall matters, even when the displayed commission is a rounded estimate.
function asCents(amount) {
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || cents / 100 !== amount) throw new RangeError('Check dollars and cents');
  return cents;
}

export function netProceeds({ salePrice, outstandingLoan = 0, cpfRefund = 0, commissionRate = PROCEEDS_DEFAULTS.commissionRate, gstRate = PROCEEDS_DEFAULTS.gstRate, legalFees = PROCEEDS_DEFAULTS.legalFees, hdbFee = PROCEEDS_DEFAULTS.hdbFee }) {
  for (const [label, v] of Object.entries({ salePrice, outstandingLoan, cpfRefund, commissionRate, gstRate, legalFees, hdbFee })) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new RangeError(`${label} must be zero or more`);
  }
  if (commissionRate > 10 || gstRate > 20) throw new RangeError('rate out of range');
  // Keep the four decimal places accepted for rates as integers until the
  // final division. A $350,000 sale at 0.7% plus 9% GST is exactly $2,670.50.
  const rateUnits = Math.round(commissionRate * 10_000);
  const commission = Math.round((salePrice * rateUnits * (100 + gstRate)) / 100_000_000);
  const total = asCents(outstandingLoan) + asCents(cpfRefund) + asCents(commission) + asCents(legalFees) + asCents(hdbFee);
  if (!Number.isSafeInteger(total)) throw new RangeError('Check total deductions');
  return { commission, deductions: total / 100, cash: (asCents(salePrice) - total) / 100 };
}

// The OTP deposit is part of the sale price. It only changes the cash yet to
// come, never the commission base or the proceeds available for a CPF refund.
export function saleBudget({ deposit = 0, flatType, ...terms }) {
  const { salePrice, outstandingLoan = 0, cpfRefund = 0 } = terms;
  const hdbFee = hdbApplicationFee(flatType);
  const result = netProceeds({ ...terms, hdbFee });
  if (!Number.isSafeInteger(salePrice) || salePrice <= 0 ||
      !Number.isSafeInteger(deposit) || deposit < 0 || deposit > Math.min(5000, salePrice)) {
    throw new RangeError('Check the price and deposit');
  }
  // No negative "cash due" estimate where CPF shortfall rules may apply.
  const afterLoan = asCents(salePrice) - asCents(outstandingLoan);
  const review = afterLoan < 0 ? 'loan' : afterLoan < asCents(cpfRefund) ? 'cpf' : null;
  const cash = review ? null : result.cash;
  return { ...result, hdbFee, review, cash, balance: review ? null : (asCents(cash) - asCents(deposit)) / 100 };
}

/** A label for where the range came from, written for the visitor. */
export function basisLabel(range, road) {
  if (!range) return '';
  const where = range.scope === 'block' ? 'in your block' : `along ${road}`;
  const spread = range.count >= 4 ? 'Based on' : 'Lowest to highest of';
  return `${spread} ${range.count} ${flatTypeLabel(range.flatType)} sales ${where}, ${monthLabel(range.startMonth)}–${monthLabel(range.endMonth)} (${range.months} registration months).`;
}

export const flatTypeLabel = (type) => String(type).toLowerCase().replace(' room', '-room');

/** The same sample description accompanies each surface's rounded median. */
export function sampleLabel(range, road) {
  const where = range.scope === 'block' ? 'in your block' : `along ${road}`;
  return `${flatTypeLabel(range.flatType)} · ${range.count} sales ${where} · ${monthLabel(range.startMonth)}–${monthLabel(range.endMonth)} (${range.months} registration months)`;
}
