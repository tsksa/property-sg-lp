// Price pages for one street or a small group of streets with the same name:
// /hdb-prices/senja-road-hdb-prices.html, Bedok Reservoir Road and Fernvale,
// written by generate-estate-pages.mjs.
//
// Files, not folders, for the same reason as million-dollar-flats.mjs: every
// folder under hdb-prices/ is a town. All figures and the sentences around
// them come from the same 12-month rows as the town pages, so the monthly
// refresh keeps them current.

import { monthLabel, quantile } from './value-card.mjs';
import { titleCase } from './estate-schema.mjs';
import { recentSales } from './estate-windows.mjs';
import { streetName } from './estate-detail.mjs';
import { FLAT_TYPES, LEASE_BANDS, MIN_TYPE_SALES, findListings, remainingYears, typeLabel } from './estate-sections.mjs';
import { FLOORS, MILLION_CSS, address, floors, list, lowFloor, money, num, priceGrid, priceOf, slug, table } from './million-dollar-flats.mjs';

export const STREET_PAGES = [
  { town: 'BUKIT PANJANG', match: /^SENJA /, area: 'Senja', name: 'Senja Road', path: '/hdb-prices/senja-road-hdb-prices.html' },
  { town: 'BEDOK', match: /^BEDOK RESERVOIR /, area: 'Bedok Reservoir', name: 'Bedok Reservoir Road', path: '/hdb-prices/bedok-reservoir-road-hdb-prices.html' },
  { town: 'SENGKANG', match: /^FERNVALE /, area: 'Fernvale', name: 'Fernvale', path: '/hdb-prices/fernvale-hdb-prices.html' },
];
const MIN_PAGE_SALES = 50;
const TOP = 5;
const RECENT = 10;

const inPage = (page) => (r) => r.town === page.town && page.match.test(r.street_name);
const med = (values) => quantile(values, 0.5);
const medPrice = (rows) => med(rows.map(priceOf));
const medLease = (rows) => Math.round(med(rows.map(remainingYears).filter((y) => y !== null)));
const thousand = (n) => money(Math.round(n / 1000) * 1000);
const period = (st) => `${monthLabel(st.from)} to ${monthLabel(st.to)}`;
const an = (type) => (/^[aeiou]/i.test(type) ? 'an' : 'a');
const flats = (n) => (n === 1 ? 'flat' : 'flats');
const sales = (n) => `${num(n)} ${n === 1 ? 'sale' : 'sales'}`;
const enough = (rows) => rows.length >= MIN_TYPE_SALES;
const priceOrDash = (rows) => (enough(rows) ? money(medPrice(rows)) : '–');
const leaseOrDash = (rows) => (enough(rows) ? `${medLease(rows)} yrs` : '–');

/** Keep the town table's street in view, even when several streets share a guide. */
export function streetPath(town, street) {
  const page = STREET_PAGES.find((p) => p.town === town && p.match.test(street));
  return page ? `${page.path}#street-${slug(streetName(street))}` : '';
}

/** "Bedok Reservoir Road, View and Crescent"; two streets keep their full names. */
function streetList(streets, area) {
  if (streets.length < 3) return list(streets.map((s) => s.name));
  return list(streets.map((s, i) => (i ? s.name.replace(`${area} `, '') : s.name)));
}

