// The national page on resale flats sold for $1 million or more:
// /hdb-prices/million-dollar-flats.html, written by generate-estate-pages.mjs.
//
// It is a file, not a folder: every folder under hdb-prices/ is a town, and
// several scripts and tests list them that way. All figures and the sentences
// around them come from the same 12-month rows as the town pages, so the
// monthly refresh keeps them current.

import { monthLabel, quantile } from './value-card.mjs';
import { titleCase } from './estate-schema.mjs';
import { csvField } from './estate-csv.mjs';
import { remainingYears, LEASE_BANDS } from './estate-sections.mjs';
import { streetName } from './estate-detail.mjs';

export const MILLION = 1_000_000;
export const MILLION_PATH = '/hdb-prices/million-dollar-flats.html';
export const MILLION_CSV = '/hdb-prices/million-dollar-hdb-flats-by-town.csv';
const TOP = 10;

const TYPES = [
  ['3 ROOM', '3-room'], ['4 ROOM', '4-room'], ['5 ROOM', '5-room'], ['EXECUTIVE', 'Executive'], ['MULTI-GENERATION', 'Multi-generation'],
];
export const FLOORS = [
  ['1 to 6', 1, 6], ['7 to 12', 7, 12], ['13 to 24', 13, 24], ['25 and above', 25, Infinity],
];

export const priceOf = (r) => Number(r.resale_price);
const isMillion = (r) => priceOf(r) >= MILLION;
export const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
export const num = (n) => n.toLocaleString('en-SG');
export const share = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '–');
export const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const lowFloor = (r) => parseInt(r.storey_range, 10);
export const floors = (r) => r.storey_range.toLowerCase().replace(/\b0(\d)/g, '$1');
const typeName = (ft) => TYPES.find(([key]) => key === ft)?.[1] ?? titleCase(ft);
const article = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const highestOf = (rows) => rows.reduce((best, r) => (!best || priceOf(r) > priceOf(best) ? r : best), null);
export const address = (r) => `Blk ${r.block} ${streetName(r.street_name).replace(/\bGdns\b/, 'Gardens')}`;

/** Count of all rows and of those at $1 million or more. */
const count = (rows) => ({ n: rows.length, million: rows.filter(isMillion).length });

// Rows are already sorted. Secondary sort keys only order tied entries.
function throughRank(rows, limit, value) {
  let end = limit;
  while (end < rows.length && value(rows[end]) === value(rows[limit - 1])) end++;
  return rows.slice(0, end);
}

export function millionStats({ all, window12, prior12 }) {
  const rows = all.filter((r) => window12.includes(r.month) && Number.isFinite(priceOf(r)));
  const sold = rows.filter(isMillion);
  if (!sold.length) throw new Error('no sales at $1 million or more in the 12-month window');
  const streets = new Map();
  for (const r of sold) {
    const key = `${r.town}|${r.street_name}`;
    if (!streets.has(key)) streets.set(key, []);
    streets.get(key).push(r);
  }
  return {
    ...count(rows),
    prior: count(all.filter((r) => prior12.includes(r.month))),
    from: window12.at(-1), to: window12[0],
    months: [...window12].reverse().map((month) => ({ month, ...count(rows.filter((r) => r.month === month)) })),
    towns: [...new Set(rows.map((r) => r.town))].map((town) => {
      const inTown = rows.filter((r) => r.town === town);
      return { town: titleCase(town), slug: slug(town), ...count(inTown), highest: highestOf(inTown) };
    }).sort((a, b) => b.million - a.million || priceOf(b.highest) - priceOf(a.highest)),
    types: [...new Set(rows.map((r) => r.flat_type))].map((ft) => {
      const ofType = rows.filter((r) => r.flat_type === ft);
      return { ft, name: typeName(ft), ...count(ofType), highest: highestOf(ofType), terraces: ofType.filter((r) => isMillion(r) && /terrace/i.test(r.flat_model)).length };
    }).filter((t) => t.million).sort((a, b) => b.million - a.million),
    lease: LEASE_BANDS.map(({ label, test }) => ({ label, ...count(rows.filter((r) => remainingYears(r) !== null && test(remainingYears(r)))) })),
    floors: FLOORS.map(([label, lo, hi]) => {
      const band = rows.filter((r) => lowFloor(r) >= lo && lowFloor(r) <= hi);
      return { label, ...count(band), years: Math.round(quantile(band.map(remainingYears).filter((y) => y !== null), 0.5)) };
    }),
    streets: throughRank([...streets.values()].map((s) => ({
      name: streetName(s[0].street_name), town: titleCase(s[0].town), slug: slug(s[0].town), n: s.length, med: quantile(s.map(priceOf), 0.5),
    })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), TOP, (s) => s.n),
    top: throughRank([...sold].sort((a, b) => priceOf(b) - priceOf(a) || b.month.localeCompare(a.month) || address(a).localeCompare(address(b))), TOP, priceOf),
  };
}

