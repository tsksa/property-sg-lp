#!/usr/bin/env node
// Generates /condo-prices/<dNN>/ market pages + the /condo-prices/ index from
// URA's PMI_Resi_Transaction service (private residential caveats).
//
// Run:   URA_ACCESS_KEY=... node scripts/generate-condo-pages.mjs
// Dev:   node scripts/generate-condo-pages.mjs --cache /tmp/ura-cache.json
// Refreshed monthly by .github/workflows/refresh-condo-pages.yml (opens a PR).
//
// Mirrors generate-estate-pages.mjs deliberately — same page shell, same
// window/anchoring rules (scripts/lib/estate-windows.mjs), same visible-FAQ
// contract — so the two clusters stay maintainable as one pattern.

import { projectComparison } from './lib/local-comparisons.mjs';
import { projectRecord, projectIndex, projectMedians, projectHighlights, districtSizes } from './lib/condo-directory.mjs';
import { projectAssets, projectLinks, projectSectionHtml, districtBreakdown, recentDistrictSales } from './lib/condo-projects.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import { monthsBack, resolveWindows } from './lib/estate-windows.mjs';
import { faqHtml } from './lib/estate-schema.mjs';
import { buildDistrictSchema } from './lib/condo-schema.mjs';
import { DISTRICTS } from './lib/condo-districts.mjs';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import {
  isCondoResale, toYearMonth, windowStats, sizeGroups, psf, bandFor, SIZE_BANDS, SQM_TO_SQFT,
  projectRows, minProjectSales, tenureSplit, districtDescription, monthLabel, dateLabel, launchDetail, singaporeSummary,
} from './lib/condo-stats.mjs';
import { hdbTownsForDistrict } from './lib/district-town-map.mjs';
import { valueCardHtml, rollingPsfSeries, likeForLikeChange, leaseBand, quantile, VALUE_CARD_CSS } from './lib/value-card.mjs';
import { condoSellerBlockHtml, SELLER_BLOCK_CSS } from './lib/estate-lead-capture.mjs';

const OUT = 'condo-prices';
const SITE = 'https://joetay.com';
const MONTHS_FETCHED = 26; // same sizing rationale as the estate generator
const MIN_TX_12M = 30;     // districts under this get no page (D06 today)
const MIN_SIZE_SALES = 5;

const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const psfMoney = (n) => '$' + Math.round(n).toLocaleString('en-SG');
const today = new Date().toISOString().slice(0, 10);

