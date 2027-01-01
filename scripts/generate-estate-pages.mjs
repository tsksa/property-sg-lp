#!/usr/bin/env node
// Generates /hdb-prices/<town>/ market pages + the /hdb-prices/ index from the
// official HDB Resale Flat Prices dataset on data.gov.sg (Open Data Licence).
//
// Run: node scripts/generate-estate-pages.mjs
// Dev: node scripts/generate-estate-pages.mjs --cache /tmp/hdb-cache.json
//      (reads the file if it exists, otherwise fetches and writes it; the
//      rental data is cached beside it as hdb-rent-cache.json)
// Refreshed monthly by .github/workflows/refresh-estate-pages.yml (opens a PR).
//
// Pages are generated to comply with scripts/check-consistency.mjs invariants.

import { streetComparison } from './lib/local-comparisons.mjs';
import { mrtComparison, mrtNote, mrtTables, sembawangMrtSizes, stationBudgetRows, stationComparison, stationSales } from './lib/estate-mrt.mjs';
import fs from 'node:fs';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import path from 'node:path';
import {
  crumbsNav,
  nearbyTownsBlock,
  newLaunchesBlock,
  readingBlock,
  REQUEST_FOR_VALUE,
  projectsByDistrictFromFile,
  NEARBY_TOWNS,
  ESTATE_LINKING_CSS,
} from './lib/estate-linking.mjs';

import { monthsBack, resolveWindows, recentSales } from './lib/estate-windows.mjs';
import { buildTownSchema, buildHubSchema, faqHtml, townFacts, titleCase as title } from './lib/estate-schema.mjs';
import { HUB_CSV, COUNT_ONLY_TYPES, townPricesCsv } from './lib/estate-csv.mjs';
import { leadCaptureHtml, LEAD_CAPTURE_CSS, sellerBlockHtml, SELLER_BLOCK_CSS, TOWN_LINK_GUARD } from './lib/estate-lead-capture.mjs';
import { DETAIL_PAGES, DETAIL_CSS, PRICE_GUIDE_CSS, MAISONETTE_CSS, addedBy, matches, splits, detailPath, detailStats, detailCopy, detailBody, detailSchema, groupRoomLabels, townSalesData, streetName, lowestByLease } from './lib/estate-detail.mjs';
import { MILLION_PATH, MILLION_CSV, MILLION_PAGE_CSS, millionStats, millionTownNote, millionCopy, millionBody, millionSchema, millionCsv, list } from './lib/million-dollar-flats.mjs';
import { FLAT_TYPE_PAGES, flatTypeCss, flatTypeStats, recentTownRanks, recentRanksForTown, maisonetteTownPrices, flatTypeCopy, flatTypeBody, flatTypeSchema, townRankingsCsv, RANK_COMPARISON_CSV, rankComparisonCsv, rankComparisonLink, monthlyTownTables, countOnlyNote } from './lib/flat-type-prices.mjs';
import { STREET_PAGES, STREET_CSS, streetPath, streetStats, streetCopy, streetBody, streetSchema } from './lib/street-prices.mjs';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { valueCardHtml, rollingPsfSeries, likeForLikeChange, leaseBand, monthLabel, changeNumber, signedChange, VALUE_CARD_CSS } from './lib/value-card.mjs';
import {
  typeId, budgetSales, buyerPriceTable, pasirRisBudget, bukitMerahBudget, bishanSerangoonBudgets, compareSmallFlats, compareFourRoomLeases, compareFloorAreas, recentPriceMonths,
  typeStats, flatTypeSections, compareTypeLeases, flatModelBlock, qualifyingModels, ADJOINED_MODEL, yishunMaisonettes, blockIndex, BUYER_GUIDE_ALLOWANCE, buyerGuide, buyerSection, rentalSection, townDescription, buyerSearchCopy,
  leaseProfile, typeLabel, FLAT_TYPES, MIN_TYPE_SALES, RENT_DATASET, rentTown, rentFlatType, MIN_RENT_ANSWER, DETAIL_BUDGET, RENT_ANSWER_ALLOWANCE, budgetFinder, budgetTables,
} from './lib/estate-sections.mjs';

const DATASET = 'd_8b84c4ee58e3cfc0ece0d773c8ca6abc';
const API = 'https://data.gov.sg/api/action/datastore_search';
const OUT = 'hdb-prices';
const SITE = 'https://joetay.com';
// 12m window + 12m prior window for YoY + the current partial month, which is always
// discarded, + one month of slack so a publication lag at data.gov.sg can shift the
// anchor back without shortening either window.
const MONTHS_FETCHED = 26;

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// data.gov.sg rate-limits anonymous callers (HTTP 429) after a burst of
// requests; back off and retry rather than abort a 26-month fetch half-way.
async function getJson(url, label) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url);
    if (res.status === 429 && attempt < 6) {
      const wait = 2000 * 2 ** attempt;
      console.log(`  ${label}: HTTP 429, retrying in ${wait / 1000}s`);
      await new Promise((resolve) => setTimeout(resolve, wait));
      continue;
    }
    if (!res.ok) throw new Error(`data.gov.sg ${res.status} for ${label}`);
    const j = await res.json();
    if (!j.success) throw new Error(`API failure for ${label}`);
    return j.result.records;
  }
}

async function fetchMonth(month) {
  const filters = encodeURIComponent(JSON.stringify({ month }));
  return getJson(`${API}?resource_id=${DATASET}&filters=${filters}&limit=5000`, month);
}

const months = monthsBack(MONTHS_FETCHED);
const cacheIdx = process.argv.indexOf('--cache');
const cacheFile = cacheIdx !== -1 ? process.argv[cacheIdx + 1] : null;
const rentCacheFile = cacheFile ? path.join(path.dirname(cacheFile), 'hdb-rent-cache.json') : null;
let all = [];
if (cacheFile && fs.existsSync(cacheFile)) {
  console.log(`Using cached data.gov.sg payload: ${cacheFile}`);
  all = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
} else {
  console.log(`Fetching ${MONTHS_FETCHED} months from data.gov.sg…`);
  for (const m of months) {
    const recs = await fetchMonth(m);
    all.push(...recs);
    process.stdout.write(`  ${m}: ${recs.length}\n`);
  }
  if (cacheFile) fs.writeFileSync(cacheFile, JSON.stringify(all));
}
if (all.length < 5000) throw new Error(`suspiciously few records (${all.length}) — aborting rather than generating empty pages`);

// The current calendar month is always partial and is discarded — see
// scripts/lib/estate-windows.mjs. Including it made the "last 12 months" headline
// really 11 months plus a fragment while prior12 was a full 12, so the year-on-year
// figure compared mismatched windows, and it let a partial month be labelled
// "latest full month".
const monthsWithData = new Set(all.map((r) => r.month));
const { latestFullMonth, window12, prior12 } = resolveWindows(months, (m) => monthsWithData.has(m));
const SQM_TO_SQFT = 10.7639;

const byTown = new Map();
for (const r of all) {
  if (!byTown.has(r.town)) byTown.set(r.town, []);
  byTown.get(r.town).push(r);
}

const generatedAt = latestFullMonth; // data currency, not wall clock
const dataYear = latestFullMonth.slice(0, 4);
// The real generation date: dateModified on the WebPage and Dataset nodes and
// the sitemap lastmod (which refresh-sitemap-lastmod.mjs later reconciles).
const today = new Date().toISOString().slice(0, 10);
const freshness = `Data to ${monthLabel(latestFullMonth)} (data.gov.sg)`;

// ── HDB rental approvals (JOE-469) ──
// Same 12 months as the resale window, by rent approval month. A failed fetch
// leaves the rental sections out rather than failing the monthly refresh.
let rentByTown = new Map();
let rentMonths = [];
try {
  let rents = [];
  if (rentCacheFile && fs.existsSync(rentCacheFile)) {
    console.log(`Using cached rental payload: ${rentCacheFile}`);
    rents = JSON.parse(fs.readFileSync(rentCacheFile, 'utf8'));
  } else {
    console.log('Fetching 12 months of HDB rental approvals from data.gov.sg…');
    for (const m of window12) {
      const filters = encodeURIComponent(JSON.stringify({ rent_approval_date: m }));
      const recs = await getJson(`${API}?resource_id=${RENT_DATASET}&filters=${filters}&limit=10000`, `rent ${m}`);
      rents.push(...recs);
      process.stdout.write(`  rent ${m}: ${recs.length}\n`);
    }
    if (rentCacheFile) fs.writeFileSync(rentCacheFile, JSON.stringify(rents));
  }
  rents = rents.filter((r) => window12.includes(r.rent_approval_date));
  rentMonths = [...new Set(rents.map((r) => r.rent_approval_date))];
  if (rentMonths.length < 6) throw new Error(`only ${rentMonths.length} months of rental data in the window`);
  for (const r of rents) {
    const town = rentTown(r.town);
    if (!rentByTown.has(town)) rentByTown.set(town, []);
    rentByTown.get(town).push(r);
  }
} catch (err) {
  console.warn(`Rental data skipped: ${err.message}`);
  rentByTown = new Map();
  rentMonths = [];
}
const towns = [...byTown.keys()].sort();
console.log(`${towns.length} towns, ${all.length} transactions`);