const period = (st) => `${monthLabel(st.from)} to ${monthLabel(st.to)}`;
const saleText = (r) => `${money(priceOf(r))} for ${article(typeName(r.flat_type))} ${typeName(r.flat_type)} flat at ${address(r)}, ${titleCase(r.town)}, on floors ${floors(r)}, in ${monthLabel(r.month)}`;
const byCount = (t) => t.million;
const places = ['first', 'second', 'third', 'fourth', 'fifth'];

function townRank(towns, t) {
  const place = towns.findIndex((other) => other.million === t.million) + 1;
  return { place, joint: towns[place]?.million === t.million };
}

function highestShares(towns) {
  // Compare exact fractions before rounding percentages for display.
  const best = towns.reduce((a, b) => a.million * b.n >= b.million * a.n ? a : b);
  return towns.filter((t) => t.million * best.n === best.million * t.n);
}

// Link distinctive local results to the matching row or below-threshold entry.
export function millionTownNote(st, dir, esc) {
  const t = st.towns.find((town) => town.slug === dir);
  if (!t) return '';
  const town = esc(t.town);
  const link = (label) => `<a href="${MILLION_PATH}#town-${t.slug}">${label}</a>`;
  const note = (text) => `\n  <p style="margin-top:12px">${text}</p>`;
  if (!t.million) {
    return note(`None of the ${num(t.n)} ${town} HDB resales from ${period(st)} reached $1 million. The highest was ${money(priceOf(t.highest))}. ${link('Compare million-dollar sales by town')}.`);
  }
  const { place, joint } = townRank(st.towns, t);
  const highest = highestShares(st.towns);
  if (place > places.length && !highest.includes(t)) return '';
  const result = place <= places.length
    ? `${joint ? 'tied for' : 'ranked'} ${places[place - 1]} by number of million-dollar HDB sales`
    : `${highest.length > 1 ? 'tied for' : 'had'} the highest share of local HDB resales at $1 million or more`;
  return note(`From ${period(st)}, ${town} ${link(result)}. Of ${num(t.n)} resales, ${num(t.million)} (${share(t.million, t.n)}) reached $1 million.`);
}

function countLeader(st) {
  const first = throughRank(st.towns, 1, byCount);
  const towns = list(first.map((t) => t.town));
  const n = first[0].million;
  return `${towns} ${first.length === 1 ? 'led' : 'tied for first'} with ${num(n)} ${n === 1 ? 'sale' : 'sales'}${first.length > 1 ? ' each' : ''} at $1 million or more from ${period(st)}.`;
}

function townSummary(st, towns) {
  const leaders = throughRank(towns, places.length, byCount);
  const n = leaders.reduce((sum, t) => sum + t.million, 0);
  const last = leaders.at(-1);
  const joint = leaders.filter((t) => t.million === last.million);
  const { place } = townRank(towns, last);
  const tie = leaders.length > places.length && place > 1
    ? ` ${list(joint.map((t) => t.town))} tied for ${places[place - 1]} with ${num(last.million)} ${last.million === 1 ? 'sale' : 'sales'} each.` : '';
  const top = leaders.length >= places.length
    ? ` Towns ranked fifth or higher accounted for ${num(n)} of ${num(st.million)} million-dollar sales (${share(n, st.million)}).` : '';
  const highest = highestShares(towns);
  const [best] = highest;
  const rates = highest.map((t) => `${t.town} (${num(t.million)} of ${num(t.n)})`);
  return [
    countLeader(st) + tie + top,
    `Ranks count sales of $1 million or more. ${list(rates)} had the highest percentage of local resales at that price or higher (${share(best.million, best.n)}).`,
  ];
}

