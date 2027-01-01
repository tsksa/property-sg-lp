// Single-topic price pages under a town: /hdb-prices/<town>/<slug>/.
//
// Why: the town pages answer every flat type at once and sit around position
// 30. Each of these answers one search ("bukit batok 3 room resale price"),
// from the same 12-month rows, so the monthly refresh keeps them current.
// The first three went live on 27 Dec 2026 and are measured in Feb 2027, so
// later rows carry `added` and are not linked from them until then.

import { monthLabel, quantile } from './value-card.mjs';
import { titleCase } from './estate-schema.mjs';
import { REQUEST_FOR_VALUE } from './estate-linking.mjs';
import { buyerBudget, findListings, remainingYears, rentalPeriod, LEASE_BANDS, MIN_TYPE_SALES, TWO_ROOM_SPACE, twoRoomSpace } from './estate-sections.mjs';
import { publishedStation } from './estate-mrt.mjs';

// Keep "4-room" together at first paint without changing the searchable text.
// Only plain headings need a wrapper. Leave existing inline markup alone.
export function groupRoomLabels(html) {
  return html.replace(/(<h([1-3])\b[^>]*>)([^<]+)(<\/h\2>)/g, (_, open, _level, text, close) =>
    open + text.replace(/\b[2-5]-room\b/g, '<span class="room-label">$&</span>') + close);
}

export const DETAIL_PAGES = [
  { town: 'BUKIT BATOK', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 400000, compareLeases: true, network: 'MRT' },
  { town: 'JURONG WEST', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 400000, compareLeases: true, network: 'MRT' },
  { town: 'YISHUN', slug: 'maisonette', id: 'maisonette', noun: 'maisonette', type: 'Maisonette', model: /maisonette/i, rentFt: 'EXECUTIVE', compare: '4 ROOM', budget: 900000, compareLeases: true },
  { town: 'TAMPINES', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 500000, network: 'MRT', added: '2026-12-28' },
  { town: 'TAMPINES', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 600000, network: 'MRT', added: '2026-12-28' },
  { town: 'TAMPINES', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 800000, network: 'MRT', added: '2026-12-28' },
  { town: 'YISHUN', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 550000, network: 'MRT', added: '2026-12-28' },
  { town: 'PUNGGOL', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 550000, added: '2026-12-28' },
  { town: 'YISHUN', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, network: 'MRT', added: '2026-12-29' },
  { town: 'SENGKANG', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, network: 'LRT', added: '2026-12-29' },
  { town: 'WOODLANDS', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, network: 'MRT', added: '2026-12-29' },
  { town: 'WOODLANDS', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 550000, network: 'MRT', added: '2026-12-30' },
  { town: 'BEDOK', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, network: 'MRT', added: '2026-12-30' },
  { town: 'WOODLANDS', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 700000, network: 'MRT', added: '2026-12-30' },
  { town: 'SENGKANG', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 550000, network: 'LRT', added: '2026-12-31' },
  { town: 'ANG MO KIO', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, network: 'MRT', added: '2026-12-31' },
  { town: 'JURONG WEST', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 550000, network: 'MRT', added: '2026-12-31' },
  // The next link group keeps the existing guides unchanged for the February comparison.
  { town: 'JURONG WEST', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 600000, showBudgetLease: true, network: 'MRT', added: '2027-01-01' },
  // This link group compares two sizes in the same town at one price limit.
  { town: 'BUKIT BATOK', slug: '2-room', id: '2-room', noun: '2-room flat', type: '2-room', ft: '2 ROOM', rentFt: '2 ROOM', compare: '3 ROOM', budget: 400000, compareAtBudget: true, added: '2027-01-02' },
  { town: 'BUKIT BATOK', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareAtBudget: true, network: 'MRT', added: '2027-01-02' },
  { town: 'BUKIT BATOK', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 800000, compareAtBudget: true, network: 'MRT', added: '2027-01-02' },
  // New cross-link group so the existing guides stay fixed for the February comparison.
  { town: 'BUKIT PANJANG', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 550000, network: 'LRT', added: '2027-01-03' },
  { town: 'HOUGANG', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, network: 'MRT', added: '2027-01-04' },
  { town: 'YISHUN', slug: '2-room', id: '2-room', noun: '2-room flat', type: '2-room', ft: '2 ROOM', rentFt: '2 ROOM', compare: '3 ROOM', budget: 350000, compareLeases: true, added: '2027-01-04' },
  { town: 'CENTRAL AREA', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 1200000, compareLeases: true, network: 'MRT', added: '2027-01-04' },
  { town: 'BEDOK', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, network: 'MRT', added: '2027-01-04' },
  { town: 'SEMBAWANG', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, network: 'MRT', added: '2027-01-04' },
  { town: 'PASIR RIS', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, added: '2027-01-04' },
  { town: 'HOUGANG', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, compareLeases: true, added: '2027-01-05' },
  { town: 'SENGKANG', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 700000, compareLeases: true, network: 'LRT', added: '2027-01-05' },
  { town: 'PASIR RIS', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 750000, compareLeases: true, added: '2027-01-05' },
  // The added key orders links between batches. Public dates come from the build.
  { town: 'JURONG EAST', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 400000, compareLeases: true, network: 'MRT', added: '2027-01-06' },
  { town: 'PUNGGOL', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, network: 'LRT', added: '2027-01-06' },
  { town: 'YISHUN', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 700000, compareLeases: true, compareAtBudget: true, network: 'MRT', added: '2027-01-06' },
  { town: 'BUKIT PANJANG', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, compareLeases: true, network: 'LRT', added: '2027-01-07' },
  { town: 'BUKIT PANJANG', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 700000, compareLeases: true, compareAtBudget: true, network: 'LRT', added: '2027-01-07' },
  { town: 'SEMBAWANG', slug: '5-room', id: '5-room', noun: '5-room flat', type: '5-room', ft: '5 ROOM', rentFt: '5 ROOM', compare: '4 ROOM', budget: 650000, compareLeases: true, compareAtBudget: true, network: 'MRT', added: '2027-01-08' },
  { town: 'CHOA CHU KANG', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 600000, compareLeases: true, network: 'MRT', added: '2027-01-09' },
  { town: 'ANG MO KIO', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 650000, compareLeases: true, network: 'MRT', added: '2027-01-09' },
  { town: 'CLEMENTI', slug: '3-room', id: '3-room', noun: '3-room flat', type: '3-room', ft: '3 ROOM', rentFt: '3 ROOM', compare: '4 ROOM', budget: 450000, compareLeases: true, added: '2027-01-10' },
  { town: 'CLEMENTI', slug: '4-room', id: '4-room', noun: '4-room flat', type: '4-room', ft: '4 ROOM', rentFt: '4 ROOM', compare: '5 ROOM', budget: 800000, compareLeases: true, added: '2027-01-10' },
  { town: 'SENGKANG', slug: '2-room', id: '2-room', noun: '2-room flat', type: '2-room', ft: '2 ROOM', rentFt: '2 ROOM', compare: '3 ROOM', budget: TWO_ROOM_SPACE.upper, compareSpace: true, added: '2027-01-11' },
];
export const MIN_BAND_SALES = 5;
const LIST_ALL_UP_TO = 40; // above this, the full list is grouped by street

const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
const k1000 = (n) => money(Math.round(n / 1000) * 1000);
const priceOf = (r) => Number(r.resale_price);
const fitsBudget = (price, page) => price > 0 && price <= page.budget;
const median = (a) => quantile(a, 0.5);
const storeys = (s) => s.toLowerCase().replace(/\b0(\d)/g, '$1');
const floorOf = (r) => Number(r.storey_range.slice(0, 2));

const WORDS = {
  BT: 'Bukit', ST: 'Street', AVE: 'Avenue', CTRL: 'Central', DR: 'Drive', RD: 'Road', PL: 'Place', NTH: 'North', STH: 'South',
  CRES: 'Crescent', CL: 'Close', TER: 'Terrace', LOR: 'Lorong', JLN: 'Jalan', UPP: 'Upper', PK: 'Park',
  KG: 'Kampong', TG: 'Tanjong', HTS: 'Heights', MKT: 'Market', "C'WEALTH": 'Commonwealth',
};
/** "BT BATOK WEST AVE 9" -> "Bukit Batok West Avenue 9", the way people write it. */
export const streetName = (s) => s.split(' ').map((w) => WORDS[w] || titleCase(w)).join(' ');

const article = (t) => (/^[AEIOU]/.test(t) ? 'an' : 'a');

/** What the page breaks prices down by. Yishun's maisonettes are all of one age. */
export const splits = (page) => (page.model ? 'floor and street' : 'lease, floor and street');
export const detailPath = (page, townSlug) => `/hdb-prices/${townSlug}/${page.slug}/`;
/** A page links only to detail pages added by its own date, so earlier pages stay as measured. */
export const addedBy = (page) => (other) => (other.added || '') <= (page.added || '');
export const matches = (page) => (r) => (page.model ? page.model.test(r.flat_model) : r.flat_type === page.ft);

const FLOORS = [
  ['1 to 3', 1, 3], ['4 to 6', 4, 6], ['7 to 9', 7, 9], ['10 to 12', 10, 12], ['13 and above', 13, 99],
];