function stats(recs, monthsSet) {
  const inWin = recs.filter((r) => monthsSet.includes(r.month));
  const prices = inWin.map((r) => Number(r.resale_price)).filter(Number.isFinite);
  const psf = inWin
    .map((r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT))
    .filter(Number.isFinite);
  return { n: inWin.length, med: median(prices), psf: median(psf), inWin };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Google truncates titles at roughly 60 characters (about 600px). Prefer the
// fuller wording and fall back to the shorter form only when a long town name
// (Kallang/Whampoa) would push past the budget. Measured on the decoded text.
function fitTitle(preferred, short) {
  const decoded = preferred.replace(/&amp;/g, '&');
  return decoded.length <= 60 ? preferred : short;
}

// Town guides already load these rules in town-sales.css. Inline the same
// rules on other HDB guides so none of the pages needs another stylesheet.
const townStyles = fs.readFileSync(new URL('../assets/town-sales.css', import.meta.url), 'utf8');
function sharedStyles(name) {
  const start = `/* Shared ${name} */`;
  const end = `/* End shared ${name} */`;
  const [before, section, extra] = townStyles.split(start);
  if (!before || !section?.includes(end) || extra !== undefined) throw new Error(`Missing or duplicate shared ${name} styles`);
  return section.split(end)[0].trim();
}
const tableStyles = sharedStyles('HDB tables');
const footerStyles = sharedStyles('HDB footer');

// Text colours (JOE-472): --emerald (#10b981) is only 2.5:1 on the cream page, so
// links and the eyebrow use --emerald-text (#047857 light, #6ee7c1 dark, the
// JOE-461 tokens) and small grey text uses --muted (#6b6b6b, 5.1:1; #c1cad8 dark).
// Links inside running text are underlined so they do not rely on colour alone.
// Emerald stays for fills and focus rings; a filled emerald or WhatsApp-green
// button carries the dark --emerald-ink label.
function pageShell({ path: pagePath, titleTag, desc, h1, lede, priceTable, srcLine, body, breadcrumbName, extraSchema, leadScripts, leadCapture, buyerGuideCss = '', schemaIndent = 1, parent = null, headHtml = '', footCta = '' }) {
  const canonical = `${SITE}${pagePath}`;
  const inlineStyles = !headHtml.includes('href="/assets/town-sales.css"');
  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${titleTag}</title>
<meta name="description" content="${desc}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="canonical" href="${canonical}">
<link rel="alternate" hreflang="en-SG" href="${canonical}">
<link rel="alternate" hreflang="x-default" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${titleTag}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="${SITE}/joetay-social-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='50' fill='%230b1e3f'/%3E%3Ctext x='50' y='70' font-family='Georgia,serif' font-size='60' font-weight='700' text-anchor='middle' fill='%2310b981'%3EP%3C/text%3E%3C/svg%3E">
<link rel="manifest" href="/site.webmanifest">
${fontLinksHtml()}
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: titleTag,
  url: canonical,
  description: desc,
  inLanguage: 'en-SG',
  dateModified: today,
  isPartOf: { '@type': 'WebSite', name: 'PropertySG', url: SITE + '/' },
  // The same entity as the homepage's RealEstateAgent node.
  publisher: { '@type': 'RealEstateAgent', '@id': `${SITE}/#agent`, name: 'PropertySG', url: SITE + '/' },
  breadcrumb: {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'HDB Prices by Town', item: SITE + '/hdb-prices/' },
      ...(parent ? [{ '@type': 'ListItem', position: 3, name: parent.name, item: SITE + parent.path }] : []),
      ...(breadcrumbName ? [{ '@type': 'ListItem', position: parent ? 4 : 3, name: breadcrumbName, item: canonical }] : []),
    ],
  },
}, null, schemaIndent)}
</script>
${extraSchema ? `<script type="application/ld+json">
${JSON.stringify({ '@context': 'https://schema.org', '@graph': extraSchema }, null, schemaIndent)}
</script>
` : ''}<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
${leadScripts ? `
${TOWN_LINK_GUARD}
<link rel="stylesheet" href="/assets/block-estimate.css">
<script src="/js/recaptcha-helper.js" defer></script>
<script src="/js/estate-lead.js" defer></script>` : ''}${headHtml}
<style>
.skip-link{position:absolute;left:-9999px;top:0;z-index:10050;background:#0b1e3f;color:#fff;padding:12px 20px;border-radius:0 0 10px 0;font-weight:700;font-size:0.9rem;text-decoration:none}.skip-link:focus{left:0;outline:2px solid #10b981;outline-offset:2px}
*,*::before,*::after{margin:0;padding:0;box-sizing:border-box}
:root{--navy:#0b1e3f;--navy-2:#061430;--emerald:#10b981;--emerald-dark:#059669;--emerald-aa:#047857;--emerald-text:#047857;--emerald-ink:#04231a;--muted:#6b6b6b;--cream:#faf6ec}
html.jt-theme-dark{--emerald-text:#6ee7c1;--muted:#c1cad8}
body{font-family:'DM Sans',sans-serif;color:#1a1a1a;background:#fdfbf6;line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:var(--emerald-text);text-decoration:none}a:hover{text-decoration:underline}
main p a:not([class]),footer p a{text-decoration:underline}
main{max-width:1000px;margin:0 auto;padding:40px 24px 72px}
.eyebrow{display:inline-block;font-size:0.72rem;font-weight:700;color:var(--emerald-text);letter-spacing:2px;text-transform:uppercase;padding:6px 14px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);border-radius:100px;margin-bottom:16px}
h1{font-family:'Fraunces',Georgia,serif;font-size:clamp(1.8rem,4.5vw,2.6rem);font-weight:700;letter-spacing:-0.8px;line-height:1.12;color:var(--navy);margin-bottom:12px}
.lede{color:#555;max-width:640px;margin-bottom:8px}
.src{font-size:0.78rem;color:var(--muted);margin-bottom:30px}
${VALUE_CARD_CSS}
h2{font-family:'Fraunces',Georgia,serif;font-size:1.35rem;color:var(--navy);letter-spacing:-0.3px;margin:34px 0 14px}
.tbl{overflow-x:auto;background:#fff;border:1px solid rgba(11,30,63,0.08);border-radius:14px}
.faq{margin-top:8px}${LEAD_CAPTURE_CSS}${SELLER_BLOCK_CSS}
${inlineStyles ? tableStyles : ''}${buyerGuideCss}
details.blk{border:1px solid rgba(11,30,63,0.12);border-radius:10px;padding:10px 14px;margin-bottom:8px;background:#fff}
details.blk summary{cursor:pointer;font-weight:600;color:var(--navy)}
details.blk summary:focus-visible{outline:2px solid var(--emerald);outline-offset:2px}
details.blk .tbl{margin-top:10px;border:0}
details.blk td:nth-child(4),details.blk th:nth-child(4){text-align:left}${priceTable ? '' : `
.budget-finder{container-type:inline-size;padding:16px;margin:18px 0;background:#fff;border:1px solid #ccd7df;border-radius:14px}
.budget-finder form{display:flex;align-items:end;flex-wrap:wrap;gap:14px}
.budget-finder label{display:block;min-width:0;flex:1 1 13rem;font-weight:600}
.budget-finder :is(select,input,button){width:100%;min-width:0;min-height:48px;font:inherit;font-size:1rem;line-height:1.4;border-radius:10px;padding:10px 12px;scroll-margin-block:98px}
.budget-finder :is(select,input){display:block;font-weight:400;margin-top:5px;color:var(--navy);background:#fff;border:1px solid #758799}
.budget-finder input::placeholder{opacity:1;color:#58677b}
.budget-finder button{flex:1 1 11rem;border:0;color:var(--emerald-ink);background:var(--emerald);font-weight:700;cursor:pointer}
.budget-finder :is(select,input,button):focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
.budget-finder [aria-invalid]{border-color:#b42318}
#budget-error{color:#a62016}
#resale-budgets .budget-finder p:empty{margin:0}
#budget-result [role=status]{font-weight:600;scroll-margin-block:90px}
.budget-next:not([hidden]){display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px}
.budget-next a{display:inline-flex;align-items:center;min-height:44px}
.budget-next button{color:var(--emerald-text);font-weight:600;background:transparent;width:auto;flex:none;padding-inline:0;text-decoration:underline}
html.jt-theme-dark .budget-next button{color:#6ee7c1}
.budget-finder .tbl{border:0;border-radius:0}
.budget-finder table{min-width:0;table-layout:fixed;font-size:1rem;font-variant-numeric:tabular-nums}
.budget-finder :is(th,td){padding:6px;overflow-wrap:anywhere}
.budget-finder th{font-size:.875rem;text-transform:none;letter-spacing:0}
.budget-finder th:first-child{width:38%}
.budget-finder th:nth-child(2){width:35%}
.budget-finder td a{display:inline-flex;min-height:44px;align-items:center;text-decoration:underline;text-underline-offset:.17em;scroll-margin-block:94px}
html.jt-theme-dark .budget-finder,html.jt-theme-dark .budget-finder :is(select,input){color:#f8fafc;background:#102447;border-color:#7692ab}
html.jt-theme-dark .budget-finder input::placeholder{color:#bdcddc}
html.jt-theme-dark #budget-error{color:#ffb4ae}
html.jt-theme-dark .budget-finder [aria-invalid]{border-color:#ffb4ae}
@media(max-width:420px){.budget-finder{padding:12px}}
@container(max-width:32rem){
  .budget-finder label,.budget-finder form button{flex-basis:100%}
  .budget-finder :is(th,td){padding:4px 2px}
  .budget-finder table{font-size:.9375rem}
}
@container(max-width:19rem){
  .budget-finder table{font-size:.875rem}
  .budget-finder th{font-size:.8125rem}
}
@container(max-width:15rem){
  .budget-finder :is(table,thead,tbody){display:block}
  .budget-finder tr{display:grid;grid-template-columns:1.35fr 1fr;align-items:center;border-bottom:1px solid #bac5d3}
  .budget-finder tr :is(th,td):nth-child(n){border:0;width:auto}
  .budget-finder tr :is(th,td):first-child{grid-column:1/-1;font-weight:600}
  .budget-finder tr :is(th,td):nth-child(2){text-align:left}
  .budget-finder td a{display:flex}
}
#town-view,#budget-type{
  appearance:none;padding-right:36px;
  background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
  background-position:right 18px center,right 12px center;background-size:6px 6px;background-repeat:no-repeat
}
@media(forced-colors:active){#town-view,#budget-type{appearance:auto;background-image:none}}
.town-nav{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0;container-type:inline-size}
.town-nav a{display:flex;align-items:center;min-height:44px;padding:8px 13px;border:1px solid #bdc9cf;background:#fff;border-radius:10px;font-size:.9375rem;font-weight:600}
.town-nav a[download]{margin-left:auto;gap:5px}
.town-nav svg{width:1.1em;height:1.1em}
.town-download{margin:16px 0}
.town-download summary{cursor:pointer;min-height:44px;padding:10px 0;font-weight:600;color:var(--emerald-text)}
.town-download p{margin:4px 0 12px}
#compare-towns,.town-nav a,.town-tools select,.hub-tbl a,.hub-tbl button,.town-download :is(summary,a){scroll-margin-block:94px}
/* The sideways scroller clips row margins. Reserve space for the header and contact bar on the page. */
html:has(.hub-tbl:focus-within){scroll-padding-block:max(96px,4rem) calc(max(84px,3rem) + env(safe-area-inset-bottom))}
.town-tools:not([hidden]){display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;margin:14px 0}
.town-tools label{font-weight:600}
.town-tools select{appearance:auto;flex:auto;width:12rem;max-width:100%;min-width:0;min-height:48px;font:inherit;font-size:1rem;color:var(--navy);background:white;border:1px solid #758799;border-radius:10px;padding:6px 10px}
.town-summary:not(:empty){font-weight:600;font-variant-numeric:tabular-nums;line-height:1.45}
.town-help,#town-method{margin:8px 0 16px;color:var(--muted);font-size:.9rem}
.hub-tbl{container-type:inline-size}
.town-scroll{display:none}
@container (max-width:759px){
  .hub-tbl:not(.town-compact) .town-scroll{display:block;position:sticky;left:0;margin:0;padding:10px;font-size:.875rem;color:var(--muted)}
}
@container (max-width:21rem){
  .hub-tbl:not(.town-compact) :is(th,td):first-child{position:static;box-shadow:none}
}
.hub-tbl table{min-width:760px;font-size:.875rem;font-variant-numeric:tabular-nums}
.hub-tbl th,.hub-tbl td{padding:0 7px;height:48px}
.hub-tbl th{font-size:.8125rem;letter-spacing:normal;text-transform:none}
.hub-tbl:where(:not(.town-compact)) :is(th,td):first-child{position:sticky;left:0;z-index:1;background:white;box-shadow:1px 0 0 #e5e7eb}
.hub-tbl tfoot td{font-weight:700;border-top:1px solid rgba(11,30,63,0.12)}
.hub-tbl a{display:inline-flex;align-items:center;min-height:44px;line-height:1.35;text-decoration:underline;text-underline-offset:.17em}
.hub-tbl th button{font:inherit;color:inherit;background:none;border:0;width:100%;min-height:44px;cursor:pointer;text-align:inherit}
.hub-tbl [aria-sort="ascending"] button::after{content:" ↑";content:" ↑" / ""}
.hub-tbl [aria-sort="descending"] button::after{content:" ↓";content:" ↓" / ""}
.hub-tbl.town-compact table{min-width:0;font-size:1rem}
.town-compact :is(th,td){padding:0 14px}
.town-compact :is(th,td):first-child{position:static;box-shadow:none;width:38%}
.town-compact th{font-size:.9375rem}
.town-compact a{padding-block:6px}
:is(.town-nav a,.town-tools select,.hub-tbl,.hub-tbl a,.hub-tbl button,.town-download summary,.town-download a):focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
.hub-tbl:focus-visible,.hub-tbl :is(a,button):focus-visible{outline-offset:-2px}
html.jt-theme-dark :is(.town-nav a,.town-tools select){background:#102447;border-color:#7692ab}
html.jt-theme-dark .town-tools select{color:#f8fafc}
html.jt-theme-dark .hub-tbl :is(th,td):first-child{background:#102447}
html.jt-theme-dark .hub-tbl:not(.town-compact) :is(th,td):first-child{box-shadow:1px 0 0 #314766}
@container (max-width:32rem){
  .hub-tbl.town-compact table{font-size:.9375rem}
  .town-compact :is(th,td){padding-inline:6px}
  .town-compact th{font-size:.875rem}
}
@media(max-width:600px){
  main:has(.town-nav){padding-top:22px;padding-inline:16px}
  .town-nav{gap:6px}
  .town-nav a{font-size:.875rem;padding:7px;justify-content:center;flex:auto}
}
@container(max-width:21.375rem){
  .town-nav a{flex:1 0 42%;min-width:0;justify-content:center;overflow-wrap:anywhere}
  .town-nav svg{display:none}
}
@container (max-width:18rem){
  .town-compact :is(th,td){padding-inline:4px}
  .town-compact :is(th,td):first-child{width:auto}
  .hub-tbl.town-compact table{font-size:.875rem}
}
@container (max-width:16rem){
  .hub-tbl.town-compact :is(table,thead,tbody,tfoot){display:block}
  .hub-tbl.town-compact tr{display:grid;grid-template-columns:3fr 2fr;border-bottom:1px solid #cbd5e1}
  .hub-tbl.town-compact :is(th,td){height:auto;border:0;overflow-wrap:anywhere}
  .hub-tbl.town-compact :is(th,td):first-child{grid-column:1/-1;width:auto;font-weight:600}
  .hub-tbl.town-compact :is(th,td):nth-child(n+2){text-align:left}
  .hub-tbl.town-compact td:last-child{text-align:right;padding-block:6px}
  .hub-tbl.town-compact th:last-child{text-align:right}
}
.callouts{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin:16px 0}
.callouts p{background:#fff;border:1px solid rgba(11,30,63,0.08);border-radius:12px;padding:14px 16px}`}
html.jt-theme-dark :is(.callouts p,details.blk){background:#102447;border-color:rgba(255,255,255,.12);color:#c1cad8;box-shadow:none}
html.jt-theme-dark :is(.callouts strong,details.blk summary){color:#f8fafc}
${inlineStyles ? footerStyles + '\n' : ''}a:focus-visible{outline:2px solid var(--emerald);outline-offset:3px;border-radius:4px}
${ESTATE_LINKING_CSS}
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath })}
${crumbsNav(breadcrumbName, esc, parent)}
<main id="main" tabindex="-1">
  <div class="eyebrow">Official HDB data · Updated monthly</div>
  <h1>${h1}</h1>
  ${priceTable || `<p class="lede">${lede}</p>`}
  <p class="src">${srcLine} Medians calculated by <a href="/about-joe/">Joe Tay</a>, ERA, CEA R009618D.</p>
${body}
${footCta || `  <div class="cta">
    <h2>What would <em>your</em> flat fetch?</h2>
    <p>The medians above are town-wide. Your block, storey, and renovation state move the number — check the actual sales in your block, or get a considered valuation from me on WhatsApp within 24 hours.</p>
    <div class="btns">
      <a class="secondary" href="/neighbour-prices/">Check your block's sold prices</a>
      <a class="primary" href="/stamp-duty-calculator/">Work out your stamp duty →</a>
    </div>
${leadCapture || ''}
  </div>`}
</main>
<footer>\n${siteFooterHtml()}
  <p>Contains information from the <a href="https://data.gov.sg/datasets/${DATASET}/view" target="_blank" rel="noopener">HDB Resale Flat Prices</a> dataset accessed via data.gov.sg, made available under the <a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noopener">Singapore Open Data Licence v1.0</a>. Medians are indicative, not a valuation. PropertySG · Joe Tay, Division Director · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · CEA Reg. No. R009618D.</p>
</footer>
</body>
</html>
`;
}

// ── Town pages ──
// Pre-compute which towns clear the tx threshold and will actually get a
// page, so the nearby-towns block only ever links to real, in-bundle pages.
const townMeta = new Map(); // slug -> title
for (const town of towns) {
  if (stats(byTown.get(town), window12).n < 20) continue;
  townMeta.set(slug(town), title(town));
}
const projectsJson = JSON.parse(fs.readFileSync('new-launches/projects.json', 'utf8'));
const projectsByDistrict = projectsByDistrictFromFile(projectsJson);

// The town summaries and national tables share one set of annual ranks.
const flatTypes = FLAT_TYPE_PAGES.map((page) => flatTypeStats({ all, window12, page }));
const recentRanks = flatTypes.map(recentTownRanks).filter(Boolean);
const million = millionStats({ all, window12, prior12 });
const HUB_TYPES = ['2 ROOM', '3 ROOM', '4 ROOM', '5 ROOM', 'EXECUTIVE'];
// A town can have registrations without enough sales for a price or rank.
// Keep these counts separate from the eligible samples used by the budget tables.
function typeCounts(rows) {
  return Object.fromEntries([...HUB_TYPES, ...COUNT_ONLY_TYPES].map(ft => [ft, rows.filter(r => r.flat_type === ft).length]));
}
const indexRows = [];
// A fixed calendar-year analysis can differ from a rolling refresh.
const annualReport = JSON.parse(fs.readFileSync(new URL('./content/hdb-price-changes-2026.json', import.meta.url), 'utf8'));
const mrtMap = JSON.parse(fs.readFileSync(new URL('./lib/hdb-mrt-blocks.json', import.meta.url), 'utf8'));
const comparisons = [];
const detailPaths = [];
const detailHubLinks = [];
const pairedBudgets = townMeta.has('bishan') && townMeta.has('serangoon')
  ? bishanSerangoonBudgets(stats(byTown.get('BISHAN'), window12).inWin, stats(byTown.get('SERANGOON'), window12).inWin, generatedAt)
  : {};
for (const town of towns) {
  const recs = byTown.get(town);
  const cur = stats(recs, window12);
  if (cur.n < 20) { console.log(`  skip ${town} (only ${cur.n} tx in 12m)`); continue; }
  const t = title(town);
  const s = slug(town);
  // Like for like: the same flat types and lease ages compared with
  // themselves, so a year with more newer flats selling is not reported as a
  // price rise. See likeForLikeChange() in scripts/lib/value-card.mjs.
  const likeForLike = {
    monthOf: (r) => r.month,
    psfOf: (r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT),
    stratumOf: (r) => `${r.flat_type}|${leaseBand(r.lease_commence_date)}`,
  };
  const yoy = likeForLikeChange(window12, prior12, recs, likeForLike);

  // Count every sale in the town total. Keep the existing coverage for
  // medians (five sales, excluding 1-room) and national ranks (ten sales).
  const tableGroups = ['1 ROOM', ...FLAT_TYPES].map(ft => {
    const tx = cur.inWin.filter(r => r.flat_type === ft);
    return { ft, tx, countOnly: ft === '1 ROOM' || tx.length < 5 };
  }).filter(group => group.tx.length);
  const countNote = tableGroups.some(g => g.countOnly) ? ' A dash means only the sales count is shown.' : '';
  const renderTypeRows = (listingPaths) => tableGroups.map(({ ft, tx, countOnly }) => {
    const label = ft === 'EXECUTIVE' ? 'Executive (incl. maisonette)' : title(ft);
    if (countOnly) return `<tr><td>${label}</td><td>– <small>Unranked</small></td><td>–</td><td>${tx.length}</td></tr>`;
    const p = median(tx.map((r) => Number(r.resale_price)));
    const area = median(tx.map((r) => Number(r.floor_area_sqm)));
    const cell = tx.length >= MIN_TYPE_SALES ? `<a href="#${typeLabel(ft).toLowerCase()}">${label}</a>` : label;
    const comparison = flatTypes.find(st => st.page.ft === ft);
    const place = comparison?.ranks.get(s);
    const price = place
      ? `<a href="${comparison.page.path}#town-${s}">${money(p)} <small>${place.tied ? 'Joint rank' : 'Rank'} ${place.rank} of ${place.total}</small></a>`
      : `${money(p)} <small>Unranked</small>`;
    const path = listingPaths[typeId(ft)];
    const sales = path
      ? `<a href="${path}#all-sales" aria-label="${tx.length} sales of ${typeLabel(ft)} flats in ${esc(t)} by street">${tx.length} sales</a>`
      : tx.length;
    return `<tr><td>${cell}</td><td>${price}</td><td>${Math.round(area)} sqm</td><td>${sales}</td></tr>`;
  }).join('\n      ');
  // JOE-469: per-flat-type sections, FAQ and description (types with ≥10 sales).
  const types = typeStats(cur.inWin);
  // A saved flat-type link should survive a month when the full section drops out.
  const registered = typeCounts(cur.inWin);
  const unranked = flatTypes.filter(st => registered[st.page.ft] < MIN_TYPE_SALES).map(({ page }) => {
    const n = registered[page.ft];
    const sales = n === 1 ? '1 sale' : `${n || 'no'} sales`;
    return `
  <section data-est="unranked" id="${page.id}" tabindex="-1"><p>${page.type} flats in ${esc(t)} · <strong>${sales}</strong>, ${monthLabel(window12.at(-1))} to ${monthLabel(generatedAt)}. <a href="${page.path}#by-town">${page.type} ranks (${MIN_TYPE_SALES}+ sales)</a></p></section>`;
  }).join('');

  // Prices by street (JOE-345): the town pages shared one template and differed
  // only in their figures, and Google crawled Bedok on 15 Oct 2026 but chose
  // not to index it. A street breakdown from the same 12-month rows gives each
  // page local detail no other town page has. Streets with under 10 sales are
  // left out so one odd sale cannot set a median; small towns where fewer than
  // three streets reach that (Bukit Timah) fall back to five.
  const byStreet = new Map();
  for (const r of cur.inWin) {
    if (!byStreet.has(r.street_name)) byStreet.set(r.street_name, []);
    byStreet.get(r.street_name).push(r);
  }
  const minStreetSales = [...byStreet.values()].filter((tx) => tx.length >= 10).length >= 3 ? 10 : 5;
  const streets = [...byStreet.entries()]
    .filter(([, tx]) => tx.length >= minStreetSales)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    // Alphabetical order must not exclude another street tied for tenth.
    .filter(([, tx], i, ranked) => i < 10 || tx.length === ranked[9][1].length)
    .map(([street, tx]) => {
      const psf = median(tx.map((r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT)).filter(Number.isFinite));
      const four = tx.filter((r) => r.flat_type === '4 ROOM').map((r) => Number(r.resale_price));
      return { street: title(street), href: streetPath(town, street), n: tx.length, psf, four: four.length >= 5 ? median(four) : null };
    });
  const streetRows = streets.map(({ street, href, n, psf, four }) =>
    `<tr><td style="text-align:left">${href ? `<a href="${href}">${esc(street)}</a>` : esc(street)}</td><td>${n}</td><td>${'$' + Math.round(psf)}</td><td>${four == null ? '—' : money(four)}</td></tr>`)
    .join('\n      ');
  const streetTable = streetRows ? `
  <h2>${t} HDB resale prices by street</h2>${streetComparison(t, monthLabel(generatedAt), streets)}
  <p class="src">The ${t} streets with the most resale sales in the last 12 months (at least ${minStreetSales} each). Median $psf compares flats of different sizes; the 4-room median is shown where a street had at least five 4-room sales.</p>
  <div class="tbl"><table>
    <thead><tr><th style="text-align:left">Street</th><th>Sales</th><th>Median $psf</th><th>4-room median</th></tr></thead>
    <tbody>
      ${streetRows}
    </tbody>
  </table></div>` : '';

  // Newest full month first, a mix of flat types — see recentSales().
  const latest = recentSales(recs, window12)
    .map((r) => `<tr><td>${r.month}</td><td class="l">${esc(title(r.flat_type))} · Blk ${esc(r.block)} ${esc(title(r.street_name))}</td><td>${esc(r.storey_range)}</td><td>${money(Number(r.resale_price))}</td></tr>`)
    .join('\n      ');

  const models = qualifyingModels(cur.inWin);
  // Flat types with a page of their own keep a summary here and link to it.
  const guides = DETAIL_PAGES.filter((p) => p.town === town);
  const lrtMap = guides.some(p => p.network === 'LRT')
    ? JSON.parse(fs.readFileSync(new URL(`./lib/hdb-${s}-lrt.json`, import.meta.url), 'utf8')) : null;
  const detailPages = guides
    .map((page) => ({ page, tx: cur.inWin.filter(matches(page)) }))
    .filter(({ tx }) => tx.length >= MIN_TYPE_SALES)
    .map(({ page, tx }) => {
      const { network, id } = page;
      const map = network === 'LRT' ? lrtMap : mrtMap;
      const limit = network === 'MRT' ? page.budget : undefined;
      const stations = network && stationComparison(t, { id, tx, limit, allowSingle: network === 'MRT' }, map.groups, network);
      return { page, tx, lowest: lowestByLease(t, page, tx, window12, esc), rail: stations && { ...stations, network, accessed: map.accessed } };
    });
  const detailLinks = Object.fromEntries(detailPages.map(({ page, tx, lowest }) => [page.id,
    (page.model ? `<p><a href="${detailPath(page, s)}#by-street">Which ${esc(t)} streets had maisonettes at ${money(page.budget)} or less?</a></p>\n  <p><a href="${detailPath(page, s)}#other-towns">Compare maisonette prices by town</a></p>\n  ` : '') +
    (lowest ? `<p><a href="${detailPath(page, s)}#lowest-prices">Compare the lowest ${page.type} prices by remaining lease</a></p>\n  ` : '') +
    `<p><a href="${detailPath(page, s)}">See all ${tx.length} ${esc(t)} ${page.noun} sales by ${splits(page)}</a></p>`]));
  // A sparse month can remove a guide. Link only to pages generated for this window.
  const listingPaths = Object.fromEntries(detailPages.map(({ page }) => [page.id, detailPath(page, s)]));
  const stationLinks = Object.fromEntries(detailPages.filter(entry => entry.rail).map(({ page, rail }) => {
    const label = rail.rows.length === 1 ? `See prices near ${esc(rail.rows[0].station)} MRT`
      : `Compare prices near ${rail.rows.length} ${rail.network} stations`;
    return [page.id, ` <a href="${detailPath(page, s)}#${rail.network.toLowerCase()}-prices">${label}</a>`];
  }));
  const mrt = mrtComparison(t, types, mrtMap.groups);
  if (mrt) comparisons.push(mrt);
  const nearStations = Boolean(stationBudgetRows(mrt));
  const leaseBudget = t === 'Bukit Merah' ? bukitMerahBudget(types, generatedAt, streetName, esc) : null;
  const pairedBudget = pairedBudgets[t] || '';
  const budgetNote = t === 'Pasir Ris' ? pasirRisBudget(types, generatedAt) : leaseBudget?.html;
  const annualBudget = Boolean(budgetNote);
  const buyerCopy = buyerSearchCopy({ t, types, models, n: cur.n, latestFullMonth: generatedAt, nearStations, annualBudget, leaseBudget });
  const desc = buyerCopy && buyerCopy.desc.length <= 158
    ? buyerCopy.desc : townDescription({ t, types, n: cur.n, latestFullMonth: generatedAt });

  // The detail sections share one byte budget so the page stays light: the
  // block index takes what the others leave, raising its minimum sales per
  // block until it fits (DETAIL_BUDGET; tests/estate-sections.test.mjs).
  const notes = mrt ? { [mrt.id]: mrtNote(mrt, generatedAt, esc) } : {};
  const sizeComparison = t === 'Sembawang' && sembawangMrtSizes(detailPages, listingPaths, generatedAt);
  if (sizeComparison) notes['5-room'] = sizeComparison;
  if (budgetNote) notes['4-room'] = budgetNote + (notes['4-room'] || '');
  const maisonettes = yishunMaisonettes({ t, types, window12, tx: detailPages.find(d => d.page.id === 'maisonette')?.tx });
  const leaseComparison = groupRoomLabels(compareTypeLeases({ t, types, window12, listingPaths, esc }));
  const renderDetail = (includeJumboSales) => [
    leaseComparison,
    flatTypeSections({ t, types, window12, inWin: cur.inWin, esc, notes, detailLinks, stationLinks, listingPaths }),
    flatModelBlock({ t, rows: models, esc, detailLink: detailLinks.maisonette, comparison: maisonettes, listingPath: listingPaths.maisonette, includeJumboSales }),
  ].filter(Boolean).join('\n');
  let detail = renderDetail(false);
  const rent = rentalSection({ t, rents: rentByTown.get(town), rentMonths, types, esc });
  const priceTable = buyerPriceTable({
    t, types, window12, inWin: cur.inWin, nearStations, annualBudget: annualBudget || Boolean(pairedBudget),
    compareByLease: leaseComparison.includes('id="compare-4-room-5-room"'),
  });
  const compareFourSizes = compareSmallFlats(t) && Boolean(priceTable);
  const compareLeases = compareFourRoomLeases(t) && Boolean(priceTable);
  const compareThreeSizes = compareLeases || (compareFloorAreas(t) && Boolean(priceTable));
  const guide = buyerGuide({ t, types, hasMaisonette: models.some(row => /maisonette/i.test(row.model)), nearStations, compareFourSizes, compareThreeSizes, esc });
  const buyer = guide ? '' : buyerSection({ t, esc });
  // A shorter guide leaves room for the price comparison. Keep the same
  // block threshold as the original buyer note unless the guide costs more.
  const buyerBytes = guide ? Buffer.byteLength(guide + pairedBudget) - BUYER_GUIDE_ALLOWANCE : Buffer.byteLength(buyer);
  // Keep that original floor fixed. The rendered layout already includes listing help.
  const reserved = compareThreeSizes ? Math.max(buyerBytes, Buffer.byteLength(buyerSection({ t, esc, showHelp: false }))) : buyerBytes;
  const millionNote = millionTownNote(million, s, esc);
  // The million-dollar paragraph is outside the measured data-est sections.
  // Keep its existing buffer and cover every byte of any unranked sections.
  const noteBytes = Math.max(Buffer.byteLength(millionNote), Buffer.byteLength(unranked));
  const detailBudget = DETAIL_BUDGET + (rent ? RENT_ANSWER_ALLOWANCE : 0);
  const blockBudget = detailBudget - Buffer.byteLength(detail + rent) - noteBytes - reserved;
  let blocks = { html: '', blocks: 0 };
  for (let minSales = 2; minSales <= 20; minSales += 1) {
    const candidate = blockIndex({ t, inWin: cur.inWin, latestFullMonth: generatedAt, esc, minSales });
    if (Buffer.byteLength(candidate.html) <= blockBudget) { blocks = candidate; break; }
  }
  // Choose the block list first. Only add jumbo sale records if the
  // measured sections fit alongside it, using the actual buyer copy.
  if (models.some(row => row.model === ADJOINED_MODEL)) {
    const expanded = renderDetail(true);
    const used = Buffer.byteLength(expanded + rent + unranked + blocks.html) + buyerBytes;
    if (used <= detailBudget) detail = expanded;
  }
  const profile = leaseProfile(cur.inWin);

  const series = rollingPsfSeries(window12, recs, { ...likeForLike, level: cur.psf });
  const annual = annualReport.towns.find(row => row.slug === s);
  const annualHref = generatedAt === annualReport.period.to && annual?.sales === cur.n &&
    annual.median === cur.med && yoy !== null && annual.similar === Number(changeNumber(yoy))
    ? `/insights/hdb-resale-price-changes-by-town-2026.html#prices-${s}` : null;
  const body = `${valueCardHtml({
    heading: priceTable ? `${t} median for all flat types` : `Typical HDB resale price in ${t}`,
    prices: cur.inWin.map((r) => Number(r.resale_price)).filter(Number.isFinite),
    med: cur.med,
    psf: cur.psf,
    n: cur.n,
    yoy,
    latestFullMonth: generatedAt,
    scope: 'all flat types',
    series,
    annualHref, showTrendPeriods: true,
    mixNote: 'Weighted by flat type and lease age.',
  })}
${guide ? guide + pairedBudget + '\n' : ''}${sellerBlockHtml(t, esc)}
  <h2 id="town-ranks" tabindex="-1">${esc(t)} HDB price rankings</h2>
  <p>12 months to ${monthLabel(generatedAt)}. Compare towns with ${MIN_TYPE_SALES}+ sales per flat type. Rank 1 is the lowest median. Ties share a rank.${countNote}${detailPages.some(d => d.page.ft) ? ' Sales links show records by street.' : ''}</p>${unranked}
  <div class="tbl" id="town-prices"><table>
    <thead><tr><th>Flat type</th><th>Median price</th><th>Median size</th><th>Sales</th></tr></thead>
    <tbody>
      ${renderTypeRows(listingPaths)}
    </tbody>
  </table></div>
  ${REQUEST_FOR_VALUE}${recentRanksForTown(recentRanks, s, t, esc)}${millionNote}
${detail}${streetTable}
${blocks.html}
  <h2>Most recent transactions</h2>
  <div class="tbl"><table>
    <thead><tr><th>Month</th><th class="l">Flat</th><th>Storey</th><th>Price</th></tr></thead>
    <tbody>
      ${latest}
    </tbody>
  </table></div>
${[rent, buyer, nearbyTownsBlock(s, townMeta), newLaunchesBlock(s, t, projectsByDistrict, esc), readingBlock(t, esc, profile)].filter(Boolean).join('\n')}`;

  const canonical = `${SITE}/hdb-prices/${s}/`;
  // Busiest streets and the highest sale, counted from the same 12-month rows.
  const facts = townFacts(cur.inWin);
  const extraSchema = buildTownSchema({ t, canonical, generatedAt, window12, cur, yoy, DATASET, API, facts, types, dateModified: today, rentDataset: rent ? RENT_DATASET : null });
  // FAQPage markup requires the Q&A to be visible on the page, so render it from
  // the same node that becomes the JSON-LD.
  const bodyWithFaq = `${body}
${faqHtml(extraSchema[1], esc)}`;
  // Trim table indentation on towns close to the 68 KiB limit so the
  // shared sales and lease comparisons fit without removing block rows.
  const compactTables = ['Bukit Batok', 'Kallang/Whampoa', 'Sembawang', 'Toa Payoh', 'Yishun'].includes(t);

  fs.mkdirSync(path.join(OUT, s), { recursive: true });
  const sales = townSalesData(s, window12, types, DATASET);
  if (mrt) sales.mrt = stationSales(mrt, sales);
  fs.writeFileSync(path.join(OUT, s, 'sales.json'), JSON.stringify(sales) + '\n');
  const counts = types.map(({ id, n }) => `${id}:${n}`).join(',');
  fs.writeFileSync(path.join(OUT, s, 'index.html'), pageShell({
    path: `/hdb-prices/${s}/`,
    titleTag: buyerCopy?.title ?? fitTitle(`${t} HDB Resale Prices ${dataYear} by Flat Type | PropertySG`, `${t} HDB Resale Prices by Flat Type | PropertySG`),
    desc: esc(desc),
    h1: `${t} HDB resale prices`,
    priceTable: priceTable && maisonettes ? `${maisonettes.link}\n  ${priceTable}` : priceTable,
    // Keep the price comparison within the page budget without dropping block sales.
    schemaIndent: compareFourSizes || compareThreeSizes || (t === 'Woodlands' && priceTable) || (t === 'Queenstown' && nearStations) ? 0 : 1,
    lede: `${t} HDB resale flat prices by flat type, street and block. Every figure comes from registered resale transactions in ${t} — no estimates, no modelling.`,
    srcLine: priceTable
      ? `${freshness}. <a href="https://data.gov.sg/datasets/${DATASET}/view">Registered HDB sales</a> cover the 12 months ${monthLabel(window12[11])} to ${monthLabel(generatedAt)} unless stated. The last ${recentPriceMonths(t)} months are part of that total.`
      : `${freshness} · HDB Resale Flat Prices dataset · figures below cover the 12 months ${monthLabel(window12[11])} to ${monthLabel(generatedAt)} unless stated.`,
    body: compactTables ? bodyWithFaq.replace(/\n +(?=<\/?(?:table|thead|tbody|tr)\b)/g, '\n') : bodyWithFaq,
    breadcrumbName: t,
    extraSchema,
    leadScripts: true,
    headHtml: types.length ? `
<link rel="stylesheet" href="/assets/town-sales.css">
<script type="module" src="/assets/town-sales.mjs" data-town="${s}" data-to="${generatedAt}" data-counts="${counts}"></script>` : '',
    leadCapture: leadCaptureHtml(t, esc),
    buyerGuideCss: (nearStations ? `\n#${s}-mrt{margin:20px 0 8px;scroll-margin-top:88px}` : '')
      + (leaseComparison ? `\n[data-est=lease] :is(.room-label,a){white-space:nowrap}[data-est=lease] h3{text-wrap:balance}` : '')
      + (sizeComparison ? `
#sembawang-canberra{margin:20px 0 8px;text-wrap:balance}
.callouts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));column-gap:12px}
.callouts p{background:#fff;border:1px solid rgba(11,30,63,0.12);border-radius:12px}
.callouts p a[href]{display:block;height:100%;padding:12px 16px;color:inherit;text-decoration:none;border-radius:12px}
.callouts span{color:var(--emerald-text);text-decoration:underline}
.callouts a:is(:hover,:focus-visible){outline:2px solid var(--emerald-text)}
.callouts strong{font-size:1.15rem;font-variant-numeric:tabular-nums}` : '')
      + (annualBudget ? `\n#${s}-budget{margin:20px 0;scroll-margin-top:94px}#${s}-budget h3{margin:0 0 8px}#${s}-budget :is(td,th){padding:9px 6px}#${s}-budget strong{white-space:nowrap}` : '')
      + (pairedBudget ? `\n#${s}-budget{text-wrap:pretty}#${s}-budget p{margin-top:16px}` : ''),
  }));

  for (const { page, tx, rail, lowest } of detailPages) {
    const prefix = rail?.network.toLowerCase();
    const peer = rail && detailPages.find(other => other.rail?.network === rail.network && other.page.ft === page.compare && other.page.budget === page.budget);
    const st = detailStats(tx);
    const pagePath = detailPath(page, s);
    const pageCanonical = `${SITE}${pagePath}`;
    const copy = detailCopy({ page, t, st, latestFullMonth: generatedAt, rail });
    const modelPrices = page.model ? maisonetteTownPrices({ all, window12 }) : null;
    const compare = page.model ? [] : towns.filter(other => (NEARBY_TOWNS[s] || []).includes(slug(other)))
      .filter(other => other !== town && townMeta.has(slug(other)))
      .map(other => {
        const sales = stats(byTown.get(other), window12).inWin.filter(matches(page));
        const guide = DETAIL_PAGES.some(p => p.town === other && p.id === page.id && addedBy(page)(p));
        return {
          name: title(other), href: guide ? detailPath(page, slug(other)) : `/hdb-prices/${slug(other)}/#${page.id}`,
          n: sales.length, med: median(sales.map(r => Number(r.resale_price))),
        };
      })
      .filter(row => row.n >= MIN_TYPE_SALES);
    const rentRows = (rentByTown.get(town) || []).filter((r) => rentFlatType(r.flat_type) === page.rentFt).map((r) => Number(r.monthly_rent)).filter(Number.isFinite);
    const other = types.find((row) => row.ft === page.compare);
    const schema = detailSchema({ page, t, st, canonical: pageCanonical, window12, dateModified: today, DATASET, rail, modelPrices, townSlug: s });
    // Keep the first three guides in their original comparison group. A model
    // such as a maisonette cannot use the rank of the broader Executive type.
    const national = page.added && !page.model && compare.length
      ? flatTypes.find(item => item.page.ft === page.ft) : null;
    const place = national?.ranks.get(s);
    const comparison = place && recentRanks.find(item => item.page.ft === page.ft);
    const recent = comparison?.latest.find(row => row.slug === s);
    const ranking = place && {
      ...place, median: national.med, href: `${national.page.path}#town-${s}`,
      recent: recent && { n: recent.n, med: recent.med, place: comparison.ranks.get(s) },
    };
    const valueCard = valueCardHtml({
      heading: page.model ? `Typical ${t} maisonette price` : `${ranking ? 'Median' : 'Typical'} ${page.type} price in ${t}`,
      comparison: ranking && {
        id: 'other-towns',
        label: `${ranking.tied ? 'Joint rank' : 'Rank'} ${ranking.rank} of ${ranking.total} towns`,
        note: `Lowest median first · ${monthLabel(national.from)}–${monthLabel(national.to)}`,
      },
      prices: st.prices, med: st.med, psf: st.psf, n: st.n,
      yoy: likeForLikeChange(window12, prior12, recs.filter(matches(page)), likeForLike),
      latestFullMonth: generatedAt, scope: `${page.noun}s only`, series: [], mixNote: '',
    });
    const detailHtml = `${detailBody({ page, t, townSlug: s, tx, st, window12, compare, ranking, modelPrices, townMeta, valueCard, esc, rent: rentRows.length >= MIN_RENT_ANSWER ? { med: median(rentRows), n: rentRows.length, months: rentMonths } : null, other: other || null, rail, peer: peer?.page, nearStations, lowest })}
${faqHtml(schema[1], esc)}`;
    fs.mkdirSync(path.join(OUT, s, page.slug), { recursive: true });
    const guide = pageShell({
      path: pagePath,
      titleTag: copy.title,
      desc: esc(copy.desc),
      h1: copy.h1,
      lede: `From ${monthLabel(window12[11])} to ${monthLabel(generatedAt)}, ${esc(copy.budgetSummary)}`,
      srcLine: `${freshness}, <a href="https://data.gov.sg/datasets/${DATASET}/view">HDB Resale Flat Prices</a>.`,
      body: detailHtml,
      breadcrumbName: page.model ? 'Maisonettes' : `${page.type} flats`,
      parent: { name: t, path: `/hdb-prices/${s}/` },
      extraSchema: schema,
      headHtml: `
<link rel="stylesheet" href="/assets/flat-check.css">
<script src="/js/recaptcha-helper.js" defer></script>
<script src="/js/flat-check.js" defer></script>
<script type="module" src="/assets/estate-sales.mjs"></script>`,
      buyerGuideCss: DETAIL_CSS + (page.added ? PRICE_GUIDE_CSS : '') + (page.model ? MAISONETTE_CSS : '') + (lowest ? `
#lowest-prices h2{text-wrap:balance}
#lowest-prices p+p,#lowest-prices .sales-links{margin-top:12px}
#lowest-prices button{scroll-margin-block:max(96px,3rem)}
` : '') + (rail ? `
#${prefix}-prices,#${prefix}-method,${rail.network === 'MRT' ? '#mrt-budget,' : ''}#${prefix}-prices button{scroll-margin-block:max(96px,3rem)}
#${prefix}-sources{scroll-margin-top:max(158px,6rem)}
#${prefix}-prices h2{text-wrap:balance}
#${prefix}-prices p+p{margin-top:10px}
#${prefix}-budget h3{margin-bottom:6px;line-height:1.3;text-wrap:balance}
#${prefix}-budget .sales-links{margin-top:12px}
#${prefix}-budget .station-counts{min-width:0;table-layout:fixed;font-size:.94rem}
#${prefix}-budget :is(th,td){padding:6px 8px;overflow-wrap:anywhere;line-height:1.4}
#${prefix}-budget th{font-size:.85rem;letter-spacing:normal;text-transform:none;padding-block:10px}
#${prefix}-budget :is(td,th):not(:first-child),#${prefix}-budget table button{text-align:center}
#${prefix}-budget td:first-child{font-weight:600}
#${prefix}-budget table button:focus-visible{outline-offset:0}
@container detail (max-width:18rem){
  #${prefix}-budget table,#${prefix}-budget tbody{display:block}
  #${prefix}-budget thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  #${prefix}-budget tr{display:block;padding:9px 12px}
  #${prefix}-budget tr+tr{border-top:1px solid rgba(120,135,155,.38)}
  #${prefix}-budget tr td{display:block;padding:3px 0;border:0}
  #${prefix}-budget tr td:not(:first-child){display:flex;flex-wrap:wrap;gap:0 6px;align-items:center;justify-content:space-between;text-align:left}
  #${prefix}-budget td:not(:first-child)::before{content:attr(data-label);content:attr(data-label) / "";font-size:.85rem;color:var(--muted)}
  #${prefix}-budget .detail-table td button{width:auto;text-align:right}
}${rail.network === 'LRT' ? `
#lrt-budget details{margin-top:14px;border-block:1px solid rgba(120,135,155,.38)}
#lrt-budget summary{cursor:pointer;font-weight:600;padding:13px 0;scroll-margin-block:max(96px,3rem)}
#lrt-budget summary:focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
#lrt-budget small{font-weight:400;color:var(--muted)}
#${prefix}-budget .sales-links span{font-weight:600;flex:1 1 9rem}
#${prefix}-budget .sales-links button{background:none;border:1px solid currentColor;text-align:center;text-decoration:none}
#${prefix}-budget .sales-links button:hover{text-decoration:underline}` : ''}
#${prefix}-prices .detail-table{margin-block:14px}
#${prefix}-prices .detail-table button{width:100%;min-width:44px}
#${prefix}-prices .mini th{font-size:.86rem;letter-spacing:normal;text-transform:none}
#${prefix}-prices .mini td:nth-child(2){font-weight:700}
#${prefix}-method{border-block:1px solid rgba(120,135,155,.38);margin-bottom:20px}
#${prefix}-method summary{cursor:pointer;font-weight:600;padding:13px 0}
#${prefix}-method summary:focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
@container detail (max-width:28rem){
  #${prefix}-prices table.mini,#${prefix}-prices table.mini tbody{display:block}
  #${prefix}-prices .mini thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  #${prefix}-prices .mini tbody tr[role=row]{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:0 8px;padding:6px 12px 12px}
  #${prefix}-prices .mini tbody tr+tr{border-top:1px solid rgba(120,135,155,.38)}
  #${prefix}-prices .mini tbody tr td{display:block;padding:0;grid-column:span 2;min-width:0;white-space:normal;text-align:left;overflow-wrap:anywhere}
  #${prefix}-prices .mini tbody tr td:nth-child(-n+2){grid-column:span 3;align-self:center;font-size:1rem;line-height:1.4;font-weight:700;min-height:44px;display:flex;align-items:center}
  #${prefix}-prices .mini tbody tr td:nth-child(2){justify-content:flex-end;text-align:right}
  #${prefix}-prices .mini tbody tr td::before{content:none}
  #${prefix}-prices .mini tbody tr td:nth-child(n+3)::before{content:attr(data-label);content:attr(data-label) / "";display:block;font-size:.8rem;color:var(--muted)}
}
@container detail (max-width:17rem){
  #${prefix}-prices .mini tbody tr[role=row]{display:block}
  #${prefix}-prices .mini tbody tr td:nth-child(n+2){display:flex;align-items:baseline;min-height:0;justify-content:space-between;gap:0 6px;flex-wrap:wrap;text-align:left;padding-block:3px}
  #${prefix}-prices .mini tbody tr td:nth-child(2)::before{content:attr(data-label);content:attr(data-label) / "";font-size:.8rem;color:var(--muted)}
}` : '') + (page.compareAtBudget ? `
#budget-heading{text-wrap:balance}
#budget-compare .tbl{margin:12px 0}
#budget-compare .mini th{font-size:.84rem;letter-spacing:normal;text-transform:none}
#budget-compare .mini th:not(:first-child){white-space:nowrap}` : ''),
      footCta: `  <div class="cta">
    <h2>What would your ${page.noun} fetch?</h2>
    <p>These figures cover all of ${esc(t)}. Tell Joe your block and floor, and he will compare your flat with the closest sales.</p>
    <div class="btns"><a class="primary" href="#check-price">Check my price</a></div>
  </div>`,
    });
    fs.writeFileSync(path.join(OUT, s, page.slug, 'index.html'), groupRoomLabels(guide));
    detailPaths.push(pagePath);
    detailHubLinks.push({ ft: page.ft, link: `<a href="${pagePath}">${esc(copy.lower)}</a>` });
  }
  indexRows.push({
    town: t, s, med: cur.med, n: cur.n, psf: cur.psf, yoy, typeCounts: registered,
    types: Object.fromEntries(types.map((ts) => [ts.ft, { med: ts.med, n: ts.n }])),
  });
}

// ── Flats sold for $1 million or more, all towns ──
{
  const copy = millionCopy(million);
  const schema = millionSchema({ st: million, canonical: SITE + MILLION_PATH, dateModified: today, DATASET });
  fs.writeFileSync(MILLION_CSV.slice(1), millionCsv(million, { sourceUrl: schema[0].isBasedOn, licence: schema[0].license }));
  fs.writeFileSync(MILLION_PATH.slice(1), pageShell({
    path: MILLION_PATH,
    titleTag: copy.title,
    desc: esc(copy.desc),
    h1: copy.h1,
    lede: copy.lede,
    srcLine: `${freshness}, <a href="${schema[0].isBasedOn}">HDB Resale Flat Prices</a>, counted by month of registration.`,
    body: `${millionBody(million, esc)}\n${faqHtml(schema[1], esc)}`,
    breadcrumbName: 'Million-dollar flats',
    extraSchema: schema,
    buyerGuideCss: MILLION_PAGE_CSS,
    footCta: `  <div class="cta">
    <h2>Selling a flat near these prices?</h2>
    <p>Send Joe your block, floor and flat type. He will compare it with the closest recent sales and tell you what they support.</p>
    <div class="btns"><a class="primary" href="/valuation.html">Check my price</a><a class="secondary" href="/neighbour-prices/">See my block’s sales</a></div>
  </div>`,
  }));
}

// Shared sales and comparison controls for flat guides and the town index.
const allInWin = towns.flatMap((town) => stats(byTown.get(town), window12).inWin);
const sgCur = stats(allInWin, window12);
const sgYoy = likeForLikeChange(window12, prior12, all, {
  monthOf: (r) => r.month,
  psfOf: (r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT),
  stratumOf: (r) => `${r.town}|${r.flat_type}|${leaseBand(r.lease_commence_date)}`,
});
const singapore = {
  med: sgCur.med, n: sgCur.n, psf: sgCur.psf, yoy: sgYoy, typeCounts: typeCounts(sgCur.inWin),
  types: Object.fromEntries(typeStats(sgCur.inWin).map((ts) => [ts.ft, { med: ts.med, n: ts.n }])),
};
const budgetData = budgetSales({ inWin: allInWin, indexRows, latestFullMonth, types: HUB_TYPES });
const saleButtonCss = (scope) => `${scope} .budget-view{display:block;text-align:inherit;width:100%;border:0;border-radius:6px;padding:4px 2px;min-height:44px;background:transparent;color:var(--emerald-text);font:inherit;font-weight:600;text-decoration:underline;text-underline-offset:.17em;overflow-wrap:anywhere;cursor:pointer;scroll-margin-block:94px}
${scope} .budget-view:hover{background:#eaf6ef}
${scope} .budget-view:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
html.jt-theme-dark ${scope} .budget-view:hover{background:#193d51}`;
const budgetSalesCss = `${saleButtonCss('#resale-budgets')}
#resale-budgets table[data-budget-example] td:has(.budget-view){padding-block:2px;white-space:normal}
#budget-result [role=status]:not(:empty){margin-block:12px 8px;overflow-wrap:anywhere}
#budget-result .budget-next button{max-width:100%;overflow-wrap:anywhere;text-align:start}
#budget-result th button{font:inherit;line-height:1.3;padding:6px 2px;min-height:44px;color:var(--emerald-text);background:none;text-align:inherit;text-decoration:underline;text-underline-offset:.2em;text-wrap:balance}
#budget-result th button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
#budget-result th[aria-sort] button{background:#eaf6ef;text-decoration:none}
html.jt-theme-dark #budget-result th[aria-sort] button{background:#193d51}
#budget-result [aria-sort="descending"] button::after{content:"\\a0↓";content:"\\a0↓" / ""}
#budget-result [aria-sort="ascending"] button::after{content:"\\a0↑";content:"\\a0↑" / ""}
#budget-sales{margin:auto;width:min(34rem,94vw);max-width:calc(100vw - 20px);max-height:90vh;max-height:90dvh;padding:0 clamp(14px,4vw,24px) 8px;border:1px solid #bbc9d6;border-radius:16px;overflow:auto;overscroll-behavior:contain;color:var(--navy);background:#fff;overflow-wrap:anywhere}
#budget-sales::backdrop{background:rgba(8,22,47,.62)}
html.jt-theme-dark #budget-sales{color:#f8fafc;background:#102447;border-color:#617894}
#budget-sales .budget-dismiss{position:sticky;top:0;display:flex;justify-content:flex-end;background:inherit;padding:8px 0}
#budget-sales button{font:inherit;font-weight:700;color:var(--emerald-text);background:transparent;border:1px solid currentColor;cursor:pointer;min-height:44px;border-radius:8px;max-width:100%;padding:6px 14px}
#budget-sales button:disabled{opacity:.55;cursor:default}
#budget-sales :focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
#budget-sales h3{margin:0;line-height:1.35}
#budget-sales [role=status]{font-weight:700;scroll-margin-top:calc(2rem + 44px)}
#budget-sales ul{list-style:none;padding:0;margin:0}
#budget-sales li{border-top:1px solid #9eacbb;padding:12px 0}
#budget-sales .ts-line,#budget-sales .budget-pages:not([hidden]){display:flex;justify-content:space-between;gap:4px 14px;flex-wrap:wrap}
#budget-sales .ts-line strong:last-child{color:var(--emerald-text);font-variant-numeric:tabular-nums}
#budget-sales li p,#budget-sales-period{font-size:.93rem;color:var(--muted);margin:4px 0}
#budget-sales a{display:inline-block;text-decoration:underline;text-underline-offset:.2em;padding:10px 0}`;

// ── 2-room to Executive flats, all towns ──
for (const st of flatTypes) {
  const { path: pagePath, ft, type } = st.page;
  const finder = budgetFinder({
    sales: budgetData.sales, latestFullMonth, totals: singapore.types,
    selected: ft, example: st.budgets[0].budget,
  });
  const recs = all.filter((r) => r.flat_type === ft);
  const likeForLike = {
    monthOf: (r) => r.month,
    psfOf: (r) => Number(r.resale_price) / (Number(r.floor_area_sqm) * SQM_TO_SQFT),
    stratumOf: (r) => `${r.town}|${leaseBand(r.lease_commence_date)}`,
  };
  const yoy = likeForLikeChange(window12, prior12, recs, likeForLike);
  const copy = flatTypeCopy(st);
  const schema = flatTypeSchema({ st, yoy, canonical: SITE + pagePath, dateModified: today, DATASET });
  fs.writeFileSync(st.page.csv.slice(1), townRankingsCsv(st, schema[0]));
  const valueCard = valueCardHtml({
    heading: `Typical ${type} resale price in Singapore`,
    prices: st.prices, med: st.med, psf: st.psf, n: st.n, yoy, latestFullMonth, scope: `${type} flats only`,
    series: rollingPsfSeries(window12, recs, { ...likeForLike, level: st.psf }),
    mixNote: 'Weighted to the year’s mix of towns and lease ages, so a run of newer flats selling does not show up as a price rise.',
  });
  fs.writeFileSync(pagePath.slice(1), groupRoomLabels(pageShell({
    path: pagePath,
    titleTag: copy.title,
    desc: esc(copy.desc),
    h1: copy.h1,
    lede: copy.lede,
    srcLine: `${freshness}, <a href="${schema[0].isBasedOn}">HDB Resale Flat Prices</a>, counted by month of registration.`,
    body: `${flatTypeBody({ st, others: flatTypes, valueCard, detailPaths, esc, finder })}\n${faqHtml(schema[1], esc)}`,
    breadcrumbName: `${type} flat prices`,
    extraSchema: schema,
    buyerGuideCss: flatTypeCss(st) + (finder ? '\n' + budgetSalesCss : ''),
    footCta: `  <div class="cta">
    <h2>What would your ${type} flat fetch?</h2>
    <p>These figures cover all of Singapore. Send Joe your block and floor, and he will compare your flat with the closest sales.</p>
    <div class="btns"><a class="primary" href="/valuation.html">Check my price</a><a class="secondary" href="/neighbour-prices/">See my block’s sales</a></div>
  </div>`,
  })));
}

// ── Single streets ──
for (const page of STREET_PAGES) {
  const st = streetStats({ all, window12, prior12, page });
  const copy = streetCopy(st);
  const schema = streetSchema({ st, canonical: SITE + page.path, dateModified: today, DATASET });
  fs.writeFileSync(page.path.slice(1), groupRoomLabels(pageShell({
    path: page.path,
    titleTag: copy.title,
    desc: esc(copy.desc),
    h1: copy.h1,
    lede: copy.lede,
    srcLine: `${freshness}, <a href="${schema[0].isBasedOn}">HDB Resale Flat Prices</a>, counted by month of registration.`,
    body: `${streetBody({ st, sellerBlock: sellerBlockHtml(page.area, esc), detailPaths, esc })}\n${faqHtml(schema[1], esc)}`,
    breadcrumbName: page.name,
    parent: { name: st.town, path: `/hdb-prices/${st.townSlug}/` },
    extraSchema: schema,
    leadScripts: true,
    buyerGuideCss: STREET_CSS,
    footCta: `  <div class="cta">
    <h2>What would your ${esc(page.area)} flat fetch?</h2>
    <p>These medians cover many blocks, floors and lease ages. Leave your number, and Joe will compare your flat with the closest recent sales.</p>
${leadCaptureHtml(page.area, esc)}
  </div>`,
  })));
}

// ── Index page ──
// JOE-469: the hub had no table, and its "lowest median" FAQ named a town of
// mostly smaller flats. Now one row per town with medians by flat type, plus
// a Singapore row from the same 12-month rows; cells under MIN_TYPE_SALES
// sales show '–'. The sort script only adds buttons; without it the table is
// a plain table.
const hubCells = (r) => [
  `<td data-v="${Math.round(r.med)}">${money(r.med)}</td>`,
  `<td data-v="${changeNumber(r.yoy)}">${signedChange(r.yoy)}</td>`,
  `<td data-v="${Math.round(r.psf)}">$${Math.round(r.psf)}</td>`,
  ...HUB_TYPES.map((ft) => {
    const sample = r.types[ft];
    if (!sample) return `<td data-v="" data-n="${r.typeCounts[ft]}">–</td>`;
    const price = money(sample.med);
    let value = price;
    if (r.s) {
      // Keep the published rank when readers reorder the table by price, sales or town.
      const place = flatTypes.find(st => st.page.ft === ft)?.ranks.get(r.s);
      if (!place) throw new Error(`Missing town rank for ${r.town} ${ft}`);
      const rank = `${place.tied ? 'Joint rank' : 'Rank'} ${place.rank} of ${place.total}`;
      const id = typeId(ft);
      const section = `/hdb-prices/${r.s}/#${id}`;
      const guide = `/hdb-prices/${r.s}/${id}/`;
      // Monthly rows still link to the town section and use it to find the annual count.
      const target = detailPaths.includes(guide)
        ? `href="${guide}" data-town-section="${section}"`
        : `href="${section}"`;
      value = `<a ${target} aria-label="${esc(r.town)} ${typeLabel(ft)} median ${price}, ${rank}"><span>${price}</span><small>${rank}</small></a>`;
    }
    return `<td data-v="${Math.round(sample.med)}" data-n="${r.typeCounts[ft]}">${value}</td>`;
  }),
  `<td data-v="${r.n}">${r.n.toLocaleString('en-SG')}</td>`,
].join('');
const hubRows = indexRows
  .map((r) => `      <tr><td data-v="${esc(r.town)}"><a href="/hdb-prices/${r.s}/">${esc(r.town)}</a></td>${hubCells(r)}</tr>`)
  .join('\n');
const rangeStyles = `#latest-sales,#latest-sales :is(a,details,summary){scroll-margin-block:100px}
#latest-sales,#latest-sales :is(details,summary){scroll-margin-top:max(70px,3rem)}
/* Leave room for focus outlines and resize the container when text grows. */
#latest-sales{container-type:inline-size;padding-inline:.25rem;font-variant-numeric:tabular-nums}
#latest-sales>p{margin-bottom:12px}
#latest-sales :is(details,.month-small){border-top:1px solid #bdc9cf}
#latest-sales .month-small{padding-top:12px}
#latest-sales summary{cursor:pointer;font-weight:700;min-height:48px;padding:12px 0;color:var(--emerald-text)}
#latest-sales summary span{display:block;color:var(--muted);font-size:.9rem;font-weight:500}
#latest-sales a{text-decoration:underline;text-underline-offset:3px}
#latest-sales :is(a,summary):focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
#latest-sales .tbl{margin-bottom:12px}
${saleButtonCss('#latest-sales')}
#latest-sales td:has(.budget-view){padding-block:0}
#latest-sales .budget-view{min-width:44px;text-align:center}
#latest-sales table{min-width:0;font-size:.9375rem}
#latest-sales :is(th,td){padding:5px 12px}
#latest-sales th[scope=row]{padding-block:0;font-size:inherit;text-transform:none;letter-spacing:normal;font-weight:600}
#latest-sales th a{display:flex;align-items:center;min-height:44px;width:fit-content;overflow-wrap:anywhere}
#latest-sales thead th{padding-block:12px}
@container(max-width:28rem){
  #latest-sales table{font-size:.875rem}
  #latest-sales :is(th,td){padding-inline:5px;letter-spacing:normal}
}
@container(max-width:20rem){
  #latest-sales :is(th,td){padding-inline:3px}
  #latest-sales thead th{text-transform:none;font-size:.75rem}
}
@container(max-width:17rem){
  #latest-sales :is(table,thead,tbody){display:block}
  #latest-sales tr{display:grid;grid-template-columns:2.4rem 1fr 2rem;align-items:center;border-bottom:1px solid #bdc9cf}
  #latest-sales #month-all tr{grid-template-columns:2.4rem 1fr}
  #latest-sales tr :is(th,td){border:0}
  #latest-sales tr>:first-child{grid-column:1/-1}
  #latest-sales tr>:nth-child(2){text-align:left}
  #latest-sales thead th{padding-block:4px}
}

.hub-tbl a:has(small){flex-direction:column;align-items:flex-end;justify-content:center;text-decoration:none;padding-block:5px}
.hub-tbl a span{text-decoration:underline}
.hub-tbl a small{font-size:.8125rem;line-height:1.3;font-weight:400;color:var(--muted);text-wrap:balance}
@container (max-width:16rem){
  .hub-tbl.town-compact a:has(small){align-items:flex-start}
}
/* Even at 320px the full table can keep the town and one price
   together. Release the pin when enlarged text needs more room. */
@container (min-width:17rem){
  .hub-tbl:not(.town-compact) #town-table :is(th,td):first-child{position:sticky;box-shadow:1px 0 0 #94a3b8,5px 0 7px -4px rgba(11,30,63,.3)}
}
#compare-towns [data-order]{display:block;scroll-margin-block:max(94px,4rem)}
#town-ranges,.town-range,.town-range :is(summary,a),.town-jumps a{scroll-margin-block:max(94px,4rem)}
/* Keep the previous flat type's numbers above the sticky header on a jump. */
.town-range,.town-range summary{scroll-margin-top:max(70px,3rem)}
#town-ranges>p,#town-ranges,#town-ranges+p,#town-ranges+p+p{margin-bottom:14px}
.town-summary{text-wrap:balance;}
.town-jumps{display:flex;align-items:center;flex-wrap:wrap;gap:8px 1.4rem}
.town-jumps a:not([hidden]),.town-range a{display:inline-flex;align-items:center;min-height:44px;max-width:100%;text-decoration:underline;text-underline-offset:3px}
.town-jumps a:focus-visible,.town-range :is(a,summary):focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
.town-range{border-bottom:1px solid #bdc9cf;overflow-wrap:anywhere}
.town-range summary{min-height:48px;cursor:pointer;padding:14px 0;font-weight:700;color:var(--emerald-text)}
.town-range summary span{display:block;font-weight:500;color:var(--muted);font-variant-numeric:tabular-nums}
.town-range[open] summary span{display:none}
.town-range>p{font-size:.9rem;color:var(--muted)}
.town-range>a{font-weight:600;margin-bottom:6px}
.range-recent{border-top:1px solid #bdc9cf;padding:4px 0 14px}
.range-recent a{font-weight:600;text-wrap:balance}
.range-recent p{font-size:.9rem;color:var(--muted);text-wrap:pretty}
.town-range .town-guides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:0 16px;margin:4px 0 12px}
.town-range .town-guides a{padding:6px 0}
.town-range .callouts{grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:12px;margin:10px 0}
.town-range .callouts p{padding:12px 16px}
.callouts strong{display:block;font-size:1.2rem;font-variant-numeric:tabular-nums}
.callouts span{display:block}`;
// Use the same qualifying towns, displayed dollars and ties as the national tables.
const ranges = flatTypes.map(({ page, towns, ranks }) => {
  const eligible = towns.filter(t => ranks.has(t.slug));
  if (eligible.length < 2) return '';
  const low = Math.round(eligible[0].med);
  const high = Math.round(eligible.at(-1).med);
  const card = (label, price) => {
    const links = eligible.filter(t => Math.round(t.med) === price).map(t =>
      `<span><a href="/hdb-prices/${t.slug}/#${page.id}">${esc(t.town)}</a> · ${t.n.toLocaleString('en-SG')} sales</span>`);
    return `      <p>${label} ${page.type} median <strong>${money(price)}</strong> ${links.join(' ')}</p>`;
  };
  const local = detailHubLinks.filter(g => g.ft === page.ft).map(g => g.link);
  const quarter = recentRanks.find(group => group.page.id === page.id);
  const recentLink = quarter ? `
    <div class="range-recent">
      <a href="${page.path}#recent-towns">${page.type} rankings over 3 months</a>
      <p>${quarter.recent.label} · ${quarter.ranks.size} of ${quarter.latest.length} towns had at least ${MIN_TYPE_SALES} sales</p>
    </div>` : '';
  return `  <details class="town-range" id="range-${page.id}">
    <summary>${page.type} medians · ${eligible.length} towns <span>${money(low)} to ${money(high)}</span></summary>
    <p>${monthLabel(window12[11])} to ${monthLabel(generatedAt)} · ${MIN_TYPE_SALES}+ sales per town</p>
    <div class="callouts">
${low === high ? card('Shared', low) : card('Lowest', low) + '\n' + card('Highest', high)}
    </div>
    <a href="${page.path}" data-type-guide>${page.type} prices by town, lease and floor</a>${local.length ? `
    <p>Sales by street and floor</p>
    <div class="town-guides">${local.join('\n      ')}</div>` : ''}${recentLink}
  </details>`;
}).join('\n');
const modelLinks = detailHubLinks.filter(g => !g.ft).map(g => g.link);
// The hub FAQ leaves the cheapest 4-room and 5-room towns to this article
// (HUB_CHEAPEST_SKIP in estate-schema.mjs); link it beside the call-outs.
const cheapestLink = `  <p>For a six-month comparison with remaining lease, see <a href="/insights/cheapest-4-room-5-room-hdb-resale-flats.html">the cheapest towns for 4-room and 5-room resale flats</a>.</p>`;
fs.writeFileSync(path.join(OUT, 'budget-sales.json'), JSON.stringify(budgetData) + '\n');
const budgets = budgetTables({
  inWin: allInWin, indexRows, latestFullMonth, DATASET, esc,
  salesByType: budgetData.sales, totals: singapore.types,
});
const nearMrt = mrtTables({ comparisons, latestFullMonth, accessed: mrtMap.accessed, DATASET, esc });
const csvPath = `/hdb-prices/${HUB_CSV}`;
const csvName = `hdb-resale-prices-${window12[11]}-to-${generatedAt}.csv`;
const monthly = monthlyTownTables({ inWin: allInWin, latestFullMonth, indexRows, esc });
// Each sort has a native destination at the table heading. A shared
// link still reaches the full price table without browser scripting.
const priceTypes = HUB_TYPES.map(ft => typeLabel(ft).toLowerCase());
const fields = ['town', 'median', 'change', 'psf', ...priceTypes, 'sales'];
const views = ['columns', 'all-flats', null, null, ...priceTypes];
const comparisonLinks = views.flatMap((name, view) => {
  if (!name) return [];
  const columns = view ? [0, view, fields.length - 1] : fields.map((_, i) => i);
  const initial = view > 1 ? view : 0;
  return columns.flatMap(col => ['asc', 'desc'].map(direction => {
    const field = view && col === view ? 'median' : fields[col];
    const suffix = col === initial && direction === 'asc' ? '' : '-' + field + '-' + direction;
    return `<span id="compare-${name}${suffix}" data-order="${view} ${col} ${direction}"></span>`;
  }));
}).join('');
const hubTable = `  <nav class="town-nav" aria-label="Price comparisons">
    <a href="#compare-towns">Flat type</a>${budgets ? '\n    <a href="#resale-budgets">Budget</a>' : ''}${nearMrt ? '\n    <a href="#near-mrt">Near MRT</a>' : ''}
    ${monthly ? '<a href="#latest-sales">Latest month</a>' : ''}
    <a href="/neighbour-prices/#block-search">By block</a>
    <a href="${csvPath}" download="${csvName}" aria-label="Prices CSV for 12 months of HDB sales in all ${indexRows.length} towns and Singapore"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>Prices CSV</a>
  </nav>
  <h2 id="compare-towns">${comparisonLinks}Compare ${indexRows.length} towns by flat type</h2>
  <noscript><p>The table shows all flat types in town name order. Scroll across for the other columns.</p></noscript>
  <div class="town-tools" hidden>
    <label for="town-view">Flat type</label>
    <select id="town-view" aria-controls="town-table town-ranges">
      <option value="1">All flats</option>
${HUB_TYPES.map((ft, i) => `      <option value="${i + 4}">${typeLabel(ft)}</option>`).join('\n')}
      <option value="0">All columns</option>
    </select>
  </div>
  <p class="town-summary" role="status" aria-live="polite"></p>
  <p id="town-link-note" role="status" hidden>The address didn’t update. A shared link may show a different ranking.</p>
  <p class="town-help">Choose a price for sales of that flat type, or a town for all flat types.<span hidden> Select a heading to sort.</span> <span id="town-rank-tip" hidden>Choose a flat type to see town rankings.</span><span id="town-rank-help">Rank 1 is the lowest median for each flat type. Ties share a rank. <span id="town-small-sample">A dash means fewer than ${MIN_TYPE_SALES} sales. We count those sales but leave the town unranked.</span></span><span class="town-jumps"><a id="range-link" href="#town-ranges">Lowest and highest medians by flat type</a>${recentRanks.length ? rankComparisonLink(generatedAt, true) : ''}</span></p>
  <div class="tbl hub-tbl" tabindex="0" role="region" aria-labelledby="compare-towns">
    <p class="town-scroll">Scroll sideways to see all columns.</p>
    <table id="town-table">
    <thead><tr><th scope="col">Town</th><th scope="col">Median</th><th scope="col">Year on year</th><th scope="col">Median $psf</th>${HUB_TYPES.map((ft) => `<th scope="col">${typeLabel(ft)}</th>`).join('')}<th scope="col">Sales</th></tr></thead>
    <tbody>
${hubRows}
    </tbody>
    <tfoot>
      <tr><td>Singapore</td>${hubCells(singapore)}</tr>
    </tfoot>
  </table></div>
  <p id="town-method">Year on year compares sales of similar flat types and lease ages with the previous year. Median $psf is the median price per square foot. Sales cover all flat types.${countOnlyNote(sgCur.inWin)}</p>
  <details class="town-download" id="town-download">
    <summary>Download rankings and prices (CSV)</summary>${recentRanks.length ? `
    <p>${rankComparisonLink(generatedAt)} for ${list(recentRanks.map(group => group.page.type))} flats. Both periods end in ${monthLabel(generatedAt)}. The last 3 months are part of the 12 months.</p>
    <p>Rank 1 is the lowest median. Ties share a rank. For fewer than ${MIN_TYPE_SALES} sales in a period, the file shows the count and leaves the median and rank blank.</p>` : ''}
    <p><a href="${csvPath}" download="${csvName}">Download all ${indexRows.length} towns and Singapore (CSV)</a> for ${monthLabel(window12[11])} to ${monthLabel(generatedAt)}. The file includes all columns, whatever you select above. Leave out the Singapore summary when adding town totals.</p>
    <p>The five price columns cover 2-room to 5-room and Executive flats. The last two columns give sales counts for 1-room and multi-generation flats. Add the seven counts to match the total for each town. Below ${MIN_TYPE_SALES} sales, the price is blank and the count still appears. A zero means there were no sales.</p>
    <p>Prices are in Singapore dollars. The annual percentage change compares price per square foot for similar flat types and lease ages. A blank change means too few comparable sales.</p>
  </details>
  <section id="town-ranges" aria-labelledby="range-heading" tabindex="-1">
  <h2 id="range-heading">Lowest and highest town medians by flat type</h2>
  <p>Compare town medians for the 12 months to ${monthLabel(generatedAt)}. Each town needs at least ${MIN_TYPE_SALES} sales of that flat type.</p>
${ranges}
  </section>
${cheapestLink}${modelLinks.length ? `\n  <p>Sales by flat model · ${modelLinks.join(', ')}</p>` : ''}
  <p>${million.million.toLocaleString('en-SG')} flats sold for $1 million or more in these 12 months. See <a href="${MILLION_PATH}">million-dollar HDB flats by town and flat type</a>.</p>
  <p>Prices by street and block: ${STREET_PAGES.map((page) => `<a href="${page.path}">${page.name}</a>`).join(', ')}.</p>
  <script>
  (function () {
    var table = document.getElementById('town-table');
    if (!table || !table.tBodies.length) return;
    var heads = Array.from(table.tHead.rows[0].cells);
    var body = table.tBodies[0];
    var view = document.getElementById('town-view');
    var container = table.parentElement;
    var sales = heads.length - 1;
    var names = heads.map(function (head) { return head.textContent; });
    var townRows = Array.from(body.rows);
    var records = townRows.concat(table.tFoot.rows[0]).map(function (row) {
      return { row: row, total: row.cells[sales].getAttribute('data-v') };
    });

    // In the full view, a pinned town can cover a price even after the browser
    // scrolls to the focused link. Leave touch scrolling and clicks alone.
    table.addEventListener('focusin', function (event) {
      var target = event.target;
      if (!target.matches(':is(a,button):focus-visible') || container.scrollWidth <= container.clientWidth) return;
      var first = target.closest('tr').cells[0];
      var pinned = getComputedStyle(first).position === 'sticky';
      if (pinned && first.contains(target)) return;
      var edge = container.getBoundingClientRect();
      var left = pinned ? first.getBoundingClientRect().right : edge.left;
      var rect = target.getBoundingClientRect();
      if (rect.left < left + 3) container.scrollLeft += rect.left - left - 3;
      else if (rect.right > edge.right - 3) container.scrollLeft += rect.right - edge.right + 3;
    });

    function sortBy(col, asc) {
      heads.forEach(function (h) { h.removeAttribute('aria-sort'); });
      heads[col].setAttribute('aria-sort', asc ? 'ascending' : 'descending');
      if (applied === '0') {
        var heading = col > 3 && col < sales ? names[col] + ' median' : names[col];
        var order = col ? (asc ? 'lowest first' : 'highest first') : (asc ? 'A to Z' : 'Z to A');
        container.querySelector('.town-scroll').textContent = heading + ', ' + order + '. Scroll sideways for more columns.';
      }
      // Start with the generated A–Z order each time. Equal prices and missing
      // values stay in that order, even after a different column was sorted.
      var rows = townRows.slice();
      if (col === 0) {
        if (!asc) rows.reverse();
      } else {
        rows.sort(function (a, b) {
          var x = a.cells[col].getAttribute('data-v'), y = b.cells[col].getAttribute('data-v');
          if (x === y) return 0;
          if (x === '') return 1;
          if (y === '') return -1;
          return asc ? Number(x) - Number(y) : Number(y) - Number(x);
        });
      }
      if (rows.every(function (row, i) { return row === body.rows[i]; })) return;
      rows.forEach(function (row) { body.appendChild(row); });
    }

    // Keep the table hierarchy when enlarged text needs two lines per row.
    table.setAttribute('role', 'table');
    Array.from(table.children).forEach(function (part) { part.setAttribute('role', 'rowgroup'); });
    Array.from(table.rows).forEach(function (row) {
      row.setAttribute('role', 'row');
      Array.from(row.cells).forEach(function (cell, i) {
        cell.setAttribute('role', cell.tagName === 'TH' ? 'columnheader' : i ? 'cell' : 'rowheader');
      });
    });
    heads.forEach(function (th, col) {
      var btn = document.createElement('button');
      btn.type = 'button';
      th.replaceChildren(btn);
      btn.addEventListener('click', function () {
        sortBy(col, th.getAttribute('aria-sort') !== 'ascending');
        remember();
      });
    });

    var rankLink = document.createElement('a');
    rankLink.id = 'rank-link';
    var rangeLink = document.getElementById('range-link');
    var ranges = Array.from(document.querySelectorAll('.town-range'));
    function showRange(selected) {
      var active = ranges.find(function (item) { return item.id === 'range-' + selected.toLowerCase(); });
      ranges.forEach(function (item) { item.open = item === active; });
      rangeLink.setAttribute('href', active ? '#' + active.id : '#town-ranges');
      var guide = active && active.querySelector('[data-type-guide]');
      if (guide) {
        rankLink.href = guide.getAttribute('href') + '#by-town';
        rankLink.textContent = selected + ' ranks';
        rankLink.setAttribute('aria-label', selected + ' ranks by median price');
        if (!rankLink.isConnected) rangeLink.before(rankLink);
      } else {
        rankLink.remove();
      }
      var bounds = active ? 'Lowest and highest ' + selected + ' medians' : 'Lowest and highest medians by flat type';
      rangeLink.textContent = guide ? 'Lowest and highest' : bounds;
      rangeLink.setAttribute('aria-label', bounds);
    }
    function openTarget() {
      // During the first render the URL is available before :target in some browsers.
      var target = ranges.find(function (item) { return '#' + item.id === location.hash; });
      if (target) target.open = true;
      return target;
    }
    var applied;
    function showView() {
      applied = view.value;
      var col = Number(view.value);
      var selected = view.options[view.selectedIndex].text;
      container.classList.toggle('town-compact', col !== 0);
      heads.forEach(function (th, i) {
        th.hidden = !!col && i !== 0 && i !== col && i !== sales;
        th.firstChild.textContent = col && i === col ? 'Median' : names[i];
      });
      records.forEach(function (item) {
        var cells = item.row.cells;
        var count = col > 1 ? cells[col].getAttribute('data-n') : item.total;
        cells[sales].setAttribute('data-v', count || '');
        cells[sales].textContent = count ? count.replace(/\\B(?=(\\d{3})+$)/g, ',') : '–';
        heads.forEach(function (th, i) { cells[i].hidden = th.hidden; });
      });
      var sg = table.tFoot.rows[0].cells;
      var median = sg[col || 1].textContent;
      var ranked = col > 1 ? townRows.filter(function (row) {
        return row.cells[col].getAttribute('data-v') !== '';
      }).length : 0;
      var coverage = ranked === townRows.length ? 'All ' + ranked : ranked + ' of ' + townRows.length;
      document.querySelector('.town-summary').textContent = 'Singapore · ' +
        (col > 1 ? selected + ' ' : '') + (median === '–' ? 'fewer than ${MIN_TYPE_SALES} sales' :
          median + ' median · ' + sg[sales].textContent + ' sales') +
        (col > 1 ? ' · ' + coverage + ' towns ranked' : '');
      document.getElementById('town-small-sample').hidden = col > 1 && ranked === townRows.length;
      document.getElementById('town-method').hidden = !!col;
      document.getElementById('town-rank-tip').hidden = col !== 1;
      document.getElementById('town-rank-help').hidden = col === 1;
      showRange(selected);
      // Individual flat types have ranks. The two overview modes start A–Z.
      sortBy(col > 1 ? col : 0, true);
    }

    var orders = Array.from(document.querySelectorAll('#compare-towns [data-order]'), function (anchor) {
      var fields = anchor.dataset.order.split(' ');
      return { hash: '#' + anchor.id, view: fields[0], sort: Number(fields[1]), asc: fields[2] === 'asc' };
    });
    // A filter or sort updates the address in place. Following a different
    // section link should keep its destination as well as the current table.
    function remember(keepSection) {
      chosen = true;
      var sorted = table.querySelector('th[aria-sort]');
      var state = { view: applied, sort: sorted.cellIndex, asc: sorted.getAttribute('aria-sort') === 'ascending' };
      var link = !keepSection && orders.find(function (o) {
        return o.view === state.view && o.sort === state.sort && o.asc === state.asc;
      });
      try {
        history.replaceState(Object.assign({}, history.state, { townPrices: state }), '', link ? link.hash : null);
        if (link) document.getElementById('town-link-note').hidden = true;
      } catch (_) {
        if (link) document.getElementById('town-link-note').hidden = false;
      }
    }
    var chosen = false;
    function restoreView() {
      var saved = orders.find(function (o) { return o.hash === location.hash; });
      if (!saved) {
        try { saved = history.state && history.state.townPrices; }
        catch (_) { /* Keep the current table if history is unavailable. */ }
      }
      if (!saved || !Array.from(view.options).some(function (o) { return o.value === saved.view; })) {
        // A section link creates a fresh entry. Keep the explicit comparison
        // there too, so opening a town and coming back retains the ranking.
        view.value = applied;
        if (chosen && !saved) remember(true);
        return;
      }
      chosen = true;
      view.value = saved.view;
      if (applied !== saved.view) showView();
      var head = heads[saved.sort];
      if (Number.isInteger(saved.sort) && head && !head.hidden && typeof saved.asc === 'boolean' &&
          head.getAttribute('aria-sort') !== (saved.asc ? 'ascending' : 'descending')) {
        sortBy(saved.sort, saved.asc);
      }
      // A shared desktop sort can put the relevant column off a phone's screen.
      if (saved.hash && saved.view === '0') {
        var previous = container.scrollLeft;
        function revealColumn() {
          if (location.hash !== saved.hash || container.scrollLeft !== previous) return;
          if (!saved.sort || getComputedStyle(heads[0]).position !== 'sticky') {
            container.scrollLeft = 0;
          } else {
            var left = heads[0].getBoundingClientRect().right;
            var space = container.getBoundingClientRect().right - left;
            var end = head.getBoundingClientRect().right;
            // Keep whole prices beside the pinned town wherever they fit.
            var start = saved.sort;
            while (start > 1 && end - heads[start - 1].getBoundingClientRect().left <= space) start--;
            container.scrollLeft += heads[start].getBoundingClientRect().left - left;
          }
          previous = container.scrollLeft;
        }
        // Let the page settle, then account for a late change in font widths.
        // Leave the scroll position alone if the reader has moved the table.
        function alignTable() {
          revealColumn();
          if (document.fonts) document.fonts.ready.then(revealColumn);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alignTable, { once: true });
        else alignTable();
      }
    }
    // The full table is at least 760px wide. On a smaller screen we can
    // start in compact mode without laying out every column first.
    var compact = window.innerWidth < 760 || table.scrollWidth > container.clientWidth;
    view.value = compact ? '1' : '0';
    view.parentElement.hidden = false;
    document.querySelector('.town-help span').hidden = false;
    // Keep an explicit selection, including a request to scroll the full table.
    view.addEventListener('change', function () { showView(); remember(); });
    showView();
    restoreView();
    openTarget();
    window.addEventListener('hashchange', openTarget);
    rangeLink.addEventListener('click', function (event) {
      // Repeating the same fragment can clear history.state in Firefox without
      // a popstate event. Keep both comparisons on this history entry.
      if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          rangeLink.hash !== location.hash) return;
      event.preventDefault();
      var target = openTarget();
      var destination = target ? target.querySelector('summary') : document.getElementById('town-ranges');
      destination.focus({ preventScroll: true });
      destination.scrollIntoView({ block: 'start' });
    });
    // Let the browser finish restoring form controls on same-page Back/Forward.
    window.addEventListener('popstate', function () { setTimeout(restoreView, 0); });
    window.addEventListener('pageshow', function () { view.value = applied; });
    function fitTable() {
      if (!chosen && view.value === '0' && table.scrollWidth > container.clientWidth) {
        view.value = '1';
        showView();
        openTarget();
      }
    }
    window.addEventListener('resize', fitTable);
    if (document.fonts) document.fonts.ready.then(fitTable);
  })();
  </script>`;
const hubSchema = buildHubSchema({ canonical: `${SITE}/hdb-prices/`, generatedAt, indexRows, DATASET, API, singapore,
  dateModified: today, window12, csvUrl: SITE + csvPath,
  rankCsvUrl: recentRanks.length ? `${SITE}/hdb-prices/${RANK_COMPARISON_CSV}` : null });
fs.writeFileSync(path.join(OUT, RANK_COMPARISON_CSV), rankComparisonCsv({
  groups: recentRanks, window12, url: hubSchema[0].url, sourceUrl: hubSchema[0].isBasedOn, licence: hubSchema[0].license,
}));
fs.writeFileSync(path.join(OUT, HUB_CSV), townPricesCsv({
  indexRows, singapore, window12, flatTypes: HUB_TYPES, sourceUrl: hubSchema[0].isBasedOn, licence: hubSchema[0].license,
}));
const national = `Singapore’s median HDB resale price was ${money(singapore.med)} across ${singapore.n.toLocaleString('en-SG')} sales in the 12 months to ${monthLabel(generatedAt)}.`;
const sgFour = singapore.types['4 ROOM'];
fs.writeFileSync(path.join(OUT, 'index.html'), pageShell({
  path: '/hdb-prices/',
  titleTag: `HDB Resale Prices ${dataYear} by Town &amp; Flat Type | PropertySG`,
  desc: `${national} Compare ${indexRows.length} towns by flat type or save the CSV.`,
  h1: `HDB resale prices by town in ${dataYear}`,
  lede: national + (sgFour ? ` For ${sgFour.n.toLocaleString('en-SG')} 4-room flats, the median was ${money(sgFour.med)}.` : ''),
  srcLine: `${freshness}. <a href="${hubSchema[0].isBasedOn}">HDB resale registrations</a> from ${monthLabel(window12[11])} to ${monthLabel(generatedAt)}.`,
  body: `${hubTable}
${monthly}
${budgets}
${nearMrt}
  <h2>Selling? Check what flats like yours transacted for</h2>
  <p>Town medians mix every block and storey. Open your town for sales by flat type, street and block, look up <a href="/neighbour-prices/">your own block's sold prices</a>, or ask me for a <a href="/valuation.html">free valuation</a> based on the sales nearest your flat.</p>
  ${REQUEST_FOR_VALUE}
  <div class="cta">\n    <h2>Can your budget reach your target town?</h2>\n    <p>Use your household income, cash and CPF to estimate your HDB loan, maximum property budget and monthly repayment.</p>\n    <div class="btns"><a class="primary" href="/calculator/">Use the HDB loan calculator →</a></div>\n  </div>\n${faqHtml(hubSchema[1], esc)}`,
  breadcrumbName: null,
  extraSchema: hubSchema,
  buyerGuideCss: rangeStyles + (nearMrt ? `
#near-mrt,#near-mrt h3{scroll-margin-top:88px}
#near-mrt h3{margin:22px 0 10px;font-size:1.05rem}
#near-mrt p{margin:10px 0 14px}
#near-mrt .town-nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr))}
#near-mrt .town-nav a{flex-direction:column;justify-content:center;gap:2px;line-height:1.3;text-align:center;overflow-wrap:anywhere}
#near-mrt .town-nav span{font-size:.8125rem;color:var(--muted);font-weight:500}
#near-mrt .mrt-links{display:flex;flex-wrap:wrap;gap:0 18px}
#near-mrt .mrt-links a{display:flex;align-items:center;min-height:44px;scroll-margin-block:94px}
#near-mrt .mrt-links a:focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
#near-mrt table.mini :is(th,td){padding:9px 6px}
#near-mrt table.mini thead th{letter-spacing:.3px}
#near-mrt table.mini tbody th{font:inherit;color:inherit;letter-spacing:normal;text-transform:none}
#near-mrt table.mini tr:last-child th[scope=row]{border:0}
#near-mrt .tbl{container:mrt-prices / inline-size}
@media(max-width:380px){#near-mrt .tbl{margin-inline:-8px}#near-mrt table.mini{font-size:.8rem}#near-mrt table.mini thead th{font-size:.65rem}#near-mrt table.mini :is(th,td){padding:8px 4px}}
@container mrt-prices (max-width:21rem){
 #near-mrt table.mini,#near-mrt table.mini :is(tbody,tr){display:block;width:100%}
 #near-mrt table.mini thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 #near-mrt table.mini tbody tr{padding:10px 12px}
 #near-mrt table.mini tbody tr+tr{border-top:1px solid var(--muted)}
 #near-mrt table.mini tbody :is(th,td){display:flow-root;border:0;padding:3px 0;white-space:normal;overflow-wrap:anywhere}
 #near-mrt table.mini tbody th{font-weight:700}
 #near-mrt table.mini td::before{content:attr(data-mrt-label);content:attr(data-mrt-label) / "";float:left;color:var(--muted);margin-right:12px}
}
@container mrt-prices (max-width:14rem){
 #near-mrt table.mini td{text-align:left}
 #near-mrt table.mini td::before{float:none;display:block;font-size:.8em}
}` : '') + (budgets ? `
#resale-budgets{scroll-margin-top:88px}
#resale-budgets p{margin:10px 0 14px}
#resale-budgets table.mini :is(th,td){padding:9px 6px}
#resale-budgets table.mini th{letter-spacing:.4px}
#resale-budgets table.mini td.l{overflow-wrap:anywhere}
#resale-budgets table.mini a{text-decoration:underline;text-underline-offset:3px}
${budgetSalesCss}
@media(max-width:380px){#resale-budgets table.mini th{font-size:.65rem;letter-spacing:0}#resale-budgets table.mini :is(th,td){padding:8px 4px}#resale-budgets details.blk{padding:10px 8px}}` : ''),
}));

// ── Sitemap upkeep (managed block) ──
let sm = fs.readFileSync('sitemap.xml', 'utf8');
sm = sm.replace(/  <!-- hdb-prices:start -->[\s\S]*?<!-- hdb-prices:end -->\n/g, '');
// The real generation date, not the data month. lastmod is a crawl-scheduling
// hint about the PAGE, and these pages change (schema, links, copy) far more
// often than the dataset month rolls over. refresh-sitemap-lastmod.mjs later
// reconciles this against git history.
const entries = ['/hdb-prices/', ...indexRows.map((r) => `/hdb-prices/${r.s}/`), ...detailPaths, MILLION_PATH, ...FLAT_TYPE_PAGES.map((page) => page.path), ...STREET_PAGES.map((page) => page.path)]
  .map((p) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>`)
  .join('\n');
sm = sm.replace('</urlset>', `  <!-- hdb-prices:start -->\n${entries}\n  <!-- hdb-prices:end -->\n</urlset>`);
fs.writeFileSync('sitemap.xml', sm);

console.log(`Generated ${indexRows.length} town pages + index; sitemap updated.`);
