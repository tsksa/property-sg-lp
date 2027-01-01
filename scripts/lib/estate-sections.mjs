// Detail sections for the /hdb-prices/<town>/ pages (JOE-469 WS1).
//
// 43% of the town pages' Search Console impressions were flat-type queries
// ("tampines 3 room resale flat price"), and about a quarter were "<town> hdb
// for sale", "<town> maisonette" or block and street queries. The template
// answered none of them: no flat-type headings, the word "maisonette" never
// appeared and blocks were not listed. Every figure here is counted from the
// same data.gov.sg rows as the rest of the page — no estimates.
//
// Each section is wrapped in <section data-est="…"> so a test can hold the
// added weight to its budget (see tests/estate-schema.test.mjs).

import { quantile, monthLabel } from './value-card.mjs';
import { sharedSaleLocations, titleCase } from './estate-schema.mjs';
import { monthsBack } from './estate-windows.mjs';

const SQM_TO_SQFT = 10.7639;
const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
// Quartiles are interpolated; "$512,437" would claim a precision the method does not have.
const k1000 = (v) => money(Math.round(v / 1000) * 1000);
const median = (a) => quantile(a, 0.5);
const priceOf = (r) => Number(r.resale_price);
const psfOf = (r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT);
const storeys = (s) => s.toLowerCase().replace(/\b0(\d)/g, '$1'); // "07 TO 09" -> "7 to 9"

// Bytes the detail sections together may add to a town page. With the
// per-type FAQ answers this keeps each page within about 25KB of its size
// before JOE-469; the generator thins the block index to fit.
export const DETAIL_BUDGET = 19 * 1024;
// The rent answers (JOE-503) get their own bytes, so they do not push blocks
// out of the sold-price list.
export const RENT_ANSWER_ALLOWANCE = 1024;
// The buyer shortcuts are larger than the short buyer note they replace. The
// extra is allowed on top, so adding them never drops blocks from the index.
export const BUYER_GUIDE_ALLOWANCE = 768;

export const FLAT_TYPES = ['2 ROOM', '3 ROOM', '4 ROOM', '5 ROOM', 'EXECUTIVE', 'MULTI-GENERATION'];
// A flat type gets its own section, FAQ and hub cell only with this many sales.
export const MIN_TYPE_SALES = 10;

/** '4 ROOM' -> '4-room', 'EXECUTIVE' -> 'Executive'. */
export function typeLabel(ft) {
  const m = ft.match(/^(\d) ROOM$/);
  return m ? `${m[1]}-room` : titleCase(ft);
}
/** Anchor id: '4-room', 'executive'. */
export const typeId = (ft) => typeLabel(ft).toLowerCase();
const article = (label) => (/^[aeiou]/i.test(label) ? 'an' : 'a');

/** Remaining lease in whole years from "61 years 04 months"; null if absent. */
export function remainingYears(r) {
  const y = parseInt(r.remaining_lease, 10);
  return Number.isFinite(y) ? y : null;
}

export const LEASE_BANDS = [
  { label: 'Under 60 years', test: (y) => y < 60 },
  { label: '60 to 79 years', test: (y) => y >= 60 && y < 80 },
  { label: '80 years or more', test: (y) => y >= 80 },
];

/** Share of sales with under 60 and with 80+ years of lease left. */
export function leaseProfile(inWin) {
  const years = inWin.map(remainingYears).filter((y) => y !== null);
  if (!years.length) return { under60: 0, over80: 0 };
  return {
    under60: years.filter((y) => y < 60).length / years.length,
    over80: years.filter((y) => y >= 80).length / years.length,
  };
}

/**
 * Per-flat-type figures from the 12-month rows, for the sections, the FAQ,
 * the description and the hub table. Only types with MIN_TYPE_SALES or more.
 */
export function typeStats(inWin) {
  return FLAT_TYPES.map((ft) => {
    const tx = inWin.filter((r) => r.flat_type === ft && Number.isFinite(priceOf(r)));
    if (tx.length < MIN_TYPE_SALES) return null;
    const prices = tx.map(priceOf);
    const byPrice = [...tx].sort((a, b) => priceOf(a) - priceOf(b) || a.month.localeCompare(b.month));
    return {
      ft,
      label: typeLabel(ft),
      id: typeId(ft),
      n: tx.length,
      med: median(prices),
      p25: quantile(prices, 0.25),
      p75: quantile(prices, 0.75),
      sqm: median(tx.map((r) => Number(r.floor_area_sqm))),
      psf: median(tx.map(psfOf).filter(Number.isFinite)),
      lowest: byPrice[0],
      highest: byPrice[byPrice.length - 1],
      tx,
    };
  }).filter(Boolean);
}

function saleText(r, tx) {
  const price = priceOf(r);
  const sales = tx.filter(row => priceOf(row) === price);
  if (sales.length > 1) return `${money(price)} (${sales.length} sales) at ${sharedSaleLocations(sales)}`;
  return `${money(price)} at Blk ${r.block} ${titleCase(r.street_name)}, storeys ${storeys(r.storey_range)}, ${monthLabel(r.month)}`;
}

function leaseRows(tx) {
  return LEASE_BANDS.map((band) => {
    const inBand = tx.filter((r) => {
      const y = remainingYears(r);
      return y !== null && band.test(y);
    });
    return { band, n: inBand.length, med: inBand.length >= 5 ? median(inBand.map(priceOf)) : null };
  }).filter((row) => row.n);
}

// Compare the displayed town medians again within the same lease bands.
// A larger flat type can have a lower overall median but a higher one in a band.
export function compareTypeLeases({ t, types, window12, listingPaths = {}, esc }) {
  const notes = [];
  const span = `${monthLabel(window12[11])} to ${monthLabel(window12[0])}`;
  for (const [i, ft] of FLAT_TYPES.entries()) {
    if (ft === 'EXECUTIVE') break;
    const small = types.find(r => r.ft === ft);
    const large = types.find(r => r.ft === FLAT_TYPES[i + 1]);
    if (!small || !large || !(small.sqm < large.sqm)) continue;
    const gap = Math.round(small.med) - Math.round(large.med);
    // In Sengkang the overall 4-room to 5-room gap can be smaller than
    // either gap within a lease band. Link to the two underlying tables.
    const comparePair = t === 'Sengkang' && ft === '4 ROOM' && listingPaths[small.id] && listingPaths[large.id]
      && [small, large].every(row => row.tx.every(sale => remainingYears(sale) !== null));
    if (gap <= 0 && !comparePair) continue;
    const bands = leaseRows(small.tx);
    const lines = [];
    for (const a of leaseRows(large.tx)) {
      const b = bands.find(row => row.band === a.band);
      if (a.med === null || b?.med == null) continue;
      const delta = Math.round(a.med) - Math.round(b.med);
      const difference = delta ? `${money(Math.abs(delta))} ${delta > 0 ? 'above' : 'below'}` : 'equal to';
      lines.push(`<p>With ${a.band.label.toLowerCase()} left, the ${large.label} median was ${money(a.med)} (${a.n} sales), ${difference} the ${small.label} median of ${money(b.med)} (${b.n} sales).</p>`);
    }
    const showPair = comparePair && lines.length >= 2;
    if (!lines.length || (!showPair && gap <= 0)) continue;
    const heading = showPair ? 'How do 4-room and 5-room HDB prices compare in Sengkang?'
      : `Were ${large.label} flats cheaper than ${small.label} flats in ${esc(t)}?`;
    const link = row => showPair ? `${listingPaths[row.id]}#by-lease` : `#${row.id}`;
    const longLeases = showPair && [small, large].map(row => row.tx.filter(r => remainingYears(r) >= 80).length);
    const share = (row, n) => `<strong>${Math.round(100 * n / row.n)}%</strong> of <span class="room-label">${row.label}</span> flats (${n} of ${row.n})`;
    const mix = longLeases && longLeases.every(n => n >= 5)
      ? `<p>At least 80 years of lease remained on ${share(small, longLeases[0])} and ${share(large, longLeases[1])}. Size, floor and location also vary.</p>` : '';
    const difference = gap ? `${money(Math.abs(gap))} ${gap > 0 ? 'lower' : 'higher'}` : 'the same';
    notes.push(`  <section data-est="lease" id="compare-${small.id}-${large.id}">
  <h3 style="margin:20px 0 8px">${heading}</h3>
  <p>From ${span}, the <a href="${link(large)}">${large.label} median</a> was <strong>${difference}</strong> ${gap ? 'than' : 'as'} the <a href="${link(small)}">${small.label} median</a> overall.</p>${mix}
  ${lines.join('\n  ')}
  <p class="src">We compare remaining leases at sale only where each flat type had at least 5 sales in the group.</p>
  </section>`);
  }
  return notes.join('\n');
}

function leaseTable(tx) {
  const rows = leaseRows(tx);
  if (rows.filter((row) => row.med !== null).length < 2) return '';
  return `
  <div class="tbl"><table class="mini">
    <thead><tr><th>Lease left at sale</th><th>Median price</th><th>Sales</th></tr></thead>
    <tbody>
      ${rows.map((row) => `<tr><td>${row.band.label}</td><td>${row.med === null ? '–' : money(row.med)}</td><td>${row.n}</td></tr>`).join('\n      ')}
    </tbody>
  </table></div>`;
}

const shortPrice = (v) => (v >= 995000 ? `$${(v / 1e6).toFixed(2)}m` : `$${Math.round(v / 1000)}k`);

// Compare a round budget with all recent 4-room sales in the same town.
const FOUR_ROOM_BUDGETS = new Map([
  ['Bedok', 550000], ['Bishan', 800000], ['Serangoon', 650000],
  ['Bukit Merah', 800000], ['Clementi', 800000], ['Geylang', 800000], ['Kallang/Whampoa', 800000], ['Toa Payoh', 800000],
]);
export const compareFourRoomLeases = t => FOUR_ROOM_BUDGETS.has(t);
const FLOOR_AREA_TOWNS = new Set(['Choa Chu Kang', 'Pasir Ris', 'Punggol']);
const FLOOR_AREA_BUDGET = 700000;
// Sparse 3-month samples in these towns would hide the main comparison.
const SIX_MONTH_TOWNS = new Set(['Bukit Timah', 'Central Area', 'Marine Parade']);
export const recentPriceMonths = t => SIX_MONTH_TOWNS.has(t) ? 6 : 3;
export const compareFloorAreas = t => FLOOR_AREA_TOWNS.has(t) || SIX_MONTH_TOWNS.has(t);
const PRICE_TABLE_FOCUS = new Map([
  ...Array.from(FOUR_ROOM_BUDGETS.keys(), t => [t, '4-room']),
  ...Array.from(FLOOR_AREA_TOWNS, t => [t, '5-room']),
  ...Array.from(SIX_MONTH_TOWNS, t => [t, '4-room']),
  ['Ang Mo Kio', '3-room'],
  ['Bukit Batok', '3-room'],
  ['Bukit Panjang', '4-room'],
  ['Hougang', '3-room'],
  ['Jurong East', '3-room'],
  ['Queenstown', '4-room'],
  ['Jurong West', '5-room'],
  ['Sembawang', '4-room'],
  ['Sengkang', '4-room'],
  ['Tampines', '4-room'],
  ['Woodlands', '5-room'],
  ['Yishun', '3-room'],
]);

