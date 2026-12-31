import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  isCondoResale, toYearMonth, windowStats, sizeGroups, median, psf, bandFor, SQM_TO_SQFT,
  tenureLabel, tenureKind, minProjectSales, projectAnchor, projectRows, tenureSplit,
  trimSentence, districtDescription, monthLabel, dateLabel, launchDetail, singaporeSummary, REGIONS, SIZE_BANDS,
} from '../scripts/lib/condo-stats.mjs';
import { DISTRICTS } from '../scripts/lib/condo-districts.mjs';
import { districtOptions, findDistricts, findProjects, sizeSelection, validDirectory } from '../assets/condo-districts.mjs';
import { compareCondo, condoDirectory, districtComparison } from '../assets/condo-valuation.mjs';
import { projectRecord, projectIndex, projectMedians, projectHighlights, districtSizes } from '../scripts/lib/condo-directory.mjs';
import { projectMatcher } from '../assets/condo-projects.mjs';
import { projectAssets, projectLinks, projectSectionHtml, districtTable, districtBreakdown, recentDistrictSales } from '../scripts/lib/condo-projects.mjs';
import { projectFaqs, tenureFaq, buildDistrictSchema } from '../scripts/lib/condo-schema.mjs';
import { POSTAL_SECTORS, DISTRICT_TOWNS, hdbTownsForDistrict } from '../scripts/lib/district-town-map.mjs';

// The condo pages show money figures a live buyer or seller may act on, built
// from URA caveat rows. These tests pin the population rules (what counts as a
// "condo resale") and the money math, network-free.

const row = (over = {}) => ({
  propertyType: 'Condominium', typeOfSale: '3', noOfUnits: '1',
  price: '1500000', area: '85', contractDate: '0726', district: '15', ...over,
});

test('population: condo/apartment resale, single-unit only', () => {
  assert.ok(isCondoResale(row()));
  assert.ok(isCondoResale(row({ propertyType: 'Apartment' })));
  // exclusions, each for a stated reason
  assert.ok(!isCondoResale(row({ propertyType: 'Executive Condominium' })), 'EC is HDB-adjacent');
  assert.ok(!isCondoResale(row({ propertyType: 'Terrace' })), 'landed is not condo prices');
  assert.ok(!isCondoResale(row({ typeOfSale: '1' })), 'new sales belong to the launches cluster');
  assert.ok(!isCondoResale(row({ typeOfSale: '2' })), 'sub sales excluded');
  assert.ok(!isCondoResale(row({ noOfUnits: '3' })), 'bulk deals would move a median');
  assert.ok(!isCondoResale(row({ price: '0' })));
  assert.ok(!isCondoResale(row({ area: '0' })));
});

test('URA contractDate MMYY converts to YYYY-MM', () => {
  assert.equal(toYearMonth('0726'), '2026-07');
  assert.equal(toYearMonth('1221'), '2021-12');
  assert.equal(toYearMonth('bad'), null);
  assert.equal(toYearMonth(undefined), null);
});

test('psf converts sqm at the exact factor shared with the estate pages', () => {
  assert.equal(SQM_TO_SQFT, 10.7639);
  // $1.5m for 85 sqm = 914.9 sqft → $1,639.55 psf
  assert.ok(Math.abs(psf(row()) - 1500000 / (85 * 10.7639)) < 1e-9);
});

test('window stats: median over the window months only', () => {
  const rows = [
    row({ price: '1000000', contractDate: '0726' }),
    row({ price: '2000000', contractDate: '0626' }),
    row({ price: '9000000', contractDate: '0120' }), // outside window
  ];
  const s = windowStats(rows, ['2026-07', '2026-06']);
  assert.equal(s.n, 2);
  assert.equal(s.med, 1500000);
  assert.equal(median([]), null, 'no data must be null, never zero');
});

test('size bands are contiguous and every row lands in exactly one', () => {
  assert.equal(bandFor(row({ area: '60' })).label, 'Up to 700 sqft');       // 645 sqft
  assert.equal(bandFor(row({ area: '85' })).label, '701–1,000 sqft');       // 915 sqft
  assert.equal(bandFor(row({ area: '120' })).label, '1,001–1,400 sqft');    // 1,292 sqft
  assert.equal(bandFor(row({ area: '200' })).label, 'Above 1,400 sqft');    // 2,153 sqft
});

test('district table covers all 28 postal districts with names', () => {
  assert.equal(Object.keys(DISTRICTS).length, 28);
  for (let i = 1; i <= 28; i++) {
    const key = String(i).padStart(2, '0');
    assert.ok(DISTRICTS[key]?.length > 3, `D${key} missing`);
  }
});

// ── District page builders (WS2): synthetic rows only, no URA key ──

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEASE = (y) => `99 yrs lease commencing from ${y}`;
const sale = (project, over = {}) => row({ project, street: `${project} Road`, tenure: 'Freehold', ...over });

test('tenure: URA wording shortened for the table and grouped for the split', () => {
  assert.equal(tenureLabel('Freehold'), 'Freehold');
  assert.equal(tenureLabel(LEASE(2012)), '99 yrs from 2012');
  assert.equal(tenureLabel('999 yrs lease commencing from 1885'), '999 yrs from 1885');
  assert.equal(tenureLabel('NA'), 'NA', 'unknown wording is shown as URA wrote it');
  assert.equal(tenureLabel(undefined), '—');
  assert.equal(tenureKind('Freehold'), 'freehold');
  assert.equal(tenureKind('999 yrs lease commencing from 1885'), 'freehold');
  assert.equal(tenureKind('9999 yrs lease commencing from 1826'), 'freehold', 'counted with freehold, as tenureBand does');
  assert.equal(tenureLabel('9999 yrs lease commencing from 1826'), '9999 yrs from 1826');
  assert.equal(tenureKind(LEASE(2012)), 'leasehold');
  assert.equal(tenureKind('103 yrs lease commencing from 1996'), 'other');
  assert.equal(tenureKind(''), null);
});

test('sales without a project name count in market figures but never rank as a development', () => {
  const sales = [
    ...['RESIDENTIAL APARTMENTS', ' Residential  Apartments ', '', undefined].flatMap(name => [
      sale(name, { price: '900000', street: 'One Street' }), sale(name, { price: '900000', street: 'Other Street' }),
    ]),
    sale('Park Residential Apartments'), sale('Park Residential Apartments'),
    sale('Upper Court', { price: '2100000' }), sale('Upper Court', { price: '2100000' }),
  ];
  const months = ['2026-07'];
  const district = windowStats(sales, months);
  assert.equal(district.n, 12);
  assert.equal(district.med, 900000);
  assert.equal(singaporeSummary(sales, months).n, 12);
  const projects = projectRows(district.inWin, 2);
  assert.deepEqual(projects.map(p => p.project).sort(), ['Park Residential Apartments', 'Upper Court']);
  const [, low] = projectFaqs({ dn: 12, projects, minSales: 2, generatedAt: months[0] });
  assert.match(low.acceptedAnswer.text, /Park Residential Apartments had the lowest median/);
  const html = districtTable('sales', [['RESIDENTIAL APARTMENTS', '$900,000', '700 sqft', '01-05', 'Jul 2026']]);
  assert.match(html, />Project name unavailable<\/th>/);
  assert.ok(html.includes('$900,000') && !html.includes('href='));
});