export function millionCopy(st) {
  return {
    title: `Million-Dollar HDB Flats in Singapore ${st.to.slice(0, 4)} | PropertySG`,
    desc: `${num(st.million)} HDB flats sold for $1 million or more from ${period(st)}. See the count for every town and flat type, and the highest prices.`,
    h1: 'Million-dollar HDB flats in Singapore',
    lede: `${num(st.million)} HDB resale flats sold for $1 million or more from ${period(st)}. That is ${share(st.million, st.n)} of the ${num(st.n)} resale flats sold. In the 12 months before, it was ${num(st.prior.million)} flats, or ${share(st.prior.million, st.prior.n)}.`,
  };
}

export function table(label, heads, rows) {
  // Keep table semantics when narrow layouts display the rows as grids.
  return `  <div class="tbl md-table"><table class="mini" role="table" aria-label="${label}">
    <thead role="rowgroup"><tr role="row">${heads.map((h, i) => `<th scope="col" role="columnheader"${i ? '' : ' class="l"'}>${h}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">
${rows.map((cells) => `      <tr role="row">${cells.map((c, i) => `<td${i ? '' : ' class="l"'} role="cell" data-label="${heads[i]}">${c}</td>`).join('')}</tr>`).join('\n')}
    </tbody>
  </table></div>`;
}

export function millionBody(st, esc) {
  const withSales = st.towns.filter((t) => t.million);
  const without = st.towns.filter((t) => !t.million);
  const latest = st.months.at(-1);
  const before = st.months.at(-2);
  const [sales, rate] = townSummary(st, withSales);
  function rank(t) {
    const { place, joint } = townRank(withSales, t);
    return joint ? `Joint ${place}` : num(place);
  }
  const [high, low] = [st.floors.at(-1), st.floors[0]];
  const [oldest, newest] = [st.lease[0], st.lease.at(-1)];
  const townName = (t) => esc(t.town).replace('/', '/<wbr>');
  const townLink = (t) => `<a id="town-${t.slug}" href="/hdb-prices/${t.slug}/">${townName(t)}</a>`;
  const alphabetical = [...st.towns].sort((a, b) => a.town.localeCompare(b.town));
  const terrace = st.types.find((t) => t.ft === '3 ROOM' && t.terraces === t.million);
  const wa = encodeURIComponent('Hi Joe, can you check what my HDB flat could sell for? It is a [flat type] at Block [number], [street].');
  return `  <nav class="town-nav" aria-label="On this page">
    <a href="#by-town">By town</a>
    <a href="#by-type">Flat type</a>
    <a href="#floor-lease">Floor and lease</a>
    <a href="#highest">Highest prices</a>
    <a href="#your-flat">Your flat</a>
  </nav>
  <p>The latest full month is ${monthLabel(latest.month)}, when ${num(latest.million)} flats reached $1 million. That was ${share(latest.million, latest.n)} of that month’s ${num(latest.n)} sales. ${monthLabel(before.month)} had ${num(before.million)}, or ${share(before.million, before.n)}.</p>
  <h2 id="by-town">Which towns have million-dollar flats?</h2>
  <p>${esc(sales)}</p>
  <p class="md-gap">${esc(rate)} ${withSales.length} of ${st.towns.length} towns had at least one million-dollar sale.</p>
  <details class="town-download">
    <summary>Find your town in the rankings</summary>
    <nav class="town-nav" aria-label="Million-dollar sales by town">
      ${alphabetical.map((t) => `<a href="#town-${t.slug}">${townName(t)}</a>`).join('\n      ')}
    </nav>
  </details>
${table('Resale flats sold for $1 million or more, by town', ['Town', '$1m or more', 'Rank', 'Share of sales', 'Highest price'],
    withSales.map((t) => [townLink(t), num(t.million), rank(t), share(t.million, t.n), money(priceOf(t.highest))]))}
${without.length ? `  <h3 id="no-million-sales">Towns with no sales at $1 million or more</h3>
  <ul class="md-below">
    ${without.map((t) => `<li>${townLink(t)} <span>Highest sale ${money(priceOf(t.highest))}</span></li>`).join('\n    ')}
  </ul>\n` : ''}  <p>A town’s share depends on which flats sold. <a href="${MILLION_CSV}" download>Download the town figures (CSV)</a>, or compare <a href="/hdb-prices/">median prices in every town</a>.</p>
  <h2 id="by-type">Which flat types sell for $1 million?</h2>
  <p>Most were ${esc(list(st.types.slice(0, 2).map((t) => `${t.name} (${num(t.million)})`)))} flats. The percentage shows how often each type sold for $1 million or more.</p>
${table('Resale flats sold for $1 million or more, by flat type', ['Flat type', '$1m or more', 'Share of type', 'Highest price'],
    st.types.map((t) => [/^([2-5]-room|Executive)$/.test(t.name) ? `<a href="/hdb-prices/${t.name.toLowerCase()}-flat-prices.html">${t.name}</a>` : esc(t.name), num(t.million), share(t.million, t.n), money(priceOf(t.highest))]))}
${terrace ? `  <p>${terrace.million === 1 ? 'The 3-room sale was an HDB terrace house, not a flat' : `All ${terrace.million} of the 3-room sales were HDB terrace houses, not flats`} in a block.</p>\n` : ''}  <h2 id="floor-lease">Do floor and remaining lease matter?</h2>
  <p>On floors 25 and above, ${num(high.million)} of ${num(high.n)} flats sold for $1 million or more (${share(high.million, high.n)}). On floors 1 to 6 it was ${share(low.million, low.n)}. ${high.years > low.years ? `The high flats were also newer, with a median ${high.years} years of lease left against ${low.years}, so height is not the only reason.` : 'Compare flats with a similar lease, because height is not the only reason.'}</p>
${table('Share of resale flats sold for $1 million or more, by floor', ['Floor', '$1m or more', 'All sales', 'Share'],
    st.floors.map((f) => [f.label, num(f.million), num(f.n), share(f.million, f.n)]))}
  <p class="md-gap">${num(newest.million)} of the ${num(st.million)} had 80 years or more left on the lease. ${num(oldest.million)} had under 60 years left.</p>
${table('Share of resale flats sold for $1 million or more, by remaining lease', ['Lease left at sale', '$1m or more', 'All sales', 'Share'],
    st.lease.map((l) => [l.label, num(l.million), num(l.n), share(l.million, l.n)]))}
  <h2 id="streets">Streets with the most million-dollar flats</h2>
${table('Streets with the most resale flats sold for $1 million or more', ['Street', '$1m or more', 'Median of those'],
    st.streets.map((s) => [`${esc(s.name)}<br><a href="/hdb-prices/${s.slug}/">${esc(s.town)}</a>`, num(s.n), money(s.med)]))}
  <h2 id="highest">The ${st.top.length} highest HDB resale prices</h2>
  <p>These are the highest prices registered from ${period(st)}.</p>
${table('Highest HDB resale prices', ['Flat', 'Price', 'Size', 'Lease left'],
    st.top.map((r) => [`${esc(address(r))}, ${esc(titleCase(r.town))}<br><span class="md-note">${esc(typeName(r.flat_type))}, floors ${floors(r)}, ${monthLabel(r.month)}</span>`, money(priceOf(r)), `${Math.round(Number(r.floor_area_sqm))} m²`, `${remainingYears(r)} yrs`]))}
  <h2 id="by-month">Million-dollar flats by month</h2>
${table('Resale flats sold for $1 million or more, by month', ['Month', '$1m or more', 'All sales', 'Share'],
    [...st.months].reverse().map((m) => [monthLabel(m.month), num(m.million), num(m.n), share(m.million, m.n)]))}
  <h2 id="your-flat">Could your flat sell for $1 million?</h2>
  <p>One high sale nearby does not set your price. Start with recent sales in your own block, then compare flats of the same type with a similar floor, size and remaining lease.</p>
  <ul class="link-list">
    <li><a href="/neighbour-prices/">Check your block’s sold prices</a></li>
    <li><a href="/valuation.html">Ask Joe for a free price check</a></li>
    <li><a href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-million-dollar" data-cta-location="million_dollar_flats" data-lead-type="valuation">WhatsApp Joe your block and floor</a></li>
    <li><a href="/insights/how-to-sell-hdb-flat-singapore.html">See the steps to sell an HDB flat</a></li>
  </ul>
  <h3>Buying at this price</h3>
  <p>Buyer’s Stamp Duty on a $1 million home is ${money(buyerStampDuty(MILLION))}. Check whether Additional Buyer’s Stamp Duty also applies with the <a href="/stamp-duty-calculator/">stamp duty calculator</a>, and your loan with the <a href="/calculator/">HDB loan calculator</a>.</p>`;
}

/** Residential Buyer's Stamp Duty, rates from 15 Feb 2023. */
export function buyerStampDuty(price) {
  let left = price;
  let duty = 0;
  for (const [band, rate] of [[180_000, 1], [180_000, 2], [640_000, 3], [500_000, 4], [1_500_000, 5], [Infinity, 6]]) {
    const part = Math.min(left, band);
    duty += (part * rate) / 100;
    left -= part;
  }
  return Math.floor(duty);
}

export function millionSchema({ st, canonical, dateModified, DATASET }) {
  const q = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  return [{
    '@type': 'Dataset',
    name: `HDB resale flats sold for $1 million or more, ${period(st)}`,
    description: 'Number, share and highest price of HDB resale flats sold for $1 million or more, by town, flat type, floor, remaining lease, street and month, counted from registered resale transactions.',
    url: canonical, license: 'https://data.gov.sg/open-data-licence', isAccessibleForFree: true, dateModified,
    temporalCoverage: `${st.from}/${st.to}`,
    spatialCoverage: { '@type': 'Place', name: 'Singapore' },
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: `https://data.gov.sg/datasets/${DATASET}/view`,
    distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `https://joetay.com${MILLION_CSV}` }],
    variableMeasured: [
      { '@type': 'PropertyValue', name: 'Resale flats sold for $1 million or more', value: st.million, unitText: 'count' },
      { '@type': 'PropertyValue', name: 'Share of all resale flats sold', value: Number(((st.million / st.n) * 100).toFixed(1)), unitText: 'percent' },
    ],
  }, {
    '@type': 'FAQPage',
    mainEntity: [
      q('How many million-dollar HDB flats have been sold in Singapore?', `${num(st.million)} HDB resale flats sold for $1 million or more from ${period(st)}. That is ${share(st.million, st.n)} of the ${num(st.n)} resale flats sold in those 12 months.`),
      q('Which town has the most million-dollar HDB flats?', countLeader(st)),
      q('What is the most expensive HDB resale flat?', `The highest price registered from ${period(st)} was ${saleText(st.top[0])}.`),
      q('Can a 4-room HDB flat sell for $1 million?', fourRoomAnswer(st)),
      q('My neighbour’s flat sold for $1 million. Is mine worth the same?', 'Not necessarily. Floor, size, remaining lease, condition and the date of sale all affect the price. Compare several recent sales of similar flats in your block before you decide on an asking price.'),
    ],
  }];
}