export const compareSmallFlats = (t) => t === 'Bukit Batok' || t === 'Hougang' || t === 'Yishun';
// Keep the 3- to 5-room comparison when annual 2-room sales fall below the threshold.
const OPTIONAL_TWO_ROOM_TOWNS = new Set(['Sengkang', 'Tampines', 'Woodlands']);
const BUYER_PRICE_TOWNS = new Set(['Ang Mo Kio', 'Bukit Panjang', 'Jurong East', 'Sembawang', 'Sengkang', 'Tampines',
  ...FOUR_ROOM_BUDGETS.keys(), ...FLOOR_AREA_TOWNS, ...SIX_MONTH_TOWNS]);
export const linkToAskingPrice = t => BUYER_PRICE_TOWNS.has(t) || compareSmallFlats(t) ||
  t === 'Queenstown' || t === 'Jurong West' || t === 'Woodlands';

// "Below $500k" excludes sales at exactly $500k. A zero count needs the
// complete register, including any rows omitted from the published medians.
function tampinesUnderBudget(inWin, window12) {
  // A valid 1-room sale has no published flat-type section.
  const registeredTypes = new Set(['1 ROOM', ...FLAT_TYPES]);
  if (!window12.every(month => inWin.some(r => r.month === month))
    || inWin.some(r => r.town !== 'TAMPINES' || !registeredTypes.has(r.flat_type) || !window12.includes(r.month)
      || !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return '';
  const three = inWin.filter(r => r.flat_type === '3 ROOM');
  const four = inWin.filter(r => r.flat_type === '4 ROOM');
  if (Math.min(three.length, four.length) < MIN_TYPE_SALES) return '';
  const below = rows => rows.filter(r => priceOf(r) < 500000).length;
  const lowest = Math.min(...four.map(priceOf));
  return `
  <p class="lede">From ${monthLabel(window12[11])} to ${monthLabel(window12[0])}, <strong>${below(four)} of ${four.length}</strong> 4-room flats in Tampines sold below $500,000. The lowest 4-room price was ${money(lowest)}. For 3-room flats, <strong>${below(three)} of ${three.length}</strong> sold below $500,000.</p>`;
}

// Both medians use the whole quarter, including sales above the example
// budget. Don't show a split with unknown leases or a thin comparison group.
function fourRoomLeases(t, recent, months) {
  const shorter = [], longer = [];
  for (const sale of recent) {
    const years = remainingYears(sale);
    if (years === null || years < 0) return '';
    (years < 60 ? shorter : longer).push(priceOf(sale));
  }
  if (Math.min(shorter.length, longer.length) < MIN_TYPE_SALES) return '';
  const row = (label, prices) => `<tr><th scope="row">${label}</th><td>${money(median(prices))}</td><td>${prices.length}</td></tr>`;
  return `
  <details class="lease-split"><summary>4-room prices by lease length</summary>
  <div class="tbl"><table class="mini"><caption>All ${recent.length} 4-room sales in ${t}, ${monthLabel(months[2])} to ${monthLabel(months[0])}</caption>
  <thead><tr><th>Years left</th><th>Median</th><th>Sales</th></tr></thead>
  <tbody>${row('Under 60', shorter)}${row('60 or more', longer)}</tbody></table></div>
  <p>Location, floor area and storey can also affect the price.</p></details>`;
}

function medianFloorArea(rows) {
  const values = rows.map(r => Number(r.floor_area_sqm));
  if (values.some(v => !Number.isFinite(v) || v <= 0)) return null;
  return Math.round(median(values) * 10) / 10;
}

function fourRoomProfile(t, recent, months) {
  const area = medianFloorArea(recent);
  if (area === null) return '';
  const years = recent.map(remainingYears);
  let lease = '';
  if (years.every(y => y !== null && y >= 0)) {
    const low = Math.min(...years), high = Math.max(...years);
    lease = ` These flats had ${low === high ? low : low + ' to ' + high} whole years left on the lease at sale.`;
  }
  return `
  <p class="lede">From ${monthLabel(months.at(-1))} to ${monthLabel(months[0])}, the ${recent.length} 4-room flats sold in ${t} had a median floor area of <strong>${area}\u00a0m²</strong>.${lease}</p>`;
}

// Both counts and floor areas describe the same recent, in-budget sales.
function recentBudgetPair(t, months, budget, first, second) {
  const a = medianFloorArea(first.matches), b = medianFloorArea(second.matches);
  const complete = a !== null && b !== null;
  const count = ({ id, matches, total }, area) => {
    const attrs = complete ? ` data-ts-flat="${id}" data-ts-area="${area}"` : '';
    return `<strong${attrs}>${matches.length} of ${total}</strong> <span>${id}</span> flats`;
  };
  const areas = complete
    ? ` Within that budget, the median floor area was ${a}\u00a0m² for <span>${first.id}</span> flats and ${b}\u00a0m² for <span>${second.id}</span> flats.` : '';
  return `
  <p class="lede" data-ts-recent="${budget}">From ${monthLabel(months[2])} to ${monthLabel(months[0])}, ${count(first, a)} and ${count(second, b)} in ${t} sold for ${money(budget)} or less.${areas}</p>`;
}

// Use the same sales for all three medians and the list behind the button.
function annualSample(sales, limit) {
  if (!sales) return null;
  const matches = salesWithinBudget(sales, limit);
  if (matches.length < MIN_TYPE_SALES) return null;
  const area = medianFloorArea(matches);
  const years = matches.map(remainingYears);
  if (area === null || years.some(y => y === null || y < 0)) return null;
  return {
    matches, n: matches.length, total: sales.length, area, lease: median(years),
    price: Math.round(median(matches.map(priceOf))),
  };
}

// Apply one price ceiling to the same lease band in both towns. The shorter
// examples at the top of each page have different budgets and time periods.
const BISHAN_SERANGOON_LIMIT = 750000;
const BISHAN_SERANGOON_AREA = 100;

function fourRoomSample(rows, minArea = 0) {
  const sales = rows.filter(r => r.flat_type === '4 ROOM');
  if (sales.some(r => {
    const years = remainingYears(r);
    const area = Number(r.floor_area_sqm);
    return years === null || years < 0 || years > 99 ||
      (minArea && (!Number.isFinite(area) || area <= 0));
  })) return null;
  const eligible = sales.filter(r => remainingYears(r) >= 60 && (!minArea || Number(r.floor_area_sqm) >= minArea));
  return annualSample(eligible, BISHAN_SERANGOON_LIMIT);
}

export function bishanSerangoonBudgets(bishan, serangoon, latestFullMonth) {
  const b = fourRoomSample(bishan), s = fourRoomSample(serangoon);
  if (!b || !s) return {};
  const large = {
    Bishan: fourRoomSample(bishan, BISHAN_SERANGOON_AREA),
    Serangoon: fourRoomSample(serangoon, BISHAN_SERANGOON_AREA),
  };
  function note(town, here, other, there) {
    const years = `<b data-ts-flat="4-room" data-ts-band="60plus" data-ts-total="${here.total}" data-ts-within="${here.n}" data-ts-median="${here.price}" data-ts-area="${here.area}" data-ts-lease="${here.lease}">60 or more</b>`;
    const slug = other.toLowerCase();
    const space = large.Bishan && large.Serangoon ? `
  <p>Of the flats within budget, <a href="#4-room">${large[town].n} in ${town}</a> and <a href="/hdb-prices/${slug}/#4-room">${large[other].n} in ${other}</a> measured at least ${BISHAN_SERANGOON_AREA} m².</p>` : '';
    return `
  <section data-est="budget" id="${town.toLowerCase()}-budget">
  <h2>4-room flats up to ${money(BISHAN_SERANGOON_LIMIT)}</h2>
  <div data-ts-ceiling="${BISHAN_SERANGOON_LIMIT}">In the year to ${monthLabel(latestFullMonth)}, ${here.n} of ${here.total} ${town} flats with ${years} years left met this budget. Their medians were ${money(here.price)} and ${here.area} m².</div>
  <p>In <a href="/hdb-prices/${slug}/#${slug}-budget">${other}</a>, ${there.n} of ${there.total} met both limits. Medians were ${money(there.price)} and ${there.area} m².</p>${space}
  </section>`;
  }
  return {
    Bishan: note('Bishan', b, 'Serangoon', s),
    Serangoon: note('Serangoon', s, 'Bishan', b),
  };
}

// The three-month example at the top of the page uses a separate window.
export function pasirRisBudget(types, latestFullMonth) {
  const pair = [];
  for (const id of ['4-room', '5-room']) {
    const sample = annualSample(types.find(s => s.id === id)?.tx, FLOOR_AREA_BUDGET);
    if (!sample) return '';
    pair.push({ id, ...sample });
  }
  const [four, five] = pair;
  const gap = Math.abs(five.price - four.price);
  const price = gap ? `Median prices were ${money(gap)} apart.` : 'Both groups had the same median price.';
  const area = five.area > four.area
    ? ` The median 5-room flat had ${Math.round((five.area - four.area) * 10) / 10} m² more floor space.` : '';
  const head = pair.map(r => `<th scope="col" data-ts-flat="${r.id}" data-ts-total="${r.total}" data-ts-within="${r.n}" data-ts-median="${r.price}" data-ts-area="${r.area}" data-ts-lease="${r.lease}">${r.id}</th>`);
  return `
  <div id="pasir-ris-budget" data-ts-ceiling="${FLOOR_AREA_BUDGET}">
    <h3>What did ${money(FLOOR_AREA_BUDGET)} buy in Pasir Ris?</h3>
    <p>In the 12 months to ${monthLabel(latestFullMonth)}, <strong>${four.n} of ${four.total}</strong> 4-room flats and <strong>${five.n} of ${five.total}</strong> 5-room flats sold for ${money(FLOOR_AREA_BUDGET)} or less. ${price}${area}</p>
    <div class="tbl"><table class="mini" aria-label="Pasir Ris flats sold for ${money(FLOOR_AREA_BUDGET)} or less">
      <thead><tr><th scope="col">Median</th>${head.join('')}</tr></thead>
      <tbody>
        <tr><th scope="row">Price</th><td>${money(four.price)}</td><td>${money(five.price)}</td></tr>
        <tr><th scope="row">Floor area</th><td>${four.area} m²</td><td>${five.area} m²</td></tr>
        <tr><th scope="row">Lease left at sale</th><td>${four.lease} years</td><td>${five.lease} years</td></tr>
      </tbody>
    </table></div>
  </div>`;
}

// Split the whole year by lease before applying the ceiling. A buyer can
// then see both the share that fitted the budget and what those homes cost.
export function bukitMerahBudget(types, latestFullMonth, streetName, esc) {
  const sales = types.find(s => s.id === '4-room')?.tx;
  if (!sales || sales.some(r => remainingYears(r) === null || remainingYears(r) < 0)) return null;
  const limit = FOUR_ROOM_BUDGETS.get('Bukit Merah');
  const short = annualSample(sales.filter(r => remainingYears(r) < 60), limit);
  const long = annualSample(sales.filter(r => remainingYears(r) >= 60), limit);
  if (!short || !long) return null;

  function streetExample(group) {
    const counts = new Map();
    for (const { street_name } of group.matches) {
      if (!street_name) return null;
      counts.set(street_name, (counts.get(street_name) || 0) + 1);
    }
    const [road, n] = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0];
    return n >= MIN_TYPE_SALES ? { name: esc(streetName(road)), n } : null;
  }
  const longStreet = streetExample(long), shortStreet = streetExample(short);
  const example = street => street ? `, including ${street.n} on ${street.name}` : '';
  function head(group, band, label, street) {
    const road = street ? ` data-ts-street="${street.name.replaceAll('"', '&quot;')}" data-ts-street-sales="${street.n}"` : '';
    return `<th scope="col" data-ts-flat="4-room" data-ts-band="${band}" data-ts-total="${group.total}" data-ts-within="${group.n}" data-ts-median="${group.price}" data-ts-area="${group.area}" data-ts-lease="${group.lease}"${road}>${label}</th>`;
  }
  return {
    summary: `${long.n} four-room flats sold for ${money(limit)} or less with at least 60 years left.`,
    html: `
  <div id="bukit-merah-budget" data-ts-ceiling="${limit}">
    <h3>Which 4-room flats in Bukit Merah sold for ${money(limit)} or less?</h3>
    <p>In the 12 months to ${monthLabel(latestFullMonth)}, <strong>${short.n + long.n} of ${sales.length}</strong> four-room flats sold for ${money(limit)} or less. Of these, ${long.n} had at least 60 years left on the lease${example(longStreet)}. The other ${short.n} had shorter leases${example(shortStreet)}.</p>
    <div class="tbl"><table class="mini" aria-label="Bukit Merah 4-room flats sold for ${money(limit)} or less">
      <thead><tr><th scope="col">Years left at sale</th>${head(short, 'under60', 'Under 60', shortStreet)}${head(long, '60plus', '60 or more', longStreet)}</tr></thead>
      <tbody>
        <tr><th scope="row">Within budget</th><td>${short.n} of ${short.total}</td><td>${long.n} of ${long.total}</td></tr>
        <tr><th scope="row">Median paid</th><td>${money(short.price)}</td><td>${money(long.price)}</td></tr>
        <tr><th scope="row">Median size</th><td>${short.area} m²</td><td>${long.area} m²</td></tr>
        <tr><th scope="row">Median lease left</th><td>${short.lease} years</td><td>${long.lease} years</td></tr>
      </tbody>
    </table></div>
    <p>Medians cover only the flats sold within budget. Lease length is measured at the time of sale.</p>
  </div>`,
  };
}

// Give buyers a comparison by flat size before the town-wide median. Both
// columns end in the same complete month and pool individual transactions.
export function buyerPriceTable({ t, types, window12, inWin = [], nearStations = false, annualBudget = false, compareByLease = false }) {
  const focus = PRICE_TABLE_FOCUS.get(t);
  if (!focus || window12.length !== 12) return '';
  const includeTwo = compareSmallFlats(t) ||
    (OPTIONAL_TWO_ROOM_TOWNS.has(t) && types.some(row => row.id === '2-room'));
  const months = window12.slice(0, recentPriceMonths(t));
  const recentSalesFor = (type) => type.tx.filter(r => months.includes(r.month));
  const cell = (med, n) => `<td><b>${money(med)}</b><br>${n} sales</td>`;
  const rows = [];
  let example = '';
  let split = '';
  const sizes = includeTwo ? ['2-room', '3-room', '4-room', '5-room'] : ['3-room', '4-room', '5-room'];
  for (const id of sizes) {
    const type = types.find(s => s.id === id);
    if (!type || type.tx.some(r => !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return '';
    const recent = recentSalesFor(type);
    // Keep the annual median for a quieter size outside the main comparison.
    // typeStats already checks the annual count.
    const optionalRecent = id === '2-room' || (id === '3-room' && compareFloorAreas(t));
    if (recent.length < MIN_TYPE_SALES && !optionalRecent) return '';
    const recentCell = recent.length < MIN_TYPE_SALES
      ? `<td>Fewer than<br>${MIN_TYPE_SALES} sales</td>`
      : cell(median(recent.map(priceOf)), recent.length);
    rows.push(`<tr><th scope="row"><a href="#${id}">${id}</a></th>${recentCell}${cell(type.med, type.n)}</tr>`);
    if (id === focus) {
      if (SIX_MONTH_TOWNS.has(t)) {
        example = fourRoomProfile(t, recent, months);
        continue;
      }
      if (t === 'Tampines') {
        example = tampinesUnderBudget(inWin, window12);
        continue;
      }
      if (t === 'Woodlands' || t === 'Sengkang' || FLOOR_AREA_TOWNS.has(t)) {
        const budget = FLOOR_AREA_TOWNS.has(t) ? FLOOR_AREA_BUDGET : t === 'Woodlands' ? 600000 : BUYER_BUDGETS[t][id];
        const other = id === '5-room' ? '4-room' : '3-room';
        const sales = recentSalesFor(types.find(s => s.id === other));
        const smaller = salesWithinBudget(sales, budget);
        const larger = salesWithinBudget(recent, budget);
        if (Math.min(smaller.length, larger.length) < MIN_TYPE_SALES) continue;
        example = recentBudgetPair(t, months, budget,
          { id: other, matches: smaller, total: sales.length },
          { id, matches: larger, total: recent.length });
        continue;
      }
      const budget = FOUR_ROOM_BUDGETS.get(t) ?? BUYER_BUDGETS[t][id];
      if (compareFourRoomLeases(t)) split = fourRoomLeases(t, recent, months);
      const matches = salesWithinBudget(recent, budget);
      if (matches.length < MIN_TYPE_SALES) continue;
      const years = matches.map(remainingYears);
      let lease = '';
      if (years.every(y => y !== null && y >= 0)) {
        if (t === 'Ang Mo Kio' || t === 'Jurong East') {
          const low = Math.min(...years), high = Math.max(...years);
          lease = ` Those flats had ${low === high ? low : low + ' to ' + high} whole years left on the lease at sale.`;
        } else if (compareFourRoomLeases(t) || ['Yishun', 'Hougang', 'Bukit Panjang'].includes(t)) {
          const longer = years.filter(y => y >= 60).length;
          lease = longer
            ? ` Of those, ${longer} had at least 60 years left on the lease.`
            : ` All ${matches.length} had under 60 years left on the lease.`;
        }
      }
      const stations = nearStations && {
        'Jurong East': ' <a href="#jurong-east-mrt">Compare 12 months of 3-room sales near Jurong East and Chinese Garden MRT</a>.',
        Queenstown: ' <a href="#queenstown-mrt">See 12 months of 4-room sales near Queenstown MRT</a>.',
        Sembawang: ' <a href="#sembawang-mrt">Compare 12-month prices near Sembawang and Canberra MRT</a>.',
      }[t];
      example = `
  <p class="lede">From ${monthLabel(months[2])} to ${monthLabel(months[0])}, <strong>${matches.length} of ${recent.length}</strong> ${id} flats in ${t} sold for ${money(budget)} or less.${lease}${stations || ''}</p>`;
    }
  }
  if (annualBudget && t === 'Pasir Ris') {
    example += `
  <a class="est-sell-alt" href="#pasir-ris-budget">Compare 12 months of sales up to ${money(FLOOR_AREA_BUDGET)}</a>`;
  }
  if (annualBudget && t === 'Bukit Merah') {
    example += `
  <a class="est-sell-alt" href="#bukit-merah-budget">Compare 12 months of 4-room sales by lease</a>`;
  }
  if (annualBudget && (t === 'Bishan' || t === 'Serangoon')) {
    example += `
  <a class="est-sell-alt" href="#${t.toLowerCase()}-budget">Compare Bishan and Serangoon at ${money(BISHAN_SERANGOON_LIMIT)}</a>`;
  }
  const compare = compareByLease ? '\n  <a class="est-sell-alt" href="#compare-4-room-5-room">4-room vs 5-room by lease</a>' : '';
  const hasJumbo = inWin.filter((r) => r.flat_model === ADJOINED_MODEL).length >= MIN_MODEL_SALES;
  const check = linkToAskingPrice(t) ? `\n  <a class="est-sell-alt"${hasJumbo ? ' style="margin-right:1em"' : ''} href="#for-sale">Check an asking price</a>` : '';
  const bedroom = oneBedroomAlternative(t, types, inWin, window12)
    ? '\n  <a class="est-sell-alt" href="#one-bedroom">Which flat has one bedroom?</a>' : '';
  const jumbo = hasJumbo ? '\n  <a class="est-sell-alt" href="#maisonettes">Jumbo flats</a>' : '';
  return `<div class="tbl" id="medians"><table class="mini">
    <caption>Median prices to ${monthLabel(months[0])}</caption>
    <thead><tr><th scope="col">Flat type</th><th scope="col">${months.length} months</th><th scope="col">12 months</th></tr></thead>
    <tbody>
      ${rows.join('\n      ')}
    </tbody>
  </table></div>${example}${split}${compare}
  <a class="est-sell-alt" href="#town-ranks">Town rankings</a>${check}${bedroom}${jumbo}`;
}

// Match the landing page to the flat types buyers are comparing. Use only
// published medians and fall back to the usual copy in sparse months.
export function buyerSearchCopy({ t, types, latestFullMonth, models, n, nearStations, annualBudget, leaseBudget }) {
  const byId = new Map(types.map(row => [row.id, row.med]));
  // The shared price links read this window and the compact 4-room figure.
  const period = `(${n.toLocaleString('en-SG')} sales, 12 months to ${monthLabel(latestFullMonth)})`;
  const two = byId.get('2-room');
  const three = byId.get('3-room');
  const four = byId.get('4-room');
  const five = byId.get('5-room');
  if (t === 'Bukit Merah' && leaseBudget && four) {
    return {
      title: 'Bukit Merah HDB Resale Prices by Lease | PropertySG',
      desc: `Bukit Merah HDB medians ${period}. 4-room ${shortPrice(four)}. ${leaseBudget.summary}`,
    };
  }
  if (t === 'Pasir Ris' && annualBudget && four && five) {
    return {
      title: 'Pasir Ris 4-Room vs 5-Room HDB Resale Prices | PropertySG',
      desc: `Pasir Ris HDB medians ${period}. 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}. Compare sizes and leases of flats sold for ${money(FLOOR_AREA_BUDGET)} or less.`,
    };
  }
  if ((t === 'Bukit Batok' || t === 'Hougang' || OPTIONAL_TWO_ROOM_TOWNS.has(t)) && two && three && four && five) {
    return {
      title: `${t} 2- to 5-Room HDB Resale Prices | PropertySG`,
      desc: `${t} HDB medians ${period}. 2-room ${shortPrice(two)}, 3-room ${shortPrice(three)}, 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}.`,
    };
  }
  if (t === 'Jurong East' && three && four && five && nearStations) {
    return {
      title: 'Jurong East HDB Resale Prices by Type and MRT | PropertySG',
      desc: `Jurong East HDB medians ${period}. 3-room ${shortPrice(three)}, 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}. Compare Jurong East and Chinese Garden MRT.`,
    };
  }
  if (t === 'Sembawang' && four && five && nearStations) {
    return {
      title: 'Sembawang HDB Resale Prices by Type and MRT | PropertySG',
      desc: `Sembawang HDB medians ${period}. 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}. Compare prices near Sembawang and Canberra MRT.`,
    };
  }
  if ((t === 'Jurong West' || t === 'Woodlands' || BUYER_PRICE_TOWNS.has(t)) && three && four && five) {
    return {
      title: `${t} 3- to 5-Room HDB Resale Prices | PropertySG`,
      desc: `${t} HDB medians ${period}. 3-room ${shortPrice(three)}, 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}. Compare recent sales by block.`,
    };
  }
  if (t === 'Queenstown' && four && three) {
    return {
      title: 'Queenstown HDB Resale Prices by Block and Type | PropertySG',
      desc: `Queenstown HDB medians ${period}. 3-room ${shortPrice(three)}, 4-room ${shortPrice(four)}. Compare prices by street and remaining lease.`,
    };
  }
  const model = models.find(row => row.model === 'Maisonette');
  if (t === 'Yishun' && four && five && model) {
    const price = median(model.tx.map(priceOf));
    if (two && three) {
      return {
        title: 'Yishun 2- to 5-Room HDB and Maisonette Prices | PropertySG',
        desc: `Yishun HDB medians ${period}. 2-room ${shortPrice(two)}, 3-room ${shortPrice(three)}, 4-room ${shortPrice(four)}, 5-room ${shortPrice(five)}. Maisonette ${shortPrice(price)}.`,
      };
    }
    return {
      title: 'Yishun 5-Room HDB and Maisonette Prices | PropertySG',
      desc: `Yishun HDB medians ${period}. Maisonette ${shortPrice(price)}, 5-room ${shortPrice(five)}, 4-room ${shortPrice(four)}. Compare recent sales by block.`,
    };
  }
  return null;
}

// Keep the draft limited to the public town and flat type. Buyers choose
// whether to add their listing link in WhatsApp.
export function priceCheck(t, id, listingPath) {
  const prompts = {
    'Jurong West': {
      '3-room': 'Check the remaining lease against other 3-room flats on the same street.',
      '5-room': 'Compare the floor area and storey with other 5-room flats in the same block.',
    },
    Queenstown: { '4-room': 'Compare flats by size, storey and remaining lease.' },
    Yishun: {
      '5-room': 'Compare 5-room flats with a similar floor area and lease before making an offer.',
      maisonette: 'For a maisonette, compare other two-level homes before using the wider Executive median.',
    },
  };
  const hint = prompts[t]?.[id];
  if (!hint) return '';
  const home = id === 'maisonette' ? 'maisonette' : `${id} flat`;
  const listings = listingPath
    ? `<a class="est-sell-alt" href="${listingPath}#for-sale">Where to find ${home}s for sale</a><br>` : '';
  const message = encodeURIComponent(`Hi Joe, I’m considering a ${home} in ${t}. Could you check the asking price against recent sales? I can share the listing link.`);
  const location = 'estate_' + id.replace('-', '_');
  return `
  <p>${listings}${hint} <a class="est-sell-alt" href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" data-cta-location="${location}" data-lead-type="hdb_buyer">Ask Joe about this ${home} on WhatsApp</a></p>`;
}

// Round example budgets, not asking prices or affordability limits. Count
// from the same rolling window and flat type as the median just above.
const BUYER_BUDGETS = {
  'Ang Mo Kio': { '3-room': 400000 },
  'Bukit Batok': { '2-room': 350000, '3-room': 400000 },
  'Bukit Panjang': { '4-room': 550000 },
  'Choa Chu Kang': { '3-room': 400000 },
  Hougang: { '3-room': 450000 },
  'Jurong East': { '3-room': 400000 },
  'Jurong West': { '3-room': 400000, '5-room': 600000 },
  Queenstown: { '3-room': 500000, '4-room': 1000000 },
  Sembawang: { '3-room': 500000, '4-room': 550000, '5-room': 600000 },
  Sengkang: { '3-room': 500000, '4-room': 550000 },
  Woodlands: { '3-room': 400000 },
  Yishun: { '2-room': 350000, '3-room': 400000 },
};

export function buyerBudget(town, id) {
  return BUYER_BUDGETS[town]?.[id];
}

// Group exact sale prices once per refresh. Towns with unpublished samples
// contribute to Singapore totals without adding a link or town-level result.
export function budgetSales({ inWin, indexRows, latestFullMonth, types }) {
  const towns = new Map(indexRows.map(row => [row.town, row]));
  const sales = {};
  for (const ft of types) {
    const records = inWin.filter(row => row.flat_type === ft);
    if (records.length < MIN_TYPE_SALES || records.some(r => {
      const years = remainingYears(r);
      return !r.town || !Number.isFinite(priceOf(r)) || priceOf(r) <= 0 || years === null || years < 0;
    })) continue;
    const groups = new Map();
    for (const r of records) {
      const price = priceOf(r);
      const years = remainingYears(r);
      const row = towns.get(titleCase(r.town));
      const town = row?.types[ft] ? row : null;
      if (!groups.has(town)) groups.set(town, new Map());
      const prices = groups.get(town);
      const bin = prices.get(price) || [price, 0, 0];
      bin[1]++;
      if (years >= 60) bin[2]++;
      prices.set(price, bin);
    }
    sales[typeId(ft)] = [...groups].map(([town, prices]) => ({
      town: town?.town || null,
      slug: town?.s || null,
      prices: [...prices.values()].sort((a, b) => a[0] - b[0]),
    }));
  }
  return { to: latestFullMonth, sales };
}

export function budgetFinder({ sales, latestFullMonth, totals, selected, example = 550000 }) {
  if (!sales || (selected && (!sales[typeId(selected)] || !totals[selected]))) return '';
  const options = FLAT_TYPES.filter(ft => sales[typeId(ft)] && totals[ft])
    .map(ft => `            <option value="${typeId(ft)}" data-count="${totals[ft].n}"${ft === (selected ?? '4 ROOM') ? ' selected' : ''}>${typeLabel(ft)}</option>`);
  if (!options.length) return '';
  return `
    <div class="budget-finder" hidden data-month="${latestFullMonth}" data-period="${monthLabel(latestFullMonth)}" data-min="${MIN_TYPE_SALES}">
      <form aria-label="Compare recorded sales by budget" autocomplete="off" novalidate>
        <label for="budget-type">Flat type
          <select id="budget-type">
${options.join('\n')}
          </select>
        </label>
        <label for="budget-price">Maximum price (S$)
          <input id="budget-price" type="text" inputmode="decimal" placeholder="e.g. ${example.toLocaleString('en-SG')}" required aria-describedby="budget-error">
        </label>
        <button type="submit" aria-controls="budget-result">Compare towns</button>
      </form>
      <p id="budget-error" role="alert"></p>
      <div id="budget-result">
        <p role="status" aria-atomic="true"></p>
        <div class="budget-matches" hidden>
          <p>Choose a town for recent sales. The last column counts sales within budget with at least 60 years left on the lease.</p>
          <div class="tbl">
            <table role="table" aria-label="Sales at or below your price">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Town</th><th role="columnheader" scope="col" data-rank="matched">In budget</th><th role="columnheader" scope="col" data-rank="long" aria-label="In budget with at least 60 years left on the lease">60+ yrs left</th></tr></thead>
              <tbody role="rowgroup"></tbody>
            </table>
          </div>
        </div>
        <p class="budget-next" hidden><button type="button">Change price</button> <a href="/buy/#resale-listings">Check current listings</a></p>
      </div>
    </div>
    <dialog id="budget-sales" aria-labelledby="budget-sales-heading" aria-describedby="budget-sales-period">
      <div class="budget-dismiss"><button type="button" data-dismiss>Close</button></div>
      <h3 id="budget-sales-heading"></h3>
      <p id="budget-sales-period"></p>
      <p role="status" aria-atomic="true" tabindex="-1"></p>
      <ul></ul>
      <div class="budget-pages" hidden>
        <button type="button" data-prev>Previous</button>
        <button type="button" data-next>Next</button>
      </div>
      <p><a data-town-sales href="/hdb-prices/#compare-towns">Compare sales across towns</a></p>
    </dialog>
    <script type="module" src="/assets/hdb-budget.mjs"></script>`;
}

// Use every transaction in the national denominator, including towns too
// small to show separately. Only link to published flat-type sections.
export function budgetTables({ inWin, indexRows, latestFullMonth, DATASET, esc, salesByType, totals }) {
  const scenarios = [['3 ROOM', 400000], ['2 ROOM', 350000], ['4 ROOM', 550000], ['5 ROOM', 600000]];
  const count = n => n.toLocaleString('en-SG');
  const panels = [];
  let example = '';
  for (const [ft, budget] of scenarios) {
    const sales = inWin.filter(r => r.flat_type === ft);
    if (sales.some(r => !r.town || !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) continue;
    const matches = sales.filter(r => priceOf(r) <= budget);
    if (matches.some(r => remainingYears(r) === null)) continue;
    const totals = new Map();
    let withLease = 0;
    for (const r of matches) {
      const town = titleCase(r.town);
      const row = totals.get(town) || { n: 0, long: 0 };
      row.n++;
      if (remainingYears(r) >= 60) { row.long++; withLease++; }
      totals.set(town, row);
    }
    const ranked = indexRows.filter(row => row.types[ft] && totals.get(row.town)?.n >= MIN_TYPE_SALES)
      .map(({ town, s, types }) => ({ town, s, total: types[ft].n, ...totals.get(town) }))
      .sort((a, b) => b.n - a.n || a.town.localeCompare(b.town));
    if (ranked.length < 2) continue;
    const towns = ranked.filter((row, i) => i < 6 || row.n === ranked[5].n);
    const first = towns[0];
    if (ft === '4 ROOM' && first.n > towns[1].n) {
      example = 'In the 12 months to ' + monthLabel(latestFullMonth) + ', ' + count(matches.length) +
        ' 4-room flats sold for ' + money(budget) + ' or less. ' + esc(first.town) +
        ' had the most sales at that price or below (' + count(first.n) + ').';
    }
    // The lease leader may fall outside the six rows ranked by all sales.
    // Check every town, including those omitted from the table, before naming it.
    const longer = ranked.reduce((a, b) => b.long > a.long ? b : a);
    let comparison = '';
    if (longer.long >= MIN_TYPE_SALES && longer.long > first.long &&
        [...totals.values()].filter(row => row.long >= longer.long).length === 1) {
      const contrast = first.long === 0
        ? ` All ${count(first.n)} sales within budget in ${esc(first.town)} had under 60 years left.` : '';
      comparison = `
    <p>${esc(longer.town)} had the most ${typeLabel(ft)} sales at ${money(budget)} or less with at least 60 years left on the lease (${count(longer.long)} of ${count(withLease)} nationwide).${contrast}</p>`;
    }
    const label = `${typeLabel(ft)} flats at ${money(budget)} or less`;
    if (ft === '3 ROOM') {
      comparison += '\n    <p><a href="/hdb-prices/3-room-flat-prices.html#budget-by-lease">Compare 3-room prices with at least 60 years left</a></p>';
    } else if (ft === '2 ROOM' && twoRoomSpace(sales)?.median) {
      comparison += `\n    <p><a href="/hdb-prices/2-room-flat-prices.html#space-and-lease">Compare 2-room sales up to ${money(TWO_ROOM_SPACE.upper)} with ${TWO_ROOM_SPACE.area}+ m² and 60+ years left</a></p>`;
    }
    const rows = towns.map(row => `      <tr data-slug="${row.s}" data-total="${row.total}" data-matched="${row.n}" data-long="${row.long}"><td class="l"><a href="/hdb-prices/${row.s}/#${typeId(ft)}">${esc(row.town)}</a></td><td>${count(row.n)} of ${count(row.total)}</td><td>${count(row.long)}</td></tr>`);
    panels.push(`    <details class="blk"${panels.length ? '' : ' open'}>
    <summary>${label}</summary>
    <p>In the 12 months to ${monthLabel(latestFullMonth)}, <strong>${count(matches.length)} of ${count(sales.length)}</strong> ${typeLabel(ft)} flats in Singapore sold for ${money(budget)} or less. Of those, <strong>${count(withLease)}</strong> had at least 60 years left on the lease at sale.</p>
    <div class="tbl"><table class="mini" aria-label="${label}" data-budget-example="${typeId(ft)}" data-limit="${budget}">
      <thead><tr><th scope="col">Town</th><th scope="col">In budget</th><th scope="col" aria-label="Of those in budget, at least 60 years left">60+ yrs left</th></tr></thead>
      <tbody>
${rows.join('\n')}
      </tbody>
    </table></div>${comparison}
    </details>`);
  }
  if (!panels.length) return '';
  return `  <section id="resale-budgets">
    <h2>Which towns had the most HDB resale flats within budget?</h2>
    <p>${example || 'Compare recorded sales in the 12 months to ' + monthLabel(latestFullMonth) + '.'}</p>${budgetFinder({ sales: salesByType, latestFullMonth, totals })}
    <h3>Examples by flat type</h3>
    <p>The last column counts flats within budget that had at least 60 years left on the lease at sale.</p>
${panels.join('\n')}
    <p>We ranked towns by the number of <a href="https://data.gov.sg/datasets/${DATASET}/view">registered HDB sales</a> within each budget. These examples show the top six towns, including ties. Towns need at least ${MIN_TYPE_SALES} qualifying sales to appear.</p>
    <p><a href="/buy/#resale-listings">Check current listings and compare leases</a> before making an offer.</p>
  </section>`;
}

// Match the 45 m² split on the two-room detail pages. Lease means whole
// years left at sale. Both amounts are examples, not eligibility limits.
export const TWO_ROOM_SPACE = { area: 45, lower: 350000, upper: 400000 };

export function twoRoomSpace(tx) {
  const { area, lower, upper } = TWO_ROOM_SPACE;
  if (tx.some(r => {
    const size = Number(r.floor_area_sqm);
    const years = remainingYears(r);
    return !Number.isFinite(size) || size <= 0 || !Number.isFinite(priceOf(r)) || priceOf(r) <= 0 ||
      years === null || years < 0 || years > 99;
  })) return null;
  const within = tx.filter(r => priceOf(r) <= upper);
  const comparable = tx.filter(r => Number(r.floor_area_sqm) >= area && remainingYears(r) >= 60);
  const matches = comparable.filter(r => priceOf(r) <= upper);
  return {
    within: within.length, comparable, matches,
    median: matches.length >= MIN_TYPE_SALES ? Math.round(median(matches.map(priceOf))) : null,
    lowerTotal: tx.filter(r => priceOf(r) <= lower).length,
    lowerMatches: matches.filter(r => priceOf(r) <= lower).length,
  };
}

function fourRoomExample(t, { id, tx }) {
  if (id !== '4-room' || (t !== 'Bishan' && t !== 'Serangoon')) return '';
  const area = BISHAN_SERANGOON_AREA, limit = BISHAN_SERANGOON_LIMIT;
  const sample = fourRoomSample(tx, area);
  if (!sample) return '';
  return `
  <p><span data-ts-area="${area}" data-ts-limit="${limit}" data-ts-matches="${sample.n}" data-ts-total="${sample.total}" data-ts-median="${sample.price}">Of ${sample.total} 4-room flats in ${t} with at least ${area} m² and 60 or more years left on the lease at sale, <strong>${sample.n} sold for ${money(limit)} or less</strong>. Their median price was ${money(sample.price)}.</span></p>`;
}

function twoRoomExample(t, { id, tx }, esc) {
  if (id !== '2-room') return '';
  const sample = twoRoomSpace(tx);
  if (!sample?.median) return '';
  const { area, upper } = TWO_ROOM_SPACE;
  const count = sample.matches.length;
  return `
  <p><span data-ts-area="${area}" data-ts-limit="${upper}" data-ts-matches="${count}" data-ts-total="${sample.comparable.length}" data-ts-median="${sample.median}">Of ${sample.comparable.length} 2-room flats in ${esc(t)} with at least ${area} m² and 60 years left on the lease at sale, <strong>${count} sold for ${money(upper)} or less</strong>. Their median was ${money(sample.median)}.</span> <a href="/hdb-prices/2-room-flat-prices.html#space-and-lease">Compare towns</a>.</p>`;
}

function salesWithinBudget(tx, budget) {
  if (tx.some(r => !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return [];
  return tx.filter(r => priceOf(r) <= budget);
}

// Narrow the larger flat's price and lease example using HDB's storey bands.
// Report counts only when the final sample still meets the publication floor.
function spaceExample(t, id, budget, matches) {
  const area = t === 'Jurong West' && id === '5-room' ? 120 : t === 'Queenstown' && id === '4-room' ? 90 : 0;
  if (!area) return '';
  const floor = 7;
  const leased = matches.filter(r => remainingYears(r) >= 60);
  const roomy = leased.filter(r => Number(r.floor_area_sqm) >= area);
  const bands = roomy.map(r => /^(\d+) TO (\d+)$/.exec(r.storey_range));
  if (bands.some(b => !b || Number(b[1]) < 1 || Number(b[1]) > Number(b[2]))) return '';
  const count = bands.filter(b => Number(b[1]) >= floor).length;
  if (count < MIN_TYPE_SALES) return '';
  return `<span data-ts-area="${area}" data-ts-storey="${floor}" data-ts-matches="${count}"><strong>At least ${area} m² on storey ${floor} or higher?</strong> Of ${leased.length} ${id} flats sold for up to ${money(budget)} with at least 60 years left, ${roomy.length} met the size limit and ${count} met both.</span>`;
}

// At the town's highest example budget, compare the next smaller flat type
// at that same price cap. Its own example may use a different budget.
function sizeComparison({ t, id, budget, tx, matches, types, esc }) {
  if (budget !== Math.max(...Object.values(BUYER_BUDGETS[t]))) return null;
  const smaller = { '3-room': '2-room', '4-room': '3-room', '5-room': '4-room' }[id];
  const other = types.find(s => s.id === smaller);
  if (!other?.tx) return null;
  const alternatives = salesWithinBudget(other.tx, budget);
  if (alternatives.length < MIN_TYPE_SALES) return null;

  function describe(rows, all) {
    const area = medianFloorArea(rows);
    const years = rows.map(remainingYears);
    if (years.some(y => y === null || y < 0) || area === null) return null;
    const leased = rows.filter((_, i) => years[i] >= 60);
    const long = leased.length;
    // The sales buttons apply the lease filter first, then the price ceiling.
    // The fallback below compares all sales within budget when either sample is small.
    return {
      area, count: long === rows.length ? `all ${long}` : `${long} of ${rows.length}`,
      leased, total: all.filter(r => remainingYears(r) >= 60).length,
    };
  }
  const small = describe(alternatives, other.tx);
  const large = describe(matches, tx);
  if (!small || !large) return null;
  const question = `<strong>${smaller} or ${id} for up to ${money(budget)}?</strong>`;
  if (Math.min(small.leased.length, large.leased.length) >= MIN_TYPE_SALES) {
    const space = spaceExample(t, id, budget, matches);
    const showRate = smaller === '2-room' && compareSmallFlats(t);
    const figures = showRate
      ? 'Total price, area and price per square foot (psf) are separate medians for those sales.'
      : 'Prices and areas are medians for those sales.';
    // Calculate each sale's rate before taking the median. Price and area
    // medians can come from different flats.
    const line = ({ leased, total }) => {
      const count = `(${leased.length} of ${total})`;
      const values = `<b>${money(median(leased.map(priceOf)))}</b> · ${medianFloorArea(leased)} m²`;
      return showRate
        ? `${count}<br>${values} · ${money(median(leased.map(psfOf)))}\u00a0psf`
        : `${count} · ${values}`;
    };
    const street = large.leased.length < matches.length ? leadingStreets(large.leased, esc) : null;
    const where = !street ? '' : street.tied
      ? `<br>${street.label} tied for the most with ${street.count} of those ${id} sales each.`
      : `<br>${street.label} had ${street.count} of those ${large.leased.length} ${id} sales.`;
    return [
      question,
      `<span data-ts-budget="${budget}" data-ts-types="${smaller} ${id}">The counts show how many flats with at least 60 years left sold within budget. ${figures}<br><a href="#${smaller}">${smaller}</a> ${line(small)}<br>${id} ${line(large)}${where}</span>${showRate ? '<br>' : ''}`,
      ...(space ? [space] : []),
    ];
  }
  return [
    question,
    `For <a href="#${smaller}">${smaller} flats</a>, the median floor area was ${small.area}\u00a0sqm and ${small.count} had at least 60 years left on the lease.`,
    `For ${id} flats, the median was ${large.area}\u00a0sqm and ${large.count} had at least 60 years left.`,
  ];
}

function leadingStreets(rows, esc) {
  const streets = new Map();
  for (const { street_name } of rows) {
    if (!street_name) return null;
    streets.set(street_name, (streets.get(street_name) || 0) + 1);
  }
  const count = Math.max(0, ...streets.values());
  if (count < MIN_TYPE_SALES) return null;
  const names = [...streets].filter(([, n]) => n === count)
    .map(([name]) => titleCase(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { label: esc(new Intl.ListFormat('en-SG').format(names)), count, tied: names.length > 1 };
}

export function budgetExample(t, { id, tx }, latestFullMonth, esc, types = []) {
  const budget = buyerBudget(t, id);
  if (!budget) return '';
  const matches = salesWithinBudget(tx, budget);
  if (matches.length < MIN_TYPE_SALES) return '';
  const comparison = sizeComparison({ t, id, budget, tx, matches, types, esc });
  const leases = matches.map(remainingYears);
  const short = leases.filter(y => y !== null && y < 60).length;
  const leaseNote = leases.includes(null) ? '' : short === matches.length
    ? ' All had under 60 years left on the lease at sale.'
    : ` Of those, ${matches.length - short} had at least 60 years left on the lease at sale.`;
  const street = leadingStreets(matches, esc);
  const streetNote = !street ? '' : street.tied
    ? ` ${street.label} tied for the most with ${street.count} sales each.`
    : ` ${street.label} accounted for ${street.count} of the ${matches.length}.`;
  // These counts cover all leases, independently of any 60+ comparison below.
  const sample = id === '3-room' && ['Ang Mo Kio', 'Choa Chu Kang', 'Sembawang'].includes(t) && annualSample(tx, budget);
  const attrs = sample
    ? ` data-ts-flat="${id}" data-ts-total="${tx.length}" data-ts-within="${matches.length}" data-ts-median="${sample.price}" data-ts-area="${sample.area}" data-ts-lease="${sample.lease}"` : '';
  const paragraphs = [
    `<strong${attrs}>How many ${id} flats in ${esc(t)} sold for ${money(budget)} or less?</strong> ${matches.length} of ${tx.length} in the 12 months to ${monthLabel(latestFullMonth)}.${comparison ? '' : leaseNote}${streetNote}`,
    ...(comparison || []),
  ];
  if (id === '3-room' && budget === 400000) {
    paragraphs[paragraphs.length - 1] += '<br><a class="est-sell-alt" href="/hdb-prices/3-room-flat-prices.html#budget-by-lease">3-room sales by town (60+ years)</a><br>';
  }
  paragraphs[paragraphs.length - 1] += ' <a href="/buy/#resale-listings">Compare listings and leases</a>.';
  const lines = paragraphs.map(p => `<p>${p}</p>`);
  if (sample) lines[0] = `<div data-ts-ceiling="${budget}">${lines[0]}</div>`;
  return `\n  ${lines.join('\n  ')}`;
}

// Hougang Central is a street in the register. Its 3-room sample can be
// too small for a median, so show the number of sales on each street.
function hougangStreetCounts(sales) {
  if (sales.some(s => !s.street_name)) return '';
  const central = sales.filter(s => s.street_name === 'HOUGANG CTRL').length;
  const avenue = sales.filter(s => s.street_name === 'HOUGANG AVE 8').length;
  if (avenue < MIN_TYPE_SALES) return '';
  return `
  <p>HDB recorded ${central} of these sales on Hougang Central (HOUGANG CTRL) and ${avenue} on Hougang Ave 8.</p>`;
}

// typeStats excludes 1-room flats and thin samples. Check the full town
// register before reporting no sales or linking to the two-room alternative.
function oneBedroomAlternative(t, types, inWin, window12) {
  if (!['Woodlands', 'Yishun'].includes(t) || window12.length !== 12) return null;
  const months = monthsBack(12, `${window12[0]}-01T12:00:00`);
  if (!months.every((month, i) => month === window12[i] && inWin.some(r => r.month === month))) return null;
  const town = t.toUpperCase();
  if (inWin.some(r => r.town !== town || !months.includes(r.month)
    || r.flat_type === '1 ROOM' || !FLAT_TYPES.includes(r.flat_type))) return null;
  return types.find(s => s.id === '2-room');
}

/**
 * One section per flat type with MIN_TYPE_SALES sales, headed the way people
 * search ("How much is a 4-room HDB resale flat in Yishun?").
 */
export function flatTypeSections({ t, types, window12, esc, recent = 3, notes = {}, inWin = [], detailLinks = {}, stationLinks = {}, listingPaths = {} }) {
  const span = `${monthLabel(window12[window12.length - 1])}–${monthLabel(window12[0])}`;
  const two = oneBedroomAlternative(t, types, inWin, window12);
  const smallFlatNote = two ? `  <section data-est="layout" id="one-bedroom">
  <h2>Did any <span>1-room</span> flats sell in ${esc(t)}?</h2>
  <p>HDB recorded no 1-room resales in ${esc(t)} from ${monthLabel(window12[11])} to ${monthLabel(window12[0])}.</p>
  <p><a href="https://www.hdb.gov.sg/buying-a-flat/bto-sbf-and-open-booking-of-flats/finding-a-new-flat/types-of-flats">HDB’s 2-room layout</a> has one bedroom and a living area. Check the flat’s floor plan before viewing.</p>
  <div class="est-sell-actions">
    <a class="est-sell-alt" href="#2-room">See ${two.n} 2-room sales</a>
    <a class="est-sell-alt" href="/buy/#resale-listings">Find current listings</a>
  </div>
  </section>\n` : '';
  return types.map((s) => {
    const range = priceOf(s.lowest) === priceOf(s.highest)
      ? `All ${s.n} sales were at ${money(priceOf(s.lowest))}.`
      : `Lowest: ${saleText(s.lowest, s.tx)}. Highest: ${saleText(s.highest, s.tx)}.`;
    const latest = [...s.tx]
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, recent)
      .map((r) => `<tr><td>${r.month}</td><td class="l">Blk ${esc(r.block)} ${esc(titleCase(r.street_name))}</td><td>${esc(storeys(r.storey_range))}</td><td>${money(priceOf(r))}</td></tr>`)
      .join('\n      ');
    const section = `  <section data-est="type" id="${s.id}">
  <h2>How much is ${article(s.label)} ${s.label} HDB resale flat in ${esc(t)}?</h2>
  <p>${article(s.label) === 'an' ? 'An' : 'A'} ${s.label} resale flat in ${esc(t)} sold for a median <strong>${money(s.med)}</strong> (${Math.round(s.sqm)} sqm, ${s.n.toLocaleString('en-SG')} sales, ${span}). Half sold between ${k1000(s.p25)} and ${k1000(s.p75)}; the median was $${Math.round(s.psf)} psf.${stationLinks[s.id] || ''}</p>${priceCheck(t, s.id, listingPaths[s.id])}${t === 'Hougang' && s.id === '3-room' ? hougangStreetCounts(s.tx) : ''}${budgetExample(t, s, window12[0], esc, types)}${twoRoomExample(t, s, esc)}${fourRoomExample(t, s)}
  <p class="src">${esc(range)}</p>${detailLinks[s.id] ? `
  ${detailLinks[s.id]}` : `${leaseTable(s.tx)}
  <div class="tbl"><table class="mini">
    <thead><tr><th>Month</th><th class="l">Recent sale</th><th>Storey</th><th>Price</th></tr></thead>
    <tbody>
      ${latest}
    </tbody>
  </table></div>`}${notes[s.id] || ''}
  </section>`;
    if (s.id === '2-room' && smallFlatNote) return smallFlatNote + section;
    // Leave room for the price comparison without dropping block rows.
    if (t === 'Hougang' && notes['4-room']) return section.replace(/\n +(?=<)/g, '\n');
    const compactTables = notes['4-room'] && ['Queenstown', 'Bishan', 'Serangoon', 'Kallang/Whampoa'].includes(t);
    return compactTables || t === 'Queenstown' || t === 'Choa Chu Kang' || section.includes('data-ts-budget')
      ? section.replace(/\n *(?=<\/?(?:div|table|thead|tbody|tr)\b)/g, compactTables ? '' : '\n') : section;
  }).join('\n');
}

// Flat models people search for by name. 'Adjoined flat' is the dataset's
// name for a jumbo flat (two flats joined).
export const ADJOINED_MODEL = 'Adjoined flat';
const SPECIAL_MODELS = [
  ['Maisonette', 'Maisonette'],
  ['Model A-Maisonette', 'Model A maisonette'],
  ['Improved-Maisonette', 'Improved maisonette'],
  ['Premium Maisonette', 'Premium maisonette'],
  ['Executive Maisonette', 'Executive maisonette'],
  [ADJOINED_MODEL, 'Jumbo (adjoined) flat'],
  ['DBSS', 'DBSS'],
  ['Premium Apartment Loft', 'Premium Apartment Loft'],
  ['Multi Generation', 'Multi-Generation'],
  ['3Gen', '3Gen'],
  ['Terrace', 'Terrace'],
];
export const MIN_MODEL_SALES = 5;

export function qualifyingModels(inWin) {
  return SPECIAL_MODELS.map(([model, label]) => {
    const tx = inWin.filter((r) => r.flat_model === model);
    return { model, label, tx };
  }).filter((row) => row.tx.length >= MIN_MODEL_SALES);
}

// The summary must match both the model table and the dedicated guide.
// Skip mixed models and any overlap with the 5-room comparison group.
export function yishunMaisonettes({ t, tx, types, window12 }) {
  if (t !== 'Yishun' || !tx || tx.length < MIN_TYPE_SALES || window12.length !== 12) return null;
  const five = types.find(s => s.id === '5-room');
  if (!five || tx.some(r => r.flat_type !== 'EXECUTIVE' || r.flat_model !== 'Maisonette')) return null;
  if ([...tx, ...five.tx].some(r => r.town !== 'YISHUN' || !window12.includes(r.month) || !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return null;
  const period = `${monthLabel(window12.at(-1))} to ${monthLabel(window12[0])}`;
  const price = Math.round(median(tx.map(priceOf)));
  const gap = price - Math.round(five.med);
  const difference = gap ? `${money(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than` : 'the same as';
  const modelYears = tx.map(remainingYears);
  const fiveYears = five.tx.map(remainingYears);
  const lease = [...modelYears, ...fiveYears].every(y => y !== null && y >= 0)
    ? ` The median lease left at sale was ${median(modelYears)} years for maisonettes and ${median(fiveYears)} for 5-room flats.` : '';
  return {
    link: `<a class="model-price" href="#maisonettes"><b>Maisonettes</b> <strong>${money(price)} median</strong> <small>${tx.length} sales, ${period}</small></a>`,
    answer: `<p>From ${period}, ${tx.length} Yishun maisonettes sold for a median of <strong>${money(price)}</strong>. That was ${difference} the median of ${money(five.med)} for ${five.n} 5-room flats.${lease}</p>`,
  };
}

// Include the HDB flat type alongside each price. Adjoined flats can
// appear under more than one flat type in the same town.
function jumboSales(sales, esc) {
  if (sales.some(r => !r.block || !r.street_name || !r.flat_type || !r.month)) return '';
  const byPrice = [...sales].sort((a, b) => priceOf(a) - priceOf(b) || b.month.localeCompare(a.month));
  const entries = byPrice.slice(0, 10).map(r => {
    const years = remainingYears(r);
    const area = Number(r.floor_area_sqm);
    const info = [monthLabel(r.month), esc(typeLabel(r.flat_type))];
    if (area > 0 && Number.isFinite(area)) info.push(`${area} m²`);
    if (years !== null && years >= 0) info.push(`${years} yrs left`);
    return `<li><b>${money(priceOf(r))}</b> Blk ${esc(r.block)} ${esc(titleCase(r.street_name))}<br>${info.join(' · ')}</li>`;
  });
  const label = sales.length > entries.length ? `${entries.length} lowest jumbo prices` : 'Jumbo sales';
  return `<details id="jumbo-sales"><summary>${label} by block · lease at sale</summary><ul>${entries.join('')}</ul></details>`;
}

/** Maisonettes, jumbo flats and other named models with MIN_MODEL_SALES sales; '' if none. */
export function flatModelBlock({ t, inWin, esc, rows = qualifyingModels(inWin), detailLink = '', comparison, listingPath, includeJumboSales = false }) {
  if (!rows.length) return '';
  const hasMaisonette = rows.some((row) => /maisonette/i.test(row.model));
  const jumbo = rows.find((row) => row.model === ADJOINED_MODEL);
  const others = rows.some((row) => !/maisonette/i.test(row.model) && row.model !== ADJOINED_MODEL);
  const parts = [hasMaisonette && 'Maisonettes', jumbo && 'jumbo flats', others && 'other flat models'].filter(Boolean);
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const heading = joined[0].toUpperCase() + joined.slice(1);
  let intro = `<p class="src">Flat models with at least ${MIN_MODEL_SALES} resale sales in the last 12 months, from the dataset's flat model field. The dataset records most maisonettes as Executive flats.</p>`;
  if (comparison) intro = `<p class="src">HDB recorded these maisonettes as Executive flats. The table shows models with at least ${MIN_MODEL_SALES} sales.</p>`;
  if (jumbo) {
    const prices = jumbo.tx.map(priceOf);
    const sizes = jumbo.tx.map((r) => Number(r.floor_area_sqm));
    const low = Math.min(...sizes);
    const high = Math.max(...sizes);
    const size = low > 0 && Number.isFinite(high) ? ` (${low === high ? low : `${low}–${high}`} m²)` : '';
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = min === max ? money(min) : `${money(min)} to ${money(max)}`;
    const within = prices.filter(p => p <= 1_000_000).length;
    const count = includeJumboSales ? ` ${within} of ${prices.length} sold for $1 million or less.` : '';
    intro = `<p>${MIN_MODEL_SALES}+ sales per model in 12 months. ${jumbo.tx.length} jumbo flats${size} sold for ${range}.${count} <a href="/hdb-prices/executive-flat-prices.html#jumbo-flats">Jumbo prices and rules</a>.</p>`;
  }
  return `  <section data-est="models" id="maisonettes">
  <h2>${heading} in ${esc(t)}</h2>
  ${comparison ? comparison.answer + '\n  ' : ''}${intro}
  <div class="tbl"><table class="mini">
    <thead><tr><th>Flat model</th><th>Median price</th><th>Median size</th><th>Sales</th></tr></thead>
    <tbody>
      ${rows.map((row) => `<tr><td>${row.label}</td><td>${money(median(row.tx.map(priceOf)))}</td><td>${Math.round(median(row.tx.map((r) => Number(r.floor_area_sqm))))} sqm</td><td>${row.tx.length}</td></tr>`).join('\n      ')}
    </tbody>
  </table></div>${jumbo && includeJumboSales ? jumboSales(jumbo.tx, esc) : ''}${hasMaisonette ? priceCheck(t, 'maisonette', listingPath) : ''}${detailLink ? `
  ${detailLink}` : ''}
  </section>`;
}

/**
 * Blocks grouped by street, each street collapsed. Only blocks with at least
 * `minSales` sales; the generator raises that threshold until the block fits
 * its byte budget, so a town with 500 traded blocks does not double the page.
 * /neighbour-prices/ prefills only from ?postal= (the resale rows carry no
 * postal code), so the section ends in one lookup link, not one per street.
 */
export function blockIndex({ t, inWin, latestFullMonth, esc, minSales = 2 }) {
  const byBlock = new Map();
  for (const r of inWin) {
    const key = `${r.street_name}|${r.block}`;
    if (!byBlock.has(key)) byBlock.set(key, []);
    byBlock.get(key).push(r);
  }
  const byStreet = new Map();
  for (const tx of byBlock.values()) {
    if (tx.length < minSales) continue;
    const street = tx[0].street_name;
    if (!byStreet.has(street)) byStreet.set(street, []);
    byStreet.get(street).push(tx);
  }
  if (!byStreet.size) return { html: '', blocks: 0 };
  const seenIds = new Set();
  let blocks = 0;
  const streets = [...byStreet.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))
    .map(([street, list]) => {
      list.sort((a, b) => a[0].block.localeCompare(b[0].block, 'en', { numeric: true }));
      const sales = list.reduce((sum, tx) => sum + tx.length, 0);
      const rows = list.map((tx) => {
        blocks += 1;
        const last = [...tx].sort((a, b) => b.month.localeCompare(a.month) || priceOf(b) - priceOf(a))[0];
        let id = `blk-${tx[0].block.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
        if (seenIds.has(id)) id += `-${street.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        seenIds.add(id);
        const latest = `${monthLabel(last.month)} · ${typeLabel(last.flat_type)} · ${storeys(last.storey_range)} · ${money(priceOf(last))}`;
        return `<tr id="${id}"><td>${esc(tx[0].block)}</td><td>${esc(tx[0].lease_commence_date)}</td><td>${tx.length}</td><td>${esc(latest)}</td><td>$${Math.round(median(tx.map(psfOf).filter(Number.isFinite)))}</td></tr>`;
      }).join('\n');
      const name = esc(titleCase(street));
      return `<details class="blk"><summary>${name} · ${list.length} ${list.length === 1 ? 'block' : 'blocks'}, ${sales} sales</summary>
<div class="tbl"><table class="mini"><thead><tr><th>Blk</th><th>Lease from</th><th>Sales</th><th>Latest sale</th><th>$psf</th></tr></thead><tbody>
${rows}
</tbody></table></div></details>`;
    });
  const html = `  <section data-est="blocks" id="blocks">
  <h2>${esc(t)} HDB resale prices by block</h2>
  <p class="src">Every ${esc(t)} block with at least ${minSales} resale sales in the 12 months to ${monthLabel(latestFullMonth)} (${blocks} blocks), grouped by street. Tap a street to see its blocks.</p>
${streets.join('\n')}
  <p class="src"><a href="/neighbour-prices/">Look up every sale in your block</a></p>
  </section>`;
  return { html, blocks };
}

// The second row was added 22 Dec 2026: Search Console (21 Nov–18 Dec) showed
// "<town> hdb for sale" and "N-room resale flat <town>" at positions 20–30.
const BUYER_TOWNS = new Set(['Jurong West', 'Queenstown', 'Woodlands', 'Yishun',
  'Bukit Batok', 'Hougang', 'Jurong East', 'Sembawang', 'Sengkang', ...FOUR_ROOM_BUDGETS.keys(), ...FLOOR_AREA_TOWNS, ...SIX_MONTH_TOWNS]);

export function findListings(town, { typeTip, showHelp = true } = {}) {
  // The Flat Portal calls the resale dataset’s Central Area “Central”.
  const location = town === 'Central Area' ? 'Central' : town;
  const tip = typeTip ? ` ${typeTip}` : '';
  const help = showHelp ? ' <a href="/buy/#listing-help">HDB not loading?</a>' : '';
  return `<a href="https://homes.hdb.gov.sg/home/finding-a-flat" rel="noopener">Search HDB listings</a>. Set Mode of sale to Resale and Location to ${location}.${tip}${help}`;
}

const COMPARE_LISTINGS = '<a href="/buy/#compare-listings">Compare two asking prices</a>';

// Keep the shortcuts tied to sections that qualified in this month's data.
// Trim the guide's indentation so the help link leaves room
// for street groups in the same page budget.
export function buyerGuide({ t, types, hasMaisonette, nearStations, compareFourSizes, compareThreeSizes, esc }) {
  if (!BUYER_TOWNS.has(t)) return '';
  const showTwo = compareSmallFlats(t) || OPTIONAL_TWO_ROOM_TOWNS.has(t);
  // The price table already shows the 12-month medians above this section.
  const hasComparison = compareFourSizes || compareThreeSizes;
  const links = hasComparison
    ? [`<a class="est-sell-alt" href="#medians">Compare ${compareFourSizes ? 2 : 3}- to 5-room prices</a>`]
    : types.filter(s => ['3-room', '4-room', '5-room'].includes(s.id) || (showTwo && s.id === '2-room'))
      .map(s => `<a class="est-sell-alt" href="#${s.id}">${s.label} · ${money(s.med)}</a>`);
  if (hasMaisonette) links.push('<a class="est-sell-alt" href="#maisonettes">Maisonettes</a>');
  if (nearStations && t === 'Sembawang') links.push('<a class="est-sell-alt" href="#sembawang-mrt">4-room near MRT</a>');
  if (nearStations && t === 'Jurong East') links.push('<a class="est-sell-alt" href="#jurong-east-mrt">3-room near MRT</a>');
  const shortcuts = `<div class="est-sell-actions">${links.join('')}</div>`;
  const prices = hasComparison ? shortcuts
    : `<div aria-label="Recent sales by flat type" role="group"><strong>12-month resale medians</strong>${shortcuts}</div>`;
  const wa = encodeURIComponent(`Hi Joe, can you check the asking price for this HDB flat in ${t}?`);
  return `  <section data-est="buyer" id="for-sale">
  <h2>Looking at HDB flats for sale in ${esc(t)}?</h2>
  <p>${findListings(esc(t))}</p>
  <p>We show registered sales, not live listings. Match flat type, size, storey and lease. ${COMPARE_LISTINGS}.</p>
  ${links.length ? prices : ''}
  <div class="est-sell-actions">
    <a class="est-sell-wa" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-estate" data-cta-location="estate_buyer_price" data-lead-type="hdb_buyer">Check an asking price on WhatsApp</a>
    <a class="est-sell-alt" href="/calculator/" data-cta-location="estate_buyer_loan" data-calculator="repayment" data-entry-point="estate_buyer" data-lead-type="hdb_buyer">Estimate monthly loan payments →</a>
    <a class="est-sell-alt" href="/buy/" data-cta-location="estate_buyer_steps" data-lead-type="hdb_buyer">How to buy a resale flat →</a>
  </div>
  </section>`.replace(/(?:^|\n) +(?=<)/g, '');
}

/** "Looking at HDB flats for sale in <town>?": sold prices, not listings. */
export function buyerSection({ t, esc, showHelp = true }) {
  const wa = encodeURIComponent(`Hi Joe, I'm looking at an HDB flat for sale in ${t}. Can you help me compare the asking price with recent sales?`);
  const town = esc(t);
  return `  <section data-est="buyer" id="for-sale">
  <h2>Looking at HDB flats for sale in ${town}?</h2>
  <p>${findListings(town, { showHelp })}</p>
  <p>We show registered sales, not live listings. Already found ${article(t)} ${town} flat for sale? Match street, type and lease. ${COMPARE_LISTINGS}.</p>
  <p><a class="est-wa" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-estate" onclick="if(typeof gtag==='function')gtag('event','whatsapp_cta_click',{cta_location:'estate-buyer',town:'${town}'});">Ask me to check an asking price on WhatsApp →</a></p>
  </section>`;
}

// data.gov.sg "Renting Out of Flats from Jan 2021" (HDB). Its flat types are
// spelt "4-ROOM", and the resale dataset's CENTRAL AREA is just CENTRAL there.
export const RENT_DATASET = 'd_c9f57187485a850908655db0e8cfe651';
export const rentTown = (town) => (town === 'CENTRAL' ? 'CENTRAL AREA' : town);
export const rentFlatType = (ft) => ft.replace(/^(\d)-ROOM$/, '$1 ROOM');
export const MIN_RENT_APPROVALS = 10;
// HDB withholds its own median rents below 20 transactions, so a flat type
// needs 20 before a sentence quotes its median (JOE-503).
export const MIN_RENT_ANSWER = 20;
const RENT_ANSWER_TYPES = ['3 ROOM', '4 ROOM', '5 ROOM'];

// Rental approvals may be published later than sales for the same month.
export function rentalPeriod(months) {
  const sorted = [...months].sort();
  return { first: monthLabel(sorted[0]), last: monthLabel(sorted.at(-1)) };
}

/** "How much does a 4-room HDB flat in <town> rent for?" with a dated answer. */
function rentAnswer({ ft, tx, town, span }) {
  const label = typeLabel(ft);
  // Rounded like the median, so the median can never print outside the range.
  const [low, high] = [money(quantile(tx, 0.25)), money(quantile(tx, 0.75))];
  const spread = low === high ? '' : ` Half rented for between ${low} and ${high}.`;
  return `
  <h3>How much does a ${label} HDB flat in ${town} rent for?</h3>
  <p>A ${label} flat in ${town} rented for a median <strong>${money(median(tx))}</strong> a month (${tx.length.toLocaleString('en-SG')} rentals approved by HDB, ${span}).${spread}</p>`;
}

/**
 * Median monthly rent by flat type with MIN_RENT_APPROVALS approvals; '' if
 * no flat type qualifies. The 3-, 4- and 5-room medians are also answered in a
 * sentence each. Gross yield only where the same flat type also has a resale
 * median on this page.
 */
export function rentalSection({ t, rents, rentMonths, types, esc }) {
  if (!rents?.length || !rentMonths?.length) return '';
  const town = esc(t);
  const { first, last } = rentalPeriod(rentMonths);
  const answers = [];
  const rows = FLAT_TYPES.map((ft) => {
    const tx = rents.filter((r) => rentFlatType(r.flat_type) === ft).map((r) => Number(r.monthly_rent)).filter(Number.isFinite);
    if (tx.length < MIN_RENT_APPROVALS) return null;
    if (RENT_ANSWER_TYPES.includes(ft) && tx.length >= MIN_RENT_ANSWER) answers.push(rentAnswer({ ft, tx, town, span: `${first}–${last}` }));
    const rent = median(tx);
    const resale = types.find((s) => s.ft === ft);
    const yieldPct = resale ? ((rent * 12) / resale.med) * 100 : null;
    return `<tr><td>${typeLabel(ft)}</td><td>${money(rent)}</td><td>${tx.length}</td><td>${yieldPct === null ? '–' : `${yieldPct.toFixed(1)}%`}</td></tr>`;
  }).filter(Boolean);
  if (!rows.length) return '';
  return `  <section data-est="rent" id="rent">
  <h2>${town} HDB rental prices</h2>${answers.join('')}
  <p>Median monthly rent by flat type, from rentals HDB approved from ${first} to ${last}.</p>
  <div class="tbl"><table class="mini">
    <thead><tr><th>Flat type</th><th>Median rent</th><th>Approvals</th><th>Indicative gross yield</th></tr></thead>
    <tbody>
      ${rows.join('\n      ')}
    </tbody>
  </table></div>
  <p class="src">Contains information from HDB's <a href="https://data.gov.sg/datasets/${RENT_DATASET}/view" target="_blank" rel="noopener">Renting Out of Flats</a> dataset accessed via data.gov.sg, made available under the <a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noopener">Singapore Open Data Licence v1.0</a>. Rents are declared by owners and HDB does not verify them. Indicative gross yield is the median rent × 12 ÷ the 12-month median resale price for the same flat type, before costs, tax and vacant months; flat types with under ${MIN_RENT_APPROVALS} approvals are left out.</p>
  <p><strong>Thinking of renting out your ${town} flat?</strong> <a href="/rent-out/">How I help HDB landlords rent out →</a></p>
  </section>`;
}

/**
 * Meta description led by per-type medians, e.g. "Yishun HDB resale prices:
 * 3-room $433k, 4-room $550k, 5-room $690k median (1,575 sales, 12 months to
 * Sep 2026). Sold prices by street and block." Always ≤ max and ends in '.'.
 */
export function townDescription({ t, types, n, latestFullMonth, max = 158 }) {
  const preferred = ['3 ROOM', '4 ROOM', '5 ROOM'];
  const picked = [
    ...types.filter((s) => preferred.includes(s.ft)),
    ...types.filter((s) => !preferred.includes(s.ft)),
  ].slice(0, 3).sort((a, b) => FLAT_TYPES.indexOf(a.ft) - FLAT_TYPES.indexOf(b.ft));
  const tail = ` (${n.toLocaleString('en-SG')} sales, 12 months to ${monthLabel(latestFullMonth)}).`;
  const candidates = [];
  for (let count = picked.length; count >= 1; count -= 1) {
    const lead = `${t} HDB resale prices: ${picked.slice(0, count).map((s) => `${s.label} ${shortPrice(s.med)}`).join(', ')} median${tail}`;
    // Seller wording first (AUDIT.md S1): these pages are read by owners
    // deciding whether to sell, and the block lookup is the next step.
    candidates.push(
      `${lead} Selling in ${t}? Check your block's sold prices.`,
      `${lead} Selling in ${t}? Check your block.`,
      `${lead} Sold prices by street and block.`,
      lead,
    );
  }
  candidates.push(`${t} HDB resale prices by flat type, street and block${tail}`);
  return candidates.find((c) => c.length <= max) || `${t} HDB resale prices by flat type.`;
}