test('project rows: grouped by project, floored, sorted by sales, unique anchors', () => {
  const rows = [
    sale('Alpha Residences', { price: '1000000', contractDate: '0326' }),
    sale('Alpha Residences', { price: '2000000', contractDate: '0726' }),
    sale('Alpha Residences', { price: '1500000', contractDate: '0526', tenure: LEASE(2010) }),
    sale('Beta Court', { price: '3000000', area: '100' }),
    sale('Beta Court', { price: '3200000', area: '100', contractDate: '0826' }),
    sale('Gamma', { price: '900000' }), // one sale: under the floor
  ];
  const out = projectRows(rows, 2);
  assert.deepEqual(out.map((p) => p.project), ['Alpha Residences', 'Beta Court']);
  const [alpha, beta] = out;
  assert.equal(alpha.n, 3);
  assert.equal(alpha.med, 1500000);
  assert.equal(alpha.latest, '2026-07');
  assert.equal(alpha.tenure, 'Freehold', 'most common tenure wins');
  assert.equal(alpha.street, 'Alpha Residences Road');
  assert.equal(alpha.id, 'p-alpha-residences');
  assert.equal(beta.latest, '2026-08');
  assert.ok(Math.abs(beta.psf - 3100000 / (100 * SQM_TO_SQFT)) < 1e-9);
  assert.equal(projectRows(rows, 3).length, 1, 'floor of 3 keeps only Alpha');
  // two URA projects whose names slug the same still get distinct anchors
  const clash = projectRows([sale('The Tre-Ver'), sale('The Tre-Ver'), sale('THE TRE VER', { street: 'Other Rd' }), sale('THE TRE VER', { street: 'Other Rd' })], 2);
  assert.deepEqual(clash.map((p) => p.id).sort(), ['p-the-tre-ver', 'p-the-tre-ver-2']);
  // one URA project recorded under two streets is one row, on its most common street
  const split = projectRows([
    sale('Kappa', { street: 'Kappa Road' }), sale('Kappa', { street: 'Kappa Road' }), sale('Kappa', { street: 'Kappa Lane' }),
  ], 2);
  assert.equal(split.length, 1);
  assert.equal(split[0].n, 3);
  assert.equal(split[0].street, 'Kappa Road');
  assert.equal(minProjectSales(149), 2);
  assert.equal(minProjectSales(150), 3);
  assert.equal(projectAnchor('#1 Loft'), 'p-1-loft');
});

test('tenure split shows only when each side has at least 5 sales', () => {
  const fh = Array.from({ length: 5 }, () => sale('F', { price: '2000000' }));
  const lh = Array.from({ length: 5 }, () => sale('L', { price: '1500000', tenure: LEASE(2015) }));
  const odd = sale('O', { tenure: '103 yrs lease commencing from 1996', price: '9000000' });
  const s = tenureSplit([...fh, ...lh, odd]);
  assert.equal(s.shown, true);
  assert.equal(s.freehold.n, 5);
  assert.equal(s.leasehold.n, 5, 'a 103-year lease is in neither side');
  assert.equal(s.freehold.med, 2000000);
  assert.equal(tenureSplit([...fh, ...lh.slice(1)]).shown, false);
});

test('description: figures first, at most 160 characters, ends with a full stop', () => {
  const d15 = districtDescription({ dn: 15, area: 'East Coast', med: 2145000, psf: 1836.4, n: 1009 });
  assert.equal(d15, 'District 15 (East Coast) condo resale prices: 12-month median $2,145,000, $1,836 psf across 1,009 URA caveats. By size and project; updated monthly.');
  for (const [dn, area] of Object.entries(DISTRICTS)) {
    for (const med of [650000, 12345678]) {
      const desc = districtDescription({ dn: Number(dn), area: area.split(',')[0], med, psf: 12345, n: 12345 });
      assert.ok(desc.length <= 160, `D${dn}: ${desc.length} chars`);
      assert.ok(desc.endsWith('.'), `D${dn}: ${desc}`);
      assert.match(desc, /median \$[\d,]+, \$[\d,]+ psf across [\d,]+ URA caveats/);
    }
  }
  // no project table on the page, so the description does not promise one
  const thin = districtDescription({ dn: 15, area: 'East Coast', med: 2145000, psf: 1836.4, n: 40, hasProjects: false });
  assert.equal(thin, 'District 15 (East Coast) condo resale prices: 12-month median $2,145,000, $1,836 psf across 40 URA caveats. By size; updated monthly.');
  // a very long area name drops the closing sentence before anything else
  const long = districtDescription({ dn: 21, area: 'X'.repeat(40), med: 1e6, psf: 1500, n: 300 });
  assert.ok(long.length <= 160 && long.endsWith('.'));
  assert.match(long, /URA caveats\.$/);
});

test('trimSentence cuts on a word boundary and always ends with a full stop', () => {
  const words = 'alpha beta gamma delta '.repeat(20);
  const out = trimSentence(words, 60);
  assert.ok(out.length <= 60);
  assert.ok(out.endsWith('.'));
  assert.match(out, /(alpha|beta|gamma|delta)\.$/, 'no word cut in half');
  assert.equal(trimSentence('Short line', 160), 'Short line.');
  assert.equal(trimSentence('Ends here.', 10), 'Ends here.');
});

test('date labels for the freshness line', () => {
  assert.equal(monthLabel('2026-09'), 'Sep 2026');
  assert.equal(dateLabel('2026-10-30'), '30 Oct 2026');
});

const PROJECTS = [
  { project: 'Alpha', n: 9, psf: 2100, med: 2e6 },
  { project: 'Beta', n: 6, psf: 1500, med: 1.4e6 },
  { project: 'Gamma', n: 4, psf: 2500, med: 3e6 },
  { project: 'Delta', n: 3, psf: 1900, med: 1.7e6 },
];

test('project FAQs name the highest and lowest $psf projects from the table rows', () => {
  const [high, low] = projectFaqs({ dn: 15, projects: PROJECTS, generatedAt: '2026-09', minSales: 3 });
  assert.equal(high.name, 'Which condos in District 15 have the highest $psf?');
  assert.match(high.acceptedAnswer.text, /Gamma \(\$2,500 psf, 4 sales\), Alpha \(\$2,100 psf, 9 sales\) and Delta \(\$1,900 psf, 3 sales\)/);
  assert.match(high.acceptedAnswer.text, /at least 3 resale caveats in the 12 months to 2026-09/);
  assert.equal(low.name, 'What is the cheapest condo in District 15 by $psf?');
  assert.match(low.acceptedAnswer.text, /Beta had the lowest median at \$1,500 psf across 6 sales/);
  assert.deepEqual(projectFaqs({ dn: 15, projects: [], generatedAt: '2026-09', minSales: 3 }), []);
});

test('project FAQs with few projects never name the cheapest as a highest', () => {
  const args = { dn: 15, generatedAt: '2026-09', minSales: 2 };
  assert.deepEqual(projectFaqs({ ...args, projects: PROJECTS.slice(0, 1) }), [], 'one project: no highest-vs-cheapest pair');
  const [high2, low2] = projectFaqs({ ...args, projects: PROJECTS.slice(0, 2) });
  assert.match(high2.acceptedAnswer.text, /the highest median price per square foot was Alpha \(\$2,100 psf, 9 sales\)\. The median is not adjusted/);
  assert.doesNotMatch(high2.acceptedAnswer.text, /Beta/);
  assert.match(low2.acceptedAnswer.text, /Beta had the lowest median/);
  const [high3, low3] = projectFaqs({ ...args, projects: PROJECTS.slice(0, 3) });
  assert.match(high3.acceptedAnswer.text, /were Gamma \(\$2,500 psf, 4 sales\) and Alpha \(\$2,100 psf, 9 sales\)\. These medians/);
  assert.doesNotMatch(high3.acceptedAnswer.text, /Beta/);
  assert.match(low3.acceptedAnswer.text, /Beta had the lowest median/);
});

