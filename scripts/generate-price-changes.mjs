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
export const CSV = `/assets/data/${SLUG}.csv`;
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
const topMillion = [...towns].sort((a, b) => b.million - a.million).slice(0, 5);
const [queenstown, clementi, yishun, central, serangoon] = ['Queenstown', 'Clementi', 'Yishun', 'Central Area', 'Serangoon'].map(by);
const steadyFalls = towns.filter((t) => t.similar <= -0.8 && t.street != null && t.street <= -0.8 && t.sales >= 1000).reverse();
const millionRise = Math.round(((national.million - national.millionBefore) / national.millionBefore) * 100);
const share = (a, b) => `${((a / b) * 100).toFixed(1)}%`;

const axis = Math.ceil(Math.max(...towns.map((t) => Math.abs(t.similar))));
const measures = [
  ['Sales', (t) => num(t.sales)],
  ['Median price', (t) => money(t.median)],
  ['Median change', (t) => signed(t.plain)],
  ['Similar flats', (t) => signed(t.similar)],
  ['Same street', (t) => signed(t.street)],
];
const chart = `<figure class="pc" aria-labelledby="pc-title">
<figcaption id="pc-title"><strong>Price change for similar flats, by town</strong><span>12 months to November 2026 against the 12 months before</span><span>Choose a town to see its median price and sales count.</span></figcaption>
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
@container (width > 42rem){
  .article-body .pc-table tr>:not(:first-child){text-align:right}
  /* A jump from the chart can leave the column headings off screen. */
  .pc-table tr:has(a:target) td{background:var(--cream)}
  html.jt-theme-dark .pc-table tr:has(a:target) td{background:var(--navy)}
  .pc-table tr:has(a:target) td::before{display:block;content:attr(data-label);content:attr(data-label) / "";font-size:.8rem;color:var(--figures-muted);font-weight:600;margin-bottom:2px}
}
@media(max-width:480px){.pc{padding:16px 14px}}
@media(pointer:coarse){.article-body .pc-rows a{min-height:44px}}
@container (max-width:24rem){
  .article-body .pc-rows a{grid-template-columns:6.5rem 1fr 3.5rem;column-gap:8px}
}
@container (max-width:15rem){
  .article-body .pc-rows a{grid-template-columns:1fr 3.5rem;padding-block:8px}
  .pc-t{grid-column:1/-1}
}`;

