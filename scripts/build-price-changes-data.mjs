#!/usr/bin/env node
// Compare calendar years 2026 and 2025 across all HDB towns. Keep the
// November snapshot at its original CSV address for earlier citations.
//   scripts/content/hdb-price-changes-2026.json   (read by the page generator)
//   assets/data/hdb-resale-price-changes-by-town-2026-calendar-year.csv   (public download)
//
//   node scripts/build-price-changes-data.mjs <hdb-cache.json>
//
// The cache is the raw data.gov.sg payload that
// `generate-estate-pages.mjs --cache <file>` saves. Run by hand: the page is a
// fixed report on one period, not a live figure.
//
// Three measures, because they disagree and the reader should see why:
//   plain    change in the median price of whatever sold
//   similar  same flat types and lease ages compared with themselves (the
//            likeForLikeChange() figure the town pages carry)
//   street   as above, but only within the same street

import fs from 'node:fs';
import { likeForLikeChange, leaseBand, shiftMonth } from './lib/value-card.mjs';

const LAST = '2026-12';
const CHECKED = '2027-01-01';
const cache = process.argv[2];
if (!cache) { console.error('Usage: node scripts/build-price-changes-data.mjs <hdb-cache.json>'); process.exit(1); }
const all = JSON.parse(fs.readFileSync(cache, 'utf8'));

const current = Array.from({ length: 12 }, (_, i) => shiftMonth(LAST, -i));
const prior = Array.from({ length: 12 }, (_, i) => shiftMonth(LAST, -12 - i));
const inCurrent = (r) => current.includes(r.month);
const inPrior = (r) => prior.includes(r.month);
const months = new Set(all.map((r) => r.month));
for (const m of [...current, ...prior]) if (!months.has(m)) throw new Error(`no sales for ${m}: the cache does not cover both years`);

const price = (r) => Number(r.resale_price);
const median = (values) => {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const title = (s) => s.toLowerCase().replace(/(^|[\s/])\w/g, (c) => c.toUpperCase());
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10 + 0);
const base = { monthOf: (r) => r.month, psfOf: (r) => price(r) / (Number(r.floor_area_sqm) * 10.7639) };
const similar = (r) => `${r.flat_type}|${leaseBand(r.lease_commence_date)}`;
const pct = (now, before) => round1(((now - before) / before) * 100);

const towns = [...new Set(all.map((r) => r.town))].map((town) => {
  const rows = all.filter((r) => r.town === town);
  const now = rows.filter(inCurrent);
  const before = rows.filter(inPrior);
  return {
    town: title(town),
    slug: town.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    sales: now.length,
    salesBefore: before.length,
    median: median(now.map(price)),
    medianBefore: median(before.map(price)),
    plain: pct(median(now.map(price)), median(before.map(price))),
    similar: round1(likeForLikeChange(current, prior, rows, { ...base, stratumOf: similar })),
    street: round1(likeForLikeChange(current, prior, rows, {
      ...base, stratumOf: (r) => `${r.street_name}|${similar(r)}`, minStratum: 3, minCoverage: 0.5,
    })),
    million: now.filter((r) => price(r) >= 1e6).length,
  };
}).sort((a, b) => b.similar - a.similar || a.town.localeCompare(b.town));

// Rank the figures readers can compare at one decimal place. Ties take
// the same rank, followed by the next position in the full list.
for (const t of towns) {
  if (t.similar == null) throw new Error(`Insufficient comparable sales in ${t.town}`);
  t.rank = towns.findIndex((other) => other.similar === t.similar) + 1;
}

const nowAll = all.filter(inCurrent);
const beforeAll = all.filter(inPrior);
const national = (rows) => round1(likeForLikeChange(current, prior, rows, { ...base, stratumOf: (r) => `${r.town}|${similar(r)}` }));
const million = (rows) => rows.filter((r) => price(r) >= 1e6).length;
const oldLease = (rows) => rows.filter((r) => r.town === 'CENTRAL AREA' && Number(r.lease_commence_date) < 1980).length;
const data = {
  period: { from: current.at(-1), to: current[0], priorFrom: prior.at(-1), priorTo: prior[0], checked: CHECKED },
  national: {
    sales: nowAll.length, salesBefore: beforeAll.length,
    median: median(nowAll.map(price)), medianBefore: median(beforeAll.map(price)),
    similar: national(all), million: million(nowAll), millionBefore: million(beforeAll),
    byType: Object.fromEntries(['2 ROOM', '3 ROOM', '4 ROOM', '5 ROOM', 'EXECUTIVE'].map((t) => [t, national(all.filter((r) => r.flat_type === t))])),
  },
  centralAreaPre1980: { now: oldLease(nowAll), before: oldLease(beforeAll) },
  towns,
};
fs.writeFileSync('scripts/content/hdb-price-changes-2026.json', `${JSON.stringify(data, null, 2)}\n`);
fs.writeFileSync('assets/data/hdb-resale-price-changes-by-town-2026-calendar-year.csv', [
  'town,sales_jan2026_dec2026,sales_jan2025_dec2025,median_price_jan2026_dec2026,median_price_jan2025_dec2025,plain_median_change_pct,similar_flats_change_pct,same_street_change_pct,sales_at_or_above_1m,rank_by_similar_flats_change',
  ...towns.map((t) => [t.town, t.sales, t.salesBefore, t.median, t.medianBefore, t.plain, t.similar, t.street ?? '', t.million, t.rank].join(',')),
].join('\n') + '\n');
console.log(JSON.stringify(data.national), JSON.stringify(data.centralAreaPre1980));