test('launch entries tag ECs and date the catalogue status', () => {
  const ec = { location: 'Pasir Ris', propertyType: 'executive-condominium', status: 'selling', verifiedAt: '2026-09-16' };
  assert.equal(launchDetail(ec), 'Pasir Ris · EC · Selling now (as of 16 Sep 2026)');
  assert.equal(launchDetail({ ...ec, verifiedAt: '2026-12-27', salesPosition: { launched: 748, sold: 637 } }),
    'Pasir Ris · EC · Sales opened (as of 27 Dec 2026)');
  assert.equal(launchDetail({ ...ec, propertyType: 'condominium', status: 'upcoming' }), 'Pasir Ris · Upcoming (as of 16 Sep 2026)');
  assert.equal(launchDetail({ ...ec, propertyType: 'condominium', verifiedAt: undefined }), 'Pasir Ris', 'no date, no status');
});

test('freehold FAQ appears only with a shown split and states the gap honestly', () => {
  const split = { shown: true, freehold: { n: 40, psf: 2200 }, leasehold: { n: 60, psf: 2000 } };
  const [faq] = tenureFaq({ dn: 15, split, generatedAt: '2026-09' });
  assert.equal(faq.name, 'Are freehold condos in District 15 more expensive?');
  assert.match(faq.acceptedAnswer.text, /\$2,200 psf across 40 caveats, against \$2,000 psf across 60 caveats .*10% higher for freehold/);
  assert.match(faq.acceptedAnswer.text, /not a like-for-like premium/);
  const cheaper = tenureFaq({ dn: 9, split: { ...split, freehold: { n: 5, psf: 1800 } }, generatedAt: '2026-09' })[0];
  assert.match(cheaper.acceptedAnswer.text, /10% lower for freehold/);
  assert.deepEqual(tenureFaq({ dn: 15, split: { ...split, shown: false }, generatedAt: '2026-09' }), []);
});

test('district schema: FAQs appended, dateModified on the Dataset, free-to-access boolean', () => {
  const window12 = ['2026-09', '2025-10'];
  const cur = { n: 100, med: 2e6, psf: 2000 };
  const split = { shown: true, freehold: { n: 40, psf: 2200 }, leasehold: { n: 60, psf: 2000 } };
  const [dataset, faq] = buildDistrictSchema({
    d: '15', areaName: 'East Coast', canonical: 'https://joetay.com/condo-prices/d15/', generatedAt: '2026-09',
    window12, cur, yoy: 2.1, projects: PROJECTS, minSales: 3, split, dateModified: '2026-10-30',
  });
  assert.equal(dataset.dateModified, '2026-10-30');
  assert.equal(dataset.isAccessibleForFree, true);
  assert.equal(faq.mainEntity.length, 6);
  const bare = buildDistrictSchema({ d: '15', areaName: 'East Coast', canonical: 'x', generatedAt: '2026-09', window12, cur, yoy: null });
  assert.equal(bare[1].mainEntity.length, 3, 'no project or tenure data, no extra questions');
  assert.equal(bare[0].dateModified, undefined);
  const flat = buildDistrictSchema({ d: '15', areaName: 'East Coast', canonical: 'x', generatedAt: '2026-09', window12, cur, yoy: -0.02 });
  assert.match(flat[1].mainEntity[2].acceptedAnswer.text, /like-for-like change in condo resale prices in District 15 rounded to 0\.0%/);
});

test('district → HDB town map: every town is evidenced inside the district and has a page', () => {
  assert.equal(Object.keys(POSTAL_SECTORS).length, 28);
  const allSectors = Object.values(POSTAL_SECTORS).flat();
  assert.equal(new Set(allSectors).size, allSectors.length, 'a postal sector belongs to one district');
  for (const [d, towns] of Object.entries(DISTRICT_TOWNS)) {
    assert.ok(DISTRICTS[d], `D${d} is not a postal district`);
    assert.ok(towns.length, `D${d} has an empty list`);
    assert.equal(new Set(towns.map((t) => t.slug)).size, towns.length, `D${d} repeats a town`);
    for (const t of towns) {
      assert.match(t.postal, /^\d{6}$/, `${t.slug}: postal code`);
      assert.ok(POSTAL_SECTORS[d].includes(t.postal.slice(0, 2)), `${t.sample} (${t.postal}) is not in D${d}'s sectors`);
      assert.ok(fs.existsSync(path.join(ROOT, 'hdb-prices', t.slug, 'index.html')), `/hdb-prices/${t.slug}/ does not exist`);
      const h1 = fs.readFileSync(path.join(ROOT, 'hdb-prices', t.slug, 'index.html'), 'utf8').match(/<h1>([^<]+) HDB resale prices<\/h1>/)?.[1];
      assert.equal(h1, t.name, `${t.slug}: name differs from its town page`);
    }
  }
  // the critique's spot checks: D5 is Clementi country, D15 is Marine Parade
  assert.deepEqual(hdbTownsForDistrict('15').map((t) => t.slug), ['marine-parade']);
  assert.ok(hdbTownsForDistrict('05').some((t) => t.slug === 'clementi'));
  assert.ok(!hdbTownsForDistrict('15').some((t) => t.slug === 'bedok'), 'Bedok estates sit in D16, not D15');
  assert.deepEqual(hdbTownsForDistrict('09'), [], 'no guessed town for a district with no evidenced HDB town');
  // the review's spot checks (data.gov.sg town + OneMap postal code)
  assert.deepEqual(hdbTownsForDistrict('07').map((t) => t.slug), ['kallang-whampoa', 'central-area']);
  assert.deepEqual(hdbTownsForDistrict('17').map((t) => t.slug), ['pasir-ris']);
});

// JOE-504: the hub answers "what does a condo cost in Singapore" itself.
test('Singapore summary splits the same sales by size and region, and drops thin groups', () => {
  const rows = [
    ...Array.from({ length: 3 }, () => row({ marketSegment: 'CCR', area: '50', price: '2000000' })),
    ...Array.from({ length: 5 }, () => row({ marketSegment: 'OCR', area: '85', price: '1200000' })),
    row({ marketSegment: 'RCR', area: '200', price: '9000000' }),
    row({ marketSegment: 'OCR', price: '1', contractDate: '0120' }), // outside window
  ];
  const s = singaporeSummary(rows, ['2026-07'], 2);
  assert.equal(s.n, 9);
  assert.equal(s.med, 1200000);
  assert.deepEqual(s.regions.map((g) => [g.label, g.n, g.med]), [
    ['Core Central Region', 3, 2000000], ['Outside Central Region', 5, 1200000],
  ]);
  assert.deepEqual(s.sizes.map((g) => [g.label, g.n]), [['Up to 700 sqft', 3], ['701–1,000 sqft', 5]]);
});

