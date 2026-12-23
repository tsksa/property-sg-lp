#!/usr/bin/env node
// Q4 2026 flash estimates for HDB resale and private home prices, on one page.
// Every figure is read from scripts/content/flash-estimates-2026-q4.json.
//
// HDB and URA publish in early January 2027. Until every required q4 value is
// filled in from their releases, this script writes nothing and the page does
// not exist. Never estimate a missing value.
//
//   node scripts/generate-flash-estimates.mjs            # write the page, once ready
//   node scripts/generate-flash-estimates.mjs --check    # no page before the figures; current page after
//   node scripts/generate-flash-estimates.mjs --sample <data.json> <out.html>   # test render, outside insights/
//
// On release day:
//   1. Fill q4 in the JSON from the two releases, with their links.
//   2. Run this script, read the page aloud against both releases.
//   3. Move the contact prompt below into lib/guide-cta.mjs, then register the page: _redirects, insights/index.html, both feeds, article-covers.json,
//      the related lists in generate-hdb-loan-cluster.mjs and generate-hdb-grants-cluster.mjs.
//   4. Run the cover, TOC, furniture, llms.txt and sitemap steps in scripts/market-articles/README.md, then npm run check.
//   5. Show Joe the preview before merging.
// When the final figures arrive in late January, write the 4Q editions and link them from this page.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articlePage } from './generate-seller-cluster.mjs';
import { injectToc } from './lib/article-toc.mjs';
import { GUIDE_CTAS } from './lib/guide-cta.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SLUG = 'hdb-private-home-prices-q4-2026-flash-estimates';
// Held here because every entry in guide-cta.mjs must have a page. Move it there on release day.
GUIDE_CTAS[SLUG] ??= {
  heading: 'What do these figures mean for your home?',
  text: 'Send Joe your block or project and unit size. He will compare it with recent sales of similar homes, not the island-wide index.',
  wa: 'Hi Joe, I read your Q4 2026 price update. My home is a [flat type or unit size] at [block or project]. What have similar homes sold for?',
  waLabel: 'WhatsApp Joe about your home',
  href: '/valuation.html',
  label: 'Get a free valuation →',
  location: 'q4_2026_flash',
  leadType: 'valuation',
};
const FILE = path.join(ROOT, 'insights', `${SLUG}.html`);
export const load = (file = path.join(ROOT, 'scripts/content/flash-estimates-2026-q4.json')) => JSON.parse(fs.readFileSync(file, 'utf8'));

export const REQUIRED = [
  'releaseDate', 'hdb.index', 'hdb.change', 'hdb.url', 'ura.all', 'ura.landed', 'ura.nonLanded', 'ura.ccr', 'ura.rcr', 'ura.ocr', 'ura.year', 'ura.finalReleaseDate', 'ura.url',
];
const get = (o, key) => key.split('.').reduce((v, k) => v?.[k], o);
export const missing = (data) => REQUIRED.filter((key) => get(data.q4, key) == null);