// Keep native table semantics when a narrow container lays rows out as cards.
const table = (heads, rows, cls = 'mini') => `  <div class="tbl detail-table"><table class="${cls}" role="table">
    <thead role="rowgroup"><tr role="row">${heads.map((h, i) => `<th${i ? '' : ' class="l"'} scope="col" role="columnheader">${h}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">
      ${rows.map(({ attrs = '', cells }) => `<tr${attrs} role="row">${cells.map((value, i) => `<td${i ? '' : ' class="l"'} role="cell" data-label="${heads[i]}">${value}</td>`).join('')}</tr>`).join('\n      ')}
    </tbody>
  </table></div>`;

const band = (label, tx) => ({ label, n: tx.length, med: tx.length >= MIN_BAND_SALES ? median(tx.map(priceOf)) : null });
const bandRow = (b) => ({ cells: [b.label, b.med === null ? '–' : money(b.med), b.n] });

// Compare counts at the stated price limit, not the median or the total
// on each street. Every street tied for the most qualifying sales is named.
function leadingStreets(streets, sales, counts, esc) {
  const top = Math.max(0, ...counts.values());
  if (top < MIN_BAND_SALES || streets.length < 2) return '';
  const leaders = streets.filter(s => counts.get(s.raw) === top);
  const names = list.format(leaders.map(s => esc(s.name)));
  const lead = leaders.length === 1
    ? ` ${names} had the most sales within budget (${top} of ${leaders[0].rows.length}).`
    : ` ${names} tied for the most sales within budget, with ${top} each.`;
  const leases = leaders.map(s => sales.filter(r => r.street_name === s.raw).map(remainingYears));
  if (leases.some(years => years.some(y => y === null || y < 0))) return lead;
  const longer = leases.map(years => years.filter(y => y >= 60).length);
  if (leaders.length > 1) {
    if (longer.every(n => !n)) return `${lead} All of these flats had less than 60 years left on the lease.`;
    if (longer.every(n => n === top)) return `${lead} All of these flats had at least 60 years left on the lease.`;
    const split = leaders.map((s, i) => `${longer[i] || 'none'} on ${esc(s.name)}`);
    return `${lead} Of those sales, ${list.format(split)} had at least 60 years left on the lease.`;
  }
  if (longer[0] === 0) return `${lead} All ${top} had less than 60 years left on the lease.`;
  const count = longer[0] === top ? `All ${top}` : `${longer[0]} of those ${top}`;
  return `${lead} ${count} had at least 60 years left on the lease.`;
}

function streetBudgets(page, town, streets, sales, span, esc) {
  const blocks = new Set(sales.map(r => [r.street_name, r.block].join('|'))).size;
  const counts = new Map();
  for (const r of sales) counts.set(r.street_name, (counts.get(r.street_name) || 0) + 1);
  const budget = money(page.budget);
  const ordered = page.model ? streets :
    [...streets].sort((a, b) => (counts.get(b.raw) || 0) - (counts.get(a.raw) || 0));
  const rows = ordered.map(({ raw, name, rows }) => {
    const within = counts.get(raw) || 0;
    const label = `<span data-street-sales="${esc(raw)}">${esc(name)}</span>`;
    const { med } = band(label, rows);
    const share = `${within} of ${rows.length}`;
    const matches = within
      ? `<span data-budget-street="${esc(raw)}" data-street-limit="${page.budget}">${share}</span>` : share;
    return { cells: [label, med === null ? '–' : money(med), matches] };
  });
  const where = sales.length ? ` across ${blocks} ${blocks === 1 ? 'block' : 'blocks'} on ${counts.size} ${counts.size === 1 ? 'street' : 'streets'}` : '';
  const type = page.model ? 'maisonette' : `${page.type} flat`;
  let example = '';
  if (page.model) {
    const busy = streets.filter(s => counts.get(s.raw) >= MIN_BAND_SALES).slice(0, 2);
    const examples = busy.map(s => `${counts.get(s.raw)} of ${s.rows.length} sales on ${esc(s.name)}`);
    if (examples.length) example = ` That included ${examples.join(' and ')}.`;
  } else {
    example = leadingStreets(streets, sales, counts, esc);
  }
  return `  <h2 id="by-street">Which ${esc(town)} streets had ${type}s at ${budget} or less?</h2>
  <p>From ${span}, <strong>${sales.length} ${type}${sales.length === 1 ? '' : 's'} sold for ${budget} or less</strong>${where}.${example}</p>
${table(['Street', 'Median', 'Up to ' + budget], rows)}
  <p class="src">Medians include sales at all prices. A dash means fewer than ${MIN_BAND_SALES} sales on that street. <a href="#for-sale">Find current listings</a>.</p>`;
}

/** Every figure the page prints, from the 12-month rows. */
export function detailStats(tx) {
  const prices = tx.map(priceOf);
  const byPrice = [...tx].sort((a, b) => priceOf(a) - priceOf(b));
  const lease = LEASE_BANDS.map((l) => band(l.label, tx.filter((r) => remainingYears(r) !== null && l.test(remainingYears(r))))).filter((b) => b.n);
  const floors = FLOORS.map(([label, lo, hi]) => band(label, tx.filter((r) => floorOf(r) >= lo && floorOf(r) <= hi))).filter((b) => b.n);
  const streets = new Map();
  for (const r of tx) streets.set(r.street_name, [...(streets.get(r.street_name) || []), r]);
  return {
    n: tx.length, med: median(prices), p25: quantile(prices, 0.25), p75: quantile(prices, 0.75),
    sqm: median(tx.map((r) => Number(r.floor_area_sqm))), psf: median(tx.map((r) => priceOf(r) / (Number(r.floor_area_sqm) * 10.7639))),
    lowest: byPrice[0], highest: byPrice[byPrice.length - 1], lease, floors, prices,
    streets: [...streets].map(([raw, rows]) => ({ raw, name: streetName(raw), rows })).sort((a, b) => b.rows.length - a.rows.length || a.raw.localeCompare(b.raw)),
  };
}

const list = new Intl.ListFormat('en-SG');

function saleText(r, streets) {
  const price = priceOf(r);
  // Transactions tie at the recorded price, even when the table rounds to dollars.
  const sales = streets.flatMap(s => s.rows.filter(row => priceOf(row) === price));
  const address = row => `Blk ${row.block} ${streetName(row.street_name)}`;
  if (sales.length === 1) {
    return `${money(price)} for ${address(r)}, storeys ${storeys(r.storey_range)}, in ${monthLabel(r.month)}`;
  }
  // Separate registrations can have the same public block, storeys and month.
  const places = new Map();
  for (const row of sales) {
    const place = `${address(row)} (storeys ${storeys(row.storey_range)})`;
    if (!places.has(place)) places.set(place, new Set());
    places.get(place).add(row.month);
  }
  const examples = Array.from(places, ([place, months]) =>
    `${place} in ${list.format([...months].sort().map(monthLabel))}`);
  return `${money(price)}, recorded in ${sales.length} sales at ${list.format(examples)}`;
}

export function detailCopy({ page, t, st, latestFullMonth, rail }) {
  const subject = page.model ? `${t} Maisonette` : `${t} ${page.type[0]}-Room HDB`;
  const lower = `${t} ${page.model ? 'maisonettes' : `${page.type} flats`}`;
  const count = st.prices.filter(price => fitsBudget(price, page)).length;
  const dollars = Math.round(st.med);
  const price = dollars < 1_000_000 && dollars % 1000 === 0 ? `$${dollars / 1000}k` : money(dollars);
  const title = `${subject} Prices: ${price} Median | PropertySG`;
  const titles = [title, `${subject} Median Price: ${price} | PropertySG`, `${subject} Median: ${price} | PropertySG`];
  const next = rail?.rows.length === 1 ? `See sales near ${rail.rows[0].station} MRT.`
    : rail ? `Compare ${rail.network} stations.` : 'Compare sales by block.';
  return {
    title: titles.find((v) => v.length <= 60) || titles[2],
    desc: `${lower} sold for a median ${money(st.med)} in the 12 months to ${monthLabel(latestFullMonth)}. ${count} of ${st.n} sales were ${money(page.budget)} or less. ${next}`,
    budgetSummary: `${count} of ${st.n} ${lower} sold for ${money(page.budget)} or less.`,
    h1: page.model ? `${t} maisonette resale prices` : `${t} ${page.type} HDB resale prices`,
    lower,
  };
}

/** Two steps: the flat first, which shows matching sales; contact details second. */
export function flatCheckHtml({ page, t, st, esc }) {
  const wa = encodeURIComponent(`Hi Joe, I own a ${page.noun} in ${t}. Can you check my price against recent sales? My block is `);
  const heading = page.compareAtBudget || page.network
    ? `Check a ${page.noun.replace('-room', '‑room')} in ${esc(t)}`
    : `Own ${article(t)} ${esc(t)} ${page.noun}? Compare it with recent sales`;
  return `  <section class="fc" id="check-price" aria-labelledby="fc-h">
    <h2 id="fc-h">${heading}</h2>
    <form id="flatCheckForm" class="fc-form" data-town="${esc(t)}" data-hdb-type="${page.type}" data-noun="${page.noun}" method="post" novalidate>
      <fieldset data-step="1" disabled hidden>
        <legend>Step 1 of 2: your flat</legend>
        <div class="fc-row">
          <label>Block<input name="block" type="text" autocomplete="off" maxlength="6" placeholder="e.g. ${esc(st.streets[0].rows[0].block)}" required pattern="\\s*\\d{1,4}[A-Za-z]?\\s*" title="Block number, such as 123 or 123A"></label>
          <label>Street<select name="street" required><option value="">Choose your street</option>${[...st.streets].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map((s) => `<option value="${esc(s.raw)}">${esc(s.name)}</option>`).join('')}<option value="other">Another street in ${esc(t)}</option></select></label>
          <label>Floor<select name="storey" required><option value="">Choose a floor range</option>${FLOORS.map(([label, lo]) => `<option value="${lo}">${label}</option>`).join('')}</select></label>
          <label>I am<select name="intent" required><option>Selling</option><option>Buying</option><option>Just checking</option></select></label>
        </div>
        <button type="submit" data-show>Show matching sales</button>
      </fieldset>
      <div data-matches role="status" tabindex="-1" hidden></div>
      <fieldset data-step="2" disabled hidden>
        <legend>Step 2 of 2: your price check</legend>
        <p>Joe Tay compares your flat with these sales, then contacts you about a realistic price range. Free, with no obligation to sell.</p>
        <div class="fc-row">
          <label>Your name<input name="name" type="text" autocomplete="name" required></label>
          <label>Mobile number<input name="phone" type="tel" autocomplete="tel" placeholder="e.g. 9123 4567" required pattern="^(\\+65[\\s\\-]?)?[689]\\d{3}[\\s\\-]?\\d{4}$" title="Singapore phone number"></label>
          <label>When might you sell?<select name="selling_timeline" required><option value="">Choose one</option><option>Within 3 months</option><option>3 to 6 months</option><option>6 to 12 months</option><option>Not decided yet</option></select></label>
        </div>
        <button type="submit" data-send>Ask Joe to check my price</button>
        <p class="fc-note"><a href="/privacy-policy.html">Privacy Policy</a></p>
      </fieldset>
      <p class="fc-note">Prefer to talk? <a href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-flat-check" data-cta-location="flat_check" data-lead-type="valuation">WhatsApp Joe</a> or <a href="tel:+6581881488">call +65 8188 1488</a>.</p>
    </form>
  </section>`;
}

// Match the area bands in the summary and the sales list, including fractional sizes.
const sizeBands = (low, high) => [
  { id: 'small', label: `Under ${low}`, includes: m => m < low },
  { id: 'mid', label: `${low} to under ${high}`, includes: m => m >= low && m < high },
  { id: 'large', label: `${high} or more`, includes: m => m >= high },
];
const twoSizeBands = cutoff => [
  { id: 'small', label: `Under ${cutoff}`, includes: m => m < cutoff },
  { id: 'large', label: `${cutoff} or more`, includes: m => m >= cutoff },
];
const sizes = { '2-room': twoSizeBands(TWO_ROOM_SPACE.area), '3-room': sizeBands(65, 70), '4-room': sizeBands(90, 100), '5-room': sizeBands(115, 125) };
const maisonetteSizes = twoSizeBands(150);
const areaOf = r => {
  const sqm = Number(r.floor_area_sqm);
  return Number.isFinite(sqm) && sqm > 0 ? sqm : null;
};

// A single street can account for half the sales. Compare it with the
// remaining transactions as one group so each sale carries equal weight.
function streetSplit(st) {
  const [top, ...rest] = st.streets;
  const others = rest.flatMap((s) => s.rows);
  if (top.rows.length * 2 < st.n || top.rows.length < MIN_BAND_SALES || others.length < MIN_BAND_SALES) return null;
  return {
    name: top.name, groups: [top.rows, others],
    prices: `at a median ${money(median(top.rows.map(priceOf)))}. The other ${others.length} sold for a median ${money(median(others.map(priceOf)))}.`,
  };
}

function mainStreet(st, page, span, esc) {
  const split = streetSplit(st);
  if (!split) return '';
  const { name, groups, prices } = split;
  const rows = [{ cells: [`Up to ${money(page.budget)}`, ...groups.map(sales =>
    `${sales.filter(r => fitsBudget(priceOf(r), page)).length} of ${sales.length}`)] }];
  if (groups.every(sales => sales.every(r => areaOf(r) !== null))) {
    rows.push({ cells: ['Median area', ...groups.map(sales => `${median(sales.map(areaOf))} m²`)] });
  }
  const leases = groups.map(sales => sales.map(remainingYears));
  const complete = leases.every(years => years.every(y => y !== null && y >= 0));
  if (complete) {
    rows.push({ cells: ['Median lease left', ...leases.map(years => `${median(years)} yrs`)] });
  }
  const type = page.model ? 'maisonette' : page.type.replace('-room', '‑room');
  return `  <section id="main-street" aria-labelledby="street-heading">
  <h2 id="street-heading">How do ${type} prices on ${esc(name)} compare?</h2>
  <p style="margin-bottom:12px">From ${span}, <strong>${esc(name)} had ${groups[0].length} of these ${st.n} sales</strong>, ${prices}</p>