test('the condo hub states a Singapore-wide price that agrees with its own tables and FAQ', () => {
  const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'condo-prices/index.html'), 'utf8');
  const med = html.match(/data-vc-median>(\$[\d,]+)</)[1];
  assert.ok(html.includes(`A resale condo in Singapore sold for a median ${med} in the 12 months to`));
  assert.ok(html.includes(`A resale condo or apartment in Singapore sold for a median ${med}, or `));
  const num = (v) => Number(v.replace(/,/g, ''));
  const total = num(html.match(/Median of ([\d,]+) sales/)[1]);
  const tableTotal = (heading) => [...html.split(`>${heading}</h2>`)[1].split('</table>')[0].matchAll(/<td role="cell" data-label="Sales">([\d,]+)<\/td><\/tr>/g)]
    .reduce((sum, m) => sum + num(m[1]), 0);
  assert.equal(tableTotal('Condo prices by size'), total);
  assert.equal(tableTotal('Condo prices by region'), total);
  for (const label of [...REGIONS, ...SIZE_BANDS].map((g) => g.label)) assert.ok(html.includes(`<th role="rowheader" scope="row">${label}</th>`), label);
  const cards = [...html.matchAll(/class="m"><strong>\$[\d,]+ median<\/strong> \$[\d,]+ psf · ([\d,]+) sales</g)].map((m) => num(m[1]));
  assert.ok(cards.length >= 25);
  assert.ok(cards.reduce((a, b) => a + b, 0) <= total, 'district cards count more sales than the Singapore total');
});