const body = `
<div class="callout"><strong>The short answer</strong><p>Similar HDB resale flats cost about the same as a year earlier: ${signed(national.similar)} across Singapore in the 12 months to November 2026. Only ${word(big.length)} of 26 towns moved by more than 2%: ${list(big.map((t) => `${t.town} (${signed(t.similar)})`))}. Prices for similar flats rose in ${up} towns and fell in ${down}.</p></div>

<h2>How much did HDB prices change in each town?</h2>
<p>This chart compares like with like. It sets each flat type and lease age against the same flat type and lease age a year earlier, so a run of newer flats selling does not look like a price rise.</p>
${chart}
<p>Small moves are not a trend. Most towns sit within 1% or so of zero, and Bukit Timah (${by('Bukit Timah').sales} sales), Marine Parade (${by('Marine Parade').sales}) and Central Area (${central.sales}) have too few sales for a firm reading.</p>

<h2>Why the median price can mislead you</h2>
<p>The median is the middle price of whatever happened to sell. If more new or large flats sell this year, it rises even when no flat has become dearer.</p>
<p>${link(central)} shows it best. Its median rose ${size(central.plain)}, from ${money(central.medianBefore)} to ${money(central.median)}. Similar flats there were ${size(central.similar)} ${central.similar < 0 ? 'cheaper' : 'dearer'}. Part of the reason is that fewer of the oldest flats changed hands: ${data.centralAreaPre1980.now} with leases from before 1980, down from ${data.centralAreaPre1980.before}.</p>
<p>In ${word(flipped.length)} towns the median rose while similar flats got slightly cheaper: ${list(flipped.map((t) => `${t.town} (median ${signed(t.plain)}, similar flats ${signed(t.similar)})`))}. ${serangoon.town} went the other way: its median fell ${size(serangoon.plain)} while similar flats rose ${size(serangoon.similar)}.</p>

<h2>Which towns really rose?</h2>
<p>${link(queenstown)} (${signed(queenstown.similar)}) and ${link(clementi)} (${signed(clementi.similar)}) lead the chart, but part of that is location. When we compare only flats on the same street, the rise shrinks to ${size(queenstown.street)} in Queenstown and ${size(clementi.street)} in Clementi. The rest comes from which streets had more sales this year.</p>
<p>So a Queenstown or Clementi owner should not add 4% to last year’s price. Check <a href="/neighbour-prices/">what your own block sold for</a> first.</p>

<h2>Which towns really fell?</h2>
<p>${link(yishun)} is the clearest fall. Similar flats were ${size(yishun.similar)} cheaper, and ${size(yishun.street)} cheaper on the same street, across ${num(yishun.sales)} sales. ${list(steadyFalls.filter((t) => t !== yishun).map((t) => `${link(t)} (${signed(t.similar)})`))} also fell on both measures.</p>
<p>On a ${money(yishun.medianBefore)} flat, the middle price in Yishun a year earlier, ${size(yishun.similar)} is about ${money(Math.round(yishun.medianBefore * Math.abs(yishun.similar) / 100 / 1000) * 1000)}.</p>

<h2>Did smaller or larger flats do better?</h2>
<p>Larger flats held up slightly better. Similar 5-room flats rose ${size(national.byType['5 ROOM'])} and executive flats ${size(national.byType.EXECUTIVE)}. Four-room flats were flat at ${signed(national.byType['4 ROOM'])}, and 3-room flats slipped ${size(national.byType['3 ROOM'])}.</p>
<p>The town medians below combine all flat types. To compare prices and remaining leases by town, choose <a href="/hdb-prices/3-room-flat-prices.html#by-town">3-room flats</a>, <a href="/hdb-prices/4-room-flat-prices.html#by-town">4-room flats</a>, <a href="/hdb-prices/5-room-flat-prices.html#by-town">5-room flats</a> or <a href="/hdb-prices/executive-flat-prices.html#by-town">executive flats</a>.</p>

<h2>More million-dollar flats, but not because prices jumped</h2>
<p>${num(national.million)} flats sold for $1 million or more in the 12 months to November 2026, up ${millionRise}% from ${num(national.millionBefore)}. That is ${share(national.million, national.sales)} of all resale flats sold, against ${share(national.millionBefore, national.salesBefore)} a year earlier. ${list(topMillion.map((t) => `${t.town} (${num(t.million)})`))} had the most. See <a href="/hdb-prices/million-dollar-flats.html">million-dollar flats by town, floor and street</a>.</p>
<p>With similar flats barely changing in price, this suggests that more high-priced flats came up for sale, rather than ordinary flats becoming much dearer.</p>

<h2>Full table: all 26 towns</h2>
<p>Towns are ranked by the price change for similar flats. A dash means too few matching sales. Choose a town for its resale prices by flat type.</p>
<div class="table-scroll quarterly-figures" role="region" aria-label="HDB price changes by town" tabindex="0" style="overflow-x:auto">
<table class="pc-table" role="table" aria-label="HDB resale price changes by town, 12 months to November 2026">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Town</th>${measures.map(([name]) => `<th scope="col" role="columnheader">${name}</th>`).join('')}</tr></thead>
  <tbody role="rowgroup">
${towns.map((t) => `    <tr role="row"><th scope="row" role="rowheader"><a id="prices-${t.slug}" href="/hdb-prices/${t.slug}/">${t.town}</a></th>${measures.map(([name, value]) => `<td role="cell" data-label="${name}">${value(t)}</td>`).join('')}</tr>`).join('\n')}
  </tbody>
</table>
</div>

<h2>Use this data</h2>
<p>Journalists, bloggers and researchers may reuse the figures, chart and table for free. Please credit “PropertySG analysis of HDB resale data” and link to this page. <a href="${CSV}" download>Download the table (CSV)</a>.</p>
<p>For a comment or a cut of the data by flat type or street, <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%27m%20writing%20about%20HDB%20resale%20prices%20and%20have%20a%20question%20about%20your%20data." target="_blank" rel="noopener" data-cta-location="insights_price_changes_media" data-lead-type="media">WhatsApp Joe Tay</a>.</p>

<h2>How we worked it out</h2>
<ul>
  <li><strong>Data:</strong> ${num(national.sales)} resale flats registered from December 2025 to November 2026, against ${num(national.salesBefore)} in the 12 months before. Source: <a href="${DATASET}" rel="noopener">HDB Resale Flat Prices</a> on data.gov.sg, read on 22 December 2026.</li>
  <li><strong>Median change:</strong> the change in the middle price of all flats sold.</li>
  <li><strong>Similar flats:</strong> we group sales by flat type and lease start (before 1980, the 1980s, 1990s, 2000s, 2010–17, and 2018 onwards). We compare each group’s median price per square foot with the same group a year earlier, then weight by this year’s sales. A group needs five sales in each year.</li>
  <li><strong>Same street:</strong> the same method, but only within one street. A group needs three sales in each year, and matching groups must cover at least half the town’s sales.</li>
  <li><strong>What it leaves out:</strong> floor level, facing and renovation. Late registrations can change recent months slightly.</li>
</ul>
<p>This is our own analysis, not HDB’s Resale Price Index. For official quarterly figures, see <a href="/insights/hdb-resale-prices-3q-2026-by-town.html">HDB resale prices in 3Q 2026 by town</a>. Contains information from data.gov.sg made available under the <a href="https://data.gov.sg/open-data-licence" rel="noopener">Open Data Licence</a>.</p>`;