function fourRoomAnswer(st) {
  const four = st.types.find((t) => t.ft === '4 ROOM');
  if (!four) return `None did from ${period(st)}.`;
  return `Yes. ${num(four.million)} did from ${period(st)}, or ${share(four.million, four.n)} of the ${num(four.n)} 4-room flats sold. The highest 4-room price was ${money(priceOf(four.highest))} in ${titleCase(four.highest.town)}.`;
}

export function millionCsv(st, { sourceUrl, licence }) {
  const columns = ['town', 'from_month', 'through_month', 'sales_at_or_above_1m', 'registered_sales', 'share_pct', 'highest_price_sgd', 'hdb_source', 'licence'];
  return [columns.join(','), ...st.towns.map((t) => [
    t.town, st.from, st.to, t.million, t.n, Number(((t.million / t.n) * 100).toFixed(1)), priceOf(t.highest), sourceUrl, licence,
  ].map(csvField).join(',')), ''].join('\n');
}

// Five-column street tables need the same labelled rows a little earlier.
export const priceGrid = (name, rem) => `@container ${name} (max-width:${rem}rem){
  .md-table table.mini,.md-table table.mini tbody{display:block}
  .md-table table.mini thead{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
  .md-table table.mini tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;padding:14px 12px}
  .md-table table.mini tbody tr+tr{border-top:1px solid rgba(120,135,155,.38)}
  main .tbl.md-table table.mini tbody td{display:block;min-width:0;border:0;padding:0;text-align:left;white-space:normal;font-size:.95rem;line-height:1.42}
  .md-table table.mini td:first-child{font-weight:700;grid-column:1/-1}
  .md-table table.mini td:nth-child(2):nth-last-child(3){grid-column:1/-1}
  .md-table table.mini td::before{content:attr(data-label);content:attr(data-label) / "";display:block;font-size:.76rem;font-weight:600;color:var(--muted);margin-bottom:2px}
}`;