test('size comparisons keep thin groups out and sort displayed price ties by district', () => {
  const transactions = [
    ...Array.from({ length: 4 }, () => row({ area: '40' })),
    ...Array.from({ length: 5 }, (_, i) => row({ area: '85', price: String(1010000 + i) })),
  ];
  const groups = sizeGroups(transactions, 5);
  assert.deepEqual(groups.map(g => [g.label, g.n, g.med]), [['701–1,000 sqft', 5, 1010002]]);
  const render = districts => districtSizes({
    districts, national: { sizes: sizeGroups(transactions, 1), n: 30 }, month: 'Nov 2026', minimum: 30, perSize: 5,
    esc: s => s.replaceAll('&', '&amp;'),
  });
  const district = (d, n, med) => ({ d, areaName: 'A & B', sizes: [{ ...groups[0], n, med }] });
  assert.equal(render([]), '');
  const one = render([district('15', 5, 1010002)]);
  assert.ok(one.includes('1 district</span>') && !one.includes('most sales'));
  assert.ok(!one.includes('Up to 700') && one.includes('A &amp; B'));
  const html = render([district('15', 8, 1010002), district('02', 5, 1010002.4), district('25', 9, 1000000)]);
  assert.deepEqual([...html.matchAll(/d(\d\d)\/#district-sizes/g)].map(m => m[1]), ['25', '02', '15']);
  assert.match(html, /\$1,000,000<\/strong> in District 25 \(9 sales\).*\$1,010,002<\/strong> in District 15 \(8 sales\)/);
  assert.ok(html.includes('22 of 30 Singapore resales'));
});

test('a district comparison preserves price order, flags missing sizes and resets to the full list', () => {
  const codes = ['D25', 'D19', 'D15'];
  assert.deepEqual(sizeSelection(codes, ['D15', 'D25']), {
    visible: ['D25', 'D15'], missing: [], label: 'D25 · D15',
  });
  assert.deepEqual(sizeSelection(codes, ['D19']), { visible: ['D19'], missing: [], label: 'D19' });
  assert.deepEqual(sizeSelection(codes, ['D20', 'D19']), { visible: ['D19'], missing: ['D20'], label: 'D19' });
  assert.deepEqual(sizeSelection(codes, ['D20', 'D11']), {
    visible: [], missing: ['D20', 'D11'], label: 'No figures',
  });
  assert.deepEqual(sizeSelection(codes, []), { visible: ['D25', 'D19', 'D15'], missing: [], label: '3 districts' });
  assert.equal(sizeSelection(['D15'], []).label, '1 district');
});

test('size lists inherit their layout while closed and give WebKit selects an explicit height', () => {
  const hub = fs.readFileSync(path.join(ROOT, 'condo-prices/index.html'), 'utf8');
  assert.ok(hub.includes(':is(.district-find,.size-pick) select{height:max(46px,2.875em)'));
  assert.ok(hub.includes('grid-template-columns:var(--size-columns,'));
  assert.ok(hub.includes('.size-compare details{--size-columns:minmax(0,1fr) auto}'));
  assert.ok(hub.includes('.size-compare details{--size-columns:1fr}'));
});

test('the hub lists the same medians, psf, counts and month as each district size table', () => {
  const root = path.join(ROOT, 'condo-prices');
  const hub = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const period = hub.match(/data-period="(\d{4}-\d\d)"/)[1];
  const expected = new Map(SIZE_BANDS.map(b => [b.label, []]));
  const num = s => Number(s.replace(/[,$]/g, ''));
  for (const dir of fs.readdirSync(root).filter(d => /^d\d\d$/.test(d))) {
    const html = fs.readFileSync(path.join(root, dir, 'index.html'), 'utf8');
    assert.ok(html.includes('latest full month ' + period));
    const table = html.split('aria-labelledby="district-sizes"')[1].split('</table>')[0];
    for (const [, label, cells] of table.matchAll(/<th scope="row" role="rowheader">([^<]+)<\/th>(.+?)<\/tr>/g)) {
      const [price, psf, sales] = [...cells.matchAll(/<td [^>]*>(.*?)<\/td>/g)].map(m => num(m[1]));
      assert.ok(price > 0 && psf > 0 && sales >= 5);
      expected.get(label).push({ dir, price, psf, sales });
    }
  }
  const section = hub.split('class="size-compare"')[1].split('</section>')[0];
  assert.match(section, /class="size-pick" hidden>/);
  assert.match(section, /aria-expanded="false" aria-controls="size-choice"/);
  assert.match(section, /id="size-choice" hidden>/);
  assert.equal((section.match(/<select /g) || []).length, 2);
  const sizes = hub.split('aria-labelledby="sizes"')[1].split('</table>')[0];
  const singapore = new Map([...sizes.matchAll(/<th role="rowheader" scope="row">([^<]+)<\/th>(.+?)<\/tr>/g)]
    .map(([, label, cells]) => [label, [...cells.matchAll(/<td [^>]*>(.*?)<\/td>/g)].map(m => m[1])]));
  const lists = [...section.matchAll(/<summary>([^<]+) <span>(\d+) districts?<\/span><\/summary>([\s\S]+?)<\/details>/g)];
  assert.deepEqual(lists.map(m => m[1]), [...expected.keys()].filter(label => expected.get(label).length));
  let total = 0;
  for (const [, label, count, list] of lists) {
    const rows = expected.get(label).sort((a, b) => a.price - b.price || a.dir.localeCompare(b.dir));
    assert.equal(Number(count), rows.length);
    const [med, psf, sales] = singapore.get(label);
    assert.ok(list.includes(`median resale price for this size was <strong>${med}</strong>. The median price per sq ft was ${psf} (${sales} sales, 12 months to ${monthLabel(period)})`));
    assert.ok(list.includes('class="size-gap" hidden'));
    const actual = [...list.matchAll(/href="\/condo-prices\/(d\d\d)\/#district-sizes"><span>(.+?)<\/span><strong>(\$[\d,]+)<\/strong><small>(\$[\d,]+) psf · ([\d,]+) sales<\/small>/g)]
      .map(([, dir, name, price, psf, sales]) => {
        const code = dir.slice(1);
        assert.equal(name, 'D' + code + ' · ' + DISTRICTS[code]);
        total += num(sales);
        return { dir, price: num(price), psf: num(psf), sales: num(sales) };
      });
    assert.deepEqual(actual, rows);
  }
  const national = hub.match(/Median of ([\d,]+) sales/)[1];
  assert.ok(total > 0 && total <= num(national));
  assert.ok(section.includes(`${total.toLocaleString('en-SG')} of ${national} Singapore resales`));
});

test('condo finder keeps the published prices, sales and all district links in plain HTML', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'condo-prices');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  for (const section of ['districts', 'sizes', 'regions']) {
    assert.ok(html.includes(`href="#${section}"`));
    assert.ok(html.includes(`<h2 id="${section}" tabindex="-1">`));
  }
  assert.match(html, /class="district-find"[^>]* hidden>/);
  assert.ok(html.includes('#district-list,#project-list{grid-template-columns:repeat(auto-fill,minmax(min(100%,14.375rem),1fr))}'));
  assert.ok(html.includes('font-size:min(1.16rem,14cqi)'));
  assert.match(html, /type="module" src="\/assets\/condo-districts\.mjs"/);
  assert.ok(html.includes('/valuation.html?propType=' + encodeURIComponent('Condo / Apartment')));
  const cards = [...html.matchAll(/<a class="town-card" href="\/condo-prices\/d(\d\d)\/"([^>]*)>([\s\S]*?)<\/a>/g)];
  assert.deepEqual(cards.map(m => 'd' + m[1]), fs.readdirSync(dir).filter(d => /^d\d\d$/.test(d)).sort());
  const rows = cards.map(([, d, attrs, body]) => {
    const page = fs.readFileSync(path.join(dir, 'd' + d, 'index.html'), 'utf8');
    const amount = (pattern) => Number(page.match(pattern)[1].replaceAll(',', ''));
    const price = amount(/data-vc-median>\$([\d,]+)</);
    const psf = amount(/<dt>Median \$psf<\/dt><dd>\$([\d,]+)</);
    const sales = amount(/Median of ([\d,]+) sales/);
    assert.equal(attrs, ` data-district="${Number(d)}" data-price="${price}" data-psf="${psf}" data-sales="${sales}"`);
    assert.ok(body.includes(`<span class="code">D${d}</span> <span class="area">${DISTRICTS[d]}</span>`));
    assert.ok(body.includes(`<strong>$${price.toLocaleString('en-SG')} median</strong> $${psf.toLocaleString('en-SG')} psf · ${sales.toLocaleString('en-SG')} sales`));
    return {number: Number(d), area: DISTRICTS[d], price, psf, sales};
  });
  const intro = html.split('<p class="district-intro">')[1].split('</p>')[0];
  for (const by of ['price', 'psf']) {
    const least = Math.min(...rows.map(r => r[by]));
    // The rendered figures are rounded. Two districts can display the same price.
    assert.ok(rows.some(row => row[by] === least && intro.includes(`District ${row.number} (${row.area.split(',')[0]})`)));
    assert.ok(intro.includes('$' + least.toLocaleString('en-SG')));
  }
});

test('district search matches aliases and whole district numbers, and sorts numerically without mutating', () => {
  const rows = [
    {number: 1, area: 'Raffles Place, Marina, Cecil', price: 900000, psf: 2120, sales: 98},
    {number: 19, area: 'Serangoon, Hougang, Punggol, Sengkang', price: 1500000, psf: 1580, sales: 1211},
    {number: 12, area: 'Balestier, Toa Payoh, Serangoon Road', price: 1500000, psf: 2080, sales: 154},
  ];
  const results = (query, order) => findDistricts(rows, query, order).map(r => r.number);
  for (const q of ['1', ' D01 ', 'd1', 'District 01', 'district1', 'cecil']) assert.deepEqual(results(q), [1]);
  for (const q of ['D 19', '19', ' pUnGGoL ']) assert.deepEqual(results(q), [19]);
  for (const q of ['D06', 'D24', '29', 'D10x', 'unknown', '0']) assert.deepEqual(results(q), []);
  assert.deepEqual(results('Toa   Pay'), [12]);
  assert.deepEqual(results('serangoon', 'psf'), [19, 12]);
  assert.deepEqual(results('   ', 'price'), [1, 12, 19]);
  assert.deepEqual(results('', 'sales'), [19, 12, 1]);
  assert.deepEqual(results('', 'psf'), [19, 12, 1]);
  assert.deepEqual(results('', 'district'), [1, 12, 19]);
  assert.deepEqual(rows.map(r => r.number), [1, 19, 12]);
});

test('project filtering stays off until the search has a letter or number', () => {
  for (const q of ['', '   ', '---', ' @ # ', '’', '...']) assert.equal(projectMatcher(q), null, q);
});

test('project matching combines words across names and streets and keeps street numbers exact', () => {
  const row = ['D’LEEDON', 'LEEDON HEIGHTS'];
  for (const q of [" d'LeÉdon ", 'dleedon', 'heights leedon', 'leedon-hei']) {
    assert.equal(projectMatcher(q)(...row), true, q);
  }
  assert.equal(projectMatcher('florence hougang ave 2')('THE FLORENCE RESIDENCES', 'HOUGANG AVENUE 2'), true);
  assert.equal(projectMatcher('AVE 1')('A', 'HOUGANG AVENUE 10'), false);
  assert.equal(projectMatcher('ave 1')('A', 'HOUGANG AVENUE 1'), true);
  assert.equal(projectMatcher('upper rd')('A', 'UPPER SERANGOON ROAD'), true);
  assert.equal(projectMatcher('serangoon gardens')(...row), false);
  assert.equal(projectMatcher('斯')(...row), false);
});

test('district resale amounts stay together when tables change to labelled project cards', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets/condo-projects.css'), 'utf8');
  assert.match(css, /\.condo-projects\{[^}]*container-type:inline-size/);
  assert.ok(css.includes('.condo-projects .ptbl tbody td:is(:nth-child(5),:nth-child(6)){white-space:nowrap}'));
  assert.match(css, /@container \(max-width:54rem\)\{[\s\S]*?\.condo-projects \.ptbl tbody tr\{display:grid;/);
  assert.match(css, /\.ptbl td:nth-child\(n\+3\)::before\{[^}]*white-space:normal/);
});

test('the district finder keeps the complete accessible table and stable project links without JavaScript', () => {
  const rows = Array.from({ length: 21 }, (_, n) => ({
    id: `p-test-${n}`, cells: ['A&B <C>', 'A ROAD', 'Freehold', 5, '$1,800', '$1,800,000', 'Sep 2026'],
  }));
  const section = list => projectSectionHtml({ dn: 19, rows: list, minSales: 3, generatedAt: '2026-09' });
  assert.equal(section([]), '');
  assert.equal(projectLinks(0), '');
  assert.doesNotMatch(section(rows.slice(1)), /<details/);
  const html = section(rows);
  assert.match(html, /Show 1 more project<\/summary>/);
  assert.match(html, /<summary>.*[\s\S]+id="p-test-20"/);
  assert.match(html, /<th scope="row" role="rowheader">A&amp;B &lt;C&gt;<\/th>/);
  assert.match(html, /role="search"[^>]* hidden>/);
  assert.equal((html.match(/scope="col"/g) || []).length, 14);
  assert.equal((html.match(/data-label="Median price"/g) || []).length, 21);
  assert.throws(() => section([{ ...rows[0], id: 'p-"' }]), /Invalid project row/);
});

test('all district project shortcuts, tables, and monthly generator agree', () => {
  const base = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = path.join(base, 'condo-prices');
  const generator = fs.readFileSync(path.join(base, 'scripts/generate-condo-pages.mjs'), 'utf8');
  assert.ok(generator.includes('projectSectionHtml({'));
  assert.ok(generator.includes('projectCount: projectList.length'));
  const pages = fs.readdirSync(dir).filter(name => /^d\d\d$/.test(name));
  assert.ok(pages.length > 0);
  for (const d of pages) {
    const html = fs.readFileSync(path.join(dir, d, 'index.html'), 'utf8');
    if (!html.includes('id="district-projects"')) {
      assert.ok(!html.includes('href="#district-projects"'), d);
      continue;
    }
    const ids = [...html.matchAll(/<tr id="(p-[^"]+)" role="row">/g)].map(match => match[1]);
    assert.ok(ids.length > 0, d);
    assert.equal(new Set(ids).size, ids.length, d);
    assert.ok(html.includes(projectLinks(ids.length)), d);
    assert.ok(html.includes(projectAssets), d);
    const projectSection = html.split('<section class="condo-projects"')[1].split('</section>')[0];
    assert.equal((projectSection.match(/data-label="Median price"/g) || []).length, ids.length, d);
    assert.equal((html.match(/data-label="Latest sale"/g) || []).length, ids.length, d);
    assert.equal(html.includes('<details class="more">'), ids.length > 20, d);
  }
});

test('district comparisons keep their labels and link recent sales only to a matching project', () => {
  const data = {
    generatedAt: '2026-09',
    bands: [['Up to 700 sqft', '$805,000', '$1,900', 8]],
    tenures: [],
  };
  const sizes = districtBreakdown(data);
  assert.match(sizes, /id="district-sizes">Median condo resale price by size/);
  assert.match(sizes, /12 months to Sep 2026/);
  assert.doesNotMatch(sizes, /id="district-tenure"/);
  assert.match(sizes, /data-label="Median price">\$805,000/);
  assert.match(sizes, /data-label="Median per sq ft">\$1,900/);
  const rows = ['X & Y', 'X-Y', '<Other>'].map(name => [name, '$805,000', '600 sqft', '11-15', 'Sep 2026']);
  const sales = recentDistrictSales(19, rows, [{ project: 'X-Y', id: 'p-x-y-2' }, { project: 'X & Y', id: 'p-x-y' }]);
  assert.match(sales, /href="#p-x-y">X &amp; Y<\/a>/);
  assert.match(sales, /href="#p-x-y-2">X-Y<\/a>/);
  assert.match(sales, /role="rowheader">&lt;Other&gt;<\/th>/);
  assert.equal((sales.match(/href="#p-/g) || []).length, 2);
  assert.match(sales, /whole district/);
  assert.match(sales, /highest prices/);
  assert.throws(() => districtTable('sales', [['A']]), /Invalid district row/);
});

test('a project search handles numbered streets, optional district and punctuation without changing the index', () => {
  const projects = [
    { id: 'p-1', district: '19', project: 'THE SCALA', street: 'SERANGOON AVENUE 3', price: 81, psf: 67, sales: 12 },
    { id: 'p-2', district: '19', project: 'THE VIEW', street: 'SERANGOON AVENUE 31', price: 53, psf: 70, sales: 9 },
    { id: 'p-3', district: '10', project: "D'LEEDON", street: 'LEEDON HEIGHTS', price: 66, psf: 80, sales: 22 },
  ];
  const ids = (term, sort) => findProjects(projects, term, sort).map(p => p.id);
  assert.deepEqual(ids('The Scala'), ['p-1']);
  assert.deepEqual(ids('serangoon ave 3'), ['p-1']);
  assert.deepEqual(ids('D’Leedon'), ['p-3']);
  assert.deepEqual(ids('D19'), ['p-1', 'p-2']);
  assert.deepEqual(ids('19', 'price'), ['p-2', 'p-1']);
  assert.deepEqual(ids('District 19', 'psf'), ['p-1', 'p-2']);
  assert.deepEqual(ids('d19 the', 'sales'), ['p-1', 'p-2']);
  assert.deepEqual(ids('D 10 scala'), []);
  assert.deepEqual(ids('06'), []);
  assert.deepEqual(ids('  '), []);
  assert.deepEqual(ids('++'), []);
  assert.deepEqual(projects.map(p => p.id), ['p-1', 'p-2', 'p-3']);
});

test('area options use complete place names and keep district projects separate from direct matches', () => {
  const rows = [
    { number: 5, area: 'Clementi, Buona Vista' }, { number: 21, area: 'Clementi Park' },
    { number: 11, area: 'Newton, Thomson' }, { number: 20, area: 'Bishan, Ang Mo Kio, Thomson' },
    { number: 26, area: 'Upper Thomson' },
  ];
  const projects = [
    { district: '05', project: 'One', street: 'VISTA', price: 1500000, sales: 5 },
    { district: '05', project: 'Two', street: 'VISTA', price: 1500001, sales: 5 },
    { district: '20', project: 'Three', street: 'ANG MO KIO AVE 1', price: 1200000, sales: 4 },
    { district: '11', project: 'Four', street: 'NEWTON', price: 1499999, sales: 7 },
  ];
  const filter = { limit: 1500000, minimum: 5 };
  const choices = query => districtOptions(rows, projects, query, filter);
  assert.deepEqual(choices('  CLEMENTI  '), [{ code: 'D05', count: 1 }]);
  assert.deepEqual(choices('Thomson'), [{ code: 'D11', count: 1 }, { code: 'D20', count: 0 }]);
  assert.deepEqual(choices('ang   MO kio'), [{ code: 'D20', count: 0 }]);
  for (const query of ['', 'Clement', 'D05', 'D20 Bishan', 'One', 'Clementi Road']) assert.deepEqual(choices(query), []);
  assert.deepEqual(districtOptions(rows, projects, 'Clementi', null), []);
  assert.deepEqual(districtOptions(rows, undefined, 'Clementi', filter), []);
  assert.deepEqual(findProjects(projects, 'Clementi', 'price', filter), []);
});

test('project median limits include the boundary, enforce the sales sample and preserve the full search', () => {
  const rows = [
    { district: '05', id: 'p-a', project: 'River & Bay', street: 'FIRST ROAD', sales: 5, price: 1000000 },
    { district: '19', id: 'p-b', project: 'River View', street: 'SECOND ROAD', sales: 15, price: 1000001 },
    { district: '19', id: 'p-c', project: 'River Point', street: 'THIRD ROAD', sales: 4, price: 900000 },
    { district: '19', id: 'p-d', project: 'Park View', street: 'FIRST ROAD', sales: 9, price: 990000 },
  ];
  const ids = (query, sort, limit = 1000000) => findProjects(rows, query, sort, { limit, minimum: 5 }).map(p => p.id);
  assert.deepEqual(ids(''), ['p-a', 'p-d']);
  assert.deepEqual(ids('', 'price'), ['p-d', 'p-a']);
  assert.deepEqual(ids('first rd', 'sales'), ['p-d', 'p-a']);
  assert.deepEqual(ids('19'), ['p-d']);
  assert.deepEqual(ids('D19 river'), []);
  assert.deepEqual(ids('D19 river', 'sales', 1500000), ['p-b']);
  assert.deepEqual(findProjects(rows, 'D19 river', 'sales'), rows.slice(1, 3));
  assert.deepEqual(findProjects(rows, '', 'price'), []);
  const index = projectIndex('2026-10', rows.slice(0, 3));
  const { guide, field } = projectMedians(index, 'Oct 2026', s => s.replaceAll('&', '&amp;'));
  assert.ok(guide.includes('12 months to Oct 2026'));
  assert.ok(guide.includes('1 project entry. <a href="/condo-prices/d05/#p-a">River &amp; Bay</a>'));
  assert.ok(guide.includes('2 project entries. <a href="/condo-prices/d19/#p-b">River View</a>'));
  assert.ok(!guide.includes('River Point'));
  assert.ok(field.includes('data-sales="5"'));
  const tied = projectIndex('2026-10', [rows[0], { ...rows[3], sales: 5 }]);
  assert.ok(projectMedians(tied, 'Oct 2026', s => s).guide.includes('Park View</a> (D19) tied on sales, with a median of $990,000.'));
  assert.ok(projectMedians({ projects: [] }, 'Oct 2026', s => s).guide.includes('No qualifying projects'));
});

test('district examples count qualifying entries once per district and keep ties together', () => {
  const sample = [{ district: '20', id: 'p-x', project: 'X', sales: 4, price: 950000 },
    { district: '07', id: 'p-y', project: 'Y', sales: 10, price: 1500001 }];
  const render = () => projectMedians(projectIndex('2026-11', sample), 'Nov 2026', String).guide;
  for (const code of ['19', '19', '19', '05', '20']) {
    sample.push({ district: code, id: 'p-' + sample.length, project: 'A', sales: 5, price: 1500000 });
  }
  const text = render();
  assert.ok(text.includes('5 project entries had at least 5 resales and a median price of $1.5m or less.'));
  assert.match(text, /District 19 \(3\).*District 5 \(1\).*District 20 \(1\)/);
  assert.ok(!text.includes('District 7 (1)'));
  for (const district of ['10', '18']) sample.push({ district, id: 'p-a', project: 'A', sales: 7, price: 1400000 });
  assert.ok(render().includes('The highest count in any district was 3.'));
  sample.splice(3);
  assert.ok(!render().includes('The largest district counts'));
});

test('project index exposes only rounded published values, rejects stale or unsafe rows and escapes the static examples', () => {
  const raw = { id: 'p-sample', project: 'A & <B>', n: 3, psf: 1000.7, med: 1200000.2, extra: 'ignore' };
  const p = projectRecord('05', raw);
  assert.deepEqual(p, {
    id: 'p-sample', district: '05', project: raw.project, street: '—', price: 1200000, psf: 1001, sales: 3,
  });
  const index = projectIndex('2026-09', [{ ...p, district: '15' }, p]);
  const valid = (data) => validDirectory(data, '2026-09', 2, new Set([5, 15]));
  assert.ok(valid(index));
  assert.equal(index.projects[0].district, '05');
  assert.ok(!valid({ ...index, period: '2026-08' }));
  assert.ok(!valid({ ...index, projects: [p] }));
  for (const invalid of [{ id: '../' }, { district: '06' }, { district: 5 }, { sales: -1 }, { price: '0' }, { psf: 1.5 }]) {
    assert.ok(!valid({ ...index, projects: [p, { ...p, ...invalid }] }));
  }
  const html = projectHighlights(index, 'Sep 2026', s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
  assert.ok(html.includes('/condo-prices/d05/#p-sample">A &amp; &lt;B&gt;</a>'));
  assert.ok(html.includes('3 resales at a median of $1,200,000.'));
  assert.equal(projectHighlights({ projects: [] }), '');
});

test('valuation example compares total and unit prices separately and leaves a dated answer without JavaScript', () => {
  const page = fs.readFileSync(path.join(ROOT, 'valuation.html'), 'utf8');
  const answer = page.split('id="condo-valuation"')[1].split('</section>')[0];
  assert.match(page, /href="#condo-valuation"/);
  assert.ok(!page.split('id="valForm"')[1].split('</form>')[0].includes('id="cv-'));
  for (const text of [
    'How do I get a free condo valuation?', 'href="#valForm"', 'href="/condo-prices/#districts"',
    'How do I check my condo’s value without an asking price?', 'href="/condo-prices/d05/#district-sizes"',
    'District 5 median for 701–1,000 sq ft homes', '$1,610,000', '251 resales', 'Asking price (S$, optional)',
    'https://eservice.ura.gov.sg/property-market-information/pmiResidentialTransactionSearch',
    'Some sales have no caveat', 'December 2025 to November 2026',
    'href="/condo-prices/d05/#p-parc-clematis">138 Parc Clematis resales',
    '$1,710,000', '$2,285 per sq ft', '$1,800,000 for 800 sq ft',
    '$2,250 per sq ft', '$90,000 above', '$35 below',
  ]) assert.ok(answer.includes(text), text);
  assert.deepEqual(compareCondo({ price: 1710000, psf: 2285 }, { price: '1.8m', area: '800', unit: 'sqft' }), {
    rate: 'S$2,250 per sq ft',
    text: 'Your asking price is S$90,000 above the project median. Your price per sq ft is S$35 below the published median per sq ft.',
  });
});

test('valuation preserves cents and unit conversions and refuses malformed prices and areas', () => {
  const project = { price: 1000000, psf: 929 };
  const input = { price: '1,000,000', area: '100', unit: 'sqm' };
  assert.deepEqual(compareCondo(project, input), {
    rate: 'S$929.03 per sq ft',
    text: 'Your asking price matches the project median. Your price per sq ft is S$0.03 above the published median per sq ft.',
  });
  assert.match(compareCondo(project, { ...input, price: '999999.99' }).text, /S\$0\.01 below/);
  for (const bad of [{ price: '1,00,000' }, { price: '-1' }, { price: '0' }, { area: '' },
    { area: '0' }, { area: '9.0001' }, { unit: 'ft' }]) {
    assert.equal(compareCondo(project, { ...input, ...bad }), null);
  }
});

test('a floor area alone selects the same district size group as the published URA tables', () => {
  const groups = SIZE_BANDS.map(({ label }, i) => ({ label, med: 1234567.5 + i, psf: 2004.4, n: 12 + i, raw: 'private' }));
  const { sizes } = projectIndex('2026-11', [], [{ d: '05', sizes: groups }]);
  assert.deepEqual(sizes['05']['701–1,000 sqft'], { price: 1234569, psf: 2004, sales: 13 });
  for (const [value, i] of [['700', 0], ['700.001', 1], ['1,000', 1], ['1000.001', 2], ['1,400', 2], ['1400.001', 3]]) {
    const result = districtComparison(sizes, '05', value, 'sqft');
    assert.equal(result.title, 'District 5 · ' + SIZE_BANDS[i].label);
    assert.ok(result.text.includes((12 + i) + ' resales'));
    assert.ok(result.text.includes('S$' + (1234568 + i).toLocaleString('en-SG')));
    assert.ok(result.text.includes('S$2,004'));
  }
  for (const area of ['65.032', '65.033', '92.903', '92.904', '130.064', '130.065']) {
    assert.equal(districtComparison(sizes, '05', area, 'sqm').title, 'District 5 · ' + bandFor({ area }).label);
  }
  for (const area of ['', '0', '8,00', '.3', '-10', '88.0001']) assert.equal(districtComparison(sizes, '05', area, 'sqft'), null);
  assert.equal(districtComparison(sizes, '05', '800', 'feet'), null);
});

test('unavailable district figures never borrow prices from another size, project or district', () => {
  const row = { price: 1610000, psf: 2004, sales: 251 };
  const label = '701–1,000 sqft';
  for (const sizes of [undefined, null, { '15': { [label]: row } }, { '05': { 'Up to 700 sqft': row } },
    ...[{ sales: 4 }, { sales: 5.1 }, { price: '100' }, { psf: -5 }, { price: 0 }].map(bad => ({ '05': { [label]: { ...row, ...bad } } }))]) {
    const result = districtComparison(sizes, '05', '800', 'sqft');
    assert.match(result.text, /No median available here/);
    assert.ok(!result.text.includes('S$'));
  }
});

test('valuation keeps different districts separate, excludes unnamed groups and validates the rolling year', () => {
  const p = { district: '15', id: 'p-park', project: 'PARK', street: 'PARK LANE', price: 1000000, psf: 1200, sales: 4 };
  const other = { ...p, district: '16', sales: 2 };
  const group = { ...p, project: ' Residential Apartments ' };
  const index = { period: '2026-01', projects: [p, group, other] };
  assert.deepEqual(condoDirectory(index), { period: 'Feb 2025 to Jan 2026', projects: [p, other] });
  for (const bad of [null, {}, { ...index, period: '2026-13' }, { ...index, period: '2026-00' },
    { ...index, projects: [group] }, { ...index, projects: [p, { ...other, id: '../other' }] },
    { ...index, projects: [{ ...p, district: '29' }] }, { ...index, projects: [{ ...p, psf: -1 }] }]) {
    assert.equal(condoDirectory(bad), null);
  }
});

test('all named projects in the current public directory can be found and compared with their published rate', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'condo-prices', 'projects.json'), 'utf8'));
  const { projects } = condoDirectory(data);
  assert.deepEqual(projects, data.projects.filter(p => p.project.trim() && !/^residential apartments$/i.test(p.project.trim())));
  for (const p of projects) {
    assert.ok(findProjects(projects, p.project, 'sales').includes(p), p.project);
    const result = compareCondo(p, { price: String(p.psf * 1000), area: '1000', unit: 'sqft' });
    assert.match(result.text, /per sq ft matches the published median/, p.project);
  }
});

test('each islandwide project links to the same district, row, price, PSF, sales and month as its published table', () => {
  const dir = path.join(ROOT, 'condo-prices');
  const hub = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'projects.json'), 'utf8'));
  const [, period, size] = hub.match(/data-period="(\d{4}-\d\d)" data-projects="(\d+)"/);
  const districts = [...hub.matchAll(/class="town-card" href="\/condo-prices\/d(\d\d)\/"/g)].map(m => m[1]);
  assert.ok(validDirectory(data, period, Number(size), new Set(districts.map(Number))));
  const published = [];
  const breakdowns = [];
  const num = s => Number(s.replace(/[,$]/g, ''));
  const decode = s => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  for (const district of districts) {
    const html = fs.readFileSync(path.join(dir, 'd' + district, 'index.html'), 'utf8');
    assert.ok(html.includes('latest full month ' + period), district);
    const table = html.split('aria-labelledby="district-sizes"')[1].split('</table>')[0];
    const sizes = [...table.matchAll(/<th scope="row" role="rowheader">([^<]+)<\/th>(.+?)<\/tr>/g)].map(([, label, cells]) => {
      const [med, psf, n] = [...cells.matchAll(/<td [^>]*>(.*?)<\/td>/g)].map(m => num(m[1]));
      return { label, med, psf, n };
    });
    breakdowns.push({ d: district, sizes });
    for (const [, id, row] of html.matchAll(/<tr id="(p-[^"]+)" role="row">(.*?)<\/tr>/g)) {
      const [project, street, , sales, psf, price] = [...row.matchAll(/<t[dh]\b[^>]*>(.*?)<\/t[dh]>/g)].map(m => decode(m[1]));
      published.push({ district, id, project, street, sales: num(sales), psf: num(psf), price: num(price) });
    }
  }
  assert.deepEqual(data, projectIndex(period, published, breakdowns));
  const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const { guide, field } = projectMedians(data, monthLabel(period), escape);
  assert.ok(hub.includes(guide) && hub.includes(field));
  assert.ok(hub.includes('class="area-options" role="group" aria-label="Search the whole district" hidden'));
  const limits = [...field.matchAll(/<option value="(\d+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(limits, [1000000, 1500000, 2000000]);
  for (const limit of limits) {
    const actual = findProjects(data.projects, '', 'price', { limit, minimum: 5 });
    assert.deepEqual(new Set(actual), new Set(data.projects.filter(p => p.sales >= 5 && p.price <= limit)));
  }
  assert.ok(!published.some(p => !p.project.trim() || /^residential\s+apartments$/i.test(p.project.trim())));
  assert.ok(hub.includes('href="/valuation.html#condo-valuation"'));
  assert.ok(published.length > 0);
  assert.equal(new Set(data.projects.map(p => p.district + '/' + p.id)).size, published.length);
  for (const p of data.projects.slice(0, 3)) {
    assert.ok(hub.includes(`href="/condo-prices/d${p.district}/#${p.id}"`));
  }
});