${table(['At sale', 'This street', 'Rest of town'], rows)}
  <p class="src" style="margin-block:8px 12px">Medians include sales at all prices.${complete ? ' Lease figures use whole years left at the time of sale.' : ''}</p>
  <nav class="sales-links" aria-label="Compare streets and flats">
    <a href="#by-street">All street prices</a>
    <a href="#check-price">Check a flat</a>
  </nav>
  </section>`;
}

/** Says so when old and new flats sell so far apart that few sales are near the median. */
function leaseSplit(st) {
  const old = st.lease[0];
  const recent = st.lease[st.lease.length - 1];
  const share = Math.max(MIN_BAND_SALES, st.n / 4);
  if (st.p75 < st.p25 * 1.5 || old === recent || old.n < share || recent.n < share || recent.med < old.med * 1.5) return '';
  return `  <p id="lease-split" style="margin-bottom:16px"><strong>Older and newer flats sell at very different prices here.</strong> The ${old.n} with ${old.label.toLowerCase()} left on the lease sold for a median ${money(old.med)}. The ${recent.n} with ${recent.label.toLowerCase()} left sold for a median ${money(recent.med)}. Compare your flat with <a href="#by-lease">sales with a similar lease</a>.</p>`;
}

/** Explains a smaller size group that sold for more than the largest because its flats are newer. */
function newerSmaller(tx, bands) {
  const groups = bands.map((b) => {
    const rows = tx.filter((r) => areaOf(r) !== null && b.includes(areaOf(r)));
    const years = rows.map(remainingYears).filter((y) => y !== null);
    const label = b.label.endsWith(' or more') ? b.label.replace(' or more', ' m² or more') : `${b.label.toLowerCase().replace(/^under/, 'less than')} m²`;
    return { ...band(label, rows), years: years.length ? Math.round(median(years)) : null };
  }).filter((g) => g.med !== null && g.years !== null);
  const large = groups.pop();
  const top = groups.sort((a, b) => b.med - a.med)[0];
  if (!top || top.med <= large.med || top.years <= large.years) return '';
  return `  <p>Flats of ${top.label} sold for a higher median than flats of ${large.label}. They are also newer, with a median ${top.years} years of lease left against ${large.years}, so compare size and lease together.</p>
`;
}

function stationFilter(rail, esc) {
  const names = rail.rows.map(r => r.station).sort();
  return `
    <div class="sale-fields">
      <label>${rail.network} station (within 500 m)
        <select id="sale-station" aria-controls="sale-records"${rail.network === 'MRT' ? ' data-network="MRT"' : ''}>
          <option value="">All locations</option>
          ${names.map(name => `<option value="${esc(name)}">${esc(name)} ${rail.network}</option>`).join('')}
        </select>
      </label>
    </div>`;
}

const salesFilter = (example, esc, bands, rail) => `  <div id="sales-filter" role="search" aria-label="Filter registered sales" hidden>
    <div class="filter-label"><label for="sale-query">Block or street</label><a href="#by-street">Street prices</a></div>
    <div class="filter-controls">
      <input id="sale-query" type="search" enterkeyhint="search" maxlength="80" autocomplete="off" spellcheck="false" aria-controls="sale-records" placeholder="e.g. ${esc(example.block)}">
      <button type="button" disabled>Clear</button>
    </div>${rail ? stationFilter(rail, esc) : ''}
    <details id="sale-limits" hidden>
      <summary>Price, floor area and lease</summary>
      <div class="sale-fields">
        <label>Maximum price (S$)<input id="sale-price" inputmode="decimal" enterkeyhint="search" maxlength="24" autocomplete="off" placeholder="Any price" aria-controls="sale-records" aria-describedby="sale-status"></label>
        <label>Floor area (m²)<select id="sale-size" aria-controls="sale-records"><option value="">Any size</option>${bands.map(b => `<option value="${b.id}">${b.label}</option>`).join('')}</select></label>
        <label>Lease at sale (years)<select id="sale-lease" aria-controls="sale-records"><option value="">Any lease</option><option value="60plus">60 or more</option><option value="under60">Under 60</option></select></label>
      </div>
    </details>
    <p role="status" id="sale-status" tabindex="-1">Try ${esc(example.block)} or ${esc(streetName(example.street_name))}. No floor or contact details needed.</p>
  </div>`;

function saleRow(r, first, bands, station) {
  const area = areaOf(r);
  const size = area && bands?.find(b => b.includes(area))?.id;
  // Keep the original column order for the block comparison in flat-check.js.
  const price = '$' + priceOf(r).toLocaleString('en-SG', { maximumFractionDigits: 2 });
  return {
    attrs: bands ? ` data-b="${r.block}" data-s="${r.street_name}" data-f="${floorOf(r)}" data-size="${size || ''}"${station ? ` data-station="${station}"` : ''}` : '',
    cells: [first, storeys(r.storey_range), `${remainingYears(r) ?? '–'} yrs`, price, r.month, area ? `${area} m²` : '–'],
  };
}
const newest = (a, b) => b.month.localeCompare(a.month) || a.street_name.localeCompare(b.street_name) || priceOf(b) - priceOf(a);

// One on-demand file per town. Index the streets once so each transaction
// retains both its HDB abbreviation and its readable name without repeating it.
export function townSalesData(town, window12, types, dataset) {
  const streets = new Map();
  const sales = {};
  const models = {};
  for (const { id, tx } of types) {
    // Keep the seven sale columns readable by older clients. Model indexes
    // follow the same sort as the sales, even for equal prices on one street.
    const names = new Map();
    const indexes = [];
    sales[id] = [...tx].sort(newest).map(r => {
      const model = typeof r.flat_model === 'string' ? r.flat_model.trim() : '';
      if (!names.has(model)) names.set(model, names.size);
      indexes.push(names.get(model));
      if (!streets.has(r.street_name)) streets.set(r.street_name, streets.size);
      return [
        r.month, r.block, streets.get(r.street_name), storeys(r.storey_range),
        Number(r.floor_area_sqm), remainingYears(r), priceOf(r),
      ];
    });
    if (names.size && !names.has('')) models[id] = { names: [...names.keys()], indexes };
  }
  return {
    town, from: window12[window12.length - 1], to: window12[0],
    source: `https://data.gov.sg/datasets/${dataset}/view`,
    licence: 'https://data.gov.sg/open-data-licence',
    columns: ['month', 'block', 'streetIndex', 'storeys', 'sqm', 'leaseYears', 'priceSGD'],
    streets: [...streets.keys()].map(raw => [raw, streetName(raw)]),
    sales,
    models,
  };
}

const SALE_HEADS = ['Floor', 'Lease', 'Price', 'Month', 'Area'];

/** The 12 months in four quarters, oldest first; null medians under MIN_BAND_SALES. */
function quarterRows(tx, window12) {
  const months = [...window12].sort();
  return [0, 3, 6, 9].map((i) => {
    const span = months.slice(i, i + 3);
    return band(`${monthLabel(span[0])} to ${monthLabel(span[2])}`, tx.filter((r) => span.includes(r.month)));
  }).reverse();
}

// Both flat types use this page's limit, even if the other guide uses a different example.
function budgetComparison(page, withinBudget, other, townSlug, town, span) {
  if (!page.compareAtBudget || !other?.tx) return '';
  const peer = DETAIL_PAGES.find(p => p.town === page.town && p.ft === page.compare && addedBy(page)(p));
  if (!peer) return '';
  const groups = [withinBudget, other.tx.filter(r => fitsBudget(priceOf(r), page))];
  if (groups.some(rows => rows.length < MIN_BAND_SALES
    || rows.some(r => areaOf(r) === null || remainingYears(r) === null))) return '';
  const rows = [
    { cells: ['Sales', ...groups.map(sales => sales.length)] },
    { cells: ['Median area', ...groups.map(sales => `${median(sales.map(areaOf))} m²`)] },
    { cells: ['60+ years left', ...groups.map(sales => sales.filter(r => remainingYears(r) >= 60).length)] },
  ];
  return `  <section id="budget-compare" aria-labelledby="budget-heading">
  <h2 id="budget-heading">${page.type} or ${peer.type} for ${money(page.budget)} or less?</h2>
  <p>${town} sales from ${span}. The lease figures count flats with at least 60 years left at sale.</p>
${table(['Within budget', page.type, peer.type], rows)}
  <nav class="sales-links" aria-label="Sales at all prices">
    <a href="#all-sales">${page.type} sales</a>
    <a href="${detailPath(peer, townSlug)}#all-sales">${peer.type} sales</a>
  </nav>
  </section>`;
}

/**
 * @param {Array<{name:string,href:string,med:number,n:number}>} compare  the same flat in other towns
 * @param {{med:number,n:number,months:string[]}|null} rent   median monthly rent and approval window for page.rentFt
 * @param {{med:number,n:number,tx?:Array}|null} other  12-month sales of page.compare in this town
 */