const round1 = (n) => Math.round((n + Number.EPSILON) * 10) / 10;
export const signed = (n) => (round1(n) === 0 ? '0.0%' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`);
const size = (n) => `${Math.abs(n).toFixed(1)}%`;
const move = (n) => (round1(n) === 0 ? 'did not change' : `${n > 0 ? 'rose' : 'fell'} ${size(n)}`);
const date = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const num = (n) => n.toLocaleString('en-SG');
const Q = { '2025-Q4': '4Q 2025', '2026-Q1': '1Q 2026', '2026-Q2': '2Q 2026', '2026-Q3': '3Q 2026' };
const SEGMENTS = [['all', 'All private homes'], ['landed', 'Landed homes'], ['nonLanded', 'Condos and apartments'], ['ccr', 'City centre (CCR)'], ['rcr', 'City fringe (RCR)'], ['ocr', 'Suburbs (OCR)']];

/** Rejects figures that cannot both be right, so a typing slip stops the build. */
export function problems(data) {
  const { q4, hdb } = data; const out = [];
  if (missing(data).length) return [`missing: ${missing(data).join(', ')}`];
  const implied = round1((q4.hdb.index / hdb.final['2026-Q3'] - 1) * 100);
  if (Math.abs(implied - q4.hdb.change) > 0.051) out.push(`HDB index ${q4.hdb.index} implies ${implied}%, not ${q4.hdb.change}%`);
  for (const [k] of SEGMENTS) if (typeof q4.ura[k] !== 'number' || Math.abs(q4.ura[k]) > 15) out.push(`ura.${k} looks wrong`);
  const [lo, hi] = [Math.min(q4.ura.landed, q4.ura.nonLanded), Math.max(q4.ura.landed, q4.ura.nonLanded)];
  if (q4.ura.all < lo - 0.05 || q4.ura.all > hi + 0.05) out.push('the overall private change must lie between landed and non-landed');
  const compounded = ['2026-Q1', '2026-Q2', '2026-Q3'].reduce((v, k) => v * (1 + data.ura.final[k].all / 100), 1) * (1 + q4.ura.all / 100);
  if (Math.abs((compounded - 1) * 100 - q4.ura.year) > 0.3) out.push(`the four quarters compound to ${round1((compounded - 1) * 100)}%, not ${q4.ura.year}%`);
  for (const [who, host] of [['hdb', 'hdb.gov.sg'], ['ura', 'ura.gov.sg']]) if (!new URL(q4[who].url).hostname.endsWith(host)) out.push(`${who}.url must be on ${host}`);
  return out;
}

export function article(data) {
  const { q4, hdb, ura, supply2027: s } = data;
  const quarters = Object.keys(Q);
  const hdbYear = round1((q4.hdb.index / hdb.final['2025-Q4'] - 1) * 100);
  const gap = (k, seg) => round1(ura.final[k][seg] - ura.flash[k][seg]);
  const worst = quarters.reduce((a, k) => (Math.abs(gap(k, 'all')) > Math.abs(gap(a, 'all')) ? k : a));
  const hdbGap = Math.max(...quarters.map((k) => Math.abs(round1(hdb.final[k] - hdb.flash[k]))));
  const together = Math.sign(round1(q4.hdb.change)) === Math.sign(round1(q4.ura.all));
  const sales = q4.hdb.sales && q4.hdb.salesUpTo
    ? `<p>HDB counted ${num(q4.hdb.sales)} resale transactions in the quarter up to ${date(q4.hdb.salesUpTo)}${q4.hdb.salesSamePeriod2025 ? `, against ${num(q4.hdb.salesSamePeriod2025)} in the same period of 2025` : ''}. Late registrations will add to that.</p>` : '';
  const body = `
<div class="callout"><strong>The short answer</strong><p>HDB resale prices ${move(q4.hdb.change)} in the fourth quarter of 2026 and private home prices ${move(q4.ura.all)}, according to the first estimates published on ${date(q4.releaseDate)}. Over the whole of 2026, HDB prices ${move(hdbYear)} and private prices ${move(q4.ura.year)}. These are early figures. URA publishes its full statistics on ${date(q4.ura.finalReleaseDate)}.</p></div>

<h2>HDB resale prices in 4Q 2026</h2>
<p>HDB’s Resale Price Index is estimated at ${q4.hdb.index.toFixed(1)}, against ${hdb.final['2026-Q3']} in the third quarter.</p>
<table aria-label="HDB Resale Price Index, 4Q 2025 to 4Q 2026">
  <thead><tr><th scope="col">Quarter</th><th scope="col">Index</th><th scope="col">Change on the quarter</th></tr></thead>
  <tbody>
${quarters.map((k) => `    <tr><th scope="row">${Q[k]}</th><td>${hdb.final[k].toFixed(1)}</td><td>${signed(hdb.finalChange[k])}</td></tr>`).join('\n')}
    <tr><th scope="row">4Q 2026 (estimate)</th><td>${q4.hdb.index.toFixed(1)}</td><td>${signed(q4.hdb.change)}</td></tr>
  </tbody>
</table>
${sales}
<p>The index covers the whole island. For your own area, see <a href="/hdb-prices/">HDB prices by town</a> and <a href="/insights/hdb-resale-price-changes-by-town-2026.html">which towns really rose or fell in 2026</a>.</p>

<h2>Private home prices in 4Q 2026</h2>
<p>Private home prices ${move(q4.ura.all)} overall. ${together ? 'HDB and private prices moved the same way this quarter' : 'HDB and private prices did not move together this quarter'}, but the parts of the private market differ.</p>
<table aria-label="URA private home price changes, 3Q and 4Q 2026">
  <thead><tr><th scope="col">Homes</th><th scope="col">3Q 2026 (final)</th><th scope="col">4Q 2026 (estimate)</th></tr></thead>
  <tbody>
${SEGMENTS.map(([k, label]) => `    <tr><th scope="row">${label}</th><td>${signed(ura.final['2026-Q3'][k])}</td><td>${signed(q4.ura[k])}</td></tr>`).join('\n')}
  </tbody>
</table>
<p>The three regions cover condos and apartments only. <a href="/condo-prices/">Condo prices by district</a> show what recent resale buyers paid.</p>

<h2>How far can the first estimate be off?</h2>
<p>We compared the last four first estimates with the final figures. HDB’s index moved by no more than ${hdbGap.toFixed(1)} points. URA’s overall figure was close in most quarters, but in ${Q[worst]} it went from ${signed(ura.flash[worst].all)} to ${signed(ura.final[worst].all)}.</p>
<table aria-label="First estimates against final figures, 4Q 2025 to 3Q 2026">
  <thead><tr><th scope="col">Quarter</th><th scope="col">HDB index: first, final</th><th scope="col">Private homes: first, final</th><th scope="col">Landed: first, final</th></tr></thead>
  <tbody>
${quarters.map((k) => `    <tr><th scope="row">${Q[k]}</th><td>${hdb.flash[k].toFixed(1)}, ${hdb.final[k].toFixed(1)}</td><td>${signed(ura.flash[k].all)}, ${signed(ura.final[k].all)}</td><td>${signed(ura.flash[k].landed)}, ${signed(ura.final[k].landed)}</td></tr>`).join('\n')}
  </tbody>
</table>
<p>The private estimate uses contracts and developer sales only up to the middle of the quarter’s last month, so later deals can shift it. The biggest gap in the table is for landed homes in 1Q 2026.</p>

<h2>What this means for you</h2>
<ul>
  <li><strong>Selling a flat or condo:</strong> an index cannot price your home. Use sales of similar homes in your own block or project from the last few months.</li>
  <li><strong>Upgrading from HDB to a condo:</strong> compare the two figures for the year, ${signed(hdbYear)} for HDB and ${signed(q4.ura.year)} for private homes, then work out your own gap in dollars. <a href="/insights/sell-hdb-first-or-buy-condo-first.html">Sell first or buy first</a> explains the order.</li>
  <li><strong>Buying:</strong> one quarter is not a reason to rush or to wait. Check that the repayments fit first, with the <a href="/calculator/">home loan calculator</a>.</li>
</ul>

<h2>New flat supply in 2027</h2>
<p>HDB plans to launch about ${num(s.bto)} Build-To-Order flats in 2027, including about ${num(s.shorterWait)} with waiting times under three years. In February it will offer about ${num(s.febBto)} BTO flats and ${num(s.febSbf)} more in a Sale of Balance Flats exercise. Buyers who can wait may compare those with resale. Source: <a href="${s.source}" rel="noopener">HDB, ${date(s.published)}</a>.</p>

<h2>Sources and method</h2>
<p>Fourth-quarter figures: <a href="${q4.hdb.url}" rel="noopener">HDB’s flash estimate</a> and <a href="${q4.ura.url}" rel="noopener">URA’s flash estimate</a>, both read on ${date(q4.releaseDate)}. Earlier quarters: <a href="${hdb.source}" rel="noopener">HDB’s 3Q 2026 release</a> and <a href="${ura.source}" rel="noopener">URA’s 3Q 2026 release</a>, and the releases before them. We worked out HDB’s change for the year from its index: ${hdb.final['2025-Q4']} in 4Q 2025 to ${q4.hdb.index.toFixed(1)}. URA’s change for the year is the one it published.</p>`;
  const verdict = `HDB resale prices ${move(q4.hdb.change)} and private home prices ${move(q4.ura.all)}`;
  return {
    slug: SLUG, published: q4.releaseDate,
    title: 'HDB & Condo Prices Q4 2026: First Estimates | PropertySG',
    headline: 'HDB and private home prices in Q4 2026: the first estimates',
    description: `${verdict} in Q4 2026, first estimates show. See the full year, each region and how far they can be off.`,
    category: 'Market data', readTime: '4 min read',
    lede: `HDB and URA have published their first estimates for the last quarter of 2026. Here are both sets of figures, the change over the year and how much to trust an early number.`,
    disclaimer: 'These are early estimates of market-wide prices, not a valuation of your home or a forecast. Check recent sales of similar homes before you set or accept a price.',
    body,
    faqs: [
      ['Did HDB resale prices go up in Q4 2026?', `HDB’s first estimate shows resale prices ${move(q4.hdb.change)} in the fourth quarter of 2026, with the index at ${q4.hdb.index.toFixed(1)}. Over the whole year they ${move(hdbYear)}.`],
      ['Did private home prices go up in Q4 2026?', `URA’s first estimate shows private home prices ${move(q4.ura.all)} in the fourth quarter of 2026 and ${move(q4.ura.year)} over the year. Condos and apartments ${move(q4.ura.nonLanded)} and landed homes ${move(q4.ura.landed)} in the quarter.`],
      ['When are the final Q4 2026 figures out?', `URA says it will publish its full fourth-quarter statistics on ${date(q4.ura.finalReleaseDate)}. The figures on this page are first estimates and may change.`],
    ],
  };
}

export const render = (data) => injectToc(articlePage(article(data)));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [flag, sample, out] = process.argv.slice(2);
  if (flag === '--sample') {
    if (path.resolve(out).startsWith(ROOT)) { console.error('Write the sample outside the repository'); process.exit(1); }
    const data = load(sample); const bad = problems(data);
    if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
    fs.writeFileSync(out, render(data).replace(/(<body[^>]*>)/, '$1<p style="position:sticky;top:0;z-index:99999;margin:0;padding:12px;background:#b00020;color:#fff;font:700 16px sans-serif;text-align:center">SAMPLE. The Q4 figures below are made up for testing.</p>'));
    console.log(`Sample written to ${out}`);
  } else {
    const data = load(); const gaps = missing(data);
    if (gaps.length) {
      if (fs.existsSync(FILE)) { console.error(`::error file=insights/${SLUG}.html::published without official figures: ${gaps.join(', ')}`); process.exitCode = 1; }
      else console.log(`Q4 2026 flash estimates: waiting for HDB and URA (${gaps.length} figures to fill)`);
    } else {
      const bad = problems(data);
      if (bad.length) { console.error(bad.map((b) => `::error::${b}`).join('\n')); process.exitCode = 1; }
      else {
        const { injectCover, loadCover } = await import('./lib/article-covers.mjs');
        const html = flag === '--no-cover' ? render(data) : injectCover(render(data), loadCover(SLUG));
        if (flag === '--check') { if (!fs.existsSync(FILE) || fs.readFileSync(FILE, 'utf8') !== html) { console.error(`::error file=insights/${SLUG}.html::stale — run: node scripts/generate-flash-estimates.mjs`); process.exitCode = 1; } else console.log('Q4 flash estimates page is current'); }
        else { fs.writeFileSync(FILE, html); console.log('Q4 flash estimates page written'); }
      }
    }
  }
}