test('every district sales link has a matching row and the prices follow the stated sort order', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'condo-prices');
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  for (const district of fs.readdirSync(root).filter(f => /^d\d\d$/.test(f))) {
    const html = fs.readFileSync(path.join(root, district, 'index.html'), 'utf8');
    const nameMap = new Map([...html.matchAll(/<tr id="(p-[^"]+)" role="row"><th scope="row" role="rowheader">([^<]+)<\/th>/g)]
      .map(([, id, name]) => [name, id]));
    for (const target of ['district-sizes', 'district-sales']) {
      assert.equal(html.split(`id="${target}"`).length, 2, district);
      assert.ok(html.includes(`aria-labelledby="${target}"`), district);
    }
    const table = html.split('class="tbl district-table district-sales"')[1].split('</table>')[0];
    const rows = table.split('<tbody role="rowgroup">')[1].match(/<tr role="row">.*?<\/tr>/g);
    assert.equal(rows.length, 10, district);
    let latest = Infinity, high = Infinity;
    for (const row of rows) {
      const name = row.match(/role="rowheader">(.*?)<\/th>/)[1].replace(/<[^>]+>/g, '');
      const fragment = row.match(/href="#([^"]+)"/)?.[1];
      assert.equal(fragment, nameMap.get(name), district + ' ' + name);
      const price = Number(row.match(/data-label="Sale price">\$([\d,]+)</)[1].replaceAll(',', ''));
      const [, month, year] = row.match(/data-label="Month">(\w+) (\d{4})</);
      assert.ok(months.includes(month), district);
      const serial = Number(year) * 12 + months.indexOf(month);
      assert.ok(serial < latest || (serial === latest && price <= high), district);
      latest = serial;
      high = price;
    }
  }
});
