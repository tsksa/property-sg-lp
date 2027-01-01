#!/usr/bin/env node
// Generates insights/hdb-resale-price-changes-by-town-2026.html from
// scripts/content/hdb-price-changes-2026.json. Every figure in the copy is read
// from that file, so the text, chart, table and FAQ cannot disagree.
//
//   node scripts/generate-price-changes.mjs          # write
//   node scripts/generate-price-changes.mjs --check  # fail if stale

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articlePage } from './generate-seller-cluster.mjs';
import { injectToc } from './lib/article-toc.mjs';
import { injectCover, loadCover } from './lib/article-covers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SLUG = 'hdb-resale-price-changes-by-town-2026';
export const CSV = `/assets/data/${SLUG}-calendar-year.csv`;
const NOVEMBER_CSV = `/assets/data/${SLUG}.csv`;
const URL_ = `https://joetay.com/insights/${SLUG}.html`;
const DATASET = 'https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view';
export const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/content/hdb-price-changes-2026.json'), 'utf8'));

const { towns, national } = data;
const by = (name) => towns.find((t) => t.town === name);
export const signed = (n) => (n == null ? '–' : n === 0 ? '0.0%' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`);
const size = (n) => `${Math.abs(n).toFixed(1)}%`;
const money = (n) => `$${Math.round(n).toLocaleString('en-SG')}`;
const num = (n) => n.toLocaleString('en-SG');
const link = (t) => `<a href="/hdb-prices/${t.slug}/">${t.town}</a>`;
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => WORDS[n] ?? String(n);
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

const big = towns.filter((t) => Math.abs(t.similar) > 2);
const up = towns.filter((t) => t.similar > 0).length;
const down = towns.filter((t) => t.similar < 0).length;
const flipped = towns.filter((t) => t.plain > 0 && t.similar < 0).sort((a, b) => b.plain - a.plain);
const topMillion = [...towns].sort((a, b) => b.million - a.million || a.town.localeCompare(b.town));
const millionLeaders = topMillion.filter((t) => t.million >= topMillion[4].million);
const [queenstown, clementi, yishun, central] = ['Queenstown', 'Clementi', 'Yishun', 'Central Area'].map(by);
const medianRise = ((national.median / national.medianBefore - 1) * 100).toFixed(1);
const headlineChange = `Singapore’s median HDB resale price rose ${medianRise}% from ${money(national.medianBefore)} in 2025 to ${money(national.median)} in 2026. After matching flats by town, flat type and lease start period, the change in price per square foot rounded to ${signed(national.similar)}.`;
const steadyFalls = towns.filter((t) => t.similar <= -0.8 && t.street != null && t.street <= -0.8 && t.sales >= 1000).reverse();
const millionRise = Math.round(((national.million - national.millionBefore) / national.millionBefore) * 100);
const share = (a, b) => `${((a / b) * 100).toFixed(1)}%`;

const axis = Math.ceil(Math.max(...towns.map((t) => Math.abs(t.similar))));
// Use the shared price-rank target on each town link so mobile-header.js
// restores that row after a late font or text resize on direct visits.
const measures = [
  ['Rank', (t) => towns.some((other) => other !== t && other.rank === t.rank) ? `Joint ${t.rank}` : String(t.rank)],
  ['Sales', (t) => num(t.sales)],
  ['Median price', (t) => money(t.median)],
  ['Median change', (t) => signed(t.plain)],
  ['Similar flats', (t) => signed(t.similar)],
  ['Same street', (t) => signed(t.street)],
];
const chart = `<figure class="pc" aria-labelledby="pc-title">
<figcaption id="pc-title"><strong>Price change per square foot for similar HDB flats</strong><span>January to December 2026 compared with January to December 2025</span><span>Choose a town for its rank, median resale price and sales count.</span></figcaption>
<ul class="pc-rows">
${towns.map((t) => `<li><a href="#prices-${t.slug}" title="${num(t.sales)} sales"><span class="pc-t">${t.town.replace('/', '/<wbr>')}</span><span class="pc-b" aria-hidden="true"><i class="${t.similar < 0 ? 'dn' : 'up'}" style="width:${(Math.abs(t.similar) / axis * 50).toFixed(1)}%"></i></span><span class="pc-v">${signed(t.similar)}</span></a></li>`).join('\n')}
</ul>
</figure>`;

const CSS = `
.pc{container-type:inline-size;margin:28px 0;padding:20px 22px;border:1px solid rgba(127,127,127,.28);border-radius:12px}
.pc figcaption{margin-bottom:14px;line-height:1.45}
.pc figcaption span{display:block;font-size:.86rem;opacity:.85}
.article-body .pc-rows{list-style:none;margin:0;padding:0}
.article-body .pc-rows li{margin:0;padding:0;font-size:.9rem;line-height:1.3}
.article-body .pc-rows li::before{content:none}
.article-body .pc-rows a{display:grid;grid-template-columns:8.75rem 1fr 3.75rem;gap:4px 10px;align-items:center;min-height:32px;padding:3px 0;border:0;color:inherit;scroll-margin-block:6rem}
.pc-t{text-decoration:underline;text-underline-offset:.16em;overflow-wrap:anywhere}
.pc-rows a:hover{background:rgba(127,127,127,.12)}
.pc-rows a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.pc-b{position:relative;height:14px}
.pc-b::before{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:currentColor;opacity:.35}
.pc-b i{position:absolute;top:0;height:100%;min-width:2px}
.pc-b .up{left:50%;background:#2a78d6;border-radius:0 4px 4px 0}
.pc-b .dn{right:50%;background:#d1495b;border-radius:4px 0 0 4px}
.pc-v{text-align:right;font-variant-numeric:tabular-nums}
html.jt-theme-dark .pc-b .up{background:#3f8ae0}
html.jt-theme-dark .pc-b .dn{background:#e0606f}
@container (19rem < width <= 42rem){
  .article-body .quarterly-figures .pc-table tr:has(>:nth-child(7)) td{grid-column:span 2}
}
@container (width > 42rem){
  .article-body .pc-table tr>:not(:first-child){text-align:right}
  /* A jump from the chart can leave the column headings off screen. */
  .pc-table tr:has(a:target) td{background:var(--cream)}
  html.jt-theme-dark .pc-table tr:has(a:target) td{background:var(--navy)}
  .pc-table tr:has(a:target) td::before{display:block;content:attr(data-label);content:attr(data-label) / "";font-size:.8rem;color:var(--figures-muted);font-weight:600;margin-bottom:2px}
}
@media(max-width:480px){.pc{padding:16px 14px}}
.pc-table th:has(a:target)::after{content:"2026 vs 2025 · Similar flats ranked by change in price per sq ft, highest first";display:block;font-weight:500;font-size:.84rem;line-height:1.4;color:var(--figures-muted);white-space:normal;text-wrap:balance;padding:4px 0}
.pc-table tr:has(a:target) td[data-label="Similar flats"]{font-weight:700;box-shadow:inset 3px 0 var(--emerald-aa);background-color:rgba(16,185,129,.1)}
@media(pointer:coarse){.article-body .pc-rows a{min-height:44px}}
@container (max-width:24rem){
  .article-body .pc-rows a{grid-template-columns:6.5rem 1fr 3.5rem;column-gap:8px}
}
@container (max-width:15rem){
  .article-body .pc-rows a{grid-template-columns:1fr 3.5rem;padding-block:8px}
  .pc-t{grid-column:1/-1}
}`;

const body = `
<div class="callout"><strong>Where did prices change most?</strong><p>Prices for similar flats rose in ${up} towns and fell in ${down}. The ${word(big.length)} towns with changes greater than 2% were ${list(big.map((t) => `<a href="#prices-${t.slug}">${t.town} (${signed(t.similar)})</a>`))}.</p><p><a href="#full-table-all-26-towns">Compare all 26 towns</a> · <a href="${CSV}" download>Download 2026 figures (CSV)</a></p></div>

<h2>How much did HDB prices change in each town?</h2>
<p>The chart compares price per square foot for the same flat types and lease start periods in each town. A town can sell more expensive flats overall even as prices for comparable homes fall.</p>
${chart}
<p>A small difference between two towns may reflect which flats sold. Bukit Timah (${by('Bukit Timah').sales} sales), Marine Parade (${by('Marine Parade').sales}) and Central Area (${central.sales}) had too few sales for a firm reading on individual blocks.</p>

<h2>Why the median price can mislead you</h2>
<p>The median is the middle price of whatever happened to sell. If more new or large flats sell this year, it rises even when no flat has become dearer.</p>
<p>In ${link(central)}, the median rose ${size(central.plain)}, from ${money(central.medianBefore)} to ${money(central.median)}. Prices for similar flats fell ${size(central.similar)} per square foot. The mix changed, too. Flats with leases starting before 1980 accounted for ${data.centralAreaPre1980.now} of ${central.sales} sales in 2026, down from ${data.centralAreaPre1980.before} of ${central.salesBefore} in 2025.</p>
<p>Across Singapore, ${word(flipped.length)} towns recorded a higher median and a lower price per square foot for comparable flats. They were ${list(flipped.map((t) => `<a href="#prices-${t.slug}">${t.town}</a>`))}.</p>

<h2>Which towns really rose?</h2>
<p>${link(queenstown)} (${signed(queenstown.similar)}) and ${link(clementi)} (${signed(clementi.similar)}) led the comparison. Restricting the comparison to flats on the same street reduced those gains to ${size(queenstown.street)} and ${size(clementi.street)}, respectively.</p>
<p>If you own a flat in either town, <a href="/neighbour-prices/#block-search">check prices in your block</a>. Start with sales of the same flat type, then compare floor area, storey and remaining lease.</p>

<h2>Which towns really fell?</h2>
<p>${link(yishun)} recorded the largest drop among the 26 towns. Prices for similar flats fell ${size(yishun.similar)} per square foot. The same-street comparison showed a ${size(yishun.street)} fall.</p>
<p>Among towns with at least 1,000 sales, ${list(steadyFalls.filter((t) => t !== yishun).map((t) => `${link(t)} (${signed(t.similar)})`))} also fell at least 0.8% on both measures.</p>

<h2>Did smaller or larger flats do better?</h2>
<p>Two-room flats showed the largest increase among the five categories below. Prices per square foot rose ${size(national.byType['2 ROOM'])} for comparable two-room flats, ${size(national.byType['5 ROOM'])} for five-room flats and ${size(national.byType.EXECUTIVE)} for executive flats. They fell ${size(national.byType['3 ROOM'])} for three-room flats and ${size(national.byType['4 ROOM'])} for four-room flats.</p>
<p>The town medians below combine all flat types. To compare prices and remaining leases by town, choose <a href="/hdb-prices/2-room-flat-prices.html#by-town">2-room flats</a>, <a href="/hdb-prices/3-room-flat-prices.html#by-town">3-room flats</a>, <a href="/hdb-prices/4-room-flat-prices.html#by-town">4-room flats</a>, <a href="/hdb-prices/5-room-flat-prices.html#by-town">5-room flats</a> or <a href="/hdb-prices/executive-flat-prices.html#by-town">executive flats</a>.</p>

<h2 id="more-million-dollar-flats-but-not-because-prices-jumped">Which towns had the most million-dollar sales?</h2>
<p>In 2026, ${num(national.million)} HDB flats sold for $1 million or more. That was ${share(national.million, national.sales)} of all resales, up from ${share(national.millionBefore, national.salesBefore)} in 2025. The number of such sales rose ${millionRise}% from ${num(national.millionBefore)}.</p>
<p>${list(millionLeaders.map((t) => `${t.town} (${num(t.million)})`))} took the first five places by sales count. Ang Mo Kio and Bedok shared fifth place. See <a href="/hdb-prices/million-dollar-flats.html">million-dollar flats by town, floor and street</a>.</p>

<h2 id="full-table-all-26-towns">2026 HDB resale price changes in all 26 towns</h2>
<p id="change-ranking">Rank 1 is the largest rise in price per square foot for similar flats. Towns with the same change rounded to one decimal place share a rank. The median and sales count cover all 2026 resales. Select a town for current prices by flat type.</p>
<div class="table-scroll quarterly-figures" role="region" aria-label="HDB price changes by town" tabindex="0" style="overflow-x:auto">
<table class="pc-table" role="table" aria-describedby="change-ranking" aria-label="HDB resale price changes by town, 2026 compared with 2025">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Town</th>${measures.map(([name]) => `<th scope="col" role="columnheader">${name}</th>`).join('')}</tr></thead>
  <tbody role="rowgroup">
${towns.map((t) => `    <tr role="row"><th scope="row" role="rowheader"><a class="price-rank" id="prices-${t.slug}" href="/hdb-prices/${t.slug}/">${t.town}</a></th>${measures.map(([name, value]) => `<td role="cell" data-label="${name}">${value(t)}</td>`).join('')}</tr>`).join('\n')}
  </tbody>
</table>
</div>

<h2>Use this data</h2>
<p>Journalists, bloggers and researchers may reuse the figures, chart and table for free. Please credit “PropertySG analysis of HDB resale data” and link to this page. <a href="${CSV}" download>Download the 2026 and 2025 comparison (CSV)</a>.</p>
<p>This guide was updated on 1 January 2027 to cover both calendar years. The <a href="${NOVEMBER_CSV}" download>original figures for the 12 months to November 2026 (CSV)</a> remain available for earlier citations.</p>
<p>For a comment or a cut of the data by flat type or street, <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%27m%20writing%20about%20HDB%20resale%20prices%20and%20have%20a%20question%20about%20your%20data." target="_blank" rel="noopener" data-cta-location="insights_price_changes_media" data-lead-type="media">WhatsApp Joe Tay</a>.</p>

<h2>How we worked it out</h2>
<ul>
  <li>We used ${num(national.sales)} HDB resales registered in 2026 and ${num(national.salesBefore)} in 2025. Both years cover January to December. We downloaded <a href="${DATASET}" rel="noopener">HDB resale flat prices</a> from data.gov.sg on 1 January 2027.</li>
  <li><strong>Median change</strong> compares the middle sale price in 2026 with the middle price in 2025. It includes all flat types sold in each town.</li>
  <li>For <strong>similar flats</strong>, we group sales by town, flat type and lease start year (before 1980, the 1980s, 1990s, 2000s, 2010–17 and 2018 onwards). Each group needs five sales in each year. We take its median price per square foot for each year and use the 2026 sales counts as weights for both years. The percentage change compares those two weighted averages. Matching groups must cover at least 60% of 2026 sales.</li>
  <li>The <strong>same street</strong> comparison adds the street to each group. We require at least three sales in each year and coverage of at least half the town’s 2026 sales.</li>
  <li>Storey, facing and renovation can still affect prices. Late registrations can change recent figures.</li>
</ul>
<p>PropertySG calculated these figures independently. HDB publishes its Resale Price Index separately. For official quarterly figures, see <a href="/insights/hdb-resale-prices-3q-2026-by-town.html">HDB resale prices in 3Q 2026 by town</a>. Contains information from data.gov.sg made available under the <a href="https://data.gov.sg/open-data-licence" rel="noopener">Open Data Licence</a>.</p>`;

export const ARTICLE = {
  slug: SLUG,
  published: '2026-12-22',
  modified: '2027-01-01',
  title: 'HDB Resale Price Changes by Town in 2026 | PropertySG',
  headline: 'Which HDB towns saw the biggest resale price changes in 2026?',
  description: `Compare 2026 HDB resale prices in 26 towns. Prices per square foot for similar flats rose ${size(queenstown.similar)} in Queenstown and fell ${size(yishun.similar)} in Yishun. Download the data.`,
  category: 'Market data',
  readTime: '6 min read',
  lede: headlineChange,
  extraCss: CSS,
  disclaimer: 'The data describes past sales. It cannot predict future prices or value an individual flat. Check recent sales of the same flat type in your block before setting an asking price.',
  extraSchemas: [{
    '@context': 'https://schema.org', '@type': 'Dataset',
    name: 'HDB resale price changes by town in 2026 compared with 2025',
    description: 'Annual sales counts and median resale prices for all 26 HDB towns, with price changes for similar flats and for flats on the same street. Towns are ranked by change in the price per square foot of similar flats.',
    url: URL_, temporalCoverage: '2025-01/2026-12', spatialCoverage: 'Singapore', inLanguage: 'en-SG', isAccessibleForFree: true,
    creator: { '@id': 'https://joetay.com/#agent' }, isBasedOn: DATASET, license: 'https://data.gov.sg/open-data-licence',
    distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `https://joetay.com${CSV}` }],
  }],
  body,
  faqs: [
    ['Did HDB resale prices go up in 2026?', headlineChange],
    ['Which HDB town fell the most in 2026?', `Yishun recorded the largest fall. Prices per square foot for similar HDB flats fell ${size(yishun.similar)} from 2025 to 2026. The fall was ${size(yishun.street)} when comparing only flats on the same street.`],
    ['Which HDB town rose the most in 2026?', `Queenstown led with a ${size(queenstown.similar)} rise in price per square foot for similar HDB flats, followed by Clementi at ${size(clementi.similar)}. On the same streets, prices rose ${size(queenstown.street)} in Queenstown and ${size(clementi.street)} in Clementi.`],
    ['How many HDB flats sold for $1 million or more in 2026?', `Singapore recorded ${num(national.million)} HDB resales at $1 million or more in 2026, or ${share(national.million, national.sales)} of all HDB resales. In 2025 the count was ${num(national.millionBefore)}.`],
    ['Can I use these figures in an article?', 'Yes, for free. Credit “PropertySG analysis of HDB resale data” and link to this page. The full table can be downloaded as a CSV file.'],
  ],
};

export const render = ({ cover = true } = {}) => {
  const html = injectToc(articlePage(ARTICLE));
  return cover ? injectCover(html, loadCover(SLUG)) : html;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(ROOT, 'insights', `${SLUG}.html`);
  const output = render({ cover: !process.argv.includes('--no-cover') });
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (process.argv.includes('--check')) {
    if (current !== output) { console.error(`::error file=insights/${SLUG}.html::stale — run: node scripts/generate-price-changes.mjs`); process.exitCode = 1; } else console.log('Price changes page is current');
  } else { fs.writeFileSync(file, output); console.log(current === output ? 'Price changes page: no change' : 'Price changes page written'); }
}