// ── Fetch ──
async function fetchAllBatches() {
  const cacheIdx = process.argv.indexOf('--cache');
  if (cacheIdx !== -1) {
    const file = process.argv[cacheIdx + 1];
    console.log(`Using cached URA payload: ${file}`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const KEY = process.env.URA_ACCESS_KEY;
  if (!KEY) throw new Error('URA_ACCESS_KEY is not set (see scripts/probe-ura.mjs)');
  const tokenRes = await fetch('https://eservice.ura.gov.sg/uraDataService/insertNewToken/v1', { headers: { AccessKey: KEY } });
  const token = (await tokenRes.json()).Result;
  if (!token || token.length < 10) throw new Error('URA token handshake failed — run scripts/probe-ura.mjs');
  const all = [];
  for (let b = 1; b <= 4; b++) {
    const r = await fetch(`https://eservice.ura.gov.sg/uraDataService/invokeUraDS/v1?service=PMI_Resi_Transaction&batch=${b}`, { headers: { AccessKey: KEY, Token: token } });
    const j = await r.json();
    if (!Array.isArray(j.Result)) throw new Error(`URA batch ${b} returned no Result array`);
    console.log(`  batch ${b}: ${j.Result.length} projects`);
    all.push(...j.Result);
  }
  return all;
}

const projects = await fetchAllBatches();
const rows = projects
  .flatMap((p) => (p.transaction ?? []).map((t) => ({ ...t, project: p.project, street: p.street, marketSegment: p.marketSegment })))
  .filter(isCondoResale);
if (rows.length < 10000) {
  throw new Error(`suspiciously few condo resale records (${rows.length}) — aborting rather than generating empty pages`);
}

const monthsWithData = new Set(rows.map((r) => toYearMonth(r.contractDate)));
const months = monthsBack(MONTHS_FETCHED);
const { latestFullMonth, window12, prior12 } = resolveWindows(months, (m) => monthsWithData.has(m));
const generatedAt = latestFullMonth;

const byDistrict = new Map();
for (const r of rows) {
  if (!byDistrict.has(r.district)) byDistrict.set(r.district, []);
  byDistrict.get(r.district).push(r);
}
console.log(`${byDistrict.size} districts, ${rows.length} condo resale transactions, window to ${generatedAt}`);
// The trend line groups sales by tenure. If URA ever drops or renames the
// field, every sale lands in '?' and the line silently degrades to size-only
// adjustment, so say how much of the data the grouping could read.
const tenureRead = rows.filter((r) => tenureBand(r.tenure) !== '?').length;
console.log(`tenure readable for ${((tenureRead / rows.length) * 100).toFixed(1)}% of sales (trend-line grouping)`);

// Which districts clear the threshold and get a page (drives interlinking).
const live = new Map(); // '01' -> stats
for (const [d, recs] of [...byDistrict.entries()].sort()) {
  const cur = windowStats(recs, window12);
  if (cur.n >= MIN_TX_12M) live.set(d, cur);
  else console.log(`  skip D${d} (only ${cur.n} tx in 12m)`);
}

// Like-for-like tenure group for the trend line: freehold (and 999-/9999-year) in
// one group, leaseholds by the year their lease started, which tracks the
// building's age. URA writes e.g. "99 yrs lease commencing from 2012".
function tenureBand(tenure) {
  const t = String(tenure ?? '');
  if (/freehold|999/i.test(t)) return 'freehold';
  const y = t.match(/(19|20)\d{2}/);
  return y ? leaseBand(y[0]) : '?';
}

// Google truncates titles at roughly 60 characters. Long area names (Upper Bukit
// Timah, Upper Thomson) fall back to the D-number shorthand Singaporeans use.
function fitTitle(preferred, short) {
  const decoded = preferred.replace(/&amp;/g, '&');
  return decoded.length <= 60 ? preferred : short;
}

// The hub's two summary tables show all four columns on a phone without scrolling.
const HUB_TABLE_CSS = `
.condo-jumps{display:flex;align-items:center;flex-wrap:wrap;gap:4px 20px;margin:0 0 10px}
.condo-jumps a{display:inline-flex;align-items:center;min-height:44px;font-size:.92rem;font-weight:700;text-decoration:underline;text-underline-offset:3px}
.condo-jumps a:first-child{background:var(--navy);color:#fff;padding:0 15px;border-radius:10px;text-decoration:none}
.condo-jumps a:first-child:hover{text-decoration:underline}
.condo-jumps a:focus-visible{outline-color:var(--emerald-text)}
html.jt-theme-dark .condo-jumps a:first-child{background:var(--emerald-text);color:var(--emerald-ink)}
:is(#sizes,#regions,#districts,.town-grid .town-card){scroll-margin-block:88px}
.district-intro{max-width:680px;margin-bottom:14px;font-size:.95rem}
.district-intro a{font-weight:600}
.district-find input{scroll-margin-block:100px}
#project-results h3{margin:16px 0 4px;font-size:1.12rem}
#project-list a:is(:hover,:focus-visible)>strong{text-decoration:underline;text-underline-offset:3px}
#project-results>p{margin-bottom:12px;font-size:.88rem;color:var(--muted)}
#project-results .town-card{gap:4px}
#project-results .town-card>strong{font-size:1rem;line-height:1.35}
#project-results .town-card>span:not(.m){font-size:.84rem}
#project-results .town-card .m{padding-top:8px}
#project-results button,.project-offline button{min-height:44px;color:var(--emerald-text);font:inherit;font-weight:700;text-decoration:underline;text-underline-offset:3px;background:none;border:none;cursor:pointer}
#project-results button{margin-top:8px}
#project-results button:focus-visible,.project-offline button:focus-visible{outline:3px solid var(--emerald-text);outline-offset:3px}
#project-examples ul{padding-left:20px;margin:10px 0}
#project-examples li{margin-bottom:6px}
#project-examples li a{font-weight:700;text-decoration:underline}
@media(max-width:600px){
  .condo-jumps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr));max-width:24rem}
  .condo-jumps a{justify-content:center}
}
.median-guide{margin:0 0 16px;background:rgba(16,185,129,.06);border-radius:10px;padding:0 16px;font-size:.93rem}
.median-guide summary{padding:12px 0;color:var(--emerald-text);font-weight:700;cursor:pointer}
.median-guide summary:focus-visible{outline:3px solid var(--emerald-text);outline-offset:2px}
.median-guide p{margin:0;padding-bottom:12px}
.median-guide ul{padding-left:20px;margin:0 0 12px}
.median-guide li+li{margin-top:8px}
.median-guide a{font-weight:700;text-decoration:underline}
.district-find:not([hidden]){display:grid;gap:10px 14px;grid-template-columns:1fr 11rem 11rem auto;align-items:end;margin-bottom:16px}
.district-find .project-limit[hidden]{display:none}
.area-options:not([hidden]){display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0 0 18px}
.area-options p{width:100%;font-size:.92rem;margin:0}
.area-options :is(a,button){font:inherit;font-size:.92rem;font-weight:600;line-height:1.4;display:inline-flex;align-items:center;min-height:46px;max-width:100%;padding:8px 12px;border-radius:9px;border:1px solid currentColor;background:none;color:var(--emerald-text);text-decoration:none;cursor:pointer;overflow-wrap:anywhere}
.area-options :is(a,button):hover{text-decoration:underline}
.area-options :is(a,button):focus-visible{outline:3px solid currentColor;outline-offset:3px}
:is(.district-find,.size-pick) label{display:block;font-weight:700;font-size:.9rem;min-width:0}
:is(.district-find,.size-pick) :is(input,select,button){font:inherit;font-size:1rem;min-height:46px;line-height:1.4;border-radius:9px}
:is(.district-find,.size-pick) :is(input,select){width:100%;display:block;font-weight:400;padding:9px 11px;background:white;color:var(--navy);border:1px solid var(--muted);margin-top:4px}
:is(.district-find,.size-pick) select{height:max(46px,2.875em);text-overflow:ellipsis}
.district-find input::placeholder{color:var(--muted);opacity:1}
html.jt-theme-dark :is(.district-find,.size-pick) :is(input,select){border-color:#8696ac}
.district-find button{background:none;border:0;cursor:pointer;font-weight:700;color:var(--emerald-text);text-decoration:underline;padding:0 6px}
:is(.district-find,.size-pick) :is(input,select,button):focus-visible,.town-grid .town-card:focus-visible{outline:3px solid var(--emerald-text);outline-offset:3px}
:is(.district-find,.size-pick) [role=status]{font-size:.92rem;color:var(--muted);grid-column:1/-1}
#district-list,#project-list{grid-template-columns:repeat(auto-fill,minmax(min(100%,14.375rem),1fr))}
.town-grid .town-card[hidden]{display:none}
.town-grid .town-card{container-type:inline-size;display:flex;flex-direction:column;gap:12px}
.town-grid .t{display:flex;align-items:baseline;gap:10px;line-height:1.4}
.town-grid .code{flex:none;white-space:nowrap;font-size:.86rem;color:var(--emerald-text);background:rgba(16,185,129,.08);padding:4px 7px;border-radius:6px}
.town-grid .town-card .m{display:block;font-size:.91rem;margin-top:auto;line-height:1.55}
.town-grid .m strong{display:block;color:var(--navy);font-size:1.16rem;font-size:min(1.16rem,14cqi);font-variant-numeric:tabular-nums}
.town-grid a:hover .area{text-decoration:underline;text-underline-offset:3px}
@media(max-width:52rem){.district-find:not([hidden]){grid-template-columns:1fr 1fr auto}.district-find label:first-child{grid-column:1/-1}}
@media(max-width:33rem){.district-find:not([hidden]){grid-template-columns:minmax(0,1fr) auto}.district-find label:nth-child(2){grid-column:1/-1}}
@media(max-width:600px){main#main{padding-top:24px}main .eyebrow{letter-spacing:1px;margin-bottom:12px}.condo-jumps{gap:0 14px;margin:14px 0 6px}.condo-jumps a{font-size:.9rem}.condo-jumps a:first-child{padding:0 12px}.district-find:not([hidden]){column-gap:6px}.district-find button{font-size:.9rem}}
.tbl.fit,.size-compare{container-type:inline-size}
.tbl.fit table{min-width:0;font-variant-numeric:tabular-nums}
.tbl.fit tbody th{font-size:inherit;text-transform:none;letter-spacing:normal;color:inherit}
.tbl.fit tbody tr:last-child th{border-bottom:0}
html.jt-theme-dark .tbl.fit tbody th{background:transparent;color:#f8fafc}
.tbl.fit td{white-space:nowrap}
@container(max-width:34rem){
  .tbl.fit :is(table,tbody){display:block}
  .tbl.fit thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .tbl.fit tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 8px;padding:12px 14px;align-items:end}
  .tbl.fit tbody tr+tr{border-top:1px solid rgba(122,137,153,.32)}
  .tbl.fit tbody :is(th,td){padding:0;border:0;line-height:1.4;background:none}
  .tbl.fit tbody th,.tbl.fit td:nth-child(2){font-size:1rem;font-weight:700}
  .tbl.fit td:nth-child(3){text-align:left}
  .tbl.fit td::before{content:attr(data-label);content:attr(data-label) / "";display:block;white-space:normal;color:var(--muted);font-size:.8rem;font-weight:400}
}
@container(max-width:16rem){
  .tbl.fit tbody tr{grid-template-columns:1fr}
  .tbl.fit tbody td{text-align:left}
}
.size-compare{margin-top:24px;line-height:1.48}
.size-compare :is(h3,summary,a){scroll-margin-block:100px}
.size-compare h3{font-size:1.12rem}
.size-compare p{max-width:46rem;margin:8px 0 14px;font-size:.95rem}
.size-compare .src{font-size:.85rem;margin-top:14px}
.size-pick{margin-bottom:14px}
.size-pick :is(select,button){scroll-margin-block:100px}
.size-pick button{background:none;color:var(--emerald-text);border:1px solid currentColor;font-weight:700;cursor:pointer;padding:8px 14px}
.size-pick button:hover{text-decoration:underline}
#size-choice:not([hidden]){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:12px 16px;margin-top:12px}
.size-compare details{border-top:1px solid rgba(122,137,153,.4)}
.size-compare details:last-of-type{border-bottom:1px solid rgba(122,137,153,.4)}
.size-compare summary{cursor:pointer;font-weight:700;padding:14px 0;min-height:48px}
.size-compare summary::marker{color:var(--emerald-text)}
.size-compare summary span{display:inline-block;color:var(--muted);font-size:.88rem;font-weight:400;margin-left:.45rem}
.size-compare :is(summary,a):focus-visible{outline:2px solid var(--emerald-text);outline-offset:2px}
.size-compare ul{list-style:none;font-variant-numeric:tabular-nums}
.size-compare li a{display:grid;align-items:center;grid-template-columns:var(--size-columns,1fr 8rem 12rem);gap:4px 14px;padding:13px 0;font-size:.93rem;border-top:1px solid rgba(122,137,153,.26)}
.size-compare li a:hover{text-decoration:none;background:rgba(16,185,129,.06)}
.size-compare li span{font-weight:600;text-decoration:underline;text-underline-offset:3px}
.size-compare li strong{color:var(--navy);text-align:right}
html.jt-theme-dark .size-compare li strong{color:#f8fafc}
.size-compare li small{font-size:.88rem;text-align:right;color:var(--muted)}
.sizes-back{display:inline-flex;align-items:center;min-height:46px;text-decoration:underline}
@container(max-width:41rem){
  .size-compare details{--size-columns:minmax(0,1fr) auto}
  .size-compare li a{align-items:start}
  .size-compare li small{grid-column:1/-1;text-align:left}
}
@container(max-width:18rem){
  .size-compare details{--size-columns:1fr}
  .size-compare li strong{text-align:left}
}`;

// Text colours (JOE-472): --emerald (#10b981) is only 2.5:1 on the cream page, so
// links and the eyebrow use --emerald-text (#047857 light, #6ee7c1 dark, the
// JOE-461 tokens) and small grey text uses --muted (#6b6b6b, 5.1:1; #c1cad8 dark).
// Links inside running text are underlined so they do not rely on colour alone.
// Emerald stays for fills and focus rings; a filled emerald or WhatsApp-green
// button carries the dark --emerald-ink label.
function pageShell({ path: pagePath, titleTag, desc, h1, lede, body, breadcrumbName, extraSchema, waMessage, projectCount = 0 }) {
  const canonical = `${SITE}${pagePath}`;
  const wa = encodeURIComponent(waMessage);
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
  publisher: { '@type': 'RealEstateAgent', '@id': `${SITE}/#agent`, name: 'PropertySG', url: SITE + '/' },
  breadcrumb: {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Condo Prices by District', item: SITE + '/condo-prices/' },
      ...(breadcrumbName ? [{ '@type': 'ListItem', position: 3, name: breadcrumbName, item: canonical }] : []),
    ],
  },
}, null, 1)}
</script>
${extraSchema ? `<script type="application/ld+json">
${JSON.stringify({ '@context': 'https://schema.org', '@graph': extraSchema }, null, 1)}
</script>
` : ''}<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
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
.faq{margin-top:8px}
.faq-item{border:1px solid rgba(11,30,63,0.12);border-radius:10px;padding:12px 16px;margin-bottom:10px;background:#fff}
.faq-item summary{cursor:pointer;font-weight:600;color:var(--navy)}
.faq-item summary:focus-visible{outline:2px solid var(--emerald);outline-offset:2px}
.faq-item p{margin-top:8px;color:#444}${breadcrumbName ? SELLER_BLOCK_CSS : HUB_TABLE_CSS}
table{width:100%;border-collapse:collapse;font-size:0.88rem;min-width:520px}
th{font-size:0.7rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);text-align:left;padding:12px 16px;border-bottom:1px solid rgba(11,30,63,0.08)}
td{padding:11px 16px;border-bottom:1px solid rgba(11,30,63,0.05)}
tr:last-child td{border-bottom:none}
td:nth-child(n+2),th:nth-child(n+2){text-align:right}
.ptbl table{min-width:720px}
.ptbl td:nth-child(-n+3),.ptbl th:nth-child(-n+3){text-align:left}
.more{margin-top:10px}
.more summary{cursor:pointer;font-weight:600;color:var(--navy);padding:8px 0}
.more summary:focus-visible{outline:2px solid var(--emerald);outline-offset:2px}
.more .tbl{margin-top:8px}
.launches{list-style:none}
.launches li{padding:7px 0;border-bottom:1px solid rgba(11,30,63,0.06)}
.launches li:last-child{border-bottom:none}
.launches .m{font-size:0.85rem;color:#555}
.fresh{font-weight:600;color:#555}
.town-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.town-card{background:#fff;border:1px solid rgba(11,30,63,0.08);border-radius:12px;padding:16px 18px;display:block;color:inherit}
.town-card:hover{border-color:rgba(16,185,129,0.4);text-decoration:none}
.town-card .t{font-weight:700;color:var(--navy)}
.town-card .m{font-size:0.82rem;color:var(--muted);margin-top:3px}
.nearby{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}
.nearby a{display:inline-block;background:#fff;border:1px solid rgba(11,30,63,0.12);border-radius:100px;padding:9px 16px;font-size:0.85rem;font-weight:600;color:var(--navy)}
.nearby a:hover{border-color:rgba(16,185,129,0.5);text-decoration:none}
.cta{background:linear-gradient(135deg,var(--navy),var(--navy-2));border-radius:16px;color:#fff;padding:28px;margin-top:40px}
.cta h2{color:#fff;margin:0 0 8px}
.cta p{color:rgba(255,255,255,0.85);max-width:560px;margin-bottom:16px}
.cta .btns{display:flex;gap:10px;flex-wrap:wrap}
.cta a.primary{background:#25D366;color:var(--emerald-ink);font-weight:700;padding:12px 22px;border-radius:10px}
.cta a.secondary{border:1px solid rgba(255,255,255,0.35);color:#fff;font-weight:600;padding:12px 22px;border-radius:10px}
@media(max-width:600px){.cta .btns a{display:block;width:100%;text-align:center}}
footer{max-width:1000px;margin:0 auto;padding:0 24px 40px;font-size:0.78rem;color:var(--muted)}
a:focus-visible{outline:2px solid var(--emerald);outline-offset:3px;border-radius:4px}
</style>${breadcrumbName ? projectAssets : ''}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath })}
<main id="main" tabindex="-1">
  <div class="eyebrow">${breadcrumbName ? 'Official URA caveat data · Updated monthly' : 'URA resale data · Monthly'}</div>
  <h1>${h1}</h1>
  <p class="lede">${lede}</p>${breadcrumbName ? projectLinks(projectCount) : `
  <nav class="condo-jumps" aria-label="Compare condo prices">
    <a href="#districts">Find a condo</a>
    <a href="#sizes">By size</a>
    <a href="#regions">By region</a>
    <a href="/valuation.html?propType=Condo%20%2F%20Apartment">Value my condo</a>
  </nav>`}
  <p class="src"><span class="fresh">Data to ${monthLabel(generatedAt)} (URA) · updated ${dateLabel(today)}</span><br>Source: <a href="https://eservice.ura.gov.sg/property-market-information/pmiResidentialTransactionSearch" rel="noopener">URA private residential caveats</a>${breadcrumbName ? ` (PMI_Resi_Transaction) · latest full month ${generatedAt} · resale condominiums and apartments only, single-unit deals · figures use the last 12 months unless stated.` : ' for single-unit resales.'} Medians calculated by <a href="/about-joe/">Joe Tay</a>, ERA, CEA R009618D.</p>
${body}
  <div class="cta">
    <h2>${breadcrumbName ? 'Thinking of selling — or hunting in this district?' : 'Thinking of selling, or choosing a district?'}</h2>
    <p>Medians are district-wide. Your project, floor and facing move the number — WhatsApp me for a considered view within 24 hours, or work out the buy-side costs first.</p>
    <div class="btns">
      <a class="primary" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-condo" onclick="if(typeof gtag==='function')gtag('event','whatsapp_cta_click',{cta_location:'condo-prices',district:'${breadcrumbName ? esc(breadcrumbName) : 'hub'}'});">WhatsApp Joe →</a>
      <a class="secondary" href="/valuation.html">Get a free valuation</a>
      <a class="secondary" href="/stamp-duty-calculator/">Work out stamp duty</a>
    </div>
  </div>
</main>
<footer>\n${siteFooterHtml()}
  <p>Based on caveat data from the <a href="https://eservice.ura.gov.sg/maps/api/" target="_blank" rel="noopener">URA Data Service</a> (PMI_Resi_Transaction), © Urban Redevelopment Authority. Medians are indicative, not a valuation. PropertySG · Joe Tay, Division Director · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · CEA Reg. No. R009618D.</p>
</footer>
</body>
</html>
`;
}

// ── District pages ──
// New launches are joined read-only from the launch catalogue, and only those
// with a generated page are linked.
const launchesByDistrict = new Map();
for (const p of JSON.parse(fs.readFileSync('new-launches/projects.json', 'utf8')).projects ?? []) {
  if (!fs.existsSync(path.join('new-launches', `${p.slug}.html`))) continue;
  const key = String(p.district ?? '').replace(/^D/, '');
  if (!launchesByDistrict.has(key)) launchesByDistrict.set(key, []);
  launchesByDistrict.get(key).push(p);
}

const indexRows = [];
const projectRecords = [];
for (const [d, cur] of live) {
  const recs = byDistrict.get(d);
  // Like for like: the same unit sizes and tenures compared with themselves.
  // See likeForLikeChange() in scripts/lib/value-card.mjs.
  const likeForLike = {
    monthOf: (r) => toYearMonth(r.contractDate),
    psfOf: psf,
    stratumOf: (r) => `${bandFor(r)?.label}|${tenureBand(r.tenure)}`,
  };
  const yoy = likeForLikeChange(window12, prior12, recs, likeForLike);
  const areaName = DISTRICTS[d];
  const dn = Number(d);
  const canonical = `${SITE}/condo-prices/d${d}/`;

  const sizes = sizeGroups(cur.inWin, MIN_SIZE_SALES);
  const bandRows = sizes.map(g => [g.label, money(g.med), psfMoney(g.psf), g.n]);

  const latest = cur.inWin
    .sort((a, b) => toYearMonth(b.contractDate).localeCompare(toYearMonth(a.contractDate)) || Number(b.price) - Number(a.price))
    .slice(0, 10)
    .map((r) => [
      r.project, money(Number(r.price)), `${Math.round(Number(r.area) * SQM_TO_SQFT).toLocaleString('en-SG')} sqft`,
      r.floorRange ?? '—', monthLabel(toYearMonth(r.contractDate)),
    ]);

  // adjacent live districts by number, three on each side max, capped at 6
  const nearby = [...live.keys()].filter((x) => x !== d)
    .sort((a, b) => Math.abs(Number(a) - dn) - Math.abs(Number(b) - dn))
    .slice(0, 6)
    .map((x) => `    <a href="/condo-prices/d${x}/">D${Number(x)} · ${esc(DISTRICTS[x].split(',')[0])}</a>`)
    .join('\n');

  const minSales = minProjectSales(cur.n);
  const projectList = projectRows(cur.inWin, minSales);
  projectRecords.push(...projectList.map(p => projectRecord(d, p)));
  const split = tenureSplit(cur.inWin);
  const extraSchema = buildDistrictSchema({
    d, areaName, canonical, generatedAt, window12, cur, yoy,
    projects: projectList, minSales, split, dateModified: today,
  });

  const projectSection = projectSectionHtml({
    dn, minSales, generatedAt,
    comparison: projectComparison(dn, monthLabel(generatedAt), projectList),
    rows: projectList.map(p => ({
      id: p.id,
      cells: [p.project, p.street || '—', p.tenure, p.n, psfMoney(p.psf), money(p.med), p.latest ? monthLabel(p.latest) : '—'],
    })),
  });

  const tenures = split.shown ? [
    ['Freehold, 999-year or 9,999-year', money(split.freehold.med), psfMoney(split.freehold.psf), split.freehold.n],
    ['99-year leasehold', money(split.leasehold.med), psfMoney(split.leasehold.psf), split.leasehold.n],
  ] : [];

  const launches = launchesByDistrict.get(d) ?? [];
  const launchSection = launches.length ? `
  <h2>New launches in District ${dn}</h2>
  <ul class="launches">
${launches.map((p) => `    <li><a href="/new-launches/${p.slug}.html">${esc(p.name)}</a> <span class="m">· ${esc(launchDetail(p))}</span></li>`).join('\n')}
  </ul>` : '';

  const towns = hdbTownsForDistrict(d).filter((t) => fs.existsSync(path.join('hdb-prices', t.slug, 'index.html')));
  const townSection = towns.length ? `
  <h2>Nearby HDB towns</h2>
  <p class="src" style="margin-bottom:6px">Upgrading from an HDB flat? These towns have HDB estates inside District ${dn}'s postal sectors.</p>
  <div class="nearby">
${towns.map((t) => `    <a href="/hdb-prices/${t.slug}/">${esc(t.name)} HDB resale prices</a>`).join('\n')}
  </div>` : '';

  const series = rollingPsfSeries(window12, recs, { ...likeForLike, level: cur.psf });
  const body = `${valueCardHtml({
    heading: `Typical condo resale price in District ${dn}`,
    prices: cur.inWin.map((r) => Number(r.price)),
    med: cur.med,
    psf: cur.psf,
    n: cur.n,
    yoy,
    latestFullMonth: generatedAt,
    scope: 'resale condos and apartments',
    series,
    mixNote: 'Weighted to the year’s mix of unit sizes and tenures, so a run of bigger or newer units selling does not show up as a price rise.',
  })}
${condoSellerBlockHtml({ dn, area: areaName.split(',')[0], hasProjects: projectList.length > 0 })}
${districtBreakdown({ bands: bandRows, tenures, generatedAt })}${projectSection}
${recentDistrictSales(dn, latest, projectList)}${launchSection}${townSection}
  <h2>Nearby districts</h2>
  <div class="nearby">
${nearby}
  </div>
  <p class="src" style="margin-top:18px">Buying an HDB instead? See <a href="/hdb-prices/">HDB prices by town</a>. For a condo, use your bank’s quote to <a href="/calculator/#repaymentPanel">estimate monthly repayments</a>. Use the <a href="/stamp-duty-calculator/">stamp duty calculator</a> or look up terms in the <a href="/glossary/">glossary</a>. Back to <a href="/condo-prices/">all districts</a>.</p>
${faqHtml(extraSchema[1], esc)}`;

  fs.mkdirSync(`${OUT}/d${d}`, { recursive: true });
  fs.writeFileSync(`${OUT}/d${d}/index.html`, pageShell({
    path: `/condo-prices/d${d}/`,
    titleTag: fitTitle(`District ${dn} Condo Resale Prices — ${esc(areaName.split(',')[0])} | PropertySG`, `D${dn} Condo Resale Prices — ${esc(areaName.split(',')[0])} | PropertySG`),
    desc: esc(districtDescription({ dn, area: areaName.split(',')[0], med: cur.med, psf: cur.psf, n: cur.n, hasProjects: projectList.length > 0 })),
    h1: `District ${dn} condo resale prices`,
    lede: `${areaName}.`,
    projectCount: projectList.length,
    body,
    breadcrumbName: `District ${dn}`,
    extraSchema,
    waMessage: `Hi Joe, I'm looking at District ${dn} (${areaName.split(',')[0]}) condos — can you share your read on the market?`,
  }));
  indexRows.push({ d, dn, areaName, med: cur.med, psf: cur.psf, n: cur.n, sizes });
}

// ── Hub ──
const grid = indexRows
  .map((r) => `    <a class="town-card" href="/condo-prices/d${r.d}/" data-district="${r.dn}" data-price="${Math.round(r.med)}" data-psf="${Math.round(r.psf)}" data-sales="${r.n}">
      <span class="t"><span class="code">D${r.d}</span> <span class="area">${esc(r.areaName)}</span></span>
      <span class="m"><strong>${money(r.med)} median</strong> ${psfMoney(r.psf)} psf · ${r.n.toLocaleString('en-SG')} sales</span>
    </a>`)
  .join('\n');
// Singapore-wide figures (JOE-504): people search "condo price singapore", and
// the hub used to list districts without ever saying what a condo costs here.
const sg = singaporeSummary(rows, window12);
if (sg.regions.length !== 3 || sg.sizes.length !== SIZE_BANDS.length) {
  throw new Error(`hub summary is incomplete (${sg.regions.length} regions, ${sg.sizes.length} size bands) — check URA's marketSegment field`);
}
const sgLikeForLike = {
  monthOf: (r) => toYearMonth(r.contractDate),
  psfOf: psf,
  stratumOf: (r) => `${r.marketSegment}|${bandFor(r)?.label}|${tenureBand(r.tenure)}`,
};
const sgPrices = sg.inWin.map((r) => Number(r.price));
const toThousand = (v) => money(Math.round(v / 1000) * 1000);
const sgCard = valueCardHtml({
  heading: 'Typical condo resale price in Singapore',
  prices: sgPrices,
  med: sg.med,
  psf: sg.psf,
  n: sg.n,
  yoy: likeForLikeChange(window12, prior12, rows, sgLikeForLike),
  latestFullMonth: generatedAt,
  scope: 'resale condos and apartments in every district. New sales and executive condominiums are not included',
  series: rollingPsfSeries(window12, rows, { ...sgLikeForLike, level: sg.psf }),
  mixNote: 'Weighted to the year’s mix of regions, unit sizes and tenures, so a run of bigger or newer units selling does not show up as a price rise.',
});
const summaryTable = (firstHeading, groups, headingId) => `<div class="tbl fit"><table role="table" aria-labelledby="${headingId}">
    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">${firstHeading}</th><th scope="col" role="columnheader">Median price</th><th scope="col" role="columnheader">Median per sq ft</th><th scope="col" role="columnheader">Sales</th></tr></thead>
    <tbody role="rowgroup">
${groups.map((g) => `      <tr role="row"><th role="rowheader" scope="row">${esc(g.label)}</th><td role="cell" data-label="Median price">${money(g.med)}</td><td role="cell" data-label="Median per sq ft">${psfMoney(g.psf)}</td><td role="cell" data-label="Sales">${g.n.toLocaleString('en-SG')}</td></tr>`).join('\n')}
    </tbody>
  </table></div>`;
const byMedian = [...indexRows].sort((a, b) => b.med - a.med);
const byPsf = [...indexRows].sort((a, b) => b.psf - a.psf);
const districtName = (r) => `District ${r.dn} (${r.areaName.split(',')[0]})`;
const districtLink = (r) => `<a href="/condo-prices/d${r.d}/">${esc(districtName(r))}</a>`;
const lowest = byMedian.at(-1);
const lowestPsf = byPsf.at(-1);
const comparison = lowest.d === lowestPsf.d
  ? `${districtLink(lowest)} had both the lowest median price (${money(lowest.med)}) and the lowest median price per square foot (${psfMoney(lowest.psf)}).`
  : `${districtLink(lowest)} had the lowest median price at ${money(lowest.med)}. ${districtLink(lowestPsf)} had the lowest median price per square foot at ${psfMoney(lowestPsf.psf)}.`;
const directory = projectIndex(generatedAt, projectRecords, indexRows);
const medians = projectMedians(directory, monthLabel(generatedAt), esc);
const hubSchemaFaq = {
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'How much does a condo cost in Singapore?',
      acceptedAnswer: { '@type': 'Answer', text: `A resale condo or apartment in Singapore sold for a median ${money(sg.med)}, or ${psfMoney(sg.psf)} per square foot, in the 12 months to ${monthLabel(generatedAt)}. Half of the ${sg.n.toLocaleString('en-SG')} sales were between ${toThousand(quantile(sgPrices, 0.25))} and ${toThousand(quantile(sgPrices, 0.75))}. New sales and executive condominiums are not included.` },
    },
    {
      '@type': 'Question',
      name: 'Which district has the cheapest condos in Singapore?',
      acceptedAnswer: { '@type': 'Answer', text: `Among districts with at least ${MIN_TX_12M} resales in the 12 months to ${monthLabel(generatedAt)}, ${districtName(byMedian.at(-1))} had the lowest median price at ${money(byMedian.at(-1).med)}, and ${byPsf.at(-1).d === byMedian.at(-1).d ? 'it also had' : `${districtName(byPsf.at(-1))} had`} the lowest median per square foot at ${psfMoney(byPsf.at(-1).psf)}. Medians are not adjusted for unit size, age or tenure.` },
    },
    {
      '@type': 'Question',
      name: 'Where does this condo price data come from?',
      acceptedAnswer: { '@type': 'Answer', text: "The Urban Redevelopment Authority's caveat records (PMI_Resi_Transaction), covering resale condominiums and apartments. Caveats are lodged on actual purchases, so every figure reflects a real transaction." },
    },
    {
      '@type': 'Question',
      name: 'Which district has the highest median condo resale price?',
      acceptedAnswer: { '@type': 'Answer', text: `${districtName(byMedian[0])}, with a 12-month median of ${money(byMedian[0].med)}.` },
    },
    {
      '@type': 'Question',
      name: 'Why is my district not listed?',
      acceptedAnswer: { '@type': 'Answer', text: `Districts with fewer than ${MIN_TX_12M} resale caveats in the last 12 months are left out — a median computed from a handful of sales would mislead more than it informs.` },
    },
  ],
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/projects.json`, JSON.stringify(directory) + '\n');
fs.writeFileSync(`${OUT}/index.html`, pageShell({
  path: '/condo-prices/',
  titleTag: 'Singapore Condo Resale Prices by District | PropertySG',
  desc: `Singapore condo resale prices: median ${money(sg.med)}, ${psfMoney(sg.psf)} psf, from ${sg.n.toLocaleString('en-SG')} URA caveats in 12 months. Compare by project, size and district.`,
  h1: 'Singapore condo resale prices by project and district',
  lede: `A resale condo in Singapore sold for a median ${money(sg.med)} in the 12 months to ${monthLabel(generatedAt)}. The median price per square foot (psf) was ${psfMoney(sg.psf)} across ${sg.n.toLocaleString('en-SG')} condo and apartment resales.`,
  body: `${sgCard}
  <h2 id="sizes" tabindex="-1">Condo prices by size</h2>
  ${summaryTable('Size', sg.sizes, 'sizes')}${districtSizes({ districts: indexRows, national: sg, month: monthLabel(generatedAt), minimum: MIN_TX_12M, perSize: MIN_SIZE_SALES, esc })}
  <h2 id="regions" tabindex="-1">Condo prices by region</h2>
  ${summaryTable('Region', sg.regions, 'regions')}
  <p class="src" style="margin:8px 0 0">Regions are URA’s market segments. The medians are not adjusted for unit size, age or tenure.</p>
  <h2 id="districts" tabindex="-1">Search condo resale prices</h2>
  <p class="district-intro">Among the ${indexRows.length} districts with at least ${MIN_TX_12M} resales in the 12 months to ${monthLabel(generatedAt)}, ${comparison}</p>
  ${medians.guide}
  <div class="district-find" role="search" aria-label="Condo prices" data-minimum="${MIN_TX_12M}" data-period="${generatedAt}" data-projects="${directory.projects.length}" hidden>
    <label><span class="search-prompt">Project, street, area or district</span>
      <input type="search" placeholder="e.g. The Scala, Punggol or D19" autocomplete="off" spellcheck="false" maxlength="100" aria-controls="district-list project-list">
    </label>
    <label>Sort by
      <select aria-controls="district-list project-list">
        <option value="district">District number</option>
        <option value="price">Lowest price</option>
        <option value="psf">Lowest $psf</option>
        <option value="sales">Most sales</option>
      </select>
    </label>
    ${medians.field}
    <button type="button">Reset</button>
    <p role="status" aria-atomic="true"></p>
  </div>
  <div class="area-options" role="group" aria-label="Search the whole district" hidden></div>
  <div class="town-grid" id="district-list">\n${grid}\n  </div>
  <div id="project-results" hidden>
    <h3>Matching projects</h3>
    <p>12 months to ${monthLabel(generatedAt)}. Select for tenure and last sale.</p>
    <div class="town-grid" id="project-list"></div>
    <button type="button" hidden>Show more projects</button>
  </div>
  <p class="project-offline" hidden>Project search is unavailable. Reset to browse districts or <button type="button">retry project search</button>.</p>${projectHighlights(directory, monthLabel(generatedAt), esc)}
  <script type="module" src="/assets/condo-districts.mjs"></script>\n${faqHtml(hubSchemaFaq, esc)}`,
  breadcrumbName: null,
  extraSchema: [hubSchemaFaq],
  waMessage: "Hi Joe, I'm comparing condo districts — can you help me shortlist?",
}));

// ── Sitemap managed block ──
let sm = fs.readFileSync('sitemap.xml', 'utf8');
sm = sm.replace(/  <!-- condo-prices:start -->[\s\S]*?<!-- condo-prices:end -->\n/g, '');
const entries = ['/condo-prices/', ...indexRows.map((r) => `/condo-prices/d${r.d}/`)]
  .map((p) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>`)
  .join('\n');
sm = sm.replace('</urlset>', `  <!-- condo-prices:start -->\n${entries}\n  <!-- condo-prices:end -->\n</urlset>`);
fs.writeFileSync('sitemap.xml', sm);

console.log(`Generated ${indexRows.length} district pages + index; sitemap updated.`);