const stationSources = ({ town, network }) => ({
  blocks: 'https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view',
  exits: 'https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view',
  ...(network === 'LRT' ? { line: {
    'Bukit Panjang': 'https://www.lta.gov.sg/map/mrt/BPL/station_list.html',
    Punggol: 'https://www.lta.gov.sg/map/mrt/PTL/station_list.html',
    Sengkang: 'https://www.lta.gov.sg/map/mrt/STL/station_list.html',
  }[town] } : {}),
  addresses: 'https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json',
});
const stationExit = rail => rail.town === 'Sengkang' && rail.network === 'LRT'
  ? 'exit on the Sengkang LRT line' : `${rail.network} exit`;
const matchedSales = rail => rail.rows.reduce((total, r) => total + r.n, 0);

function lrtBudget(rail, span, budget, withinBudget, esc) {
  const counts = new Map();
  for (const sale of withinBudget) {
    const stop = publishedStation(rail, sale);
    if (stop) counts.set(stop, (counts.get(stop) || 0) + 1);
  }
  const ranked = rail.rows.map(({ station, n }) => ({ station, n, count: counts.get(station) || 0 }))
    .filter(r => r.count >= MIN_BAND_SALES)
    .sort((a, b) => b.count - a.count || a.station.localeCompare(b.station));
  if (ranked.length < 2) return '';
  const matched = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const shortcut = (station, label) =>
    `<span data-station-sales="${esc(station)}" data-station-limit="${budget}">${label}</span>`;
  // Keep every station tied for the second shortcut. Rank by count, not share.
  const examples = ranked.filter(r => r.count >= ranked[1].count);
  const leaders = ranked.filter(r => r.count === ranked[0].count);
  const lead = leaders.length === 1 ? 'had the most' : 'tied for the most';
  const rows = ranked.map(({ station, count, n }) => {
    const rank = ranked.findIndex(r => r.count === count) + 1;
    const joint = ranked[rank]?.count === count;
    return { cells: [
      `${esc(station)}<br><small>${joint ? 'Joint rank' : 'Rank'} ${rank}</small>`,
      shortcut(station, `${count} of ${n}`),
      `${(100 * count / n).toFixed(1)}%`,
    ] };
  });
  return `
  <div id="lrt-budget">
    <h3 id="lrt-budget-heading">Where did ${rail.id} flats sell for ${money(budget)} or less?</h3>
    <p>Of the ${withinBudget.length} sales within this budget, ${matched} were in the station groups above. From ${span}, ${list.format(leaders.map(r => esc(r.station) + ' LRT'))} ${lead} with ${leaders[0].count} sales${leaders.length > 1 ? ' each' : ''}.</p>
    <div class="sales-links">${examples.map(r => shortcut(r.station, `${esc(r.station)} · ${r.count} sales`)).join('')}</div>
    <details>
      <summary>Compare ${ranked.length} LRT stations by sales within budget</summary>
      <p>Rank 1 has the most sales at ${money(budget)} or less. Ties share a rank. We include stations with at least ${MIN_BAND_SALES} sales within budget. The share shows what percentage of each station’s ${rail.id} sales met the limit.</p>
${table(['LRT station', `Up to ${money(budget)}`, 'Share'], rows, 'station-counts')}
    </details>
  </div>`;
}

// A station can lead on price alone and fall behind when buyers also need a longer lease.
function mrtBudgetLeaders(rail, span, budget, esc) {
  const rows = rail.rows.filter(r => r.within);
  if (rows.length < 2 || rows.some(r => r.within60 == null)) return '';
  const leaders = key => {
    const high = Math.max(...rows.map(r => r[key]));
    return rows.filter(r => high > 0 && r[key] === high);
  };
  const price = leaders('within');
  const lease = leaders('within60');
  if (price.length === 1 && (!lease.length || (lease.length === 1 && price[0] === lease[0]))) return '';
  const lead = top => {
    const names = list.format(top.map(r => esc(r.station) + ' MRT'));
    return names + (top.length > 1 ? ' tied for the most' : ' had the most');
  };
  const count = (n, top) => `${n} sale${n === 1 ? '' : 's'}${top.length > 1 ? ' each' : ''}`;
  const sample = price.length > 1 ? count(price[0].within, price) : `${price[0].within} of ${price[0].n}`;
  const first = `From ${span}, ${lead(price)} ${rail.id} sales within 500 m at ${money(budget)} or less (${sample}).`;
  const second = lease.length
    ? `Among flats that also had at least 60 years left on the lease at sale, ${lead(lease)} (${count(lease[0].within60, lease)}).`
    : 'No flat meeting the price limit in these station groups had at least 60 years left on the lease at sale.';
  return first + ' ' + second;
}

function mrtBudget(rail, span, budget, withinBudget, esc, peer, leaders) {
  // Keep the same row order as the median prices. Lead with the largest sample meeting both limits.
  const best = rail.rows.filter(r => r.within)
    .sort((a, b) => (b.within60 ?? -1) - (a.within60 ?? -1) || b.within - a.within)[0];
  const answer = leaders ? [leaders] : [];
  if (best && !leaders) {
    const { station, n, within, within60 } = best;
    const sales = within === n ? `all ${n}` : `${within} of ${n}`;
    answer.push(`For ${rail.id} flats within 500 m of ${esc(station)} MRT, ${sales} sales were ${money(budget)} or less from ${span}.`);
    if (within60 !== null) {
      const quantity = within === 1 ? 'That flat' : !within60 ? 'None of those flats'
        : within60 === within ? `All ${within}` : `Of those, ${within60}`;
      answer.push(`${quantity} had ${within === 1 && !within60 ? 'fewer than' : 'at least'} 60 years left on the lease at sale.`);
    }
  }
  const rows = rail.rows.map(({ station, n, within, within60, lowest }) => {
    const count = `${within} of ${n}`;
    const name = esc(station);
    const shortcut = (filter, label) => `<span data-station-${filter}="${name}" data-station-limit="${budget}">${label}</span>`;
    if (!within) answer.push(`None of the ${n} sales near ${name} MRT met this limit. The lowest price there was ${money(lowest)}.`);
    return { cells: [
      name, within ? shortcut('sales', count) : count,
      within60 ? shortcut('lease', within60) : within60 ?? '–',
    ] };
  });
  const matched = rail.rows.reduce((total, row) => total + row.within, 0);
  const location = rail.rows.length === 1 ? `within 500 m of ${esc(rail.rows[0].station)} MRT` : 'in these station groups';
  const coverage = withinBudget.length
    ? `${matched} of the ${withinBudget.length} sales within budget in ${esc(rail.town)} were ${location}.`
    : 'No sales in the town were within this budget.';
  const missing = rail.rows.some(r => r.within60 === null) ? ' A dash means lease data is incomplete.' : '';
  return `
  <div id="mrt-budget">
    <h3>How many ${rail.id} flats near the MRT sold for ${money(budget)} or less?</h3>
    <p>${answer.join(' ')}</p>
${table(['MRT station', `Up to ${money(budget)}`, 'Also 60+ yrs'], rows, 'station-counts')}
    <p class="src">“Also 60+ yrs” counts flats within budget that had at least 60 years left on the lease at sale.${missing} ${coverage}</p>${peer ? `
    <div class="sales-links"><a href="${detailPath(peer, rail.slug)}#mrt-budget">Compare ${peer.type} sales at the same limit</a></div>` : ''}
  </div>`;
}

function stationPrices(rail, span, n, esc, budget, withinBudget, peer) {
  const { network, accessed } = rail;
  const prefix = network.toLowerCase();
  const leaders = network === 'MRT' ? mrtBudgetLeaders(rail, span, budget, esc) : '';
  const lrt = network === 'LRT' ? lrtBudget(rail, span, budget, withinBudget, esc) : '';
  const sources = stationSources(rail);
  const where = network === 'LRT' ? `the ${esc(rail.town)} LRT line`
    : rail.rows.length > 2 ? `MRT stations in ${esc(rail.town)}`
    : `${rail.rows.map(r => esc(r.station)).join(' and ')} MRT`;
  const exits = sources.line ? `<a href="${sources.line}">${esc(rail.town)} LRT</a>` : 'MRT';
  const method = rail.town === 'Sengkang' && sources.line
    ? `We used exits along the ${exits} line. At Sengkang interchange, LTA lists <a href="https://www.sbstransit.com.sg/Service/TrainInformation?Station=SKG&amp;TrainLine=NEL">exits A to D</a> under Sengkang MRT. We included all four.`
    : `We used only ${exits} exits.`;
  // Include every station sharing either end of the displayed price range.
  const bounds = new Set([money(rail.rows[0].price), money(rail.rows.at(-1).price)]);
  const near = price => {
    const stops = rail.rows.filter(row => money(row.price) === price)
      .map(row => `${esc(row.station)} ${network} (${row.n} sales)`);
    return `<strong>${price}</strong> near ${stops.length === 2 ? 'both ' : ''}${list.format(stops)}`;
  };
  const prices = rail.rows.map(r => ({ cells: [
    `<span data-station-sales="${esc(r.station)}">${esc(r.station)}</span>`,
    money(r.price), r.n, r.area == null ? '–' : `${r.area} m²`, r.lease == null ? '–' : `${r.lease} yrs`,
  ] }));
  return `  <section id="${prefix}-prices" aria-labelledby="${prefix}-heading">
  <h2 id="${prefix}-heading">What did ${rail.id} flats near ${where} sell for?</h2>
  <p>From ${span}, the median price was ${Array.from(bounds, near).join(' and ')}. Size, floor and remaining lease can also affect prices.</p>
  <p>${matchedSales(rail)} of ${n} sales are in the table. We measured up to 500 m in a straight line to the nearest ${stationExit(rail)}. The walk can be longer.</p>
  <p class="src">Price, floor area and years left on the lease are medians at sale. <a href="#${prefix}-sources">How we matched blocks</a></p>${lrt ? `
  <p><a href="#lrt-budget-heading">Compare sales up to ${money(budget)} by LRT station</a></p>` : ''}${leaders ? `
  <p><a href="#mrt-budget">Compare sales up to ${money(budget)} by station and remaining lease</a></p>` : ''}
${table(['Station', 'Price', 'Sales', 'Area', 'Lease'], prices)}
  <details id="${prefix}-method">
    <summary>How we matched blocks to ${network} stations</summary>
    <p id="${prefix}-sources">We matched HDB sales by town, street and block. All mapped addresses for a block must share one postcode and agree on the nearest station within 500 m. ${method} We show a station if it had at least ${MIN_TYPE_SALES} sales across at least three blocks.</p>
    <p>Blocks outside that distance, uncertain matches and smaller samples still count in <a href="#all-sales">all ${n} sales</a>. Check the walking route before a viewing.</p>
    <p class="src">Location data accessed ${esc(accessed)} from <a href="${sources.blocks}">HDB Property Information</a>, <a href="${sources.exits}">LTA MRT Station Exit</a> and Singapore Land Authority addresses via <a href="${sources.addresses}">OpenAddresses</a>. Used under the <a href="https://data.gov.sg/open-data-licence">Singapore Open Data Licence</a> and <a href="https://www.onemap.gov.sg/legal/opendatalicence.html">SLA’s open data licence</a>.</p>
  </details>${network === 'MRT' ? mrtBudget(rail, span, budget, withinBudget, esc, peer, leaders) : lrt}
  </section>`;
}