export function streetStats({ all, window12, prior12, page }) {
  const valid = all.filter((r) => Number.isFinite(priceOf(r)));
  const inTown = valid.filter((r) => r.town === page.town && window12.includes(r.month));
  const rows = inTown.filter(inPage(page));
  if (rows.length < MIN_PAGE_SALES) throw new Error(`too few sales for the ${page.name} page (${rows.length})`);
  const before = valid.filter((r) => inPage(page)(r) && prior12.includes(r.month));
  const types = FLAT_TYPES.map((ft) => {
    const tx = rows.filter((r) => r.flat_type === ft);
    return { ft, label: typeLabel(ft), rows: tx, n: tx.length, before: before.filter((r) => r.flat_type === ft), town: inTown.filter((r) => r.flat_type === ft) };
  }).filter((t) => t.n);
  const main = [...types].sort((a, b) => b.n - a.n)[0];
  if (!enough(main.rows)) throw new Error(`no flat type on the ${page.name} page has ${MIN_TYPE_SALES} sales`);
  const streets = [...new Set(rows.map((r) => r.street_name))].map((raw) => {
    const tx = rows.filter((r) => r.street_name === raw);
    const blocks = [...new Set(tx.map((r) => r.block))]
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((block) => ({ block, rows: tx.filter((r) => r.block === block) }));
    return { raw, name: streetName(raw), rows: tx, n: tx.length, blocks };
  }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const years = rows.map(remainingYears).filter((y) => y !== null);
  return {
    page, rows, n: rows.length, types, main, streets, town: titleCase(page.town), townSlug: slug(page.town),
    where: streetList(streets, page.area),
    blocks: streets.reduce((sum, s) => sum + s.blocks.length, 0),
    from: window12.at(-1), to: window12[0],
    years: [Math.min(...years), Math.max(...years)],
    lease: LEASE_BANDS.map((l) => ({ label: l.label, rows: main.rows.filter((r) => remainingYears(r) !== null && l.test(remainingYears(r))) })),
    floors: FLOORS.map(([label, lo, hi]) => ({ label, rows: main.rows.filter((r) => lowFloor(r) >= lo && lowFloor(r) <= hi) })),
    top: [...rows].sort((a, b) => priceOf(b) - priceOf(a) || b.month.localeCompare(a.month)).slice(0, TOP),
    recent: recentSales(rows, window12, RECENT),
  };
}

function namedStreetSales({ page, streets, main }) {
  return streets.find((s) => s.name === page.name)?.rows.filter((r) => r.flat_type === main.ft) || [];
}

/** An area answer also needs the named street if its sample differs. */
function ownStreetText(st) {
  const { page, main } = st;
  const own = namedStreetSales(st);
  if (!enough(own) || own.length === main.n) return '';
  return ` On ${page.name} alone, it was ${money(medPrice(own))} from ${sales(own.length)}.`;
}

export function streetCopy(st) {
  const { page, main } = st;
  const price = money(medPrice(main.rows));
  const subject = `${page.name} HDB Resale Prices ${st.to.slice(0, 4)}`;
  const long = `${subject} by Block | PropertySG`;
  const own = namedStreetSales(st);
  const street = enough(own) && st.streets.length > 1
    ? `${main.label} flats on ${page.name} sold for a median ${money(medPrice(own))} from ${period(st)} (${sales(own.length)}).` : '';
  const area = `${num(st.n)} resale flats sold on ${st.where}`;
  return {
    title: long.length <= 60 ? long : `${subject} | PropertySG`,
    desc: street ? `${street} Compare HDB prices by block, lease and floor.`
      : `${num(st.n)} HDB flats sold in ${page.area} in the 12 months to ${monthLabel(st.to)}. Median ${main.label} price: ${price}. Compare streets, blocks, lease and floor.`,
    h1: `${page.name} HDB resale prices`,
    lede: street ? `${street} In total, ${area}.${own.length === main.n ? '' : ` The ${main.label} median across these streets was ${price}.`}`
      : `${area} from ${period(st)}. The median ${main.label} price was ${price}.`,
  };
}

const saleText = (r) => `${typeLabel(r.flat_type)}, floors ${floors(r)}`;
const saleRow = (r) => [`${address(r)}<br><span class="md-note">${saleText(r)}, ${monthLabel(r.month).replace(' ', '&nbsp;')}</span>`, money(priceOf(r)), `${Number(r.floor_area_sqm)} m²`, `${remainingYears(r)} yrs`];
const SALE_HEADS = ['Flat', 'Price', 'Size', 'Lease left'];

/** The main flat type here against the whole town, with the lease gap that often explains it. */
function townText(st) {
  const { main, page } = st;
  const here = medPrice(main.rows);
  const there = medPrice(main.town);
  const gap = Math.round(here) - Math.round(there);
  const price = gap ? `${money(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than` : 'the same as';
  const [a, b] = [medLease(main.rows), medLease(main.town)];
  const lease = a === b ? `Both had a median ${a} years of lease left.` : `The ${page.area} flats had a median ${a} years of lease left, against ${b} across the town.`;
  return `The median ${main.label} flat in ${page.area} sold for ${price} the ${st.town} median of ${money(there)}. ${lease}`;
}

function leaseText(st) {
  const bands = st.lease.filter((l) => enough(l.rows));
  if (bands.length < 2) return `Nearly all ${st.main.label} flats sold here had a similar lease, so compare size, floor and block first.`;
  const [old, young] = [bands[0], bands.at(-1)];
  return `${st.main.label} flats with ${young.label.toLowerCase()} left sold for a median ${money(medPrice(young.rows))}. Those with ${old.label.toLowerCase()} left sold for ${money(medPrice(old.rows))}.`;
}

function floorText(st) {
  const bands = st.floors.filter((f) => enough(f.rows));
  if (bands.length < 2) return '';
  const [low, high] = [bands[0], bands.at(-1)];
  const [a, b] = [medLease(high.rows), medLease(low.rows)];
  const lease = Math.abs(a - b) < 3 ? '' : ` The higher flats also had ${a > b ? 'more' : 'less'} lease left, with a median ${a} years against ${b}, so floor is not the only difference.`;
  return `${st.main.label} flats on floors ${high.label} sold for a median ${money(medPrice(high.rows))}, against ${money(medPrice(low.rows))} on floors ${low.label}.${lease}`;
}

function blockTables(st, esc) {
  return st.streets.map((s) => {
    const rows = s.blocks.map(({ block, rows: tx }) => {
      const last = [...tx].sort((a, b) => b.month.localeCompare(a.month) || priceOf(b) - priceOf(a))[0];
      return `<tr><td class="l">${esc(block)}<br><span class="md-note">from ${esc(last.lease_commence_date)}</span></td><td>${tx.length}</td><td class="l">${monthLabel(last.month)} · ${typeLabel(last.flat_type)} · floors ${floors(last)} · ${money(priceOf(last))}</td></tr>`;
    }).join('\n');
    return `  <details class="blk"><summary id="blocks-${slug(s.name)}">${esc(s.name)} · ${s.blocks.length} ${s.blocks.length === 1 ? 'block' : 'blocks'}, ${sales(s.n)}</summary>
<div class="tbl"><table class="mini" aria-label="${esc(s.name)} HDB sales by block"><thead><tr><th scope="col" class="l">Block, lease start</th><th scope="col">Sales</th><th scope="col" class="l">Latest sale</th></tr></thead><tbody>
${rows}
</tbody></table></div></details>`;
  }).join('\n');
}

export function streetBody({ st, sellerBlock, detailPaths, esc }) {
  const { page, main, town, townSlug } = st;
  const area = esc(page.area);
  const townPath = `/hdb-prices/${townSlug}/`;
  const typePath = (t) => {
    const detail = `${townPath}${slug(t.label)}/`;
    return detailPaths.includes(detail) ? detail : `${townPath}#${slug(t.label)}`;
  };
  const shown = st.types.filter((t) => enough(t.rows));
  const thin = st.types.filter((t) => !enough(t.rows));
  const columns = shown.filter((t) => /ROOM/.test(t.ft)).sort((a, b) => b.n - a.n).slice(0, 3).sort((a, b) => FLAT_TYPES.indexOf(a.ft) - FLAT_TYPES.indexOf(b.ft));
  const yearly = shown.filter((t) => enough(t.before));
  const prices = main.rows.map(priceOf);
  const wa = encodeURIComponent(`Hi Joe, I’m looking at an HDB flat for sale in ${page.area}. Can you compare the asking price with recent sales?`);
  const dash = `A dash means fewer than ${MIN_TYPE_SALES} sales, too few for a fair median.`;
  const floorNote = floorText(st);
  return `  <nav class="street-links" aria-label="On this page">
    <a href="#by-street">Prices by street</a>
    <a href="#by-block">Sales by block</a>
    <a href="#est-sell-h">Selling your flat?</a>
  </nav>
  <section id="by-type">
  <h2>${area} HDB prices by flat type</h2>
  <p>Half of the ${num(main.n)} ${main.label} flats sold for between ${thousand(quantile(prices, 0.25))} and ${thousand(quantile(prices, 0.75))}. ${townText(st)}</p>
${table(`${area} HDB resale prices by flat type`, ['Flat type', 'Median price', 'Lease left', 'Sales'],
    st.types.map((t) => [t.label, priceOrDash(t.rows), leaseOrDash(t.rows), num(t.n)]))}
  <p class="src">Lease left is the median at the time of sale.${thin.length ? ` ${dash}` : ''}</p>
  </section>
  <section id="by-street">
  <h2>Median resale prices by street</h2>
  <p>Choose a street to find its blocks and latest sales from ${period(st)}.</p>
${table(`${area} HDB resale prices by street`, ['Street', ...columns.map((t) => t.label), 'All sales'],
    st.streets.map((s) => {
      const name = esc(s.name);
      const id = slug(s.name);
      const link = `<a id="street-${id}" href="#blocks-${id}" aria-label="${name} blocks and latest sales">${name}</a>`;
      const prices = columns.map((t) => {
        const rows = s.rows.filter((r) => r.flat_type === t.ft);
        return `${priceOrDash(rows)}<br><span class="md-note">${sales(rows.length)}</span>`;
      });
      return [link, ...prices, num(s.n)];
    }))}
  <p class="src">Totals include all flat types. ${dash}</p>
  </section>
  <section id="by-block">
  <h2>${area} sales by block</h2>
  <p>${num(st.blocks)} blocks had at least one sale from ${period(st)}. Open a street to find yours, or <a href="/neighbour-prices/#block-search">look up every sale in your block</a>.</p>
${blockTables(st, esc)}
  </section>
${sellerBlock}
  <section id="by-lease">
  <h2>${main.label} prices by remaining lease</h2>
  <p>${leaseText(st)}</p>
${table(`${area} ${main.label} prices by remaining lease`, ['Lease left', 'Median price', 'Sales'],
    st.lease.filter((l) => l.rows.length).map((l) => [l.label, priceOrDash(l.rows), num(l.rows.length)]))}
${st.lease.some((l) => l.rows.length && !enough(l.rows)) ? `  <p class="src">${dash}</p>\n` : ''}  </section>
  <section id="by-floor">
  <h2>${main.label} prices by floor</h2>
${floorNote ? `  <p>${floorNote}</p>\n` : ''}${table(`${area} ${main.label} prices by floor`, ['Floor', 'Median price', 'Lease left', 'Sales'],
    st.floors.filter((f) => f.rows.length).map((f) => [f.label, priceOrDash(f.rows), leaseOrDash(f.rows), num(f.rows.length)]))}
${st.floors.some((f) => f.rows.length && !enough(f.rows)) ? `  <p class="src">${dash}</p>\n` : ''}  </section>
${yearly.length ? `  <section id="year-before">
  <h2>Compared with the year before</h2>
${table(`${area} HDB resale prices compared with the year before`, ['Flat type', '12 months before', 'Latest 12 months'],
    yearly.map((t) => [t.label, `${money(medPrice(t.before))}<br><span class="md-note">${sales(t.before.length)}</span>`, `${money(medPrice(t.rows))}<br><span class="md-note">${sales(t.n)}</span>`]))}
  <p class="src">The latest 12 months are ${period(st)}. Different blocks, floors and lease ages sell each year, so a higher or lower median does not mean every flat changed by that much.</p>
  </section>
` : ''}  <section id="recent-sales">
  <h2>Most recent ${area} sales</h2>
  <p>A mix of flat types, newest month first.</p>
${table(`Most recent ${area} HDB resale prices`, SALE_HEADS, st.recent.map(saleRow))}
  </section>
  <section id="highest-prices">
  <h2>Highest ${area} prices</h2>
${table(`Highest ${area} HDB resale prices`, SALE_HEADS, st.top.map(saleRow))}
  </section>
  <section id="for-sale">
  <h2>Looking for an HDB flat for sale in ${area}?</h2>
  <p>This page shows prices of flats already sold, not flats on the market today. ${findListings(town)}</p>
  <p>Found one you like? Compare its asking price with the same flat type, block and lease above, or <a href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-estate">ask Joe to check the asking price on WhatsApp</a>.</p>
  </section>
  <section id="more-prices">
  <h2>More prices nearby</h2>
  <ul class="link-list">
    <li><a href="${townPath}">All ${town} HDB resale prices</a></li>
${shown.map((t) => `    <li><a href="${typePath(t)}">${town} ${t.label} prices</a></li>`).join('\n')}
${STREET_PAGES.filter((p) => p !== page).map((p) => `    <li><a href="${p.path}">${esc(p.name)} HDB prices</a></li>`).join('\n')}
  </ul>
  </section>`;
}

export function streetSchema({ st, canonical, dateModified, DATASET }) {
  const q = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  const { page, main, town } = st;
  const price = medPrice(main.rows);
  const [best] = st.top;
  const others = st.types.filter((t) => t !== main && enough(t.rows)).map((t) => `${money(medPrice(t.rows))} for ${t.label} flats`);
  return [{
    '@type': 'Dataset',
    name: `${page.area} HDB resale prices, ${period(st)}`,
    description: `Median resale price and number of sales for HDB flats on ${st.where} in ${town}, by flat type, street, block, remaining lease and floor, counted from registered resale transactions.`,
    url: canonical, license: 'https://data.gov.sg/open-data-licence', isAccessibleForFree: true, dateModified,
    temporalCoverage: `${st.from}/${st.to}`,
    spatialCoverage: { '@type': 'Place', name: `${page.area}, ${town}, Singapore` },
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: `https://data.gov.sg/datasets/${DATASET}/view`,
    variableMeasured: [
      { '@type': 'PropertyValue', name: `Median ${main.label} resale price`, value: Math.round(price), unitText: 'SGD' },
      { '@type': 'PropertyValue', name: 'Resale flats sold', value: st.n, unitText: 'count' },
    ],
  }, {
    '@type': 'FAQPage',
    mainEntity: [
      q(`How much is ${an(main.label)} ${main.label} HDB flat in ${page.area}?`, `The median ${main.label} resale price on ${st.where} was ${money(price)} from ${period(st)}, based on ${sales(main.n)}.${ownStreetText(st)}${others.length ? ` Across the whole area, the median was ${list(others)}.` : ''}`),
      q(`What is the highest HDB resale price in ${page.area}?`, `${money(priceOf(best))}, for ${an(typeLabel(best.flat_type))} ${typeLabel(best.flat_type)} flat at ${address(best)}, floors ${floors(best)}, sold in ${monthLabel(best.month)}. This is the highest price registered from ${period(st)}.`),
      q(`How much lease is left on ${page.area} HDB flats?`, `Flats sold on ${st.where} from ${period(st)} had ${st.years[0]} to ${st.years[1]} years of lease left at the time of sale. Check the lease of the exact block before you compare prices.`),
      q(`Are these ${page.area} flats for sale now?`, 'No. These are registered prices of flats that have already been sold. For flats on the market now, search the resale listings on the HDB Flat Portal, then compare the asking price with recent sales of the same flat type and lease.'),
    ],
  }];
}

export const STREET_CSS = `${priceGrid('street', 26)}
${MILLION_CSS}
.room-label{white-space:nowrap}
main section{scroll-margin-top:max(88px,3rem)}
main section p+p{margin-top:12px}
.street-links{display:flex;align-items:center;flex-wrap:wrap;gap:0 1.35rem}
.street-links a{display:inline-flex;align-items:center;min-height:44px;text-decoration:underline;text-underline-offset:3px}
.street-links a:focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
#by-street>p:not(.src),#by-block>p{margin-bottom:14px}
/* A nested scroller can swallow the street link's offset below the fixed header. */
@supports (container-type:inline-size){#by-street .md-table{container-name:prices street;overflow:clip}}
#by-street a,#by-block summary{scroll-margin-block:max(164px,7rem)}
#by-street tr:has(a:target),#by-block summary:target{background:#eaf6ef;box-shadow:inset 4px 0 var(--emerald-text)}
html.jt-theme-dark #by-street tr:has(a:target),html.jt-theme-dark #by-block summary:target{background:#193d51}
@container prices (width > 26rem){
 #by-street a{scroll-margin-top:min(48vh,14rem)}
 #by-street tr:nth-child(2) a{scroll-margin-top:min(48vh,18rem)}
 #by-street tr:nth-child(n+3) a{scroll-margin-top:min(61vh,23rem)}
 #by-street tr:nth-child(n+4) a{scroll-margin-top:min(67vh,25rem)}
}
#by-block summary{min-height:44px;align-content:center;padding:6px}
#by-block table.mini :is(th,td){padding:9px 7px;vertical-align:top}
#by-block table.mini th{text-transform:none;letter-spacing:normal}
#by-block .md-note{color:var(--muted);font-size:.85em}
#by-block td:first-child{min-width:5.5rem}`;