export const ARTICLE = {
  slug: SLUG,
  published: '2026-12-22',
  modified: '2026-12-31',
  title: 'HDB Resale Price Changes by Town in 2026 | PropertySG',
  headline: 'HDB resale prices by town in 2026: which really rose or fell?',
  description: `Similar HDB flats barely changed in price in the year to November 2026. See which of 26 towns rose or fell, and why Central Area’s ${size(central.plain)} jump misleads.`,
  category: 'Market data',
  readTime: '6 min read',
  lede: `Median prices suggest big swings between towns. Compare similar flats and most of those swings disappear. We checked ${num(national.sales)} resale flats to see what really changed.`,
  extraCss: CSS,
  disclaimer: 'These are past sales, not a forecast or a valuation of your flat. Check recent sales of the same flat type in your own block before setting or accepting a price.',
  extraSchemas: [{
    '@context': 'https://schema.org', '@type': 'Dataset',
    name: 'HDB resale price changes by town, 12 months to November 2026',
    description: 'Change in HDB resale prices for all 26 towns: median price, similar flats (same flat type and lease age) and same street, with sales counts and sales of $1 million or more.',
    url: URL_, temporalCoverage: '2024-12/2026-11', spatialCoverage: 'Singapore', inLanguage: 'en-SG', isAccessibleForFree: true,
    creator: { '@id': 'https://joetay.com/#agent' }, isBasedOn: DATASET, license: 'https://data.gov.sg/open-data-licence',
    distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `https://joetay.com${CSV}` }],
  }],
  body,
  faqs: [
    ['Did HDB resale prices go up in 2026?', `Barely. Similar flats cost about ${size(national.similar)} more across Singapore in the 12 months to November 2026 than in the 12 months before. The median price rose from ${money(national.medianBefore)} to ${money(national.median)}, partly because a different mix of flats was sold.`],
    ['Which HDB town fell the most in 2026?', `Yishun. Similar flats there sold for ${size(yishun.similar)} less in the 12 months to November 2026, and ${size(yishun.street)} less when only the same streets are compared.`],
    ['Which HDB town rose the most in 2026?', `Queenstown, at ${signed(queenstown.similar)} for similar flats, followed by Clementi at ${signed(clementi.similar)}. Compared within the same streets, the rises were about ${size(queenstown.street)} and ${size(clementi.street)}.`],
    ['How many HDB flats sold for $1 million or more?', `${num(national.million)} in the 12 months to November 2026, or ${share(national.million, national.sales)} of resale flats sold. There were ${num(national.millionBefore)} in the 12 months before.`],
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