function budgetLeaseDetails(page, sales, tx) {
  if (page.compareSpace) {
    // Use the town page's price, size and remaining lease cutoffs.
    const sample = twoRoomSpace(tx);
    if (!sample?.median || sample.matches.length === sales.length) return null;
    const count = sample.matches.length;
    const { area, upper } = TWO_ROOM_SPACE;
    return {
      note: ` Of ${sample.comparable.length} flats with at least ${area} m² and 60 years left on the lease at sale, ${count} sold for ${money(upper)} or less. Their median price was ${money(sample.median)}.`,
      button: `<button type="button" hidden data-sale-budget="${upper}" data-sale-size="large" data-sale-lease="60plus" aria-controls="sale-records">Show ${count} sales with ${area}+ m² and 60+ years left</button>`,
    };
  }
  if ((!page.showBudgetLease && !page.compareLeases) || sales.length < MIN_BAND_SALES) return null;
  const years = sales.map(remainingYears);
  if (years.some(y => y === null || y < 0)) return null;
  const long = sales.filter((_, i) => years[i] >= 60);
  const note = ` Of these, ${long.length} had at least 60 years left on the lease at sale.`;
  if (!page.compareLeases) return { note };
  if (!long.length || long.length === sales.length) {
    const lo = Math.min(...years);
    const hi = Math.max(...years);
    const range = lo === hi ? lo : `${lo} to ${hi}`;
    return { note: ` All ${sales.length} had ${range} ${range === 1 ? 'year' : 'years'} left on the lease at sale.` };
  }
  if (long.length < MIN_BAND_SALES) return { note };
  const price = money(median(long.map(priceOf)));
  return {
    note: note + ` The median price for those ${long.length} was ${price}.`,
    button: `<button type="button" hidden data-sale-budget="${page.budget}" data-sale-lease="60plus" aria-controls="sale-records">Show ${long.length} with 60+ years left</button>`,
  };
}