const priceTableCss = (breakpoint) => `
main h2,main h3,main table{scroll-margin-top:max(88px,3rem)}
main h3{margin:22px 0 8px;font-size:1.05rem}
main p+.tbl{margin-top:14px}
.tbl+p,.tbl+p+p,.md-gap{margin-top:14px}
.md-table td{font-variant-numeric:tabular-nums}
.md-table td a,main .link-list a{text-decoration:underline;text-underline-offset:3px}
.md-table .md-note{color:var(--muted);font-size:.85em}
.tbl.md-table table.mini td.l{overflow-wrap:break-word}
@media(max-width:600px){.tbl.md-table table.mini{font-size:.84rem}.tbl.md-table table.mini :is(th,td){padding:9px 7px}.tbl.md-table table.mini th{letter-spacing:.2px;text-transform:none;font-size:.78rem}}
.md-table{container:prices / inline-size}
.md-table td a{display:flex;align-items:center;min-height:44px;scroll-margin-block:max(90px,4rem)}
.tbl.md-table table.mini td:has(a){padding-block:0}
.md-table td a:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
@container prices (max-width:28rem){
  .tbl.md-table table.mini :is(th,td){padding-inline:6px}
  .tbl.md-table table.mini th{text-transform:none;letter-spacing:normal}
  .tbl.md-table td .md-note{white-space:normal}
}
${priceGrid('prices', breakpoint)}
@container prices (max-width:13rem){
  .md-table table.mini tbody tr{grid-template-columns:minmax(0,1fr);padding:12px 9px}
}`;

export const MILLION_CSS = priceTableCss(20);

// The extra rank column needs room for joint positions.
export const MILLION_PAGE_CSS = `${priceTableCss(24)}
/* This table stacks instead of scrolling. Keep the first row’s scroll margin. */
.md-table:has(a[id^="town-"]){overflow:visible}
main a[id^="town-"]{scroll-margin-block:max(96px,4rem)}
main a[id^="town-"]:target{outline:2px solid currentColor;outline-offset:2px}
.md-below{margin:0 0 14px;padding:0;container:below / inline-size}
.md-below li{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:0 8px;padding:4px 0}
.md-below span{font-size:.9rem;font-variant-numeric:tabular-nums}
main .md-below a[id]{display:flex;align-items:center;width:fit-content;min-height:44px;overflow-wrap:anywhere;text-decoration:underline;text-underline-offset:3px;scroll-margin-top:clamp(96px,48vh,19rem)}
@container below (max-width:17rem){.md-below li{grid-template-columns:minmax(0,1fr)}}
.md-table tr:has(:target){background:rgba(22,174,136,.12)}`;