// The town page uses a lower price than the 3-room guide. Keep the same
// limit for the 12-month lease range and for the button that opens those sales.
function townLeaseExample(t, page, tx, span) {
  if (t !== 'Ang Mo Kio' || page.id !== '3-room') return '';
  const limit = buyerBudget(t, page.id);
  if (!(limit < page.budget) || tx.some(r => !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return '';
  const sales = tx.filter(r => priceOf(r) <= limit);
  const years = sales.map(remainingYears);
  if (sales.length < MIN_BAND_SALES || years.some(y => y === null || y < 0 || y > 99)) return '';
  const low = Math.min(...years);
  const high = Math.max(...years);
  const range = low === high ? low : `${low} to ${high}`;
  return `
  <h3 id="lease-budget">How much lease was left on 3-room flats sold for ${money(limit)} or less?</h3>
  <p>From ${span}, ${sales.length} of ${tx.length} Ang Mo Kio 3-room flats sold for ${money(limit)} or less. They had <strong>${range} whole ${range === 1 ? 'year' : 'years'} left on the lease</strong> at sale. The median price was ${money(median(sales.map(priceOf)))}.</p>
  <button type="button" hidden data-sale-budget="${limit}" aria-controls="sale-records">Show ${sales.length} sales up to ${money(limit)}</button>`;
}

// Follow the town's example price here. The MRT and listing comparisons have their own limit.
export function lowestByLease(t, page, tx, window12, esc) {
  if (t !== 'Yishun' || page.id !== '3-room' || window12.length !== 12) return '';
  const limit = buyerBudget(t, page.id);
  if (tx.some(r => !Number.isFinite(priceOf(r)) || priceOf(r) <= 0)) return '';
  const sales = tx.filter(r => priceOf(r) <= limit).sort((a, b) => priceOf(a) - priceOf(b) || newest(a, b));
  if (sales.some(r => remainingYears(r) === null || remainingYears(r) < 0)) return '';
  const long = sales.filter(r => remainingYears(r) >= 60);
  const short = sales.filter(r => remainingYears(r) < 60);
  if (long.length < MIN_BAND_SALES || short.length < MIN_BAND_SALES) return '';

  const first = sales[0];
  const other = first === short[0] ? long[0] : short[0];
  const condition = other === long[0] ? 'at least 60' : 'under 60';
  function example(r) {
    const price = priceOf(r).toLocaleString('en-SG', { maximumFractionDigits: 2 });
    const area = areaOf(r) ? `${areaOf(r)} m², ` : '';
    return `<strong>$${price}</strong> at Blk ${esc(r.block)} ${esc(streetName(r.street_name))} (${area}storeys ${esc(storeys(r.storey_range))}, ${monthLabel(r.month)})`;
  }
  return `  <section id="lowest-prices" aria-labelledby="lowest-heading">
  <h2 id="lowest-heading">What was the cheapest 3-room resale flat in Yishun?</h2>
  <p>From ${monthLabel(window12.at(-1))} to ${monthLabel(window12[0])}, the lowest of ${tx.length} registered prices was ${example(first)}. The flat had ${remainingYears(first)} years left on the lease.</p>
  <p>For flats with ${condition} years left, the lowest price was ${example(other)}.</p>
  <p>Of the ${sales.length} sales up to ${money(limit)}, <strong>${long.length} had at least 60 years left</strong> at sale.</p>
  <div class="sales-links" role="group" aria-label="Yishun 3-room sales up to ${money(limit)}">
    <button type="button" hidden data-sale-budget="${limit}" aria-controls="sale-records">See all ${sales.length} up to ${money(limit)}</button>
    <button type="button" hidden data-sale-budget="${limit}" data-sale-lease="60plus" aria-controls="sale-records">See ${long.length} with 60+ years left</button>
  </div>
  </section>`;
}

// Keep the original publication groups. A guide must not link to later pages.
function priceGuides(page, t, townSlug, esc) {
  const peers = DETAIL_PAGES.filter(p => p !== page && addedBy(page)(p));
  const href = p => detailPath(p, p.town.toLowerCase().replaceAll(' ', '-'));
  const label = p => esc(`${titleCase(p.town)} ${p.noun}s`);
  if (!page.added) {
    return `  <p><a href="/hdb-prices/${townSlug}/">All ${esc(t)} HDB prices by flat type</a>. More sold prices: ${peers.map(p => `<a href="${href(p)}">${label(p)}</a>`).join(', ')}.</p>`;
  }
  const link = (p, text) => `<a href="${href(p)}" aria-label="${label(p)}">${esc(text)}</a>`;
  const here = peers.filter(p => p.town === page.town).sort((a, b) => a.id.localeCompare(b.id));
  const elsewhere = peers.filter(p => p.town !== page.town).sort((a, b) => a.town.localeCompare(b.town));
  const types = [...new Set(elsewhere.map(p => p.id))].sort();
  // Lead with the current flat size, then list the other sizes in order.
  const order = [page.id, ...types.filter(id => id !== page.id)];
  const groups = order.map(id => {
    const towns = elsewhere.filter(p => p.id === id);
    if (!towns.length) return '';
    if (towns.length === 1) return `    <a class="single-guide" href="${href(towns[0])}">${label(towns[0])}</a>`;
    return `    <details>
      <summary>${esc(towns[0].noun)}s <span>(${towns.length} towns)</span></summary>
      <div>${towns.map(p => link(p, titleCase(p.town))).join('')}</div>
    </details>`;
  });
  return `  <nav class="price-guides" aria-labelledby="more-prices">
    <h2 id="more-prices">Compare more resale prices</h2>
    <h3>In ${esc(t)}</h3>
    <div><a href="/hdb-prices/${townSlug}/" aria-label="All flat types in ${esc(t)}">All flat types</a>${here.map(p => link(p, p.noun + 's')).join('')}</div>
    <h3>In other towns</h3>
${groups.filter(Boolean).join('\n')}
  </nav>`;
}

// These are overlapping periods. Local medians need five sales, but the
// position comes from the same 10-sale comparison as the national guide.
function rankPeriods(window12, st, ranking) {
  if (!ranking.recent) return '';
  const row = (months, { n, med }, place) => {
    const start = window12[months - 1];
    const end = window12[0];
    const from = start.slice(0, 4) === end.slice(0, 4) ? monthLabel(start).slice(0, 3) : monthLabel(start);
    const price = n >= MIN_BAND_SALES ? money(med) : '–';
    const count = n === 1 ? '1 sale' : `${n.toLocaleString('en-SG')} sales`;
    const position = place ? `${place.rank} of ${place.total}${place.tied ? ' <small>Joint rank</small>' : ''}` : 'Unranked';
    return { cells: [
      `${months} months <small>${from}–${monthLabel(end)}</small>`,
      `${price} <small>${count}</small>`,
      position,
    ] };
  };
  return table(['Period', 'Median', 'Town rank'], [
    row(3, ranking.recent, ranking.recent.place),
    row(12, st, ranking),
  ], 'mini period-ranks') + '\n';
}

function nationalComparison(page, town, span, window12, st, ranking, esc) {
  // Compare the rounded figures on the two pages so the difference adds up.
  const gap = Math.round(st.med) - Math.round(ranking.median);
  const difference = gap === 0 ? 'That matched the Singapore median.'
    : `That was ${money(Math.abs(gap))} ${gap < 0 ? 'below' : 'above'} the Singapore median of ${money(ranking.median)}.`;
  const sample = ranking.recent?.n < MIN_TYPE_SALES
    ? ` A median needs at least ${MIN_BAND_SALES} sales.` : '';
  return `  <h2 id="other-towns">How do ${page.type} prices in ${esc(town)} compare?</h2>
${rankPeriods(window12, st, ranking)}  <p class="town-comparison">From ${span}, the median ${page.type} resale price in ${esc(town)} was ${money(st.med)}. ${difference}
    <a href="${esc(ranking.href)}">Compare ${page.type} medians in ${ranking.total} towns</a>
    <span>Rank 1 is the lowest median. Ties share a rank. A town needs at least ${MIN_TYPE_SALES} sales in a period to rank.${sample}</span></p>
  <h3>Nearby towns over 12 months</h3>`;
}

function maisonetteAnswer(town, townSlug, span, st, prices) {
  const place = prices.ranks.get(townSlug);
  const position = place && place.total > 1
    ? ` That put ${town} at ${place.tied ? 'joint ' : ''}rank ${place.rank} of ${place.total} towns with at least ${MIN_TYPE_SALES} sales, lowest median first.` : '';
  const gap = Math.round(st.med) - Math.round(prices.med);
  const difference = gap ? `${money(Math.abs(gap))} ${gap < 0 ? 'below' : 'above'}` : 'equal to';
  return `From ${span}, ${town} recorded ${st.n} maisonette sales at a median of ${money(st.med)}.${position} The local median was ${difference} the Singapore median of ${money(prices.med)} across all ${prices.n} maisonette sales.`;
}

function maisonetteComparison(town, townSlug, span, st, prices, townMeta, esc) {
  const { towns, ranks, n, executive, fiveRoom } = prices;
  const rows = towns.filter(row => row.n >= MIN_BAND_SALES).sort((a, b) =>
    Number(ranks.has(b.slug)) - Number(ranks.has(a.slug)) || a.med - b.med || a.name.localeCompare(b.name));
  const counts = towns.filter(row => row.n > 0 && row.n < MIN_BAND_SALES)
    .map(row => `${esc(row.name)} (${row.n})`).sort();
  const none = towns.filter(row => !row.n).map(row => esc(row.name)).sort();
  const split = executive && fiveRoom && n === executive + fiveRoom
    ? `HDB classified ${executive} of these sales as Executive and ${fiveRoom} as 5-room.`
    : 'This comparison includes all flat types recorded as maisonettes.';
  const body = rows.map(row => {
    const place = ranks.get(row.slug);
    const label = place ? `${place.tied ? 'Joint rank' : 'Rank'} ${place.rank} of ${place.total}` : 'Unranked';
    const name = esc(row.name).replace('/', '/<wbr>');
    const current = row.slug === townSlug;
    const href = `/hdb-prices/${row.slug}/${row.hasModel ? '#maisonettes' : ''}`;
    const link = townMeta?.has(row.slug) ? `<a href="${href}">${name}</a>` : name;
    const sales = current ? `<a href="#all-sales" aria-label="See all ${row.n} ${esc(town)} maisonette sales">${row.n}</a>` : row.n;
    return { cells: [
      current ? `<strong>${name}</strong>` : link,
      `${money(row.med)}<br><span>${label}</span>`, sales,
    ] };
  });
  return `  <h2 id="other-towns">How do ${esc(town)} maisonette prices compare?</h2>
  <p>${esc(maisonetteAnswer(town, townSlug, span, st, prices))}</p>
  <p>${split} <a href="/hdb-prices/executive-flat-prices.html#executive-model-ranks">Compare Executive maisonettes only</a>.</p>
  <p class="src">Ties share a rank. Towns with ${MIN_BAND_SALES} to ${MIN_TYPE_SALES - 1} sales have a median but no rank.</p>
${table(['Town', 'Median', 'Sales'], body, 'mini model-ranks')}
${counts.length ? `  <p class="src">HDB recorded fewer than ${MIN_BAND_SALES} maisonette sales in ${list.format(counts)}. We show only the counts for these towns.</p>` : ''}
${none.length ? `  <p class="src">No recorded maisonette sales in ${list.format(none)}.</p>` : ''}`;
}

export function detailBody({ page, t, townSlug, tx, st, window12, compare, ranking, modelPrices, townMeta, rent, other, valueCard, esc, rail, peer, nearStations, lowest }) {
  const span = `${monthLabel(window12[window12.length - 1])} to ${monthLabel(window12[0])}`;
  const plural = page.model ? 'maisonettes' : `${page.type} flats`;
  const known = st.lease.filter((b) => b.med !== null);
  const [shortest, longest] = [known[0], known[known.length - 1]];
  const lowFloor = st.floors.find((b) => b.med !== null);
  const highFloor = [...st.floors].reverse().find((b) => b.med !== null);
  const years = tx.map(remainingYears).filter((y) => y !== null);
  const withinBudget = tx.filter(r => fitsBudget(priceOf(r), page));
  const budgetAction = withinBudget.length
    ? `<button type="button" hidden data-sale-budget="${page.budget}" aria-controls="sale-records">Sales up to ${money(page.budget)}</button>` : '';
  const links = `  <nav class="sales-links" aria-label="Resale prices">
    <a href="#all-sales">Sales by block</a>${rail ? `\n    <a href="#${rail.network.toLowerCase()}-prices">By ${rail.network} station</a>` : ''}
    <a href="#by-street">Street prices</a>${modelPrices ? '\n    <a href="#other-towns">Town rankings</a>' : ''}
    ${budgetAction}
    <a href="#for-sale">Find flats for sale</a>${rail ? '\n    <a href="#check-price">Check a flat</a>' : ''}
  </nav>`;
  const parts = [valueCard, streetSplit(st) ? '' : leaseSplit(st), links, lowest, mainStreet(st, page, span, esc)].filter(Boolean);
  if (page.model) parts.push(streetBudgets(page, t, st.streets, withinBudget, span, esc));
  if (nearStations && t === 'Jurong East' && page.id === '3-room') {
    parts.push('  <p><a href="/hdb-prices/jurong-east/#jurong-east-mrt">Compare 3-room prices near Jurong East and Chinese Garden MRT</a></p>');
  }
  if (rail) parts.push(stationPrices(rail, span, st.n, esc, page.budget, withinBudget, peer));
  const comparison = budgetComparison(page, withinBudget, other, townSlug, esc(t), span);
  if (comparison) parts.push(comparison);
  parts.push(flatCheckHtml({ page, t, st, esc }));
  const bands = page.model ? maisonetteSizes : sizes[page.type];
  const filter = salesFilter([...tx].sort(newest)[0], esc, bands, rail);
  const station = r => rail ? esc(publishedStation(rail, r)) : '';

  if (tx.length > LIST_ALL_UP_TO) {
    parts.push(`  <h2>Latest ${esc(t)} ${page.type} sales</h2>
${table(['Flat', ...SALE_HEADS], [...tx].sort(newest).slice(0, 12).map((r) => saleRow(r, `Blk ${esc(r.block)} ${esc(streetName(r.street_name))}`)), 'sales')}
  <p><a href="#all-sales">See all ${st.n} sales by street</a></p>`);
  } else {
    parts.push(`  <h2 id="all-sales">All ${st.n} ${esc(t)} ${page.noun} sales, ${span}</h2>
${filter}
  <div id="sale-records">
${table(['Flat', ...SALE_HEADS], [...tx].sort(newest).map((r) => saleRow(r, `Blk ${esc(r.block)} ${esc(streetName(r.street_name))}`, bands, station(r))), 'sales')}
  </div>`);
  }

  const areas = tx.map(areaOf).filter(a => a !== null);
  if (areas.length) {
    const rows = bands.map(b => band(`<span data-size-sales="${b.id}">${b.label}</span>`,
      tx.filter(r => areaOf(r) !== null && b.includes(areaOf(r))))).filter(b => b.n);
    parts.push(`  <h2 id="by-size">How big were the ${plural} sold in ${esc(t)}?</h2>
  <p>In ${esc(t)}, the median floor area for ${plural} was <strong>${median(areas)} m²</strong> across ${areas.length} sales from ${span}. Sizes ranged from ${Math.min(...areas)} to ${Math.max(...areas)} m².</p>
${table(['Area (m²)', 'Median price', 'Sales'], rows.map(bandRow))}
${newerSmaller(tx, bands)}  <p class="src">HDB floor areas are approximate.${rows.some(b => b.med === null) ? ` A dash means fewer than ${MIN_BAND_SALES} sales.` : ''} Compare the remaining lease and storey as well as size.</p>`);
  }

  const gap = known.length > 1 ? longest.med - shortest.med : 0;
  const lo = Math.min(...years), hi = Math.max(...years);
  const range = lo === hi ? lo : `${lo} to ${hi}`;
  const leaseRange = years.length === tx.length && lo >= 0 ? `The flats had ${range} years left at sale. ` : '';
  const leaseText = known.length > 1
    ? `${esc(t)} ${plural} with ${longest.label.toLowerCase()} left sold for a median ${money(longest.med)}, ${k1000(Math.abs(gap))} ${gap >= 0 ? 'more' : 'less'} than those with ${shortest.label.toLowerCase()} left. Newer flats are often on different streets, so lease is not the only reason for the gap.`
    : `${leaseRange}${known.length ? 'Only one' : 'No'} lease band had at least ${MIN_BAND_SALES} sales. Compare individual flats by remaining lease, street and floor.`;
  parts.push(`  <h2 id="by-lease">Prices by remaining lease</h2>
  <p>${leaseText}</p>${known.length > 1 ? `\n${table(['Lease left at sale', 'Median', 'Sales'], st.lease.map(bandRow))}` : ''}`);

  const floorCounts = st.floors.map((b) => b.n);
  parts.push(`  <h2 id="by-floor">Prices by floor</h2>
  <p>${page.model ? `Each range had only ${Math.min(...floorCounts)} to ${Math.max(...floorCounts)} sales, so one unusual flat can move its median. Compare flats in your own block first.` : lowFloor && highFloor && lowFloor !== highFloor ? `Floors ${highFloor.label} sold for a median ${money(highFloor.med)}, against ${money(lowFloor.med)} for floors ${lowFloor.label}. Part of that comes from taller, newer blocks, so compare floors within your own block where you can.` : 'Compare floors within your own block where you can.'}</p>
${table(['Floor', 'Median', 'Sales'], st.floors.map(bandRow))}`);

  if (!page.model && page.added) {
    parts.push(streetBudgets(page, t, st.streets, withinBudget, span, esc));
  } else if (!page.model) parts.push(`  <h2 id="by-street">Prices by street</h2>
${table(['Street', 'Median', 'Sales'], st.streets.map((s) => bandRow(band(`<span data-street-sales="${esc(s.raw)}">${esc(s.name)}</span>`, s.rows))))}
  <p class="src">A dash means fewer than ${MIN_BAND_SALES} sales, too few for a fair median.</p>`);

  parts.push(`  <h2 id="by-quarter">Prices over the last 12 months</h2>
${table(['Months', 'Median', 'Sales'], quarterRows(tx, window12).map(bandRow))}
  <p class="src">These medians move with which flats happened to sell, not only with the market.</p>`);

  if (modelPrices) {
    parts.push(maisonetteComparison(t, townSlug, span, st, modelPrices, townMeta, esc));
  } else if (compare.length) {
    parts.push(ranking ? nationalComparison(page, t, span, window12, st, ranking, esc)
      : `  <h2 id="other-towns">${page.model ? 'Maisonette' : page.type} prices in ${page.model ? 'other' : 'nearby'} towns</h2>`);
    parts.push(table(['Town', 'Median', 'Sales'], [{ name: t, med: st.med, n: st.n }, ...compare].sort((a, b) => a.med - b.med).map((c) => ({
      cells: [c.href ? `<a href="${c.href}">${esc(c.name)}</a>` : `<strong>${esc(c.name)}</strong>`, money(c.med), c.n],
    }))));
    if (page.added) parts.push('  <p><a href="#more-prices">Browse prices by town and flat size</a></p>');
  }

  const choices = [`<li><strong>Sell:</strong> half of recent sales were between ${k1000(st.p25)} and ${k1000(st.p75)}. What you keep is the price less your loan, the CPF refund with accrued interest and your selling costs. <a href="/insights/how-to-sell-hdb-flat-singapore.html">See the selling steps</a>${page.added ? ' and <a href="/insights/hdb-sale-proceeds-when-you-get-the-money.html">when you get the money</a>' : ''}.</li>`];
  if (rent?.months?.length) {
    const { first, last } = rentalPeriod(rent.months);
    choices.push(`<li><strong>Rent it out:</strong> ${page.model ? `Executive flats in ${esc(t)}, the group that includes most maisonettes, rented` : `${page.type} flats in ${esc(t)} rented`} for a median ${money(rent.med)} a month (${rent.n} rentals approved by HDB, ${first} to ${last}). That is before tax, upkeep and empty months. You need to have met your Minimum Occupation Period and to get HDB's approval first. <a href="/rent-out/">See how renting out works</a>.</li>`);
  }
  if (other) {
    const diff = other.med - st.med;
    const type = page.compare.toLowerCase().replace(' ', '-');
    const own = DETAIL_PAGES.find((p) => p.town === page.town && p.id === type && addedBy(page)(p));
    const see = `<a href="${own ? detailPath(own, townSlug) : `/hdb-prices/${townSlug}/#${type}`}">See ${type} sales</a>`;
    choices.push(diff > 0
      ? `<li><strong>Move to a bigger flat:</strong> the median ${esc(t)} ${type} flat sold for ${money(other.med)}, ${k1000(diff)} more than the median ${page.noun}. ${see}.</li>`
      : `<li><strong>Move to a smaller flat:</strong> the median ${esc(t)} ${type} flat sold for ${money(other.med)}, ${k1000(-diff)} less than the median ${page.noun}. ${see}.</li>`);
  }
  choices.push('<li><strong>Buy a condo:</strong> the order you sell and buy changes the cash you need. <a href="/insights/sell-hdb-first-or-buy-condo-first.html">Compare selling first with buying first</a>.</li>');
  parts.push(`  <h2 id="options">Sell, rent out or move?</h2>
  <ul class="link-list">
    ${choices.join('\n    ')}
  </ul>
  <p><a href="#check-price">Compare your own flat with these sales</a></p>`);

  const budgetAreas = withinBudget.map(areaOf).filter(m => m !== null);
  const leases = budgetLeaseDetails(page, withinBudget, tx);
  const sizeNote = budgetAreas.length === withinBudget.length && budgetAreas.length >= MIN_BAND_SALES
    ? ` Their median floor area was ${median(budgetAreas).toLocaleString('en-SG')} m².` : '';
  const typeTip = page.model
    ? 'Check the floor plan with the seller to confirm it’s a maisonette.'
    : `Choose ${page.type} for the flat type.`;
  const budgetButton = withinBudget.length
    ? `<button type="button" hidden data-sale-budget="${page.budget}" aria-controls="sale-records">Show ${withinBudget.length} ${withinBudget.length === 1 ? 'sale' : 'sales'} up to ${money(page.budget)}</button>` : '';
  parts.push(`  <section id="for-sale">
  <h2>Where can I find ${article(t)} ${esc(t)} ${page.noun} for sale?</h2>
  <p>${findListings(esc(t), { typeTip })}</p>
  <p>These figures cover registered sales. Check HDB for current availability.</p>
  <p>From ${span}, <strong>${withinBudget.length} of ${tx.length} ${esc(t)} ${plural}</strong> sold for ${money(page.budget)} or less.${sizeNote}${leases?.note || ''}</p>
  ${[budgetButton, leases?.button].filter(Boolean).join(' ')}${townLeaseExample(t, page, tx, span)}
  <p><a href="/buy/#compare-listings">Compare two asking prices</a> by floor area. Match the storey and lease against <a href="#all-sales">sales by block</a>.</p>
  <p><a href="/calculator/">Estimate your loan</a>, <a href="/stamp-duty-calculator/">work out stamp duty</a> and <a href="/buy/">see the steps to buy</a>.</p>
  ${REQUEST_FOR_VALUE}
  </section>`);

  if (tx.length > LIST_ALL_UP_TO) {
    parts.push(`  <h2 id="all-sales">All ${st.n} sales by street</h2>
${filter}
  <div id="sale-records">
${[...st.streets].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map((s) => `  <details class="blk"><summary>${esc(s.name)} (${s.rows.length})</summary>
${table(['Block', ...SALE_HEADS], [...s.rows].sort(newest).map((r) => saleRow(r, esc(r.block), bands, station(r))), 'sales')}
  </details>`).join('\n')}
  </div>`);
  }
  parts.push(priceGuides(page, t, townSlug, esc));
  return parts.join('\n');
}

/** Dataset and FAQPage nodes; the FAQ is rendered on the page from the same node. */
export function detailSchema({ page, t, st, canonical, window12, dateModified, DATASET, rail, modelPrices, townSlug }) {
  const plural = page.model ? 'maisonettes' : `${page.type} HDB flats`;
  const to = monthLabel(window12[0]);
  const q = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  const busiest = st.streets[0];
  const leaders = st.streets.filter(s => s.rows.length === busiest.rows.length);
  const split = streetSplit(st);
  const [a, b] = [st.lease.find((l) => l.med !== null), [...st.lease].reverse().find((l) => l.med !== null)];
  const questions = [
    q(page.model ? `How much does a maisonette in ${t} cost?` : `What is the median price of a ${page.type} flat in ${t}?`,
      `${money(st.med)}, from ${st.n} resale transactions in the 12 months to ${to}. Half sold between ${k1000(st.p25)} and ${k1000(st.p75)}.`),
    q(`What were the lowest and highest prices for ${t} ${plural}?`, priceOf(st.lowest) === priceOf(st.highest)
      ? `All ${st.n} sales in the 12 months to ${to} were at ${money(priceOf(st.lowest))}.`
      : `In the 12 months to ${to}, the lowest was ${saleText(st.lowest, st.streets)}. The highest was ${saleText(st.highest, st.streets)}.`),
    q(`Which ${leaders.length > 1 ? 'streets' : 'street'} in ${t} had the most ${page.model ? 'maisonette' : page.type} sales?`, leaders.length > 1
      ? `${list.format(leaders.map(s => s.name))} tied for first with ${busiest.rows.length} sales each, out of ${st.n} in the 12 months to ${to}.`
      : `${busiest.name}, with ${busiest.rows.length} of the ${st.n} sales in the 12 months to ${to}${split ? ', ' + split.prices : '.'}`),
  ];
  if (modelPrices) {
    const span = `${monthLabel(window12.at(-1))} to ${to}`;
    questions.push(q(`How does the median price of a ${t} maisonette rank in Singapore?`,
      maisonetteAnswer(t, townSlug, span, st, modelPrices)));
  }
  if (a && b && a !== b) {
    questions.push(q(`How do ${t} ${page.type} prices change with remaining lease?`, st.lease.filter((l) => l.med !== null).map((l) => `${l.label}: median ${money(l.med)} from ${l.n} sales`).join('. ') + '.'));
  }
  if (rail?.rows.length === 1) {
    const station = rail.rows[0];
    questions.push(q(`How much did ${t} ${page.type} flats near ${station.station} MRT sell for?`,
      `The median was ${money(station.price)}. Blocks within 500 m of ${station.station} MRT accounted for ${station.n} of ${st.n} sales in the 12 months to ${to}. Only ${station.station} met the minimum of 10 sales across at least 3 blocks. We measured in a straight line to the nearest MRT exit. Walking distances vary.`));
  } else if (rail) {
    questions.push(q(`How many ${t} ${page.type} sales are in the ${rail.network} comparison?`,
      `${matchedSales(rail)} of ${st.n} sales in the 12 months to ${to}, grouped by ${rail.rows.length} stations. We measured up to 500 m in a straight line from each block to the nearest ${stationExit(rail)}. Walking distances vary.`));
  }
  return [{
    '@type': 'Dataset',
    ...(rail ? { citation: Object.values(stationSources(rail)) } : {}),
    name: `${t} ${page.model ? 'maisonette' : `${page.type} HDB`} resale prices, 12 months to ${to}`,
    description: `Median price, price per square foot and sales by lease, floor and street for ${t} ${plural}, calculated from registered resale transactions.`,
    url: canonical, license: 'https://data.gov.sg/open-data-licence', isAccessibleForFree: true, dateModified,
    temporalCoverage: `${window12[window12.length - 1]}/${window12[0]}`,
    spatialCoverage: { '@type': 'Place', name: `${t}, Singapore` },
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: `https://data.gov.sg/datasets/${DATASET}/view`,
    variableMeasured: [
      { '@type': 'PropertyValue', name: 'Median resale price', value: Math.round(st.med), unitText: 'SGD' },
      { '@type': 'PropertyValue', name: 'Median price per square foot', value: Math.round(st.psf), unitText: 'SGD per sq ft' },
      { '@type': 'PropertyValue', name: 'Sales', value: st.n, unitText: 'count' },
    ],
  }, { '@type': 'FAQPage', mainEntity: questions }];
}

export const MAISONETTE_CSS = `
#other-towns,.model-ranks a{scroll-margin-block:max(98px,4rem)}
#other-towns{line-height:1.3;text-wrap:balance}
#other-towns+p+p{margin-top:12px}
#other-towns+p+p a{font-weight:600}
#other-towns+p+p+.src{margin-top:8px}
.tbl .model-ranks :is(th,td){white-space:normal;overflow-wrap:anywhere}
.model-ranks td span{display:block;color:var(--muted);font-size:.85rem;line-height:1.4}
.model-ranks a{display:inline-flex;align-items:center;min-height:44px;line-height:1.35}
.model-ranks td:last-child a{min-width:44px;justify-content:flex-end}
.model-ranks a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.model-ranks tr:has(strong){background:rgba(5,150,105,.09)}
@container detail (max-width:22rem){
  .tbl table.model-ranks :is(td,th){padding-inline:4px}
}`;

export const PRICE_GUIDE_CSS = `
.vc-note .vc-comparison{display:inline-flex;min-height:44px;flex-direction:column;justify-content:center;line-height:1.45;text-decoration:none;color:var(--muted)}
.vc-comparison strong{font-size:.92rem;color:var(--emerald-text);text-decoration:underline;text-underline-offset:.2em}
.vc-comparison:focus-visible,.town-comparison a:focus-visible{outline:2px solid currentColor;outline-offset:3px}
#other-towns,.vc-comparison,.town-comparison a{scroll-margin-block:max(98px,4rem)}
#other-towns{line-height:1.3;text-wrap:balance}
.town-comparison{margin-bottom:12px}
.tbl+.town-comparison{margin-top:12px}
.tbl .period-ranks small{display:block;font-size:.83rem;color:var(--muted)}
.tbl table.period-ranks :is(th,td):last-child{white-space:normal}
#by-street+p+.detail-table{margin-block:12px}
#by-street+p+.detail-table td:first-child,#by-street+p+.detail-table td:first-child .show-street{text-wrap:balance}
.town-comparison a{display:flex;width:fit-content;align-items:center;min-height:44px;font-weight:600;text-decoration:underline;text-underline-offset:.2em}
.town-comparison span{font-size:.9rem;color:var(--muted)}
.town-comparison span,.vc-comparison span{display:block;text-wrap:balance}
.town-comparison+h3{font-size:1.05rem;margin-bottom:6px}
#other-towns~p a[href="#more-prices"]{display:inline-flex;align-items:center;min-height:44px}
#more-prices,.price-guides :is(a,summary){scroll-margin-block:max(96px,4rem)}
.price-guides h3{margin:18px 0 8px;font-size:1rem;color:var(--navy)}
.price-guides div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:8px}
.price-guides a,.price-guides details{border:1px solid #bdc9cf;border-radius:10px;background:#fff}
.price-guides a{display:flex;align-items:center;min-height:46px;padding:8px 12px;line-height:1.4;font-weight:600;text-decoration:underline;text-underline-offset:3px}
.price-guides details,.price-guides .single-guide{margin-top:8px}
.price-guides summary{cursor:pointer;color:var(--navy);padding:11px 12px;min-height:48px;font-weight:600}
.price-guides summary span{color:var(--muted);font-weight:400}
.price-guides details div{padding:0 10px 10px}
.price-guides :is(a,summary):focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
.price-guides :is(a,summary):hover{text-decoration-thickness:2px;text-decoration-line:underline}
html.jt-theme-dark .price-guides :is(a,details){background:#102447;border-color:#7692ab}
html.jt-theme-dark .price-guides summary{color:#f8fafc}`;

export const DETAIL_CSS = `
:is(#check-price,#all-sales,#by-street,#by-lease){scroll-margin-top:max(88px,3rem)}
.tbl table.sales{min-width:0}
.tbl table.sales :is(th,td){padding:9px 12px;white-space:nowrap}
.tbl table.sales td.l,.tbl table.sales th.l,details.blk .sales :is(th,td):first-child{text-align:left;white-space:normal}
details.blk .sales :is(th,td):nth-child(4){text-align:right}
@media(max-width:600px){.tbl table.sales{font-size:.8rem}.tbl table.sales :is(th,td){padding:8px 5px}.tbl table.sales td.l{min-width:74px}details.blk .tbl table.sales :is(th,td){padding:8px 4px;min-width:0}.tbl table.sales th{letter-spacing:.2px}}
main .vc{grid-template-columns:1fr}
main .link-list a{text-decoration:underline}
main .vc{margin:18px 0 14px}
main .lede+.src{margin-bottom:18px}
@media(max-width:600px){main{padding-top:24px}}
.sales-links,.filter-controls{display:flex;flex-wrap:wrap;gap:8px}
.sales-links{margin:0 0 24px}
.sales-links button{cursor:pointer;background:none;font-family:inherit}
.sales-links :is(a,button:not([hidden])),#sales-filter button{display:flex;align-items:center;justify-content:center;min-height:46px;padding:9px 12px;border-radius:10px;font-size:.9rem;font-weight:700;line-height:1.4;text-align:center}
.sales-links :is(a,button){flex:1 1 8rem;min-width:0;text-decoration:none;border:1px solid currentColor;color:var(--emerald-text)}
.sales-links button:not([hidden]){padding-inline:6px}
.sales-links a:first-child,#sales-filter button{background:#075c4d;border:1px solid #075c4d;color:#fff}
.sales-links :is(a,button):hover{text-decoration:underline;text-underline-offset:3px}
#for-sale{scroll-margin-top:max(112px,4rem)}
#for-sale h2{text-wrap:balance}
#for-sale p+p{margin-top:12px}
#for-sale a{text-decoration:underline;text-underline-offset:3px}
#for-sale [data-sale-budget]{cursor:pointer;max-width:100%;min-height:46px;padding:10px 16px;margin:14px 0;background:#075c4d;border:1px solid #075c4d;color:#fff;border-radius:10px;font:inherit;font-weight:700;line-height:1.4;scroll-margin-block:100px}
#for-sale [data-sale-budget]:hover{text-decoration:underline}
#for-sale :focus-visible{outline:3px solid var(--emerald-text);outline-offset:3px}
#sales-filter{margin-bottom:14px;scroll-margin-top:max(88px,3rem)}
.filter-label{display:flex;align-items:center;justify-content:space-between;gap:0 12px;flex-wrap:wrap}
.filter-label label{font-weight:700}
.filter-label a{text-decoration:underline;text-underline-offset:3px;display:flex;align-items:center;font-size:.88rem;min-height:44px}
#sales-filter [role=status]:focus-visible{outline-width:2px;border-radius:4px}
#sale-limits[hidden]{display:none}
#sale-limits{margin-top:6px}
#sale-limits summary{color:var(--emerald-text);font-size:1rem;font-weight:600;padding:11px 0;min-height:46px;cursor:pointer}
.sale-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:10px;margin:4px 0 12px}
@media(max-width:36rem){.sale-fields label:first-child{grid-column:1/-1}}
#by-size+p+.detail-table{margin-block:12px}
#sale-status{scroll-margin-top:max(88px,3rem)}
.sale-fields label{display:flex;flex-direction:column;justify-content:flex-end;gap:5px;font-size:.9rem;font-weight:600;min-width:0}
#sales-filter .sale-fields :is(input,select){width:100%;flex:0 0 auto;font-weight:400}
#sales-filter input[aria-invalid=true]{border-color:#b93927}
html.jt-theme-dark #sales-filter input[aria-invalid=true]{border-color:#ffa896}
html.jt-theme-dark #sales-filter select{color-scheme:dark}
#sales-filter :is(input,select,button),:is(.show-street,.show-size){font-family:inherit;min-width:0;max-width:100%}
#sales-filter :is(input,select){flex:1 1 9rem;min-height:48px;font-size:max(16px,1rem);padding:9px 12px;background:transparent;border:1px solid #738694;border-radius:10px;color:inherit}
#sales-filter button{flex:0 0 auto;cursor:pointer}
#sales-filter button:disabled{background:transparent;border-color:#80909c;color:var(--muted);cursor:default}
#sales-filter [role=status]{margin:8px 0 0;line-height:1.45;font-size:.88rem}
#sale-records [hidden],#sale-records[hidden],#sales-filter[hidden]{display:none}
:is(.show-street,.show-size){display:block;min-height:44px;background:none;padding:4px 0;cursor:pointer;font-size:inherit;line-height:1.4;text-align:left;font-weight:600;overflow-wrap:anywhere;color:var(--emerald-text);border:0;text-decoration:underline;text-underline-offset:3px}
:is(.sales-links,#sales-filter) :focus-visible,:is(.show-street,.show-size):focus-visible{outline:3px solid var(--emerald-text);outline-offset:3px}
.detail-table{container:detail / inline-size}
.detail-table :is(td,th){font-variant-numeric:tabular-nums}
.tbl table.mini :is(td,th):last-child{white-space:nowrap}
.tbl table.mini td:has(:is(.show-street,.show-size)){padding-block:0}
@container detail (max-width:23rem){
  .tbl table.mini :is(td,th){padding-inline:6px}
  .tbl table.mini th{letter-spacing:.25px}
}
@container detail (max-width:35rem){
  .detail-table table.sales,.detail-table table.sales tbody{display:block}
  .detail-table table.sales thead{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
  .detail-table table.sales tr[role=row]:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.2fr) minmax(0,1fr);gap:8px 5px;padding:12px 10px}
  .detail-table table.sales tbody tr+tr{border-top:1px solid rgba(120,135,155,.38)}
  main .tbl.detail-table table.sales tbody td{padding:0}
  main .detail-table table.sales tbody td{display:block;min-width:0;text-align:left;white-space:normal;border:0;line-height:1.4;font-size:.9rem}
  .detail-table table.sales td:first-child{grid-column:span 2;font-weight:700}
  details.blk .detail-table table.sales td:first-child::before{content:"Blk "}
  main .detail-table table.sales td:nth-child(4){grid-column:3/-1;grid-row:1;text-align:right;color:var(--emerald-text);font-weight:700}
  main .detail-table table.sales td:last-child{text-align:right}
  .detail-table table.sales td:not(:first-child,:nth-child(4))::before{content:attr(data-label);color:var(--muted);display:block;font-size:.75rem}
}
@container detail (max-width:19rem){
  .detail-table table.sales tr[role=row]:not([hidden]){grid-template-columns:repeat(2,minmax(0,1fr))}
  .detail-table table.sales td:first-child{grid-column:1}
  main .detail-table table.sales td:nth-child(4){grid-column:2}
  main .detail-table table.sales td:nth-child(3){text-align:right}
}
@container detail (max-width:17rem){
  .detail-table table.mini,.detail-table table.mini tbody{display:block}
  .detail-table table.mini thead{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
  .detail-table table.mini tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:11px}
  .detail-table table.mini tbody tr+tr{border-top:1px solid rgba(120,135,155,.38)}
  main .detail-table table.mini tbody td{display:block;padding:0;min-width:0;text-align:left;white-space:normal;border:0;line-height:1.4}
  .detail-table table.mini td:first-child{grid-column:1/-1;font-weight:700}
  .detail-table table.mini td:not(:first-child)::before{content:attr(data-label);color:var(--muted);display:block;font-size:.75rem}
}
@container detail (max-width:15rem){
  .detail-table table:is(.sales,.mini) tbody tr[role=row]:not([hidden]){display:block;padding:10px 6px}
  main .tbl.detail-table table:is(.sales,.mini) tbody td:not(:first-child){display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 6px;text-align:left;padding-top:5px}
  .detail-table table.sales td:nth-child(4)::before{content:attr(data-label);color:var(--muted);font-size:.75rem}
}`;
