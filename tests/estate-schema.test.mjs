import assert from 'node:assert/strict';
import test from 'node:test';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseBudget, compareBudget } from '../assets/hdb-budget.mjs';

import { buildTownSchema, buildHubSchema, faqHtml, townFacts, titleCase } from '../scripts/lib/estate-schema.mjs';
import { HUB_CSV, townPricesCsv } from '../scripts/lib/estate-csv.mjs';
import { mrtComparison, mrtNote, mrtTables, sembawangMrtSizes, stationBudgetRows, stationSales } from '../scripts/lib/estate-mrt.mjs';
import { matchedMedian, matchesAnnualBudget, parseTownSales, searchTownSales, stationSamples } from '../assets/town-sales.mjs';
import {
  buyerPriceTable, compareFourRoomLeases, compareTypeLeases, flatTypeSections, pasirRisBudget, bukitMerahBudget, bishanSerangoonBudgets, yishunMaisonettes,
  DETAIL_BUDGET, RENT_ANSWER_ALLOWANCE, MIN_TYPE_SALES, buyerSearchCopy, budgetExample, budgetSales, budgetTables, priceCheck, blockIndex, BUYER_GUIDE_ALLOWANCE, buyerGuide, buyerSection, flatModelBlock, rentalSection, townDescription, typeStats,
} from '../scripts/lib/estate-sections.mjs';

// The Dataset/FAQPage JSON-LD must only ever restate numbers already rendered
// on the page — see scripts/generate-estate-pages.mjs stat-band. These tests
// pin that the builder derives its text from the same inputs, not invented
// figures, and that it degrades sensibly when there's no prior-year window.

const DATASET = 'd_8b84c4ee58e3cfc0ece0d773c8ca6abc';
const API = 'https://data.gov.sg/api/action/datastore_search';
const window12 = ['2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11', '2025-10', '2025-09', '2025-08'];

test('town Dataset carries the exact stat-band numbers, not rounded/rederived ones', () => {
  const [dataset] = buildTownSchema({
    t: 'Ang Mo Kio',
    canonical: 'https://joetay.com/hdb-prices/ang-mo-kio/',
    generatedAt: '2026-07',
    window12,
    cur: { med: 517500, n: 892, psf: 585.4 },
    yoy: 5.6,
    DATASET,
    API,
  });
  assert.equal(dataset['@type'], 'Dataset');
  assert.equal(dataset.temporalCoverage, '2025-08/2026-07');
  const byName = Object.fromEntries(dataset.variableMeasured.map((v) => [v.name, v.value]));
  assert.equal(byName['Median resale price'], 517500);
  assert.equal(byName['Median price per square foot'], 585); // rounded, same as the page's $585 psf
  assert.equal(byName['Transaction count'], 892);
});

test('town FAQPage answers quote the same numbers as the Dataset', () => {
  const [, faq] = buildTownSchema({
    t: 'Bedok',
    canonical: 'https://joetay.com/hdb-prices/bedok/',
    generatedAt: '2026-07',
    window12,
    cur: { med: 545400, n: 1224, psf: 589 },
    yoy: -2.8,
    DATASET,
    API,
  });
  assert.equal(faq['@type'], 'FAQPage');
  assert.equal(faq.mainEntity.length, 3);
  const priceAnswer = faq.mainEntity[0].acceptedAnswer.text;
  assert.match(priceAnswer, /\$545,400/); // exact formatted median, not re-rounded
  assert.match(priceAnswer, /1224/);
  const yoyAnswer = faq.mainEntity[2].acceptedAnswer.text;
  assert.match(yoyAnswer, /fallen 2\.8%/);
});

test('a null YoY (insufficient prior-window data) never fabricates a percentage', () => {
  const [, faq] = buildTownSchema({
    t: 'Bukit Timah',
    canonical: 'https://joetay.com/hdb-prices/bukit-timah/',
    generatedAt: '2026-07',
    window12,
    cur: { med: 990000, n: 57, psf: 825 },
    yoy: null,
    DATASET,
    API,
  });
  const yoyAnswer = faq.mainEntity[2].acceptedAnswer.text;
  assert.doesNotMatch(yoyAnswer, /%/);
  assert.match(yoyAnswer, /not enough data|isn't enough data/);
});

test('town price answers distinguish a rounded zero from a rise, fall or missing year', () => {
  const answer = yoy => buildTownSchema({
    t: 'Bedok', canonical: 'https://joetay.com/hdb-prices/bedok/', generatedAt: '2026-07',
    window12, cur: { med: 545400, n: 1224, psf: 589 }, yoy, DATASET, API,
  })[1].mainEntity[2].acceptedAnswer.text;
  for (const yoy of [-0.049, 0, 0.049]) {
    assert.match(answer(yoy), /^The like-for-like change in HDB resale prices in Bedok rounded to 0\.0% over the past year/);
  }
  assert.match(answer(-0.05), /have fallen 0\.1%/);
  assert.match(answer(0.05), /have risen 0\.1%/);
  assert.doesNotMatch(answer(null), /%/);
});

test('hub schema identifies the actual highest median and the cheapest town per flat type', () => {
  const indexRows = [
    { town: 'Ang Mo Kio', s: 'ang-mo-kio', med: 517500, n: 892, types: { '3 ROOM': { med: 420000, n: 400 }, '4 ROOM': { med: 615000, n: 300 } } },
    { town: 'Bukit Timah', s: 'bukit-timah', med: 990000, n: 57, types: { '4 ROOM': { med: 938000, n: 20 }, '3 ROOM': { med: 300000, n: 4 } } },
    { town: 'Jurong West', s: 'jurong-west', med: 560000, n: 1470, types: { '3 ROOM': { med: 430000, n: 300 }, '4 ROOM': { med: 535000, n: 600 } } },
  ];
  const [dataset, faq] = buildHubSchema({
    canonical: 'https://joetay.com/hdb-prices/',
    generatedAt: '2026-07',
    indexRows,
    DATASET,
    API,
    dateModified: '2026-08-03',
  });
  const byName = Object.fromEntries(dataset.variableMeasured.map((v) => [v.name, v.value]));
  assert.equal(byName['Town count'], 3);
  assert.equal(byName['Total 12-month transaction count'], 892 + 1470 + 57);
  assert.equal(dataset.dateModified, '2026-08-03');

  const highestQ = faq.mainEntity.find((q) => /highest/.test(q.name));
  assert.match(highestQ.acceptedAnswer.text, /Bukit Timah/);
  // JOE-469: no all-flat-types "lowest median" answer; one per flat type.
  assert.ok(!faq.mainEntity.some((q) => /lowest/.test(q.name) && !/3-room/.test(q.name)));
  const cheapest = (label) => faq.mainEntity.find((q) => q.name === `Which towns had the lowest median prices for ${label} HDB flats?`);
  // Bukit Timah's 3-room median is lower but rests on 4 sales, so it is not compared.
  assert.match(cheapest('3-room').acceptedAnswer.text, /^Ang Mo Kio \(400 sales\) had the lowest median resale price for 3-room flats at \$420,000/);
  assert.match(cheapest('3-room').acceptedAnswer.text, /Jurong West followed at \$430,000/);
  // 4-room and 5-room are left to the insights article, which the hub links.
  assert.equal(cheapest('4-room'), undefined, '4-room cheapest town belongs to the insights article');
  assert.equal(cheapest('5-room'), undefined, '5-room cheapest town belongs to the insights article');
});

test('hub answers group tied prices at the displayed dollar and skip small samples', () => {
  const row = (town, med, n) => ({
    town, n: 123, med: 501000, types: { '2 ROOM': { med, n } },
  });
  const answers = (indexRows) => buildHubSchema({
    canonical: 'https://joetay.com/hdb-prices/', generatedAt: '2026-12', indexRows, DATASET, API,
  })[1].mainEntity.map(q => q.acceptedAnswer.text);
  const tied = [row('Geylang', 280000.4, 10), row('Toa Payoh', 280000, 21)];
  const result = answers([...tied, row('Bedok', 300000, 11), row('Bishan', 300000, 15), row('City', 250000, 9)]);
  const price = result.find(a => a.includes('2-room'));
  assert.match(price, /^Geylang \(10 sales\) and Toa Payoh \(21 sales\) shared the lowest median resale price for 2-room flats at \$280,000 in the 12 months to Dec 2026\./);
  assert.match(price, /Bedok and Bishan followed at \$300,000\. We compared 4 towns, each with at least 10 sales of this flat type\./);
  assert.doesNotMatch(price, /City|250,000/);
  assert.ok(answers(tied).some(a => a.includes('Geylang (123 sales) and Toa Payoh (123 sales) shared the highest median')));
  assert.ok(answers(tied).some(a => a.includes('shared the lowest median resale price for 2-room') && !a.includes('followed')));
  assert.ok(!answers(tied.slice(0, 1)).some(a => a.includes('lowest median resale price for 2-room')));
});

test('hub FAQ gives the Singapore median and a like-for-like answer, never a forecast', () => {
  const indexRows = [{ town: 'Bedok', s: 'bedok', med: 545400, n: 1224, types: {} }];
  const base = { canonical: 'https://joetay.com/hdb-prices/', generatedAt: '2026-07', indexRows, DATASET, API };
  const singapore = { med: 600000, n: 25000, yoy: -1.2, types: { '4 ROOM': { med: 610000, n: 11000 } } };
  const [, faq] = buildHubSchema({ ...base, singapore });
  const sg = faq.mainEntity.find((q) => q.name === 'What is the median HDB resale price in Singapore?');
  assert.equal(sg.acceptedAnswer.text, 'Singapore’s median HDB resale price was $600,000 across 25,000 sales in the 12 months to Jul 2026. The median was $610,000 for 4-room flats.');
  const going = (yoy) => buildHubSchema({ ...base, singapore: { ...singapore, yoy } })[1].mainEntity.find((q) => q.name === 'Are HDB resale prices going down in 2026?').acceptedAnswer.text;
  const down = faq.mainEntity.find((q) => q.name === 'Are HDB resale prices going down in 2026?');
  // Under 2% either way is "Broadly flat.", not a Yes or No.
  assert.match(down.acceptedAnswer.text, /^Broadly flat\. Like for like, HDB resale prices across Singapore have fallen 1\.2%/);
  assert.match(down.acceptedAnswer.text, /not a forecast/);
  assert.match(going(1.9), /^Broadly flat\. Like for like, [^.]* have risen 1\.9%/);
  assert.match(going(-2.4), /^Yes\. Like for like, [^.]* have fallen 2\.4%/);
  assert.match(going(2), /^No\. Like for like, [^.]* have risen 2\.0%/);
  assert.match(going(3.1), /not a forecast/);
  for (const yoy of [-0.039, 0, 0.039]) {
    assert.match(going(yoy), /^Broadly flat\. The like-for-like change in HDB resale prices across Singapore rounded to 0\.0% in the 12 months to Jul 2026/);
  }
  const [, flat] = buildHubSchema({ ...base, singapore: { ...singapore, yoy: null } });
  assert.doesNotMatch(flat.mainEntity.find((q) => /going down/.test(q.name)).acceptedAnswer.text, /%/);
});

// Google requires FAQPage content to be visible on the page; JSON-LD-only Q&A
// risks a manual action for spammy structured data. The generator renders the
// visible block from the same node it serialises, so this pins that faqHtml
// reproduces every question and answer verbatim.
test('faqHtml renders every schema question and answer verbatim', async () => {
  const { faqHtml } = await import('../scripts/lib/estate-schema.mjs');
  const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const [, faq] = buildTownSchema({
    t: 'Tampines',
    canonical: 'https://joetay.com/hdb-prices/tampines/',
    generatedAt: '2026-07',
    window12: ['2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02',
      '2026-01', '2025-12', '2025-11', '2025-10', '2025-09', '2025-08'],
    cur: { med: 545400, psf: 585, n: 1224 },
    yoy: -2.8,
    DATASET,
    API,
  });

  const html = faqHtml(faq, esc);
  for (const q of faq.mainEntity) {
    assert.ok(html.includes(esc(q.name)), `question not rendered: ${q.name}`);
    assert.ok(html.includes(esc(q.acceptedAnswer.text)), `answer not rendered: ${q.name}`);
  }
  assert.equal((html.match(/<details/g) || []).length, faq.mainEntity.length);
});

// JOE-448: with town names and numbers masked, 99.9% of town-page prose
// sentences appeared on 3+ town pages, and the psf question restated the value card. Town facts counted from the
// same 12-month rows replace it; without them the FAQ is unchanged.
const row = (street_name, resale_price, extra = {}) => ({
  street_name, resale_price: String(resale_price), month: '2026-07', flat_type: '4 ROOM', block: '1', storey_range: '04 TO 06', ...extra,
});

test('townFacts counts the busiest streets and finds the highest sale', () => {
  const inWin = [
    row('BEDOK RESERVOIR RD', 500000), row('BEDOK RESERVOIR RD', 510000), row('BEDOK RESERVOIR RD', 520000),
    row('BEDOK NTH RD', 400000), row('BEDOK NTH RD', 410000),
    row("QUEEN'S RD", 1200000, { flat_type: 'EXECUTIVE', block: '152C', storey_range: '10 TO 12', month: '2026-05' }),
    row('NEW UPPER CHANGI RD', 1200000, { flat_type: '5 ROOM', block: '9', storey_range: '07 TO 09', month: '2026-06' }),
    row('ALPHA ST', 300000),
  ];
  const facts = townFacts(inWin);
  assert.deepEqual(facts.topStreets, [
    { street: 'Bedok Reservoir Rd', sales: 3 },
    { street: 'Bedok Nth Rd', sales: 2 },
    // Streets tied with the third are all listed (up to 5), never cut alphabetically.
    { street: 'Alpha St', sales: 1 },
    { street: 'New Upper Changi Rd', sales: 1 },
    { street: "Queen's Rd", sales: 1 },
  ]);
  const many = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => row(`${name} ST`, 1));
  assert.equal(townFacts(many).topStreets.length, 5, 'a tie list is capped at 5');
  // A tie on price goes to the newer sale.
  assert.deepEqual(facts.highest, { price: 1200000, flatType: '5 Room', block: '9', street: 'New Upper Changi Rd', storeyRange: '7 to 9', month: '2026-06' });
  assert.equal(townFacts([row("QUEEN'S RD", 1)]).topStreets[0].street, "Queen's Rd");
  assert.equal(townFacts([row('LOR 1A TOA PAYOH', 1)]).highest.street, 'Lor 1A Toa Payoh');
});

test('titleCase keeps lettered numbers and possessives the way the dataset means them', () => {
  assert.equal(titleCase('LOR 1A TOA PAYOH'), 'Lor 1A Toa Payoh');
  assert.equal(titleCase("QUEEN'S RD"), "Queen's Rd");
  assert.equal(titleCase('KALLANG/WHAMPOA'), 'Kallang/Whampoa');
  assert.equal(titleCase('MULTI-GENERATION'), 'Multi-Generation');
  assert.equal(titleCase('BEDOK NTH ST 3'), 'Bedok Nth St 3');
  assert.equal(titleCase('3 ROOM'), '3 Room');
});

test('with facts, the psf question gives way to streets and the highest sale; year on year stays third', () => {
  const base = { t: 'Bedok', canonical: 'https://joetay.com/hdb-prices/bedok/', generatedAt: '2026-07', window12, cur: { med: 545400, n: 1224, psf: 589 }, yoy: -2.8, DATASET, API };
  const [, plain] = buildTownSchema(base);
  assert.equal(plain.mainEntity.length, 3);
  assert.match(plain.mainEntity[1].name, /price per square foot/);

  const facts = {
    topStreets: [{ street: 'Bedok Reservoir Rd', sales: 227 }, { street: 'Bedok Nth Rd', sales: 140 }, { street: 'Bedok Nth St 3', sales: 101 }],
    highest: { price: 1458888, flatType: 'Executive', block: '152C', street: 'Bedok Sth Rd', storeyRange: '10 to 12', month: '2026-06' },
  };
  const [, faq] = buildTownSchema({ ...base, facts });
  assert.deepEqual(faq.mainEntity.map((q) => q.name), [
    'What is the median HDB resale price in Bedok?',
    'Which streets in Bedok have the most HDB resale sales?',
    'Have HDB prices in Bedok gone up or down over the past year?',
    'What was the highest HDB resale price in Bedok in the last 12 months?',
  ]);
  assert.equal(faq.mainEntity[0].acceptedAnswer.text, plain.mainEntity[0].acceptedAnswer.text);
  assert.match(faq.mainEntity[1].acceptedAnswer.text, /Bedok Reservoir Rd \(227 sales\), Bedok Nth Rd \(140 sales\) and Bedok Nth St 3 \(101 sales\), out of 1224 sales/);
  assert.match(faq.mainEntity[2].acceptedAnswer.text, /fallen 2\.8%/);
  assert.equal(
    faq.mainEntity[3].acceptedAnswer.text,
    '$1,458,888, for an Executive flat at Blk 152C Bedok Sth Rd, storeys 10 to 12, sold in 2026-06. It is the highest of 1224 registered resale transactions in Bedok in the 12 months to 2026-07.',
  );
  assert.ok(!faq.mainEntity.some((q) => /psf/.test(q.name)));
});

test("a town page's visible FAQ and FAQPage JSON-LD carry the same town facts", () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const html = fs.readFileSync(path.join(ROOT, 'hdb-prices', 'bedok', 'index.html'), 'utf8');
  const faq = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map((m) => JSON.parse(m[1]))
    .flatMap((node) => node['@graph'] || [node])
    .find((node) => node['@type'] === 'FAQPage');
  // Four town questions, then one per flat type with a section on the page.
  const sections = [...html.matchAll(/<section data-est="type" id="([^"]+)">/g)].length;
  assert.ok(sections >= 3, `only ${sections} flat-type sections on Bedok`);
  assert.equal(faq.mainEntity.length, 4 + sections);
  assert.ok(faq.mainEntity.slice(4).every((q) => /^How much is an? .+ resale flat in Bedok in \d{4}\?$/.test(q.name)));
  assert.match(faq.mainEntity[1].name, /^Which streets in Bedok have the most HDB resale sales\?$/);
  assert.match(faq.mainEntity[3].name, /^What was the highest HDB resale price in Bedok in the last 12 months\?$/);
  const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  assert.ok(html.includes(faqHtml(faq, esc)), 'visible FAQ differs from the FAQPage JSON-LD');
});

// JOE-345: every town page used one template and differed only in its figures;
// Google crawled /hdb-prices/bedok/ on 15 Oct 2026 and chose not to index it.
// Each page now carries a street breakdown no other town page has.
test('every town page breaks prices down by its own streets', () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const towns = fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.ok(towns.length >= 26, `expected the town pages, found ${towns.length}`);
  const tables = new Set();
  for (const town of towns) {
    const html = fs.readFileSync(path.join(ROOT, 'hdb-prices', town, 'index.html'), 'utf8');
    const at = html.indexOf('HDB resale prices by street</h2>');
    assert.ok(at !== -1, `${town}: missing the by-street table`);
    const table = html.slice(at, html.indexOf('</table>', at));
    const rows = table.match(/<tr><td style="text-align:left">/g) || [];
    assert.ok(rows.length >= 2, `${town}: only ${rows.length} streets listed`);
    tables.add(table.replace(/^[^<]*<\/h2>/, ''));
  }
  assert.equal(tables.size, towns.length, 'two towns rendered an identical street table');
});

// ── JOE-469: flat types, flat models, blocks, rents and freshness ──

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const townCss = fs.readFileSync(path.join(ROOT, 'assets/town-sales.css'), 'utf8');
const townDirs = () => fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const readTown = (town) => fs.readFileSync(path.join(ROOT, 'hdb-prices', town, 'index.html'), 'utf8');
const readHub = () => fs.readFileSync(path.join(ROOT, 'hdb-prices', 'index.html'), 'utf8');
const ldNodes = (html) => [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
  .map((m) => JSON.parse(m[1]))
  .flatMap((node) => node['@graph'] || [node]);
const decode = (s) => s.replace(/&amp;/g, '&');
const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sale = (extra) => ({
  month: '2026-07', town: 'YISHUN', flat_type: '4 ROOM', block: '1', street_name: 'YISHUN RING RD', storey_range: '04 TO 06',
  floor_area_sqm: '93', flat_model: 'Model A', lease_commence_date: '1988', remaining_lease: '61 years 02 months', resale_price: '500000', ...extra,
});

test('every flat type with enough sales gets its own section, headed the way people search', () => {
  for (const town of townDirs()) {
    const html = readTown(town);
    const table = html.split('id="town-prices"')[1].split('</table>')[0];
    const rows = [...table.matchAll(/<tr><td>(?:<a href="#([^"]+)">)?([^<]+)(?:<\/a>)?<\/td><td>.*?<\/td><td>[^<]+<\/td><td>(?:<a [^>]+>)?(\d+)(?: sales<\/a>)?<\/td><\/tr>/g)];
    assert.equal(rows.length, (table.match(/<tr><td>/g) || []).length, town);
    assert.ok(rows.length >= 2, `${town}: flat-type table not found`);
    for (const [, id, label, n] of rows) {
      if (label === '1 Room' || Number(n) < MIN_TYPE_SALES) {
        assert.equal(id, undefined, town);
        continue;
      }
      assert.ok(id, `${town}: a flat type with ${n} sales is not linked to a section`);
      const h2 = html.match(new RegExp(`<section data-est="type" id="${id}">\\s*<h2>How much is an? [^<]+ HDB resale flat in [^<]+\\?</h2>`));
      assert.ok(h2, `${town}: no "How much is a … HDB resale flat" section for #${id}`);
    }
  }
});

test('typeStats keeps only flat types with enough sales and reports their range', () => {
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => sale({ resale_price: String(500000 + i * 10000) })),
    ...Array.from({ length: 9 }, () => sale({ flat_type: '3 ROOM' })),
  ];
  const types = typeStats(rows);
  assert.deepEqual(types.map((s) => s.id), ['4-room']);
  assert.equal(types[0].n, 10);
  assert.equal(types[0].med, 545000);
  assert.equal(types[0].lowest.resale_price, '500000');
  assert.equal(types[0].highest.resale_price, '590000');
});

test('a lower overall median can reverse in both remaining lease groups', () => {
  const group = (type, n, price, years) => Array.from({ length: n }, () =>
    sale({ flat_type: type, resale_price: price, floor_area_sqm: type === '2 ROOM' ? 47 : 63, remaining_lease: years }));
  const small = [...group('2 ROOM', 5, 300000, '59 years 11 months'), ...group('2 ROOM', 10, 500000, '80 years')];
  const large = [...group('3 ROOM', 10, 400000, '50 years'), ...group('3 ROOM', 5, 800000, '85 years')];
  const render = rows => compareTypeLeases({ t: 'A & B', types: typeStats(rows), window12, esc });
  const html = render([...large, ...small]);
  assert.ok(html.includes('Were 3-room flats cheaper than 2-room flats in A &amp; B?'));
  assert.ok(html.includes('From Aug 2025 to Jul 2026, the <a href="#3-room">3-room median</a> was <strong>$100,000 lower</strong>'));
  assert.ok(html.includes('With under 60 years left, the 3-room median was $400,000 (10 sales), $100,000 above the 2-room median of $300,000 (5 sales).'));
  assert.ok(html.includes('With 80 years or more left, the 3-room median was $800,000 (5 sales), $300,000 above the 2-room median of $500,000 (10 sales).'));
  const thin = render([...small.slice(1), ...large]);
  assert.ok(!thin.includes('under 60 years') && thin.includes('80 years or more'));
  assert.equal(render([...small.slice(1), ...large.slice(0, -1)]), '');
  assert.equal(render([...small.slice(6), ...large]), '');
  assert.equal(render([...small, ...large.map(r => ({ ...r, flat_type: '4 ROOM' }))]), '');
});

test('lease comparisons respect displayed prices, missing leases and Executive flat types', () => {
  const group = (ft, price, area) => Array.from({ length: 10 }, (_, i) =>
    sale({ flat_type: ft, resale_price: price, floor_area_sqm: area, remaining_lease: i < 5 ? '60 years' : '79 years 11 months' }));
  const smaller = group('5 ROOM', 900000.4, 110);
  const render = executive => compareTypeLeases({ t: 'T', types: typeStats([...smaller, ...executive]), window12, esc });
  const larger = group('EXECUTIVE', 870000, 147);
  const result = render(larger);
  assert.ok(result.includes('href="#executive">Executive median</a>'));
  assert.ok(result.includes('With 60 to 79 years left, the Executive median was $870,000 (10 sales), $30,000 below'));
  assert.equal(render(group('EXECUTIVE', 900000, 147)), '');
  assert.equal(render(group('EXECUTIVE', 930000, 147)), '');
  assert.equal(render(group('EXECUTIVE', 870000, 100)), '');
  assert.equal(render(larger.map(r => ({ ...r, remaining_lease: null }))), '');
});

test('Sengkang compares the 4-room and 5-room medians across the same lease bands', () => {
  const group = (flat_type, n, years, price) => Array.from({ length: n }, () => sale({
    flat_type, remaining_lease: years + ' years', resale_price: String(price),
    floor_area_sqm: flat_type === '4 ROOM' ? '93' : '112',
  }));
  // More 4-room flats have longer leases, so the overall gap can be smaller
  // than either of the differences within the two lease bands.
  const rows = [...group('4 ROOM', 5, 79, 578000), ...group('4 ROOM', 10, 80, 670000),
    ...group('5 ROOM', 10, 79, 660000), ...group('5 ROOM', 5, 80, 820000)];
  const listingPaths = { '4-room': '/four/', '5-room': '/five/' };
  const render = (tx, paths = listingPaths, t = 'Sengkang') =>
    compareTypeLeases({ t, types: typeStats(tx), window12, listingPaths: paths, esc });
  const html = render(rows);
  assert.equal((html.match(/id="compare-4-room-5-room"/g) || []).length, 1);
  assert.match(html, /From Aug 2025 to Jul 2026.*\$10,000 lower/);
  // Raise the overall 5-room median, leaving the two lease groups intact.
  const shifted = rows.map(r => r.flat_type === '5 ROOM'
    ? { ...r, resale_price: String(Number(r.resale_price) + 65000) } : r);
  const comparison = render(shifted);
  assert.match(comparison, /4-room.*5-room.*Sengkang/);
  const text = comparison.replace(/<[^>]+>/g, '');
  assert.match(text, /80 years of lease remained on 67% of 4-room flats \(10 of 15\) and 33% of 5-room flats \(5 of 15\)/);
  const level = rows.map(r => r.flat_type === '5 ROOM'
    ? { ...r, resale_price: String(Number(r.resale_price) + 10000) } : r);
  assert.match(render(level), /was <strong>the same<\/strong> as/);
  assert.equal(render([...shifted, sale({ remaining_lease: null })]), '');
  assert.match(comparison, /From Aug 2025 to Jul 2026.*\$55,000 higher/);
  assert.match(comparison, /With 60 to 79 years left.*\$725,000 \(10 sales\).*?\$147,000 above.*\$578,000 \(5 sales\)/);
  assert.match(comparison, /With 80 years or more left.*\$885,000 \(5 sales\).*?\$215,000 above.*\$670,000 \(10 sales\)/);
  assert.ok(comparison.includes('href="/four/#by-lease"') && comparison.includes('href="/five/#by-lease"'));
  assert.equal(render(shifted, listingPaths, 'Elsewhere'), '');
  assert.equal(render(shifted.slice(1)), '');
  assert.equal(render(shifted.map(r => ({ ...r, remaining_lease: null }))), '');
  assert.equal(render(shifted, { '4-room': '/four/' }), '');
});

test('Sengkang lease comparisons agree with the two current resale guides', () => {
  const html = readTown('sengkang');
  const note = html.split('id="compare-4-room-5-room"')[1]?.split('</section>')[0];
  const shortcuts = html.split('data-jt-value-card')[0];
  assert.equal(shortcuts.includes('href="#compare-4-room-5-room"'), Boolean(note));
  const { sales } = JSON.parse(fs.readFileSync(path.join(ROOT, 'hdb-prices/sengkang/sales.json'), 'utf8'));
  const sizes = ['4-room', '5-room'];
  const groups = [[0, 60], [60, 80], [80, 100]].map(([lo, hi]) => sizes.map(size =>
    (sales[size] || []).filter(r => r[5] != null && r[5] >= lo && r[5] < hi).map(r => r[6])
  )).filter(pair => pair.every(prices => prices.length >= 5));
  if (groups.length < 2 || sizes.some(size => sales[size].some(row => row[5] == null))) return;
  assert.ok(note, 'compare both flat types with the same lease left');
  for (const [i, size] of sizes.entries()) {
    const guide = '/hdb-prices/sengkang/' + size + '/';
    const target = fs.readFileSync(path.join(ROOT, guide, 'index.html'), 'utf8');
    assert.ok(note.includes('href="' + guide + '#by-lease"'));
    const table = target.split('id="by-lease"')[1].split('</table>')[0];
    for (const pair of groups) {
      const values = pair[i].sort((a, b) => a - b);
      const mid = Math.floor(values.length / 2);
      const price = Math.round((values[mid] + values[values.length - 1 - mid]) / 2);
      const label = '$' + price.toLocaleString('en-SG');
      assert.ok(note.includes(label + ' (' + values.length + ' sales)'), size);
      assert.ok(table.includes('>' + label + '</td>'), size);
    }
  }
});

test('town record answers include all sales at the high, including two sales in one block', () => {
  const tx = [
    sale({ block: '2', street_name: 'YISHUN ST 11', flat_type: 'EXECUTIVE', resale_price: '900000' }),
    sale({ block: '1', month: '2026-04', resale_price: '900000' }),
    sale({ block: '1', month: '2026-03', resale_price: '900000' }),
    sale({ block: '3', resale_price: '899999.99' }),
  ];
  const build = entries => buildTownSchema({ t: 'Yishun', canonical: 'https://joetay.com/hdb-prices/yishun/',
    generatedAt: '2026-07', window12, cur: { med: 900000, psf: 500, n: entries.length }, yoy: 1,
    DATASET, API, facts: townFacts(entries) })[1];
  const faq = build(tx);
  const answer = faq.mainEntity[3].acceptedAnswer.text;
  assert.ok(answer.includes('3 of 4 sales in Yishun shared the top price of $900,000'));
  assert.ok(answer.includes('Blk 1 Yishun Ring Rd (4-room, storeys 4–6 in Mar 2026 and 4–6 in Apr 2026)'));
  assert.ok(answer.includes('Blk 2 Yishun St 11 (Executive, storeys 4–6 in Jul 2026)'));
  assert.ok(!answer.includes('Blk 3'));
  assert.ok(faqHtml(faq, esc).includes(answer));
  assert.equal(build([...tx].reverse()).mainEntity[3].acceptedAnswer.text, answer);
});

test('flat-type records count registrations even when their published details coincide', () => {
  const render = tx => flatTypeSections({ t: 'Yishun', types: typeStats(tx), window12, esc });
  const low = sale({ block: '512', resale_price: '380000' });
  const tx = [low, { ...low }, ...Array.from({ length: 6 }, () => sale({ resale_price: '400000' })),
    sale({ block: '100', resale_price: '500000' }), sale({ block: '101', resale_price: '500000' })];
  const text = render(tx).split('Lowest: ')[1].split('</p>')[0];
  assert.ok(text.startsWith('$380,000 (2 sales) at Blk 512 Yishun Ring Rd'));
  assert.equal(text.split('Blk 512').length, 2);
  assert.match(text, /Highest: \$500,000 \(2 sales\) at Blk 100 .* and Blk 101 /);
  assert.ok(render(tx.map(() => low)).includes('All 10 sales were at $380,000.'));
});

test('published street tables retain every street reaching the tenth count in the town sales file', () => {
  for (const town of townDirs()) {
    const table = readTown(town).split('HDB resale prices by street</h2>')[1].split('</table>')[0];
    const rows = [...table.matchAll(/<tr><td style="text-align:left">(.+?)<\/td><td>(\d+)<\/td>/g)]
      .map(([, name, count]) => [decode(name.replace(/<[^>]+>/g, '')), Number(count)]);
    if (rows.length < 10) continue;
    const cutoff = rows[9][1];
    for (const [, count] of rows.slice(10)) assert.equal(count, cutoff, town);
    // The file excludes thin flat types, so its counts are a lower bound.
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'hdb-prices', town, 'sales.json'), 'utf8'));
    const counts = new Map();
    for (const [, , index] of Object.values(data.sales).flat()) {
      const street = titleCase(data.streets[index][0]);
      counts.set(street, (counts.get(street) || 0) + 1);
    }
    const published = new Map(rows);
    for (const [street, count] of counts) {
      if (count >= cutoff) assert.ok(published.get(street) >= count, town + ' ' + street);
    }
  }
});

test('buyer comparisons pool the last three full months across New Year and omit thin samples', () => {
  const months = ['2027-01', '2026-12', '2026-11', '2026-10', '2026-09', '2026-08', ...window12.slice(0, 6)];
  const rows = [3, 4, 5].flatMap(size => {
    const row = (month, price) => sale({ month, flat_type: `${size} ROOM`, resale_price: String(price) });
    return [
      ...Array.from({ length: 8 }, (_, i) => row('2027-01', 500000 + i * 10000)),
      row('2026-12', 400000), row('2026-11', 410000),
      ...Array.from({ length: 4 }, () => row('2026-10', 200000)),
    ];
  });
  const input = { t: 'Queenstown', types: typeStats(rows), window12: months };
  const html = buyerPriceTable(input);
  assert.match(html, /Median prices to Jan 2027/);
  assert.equal(html.split('<td><b>$525,000</b><br>10 sales</td><td><b>$505,000</b><br>14 sales</td>').length, 4);
  assert.ok(html.includes('From Nov 2026 to Jan 2027, <strong>10 of 10</strong> 4-room flats in Queenstown sold for $1,000,000 or less.'));
  assert.equal(buyerPriceTable({ ...input, types: typeStats(rows.slice(1)) }), '');
  assert.equal(buyerPriceTable({ ...input, types: input.types.slice(1) }), '');
  assert.equal(buyerPriceTable({ ...input, window12: months.slice(1) }), '');
  assert.equal(buyerPriceTable({ ...input, t: 'Yishun' }), '');
  const west = () => buyerPriceTable({ ...input, t: 'Jurong West', types: typeStats(rows) });
  const five = rows.find(r => r.flat_type === '5 ROOM');
  five.resale_price = '600000';
  assert.ok(west().includes('<strong>10 of 10</strong> 5-room flats in Jurong West sold for $600,000 or less.'));
  five.resale_price = '600001';
  assert.match(west(), /<caption>/);
  assert.doesNotMatch(west(), /or less/);
  five.resale_price = '';
  assert.equal(west(), '');
});

test('Bukit Batok compares two through five rooms and keeps annual links when recent sales are sparse', () => {
  const rows = [2, 3, 4, 5].flatMap(size => Array.from({ length: 10 }, () =>
    sale({ month: window12[0], flat_type: `${size} ROOM`, resale_price: String(100000 + size * 100000) })));
  const input = { t: 'Bukit Batok', types: typeStats(rows), window12, esc, hasMaisonette: true };
  const table = buyerPriceTable(input);
  assert.match(table, /href="#2-room">2-room/);
  assert.match(table, /<strong>10 of 10<\/strong> 3-room flats in Bukit Batok sold for \$400,000 or less/);
  assert.match(table, /href="#for-sale">Check an asking price/);
  const guide = buyerGuide({ ...input, compareFourSizes: true });
  assert.match(guide, /href="#medians"/);
  assert.match(guide, /href="#maisonettes"/);
  assert.doesNotMatch(guide, /12-month resale medians/);
  const copy = buyerSearchCopy({ ...input, n: rows.length, latestFullMonth: window12[0], models: [] });
  assert.match(copy.desc, /2-room \$300k, 3-room \$400k, 4-room \$500k, 5-room \$600k/);
  rows[0].month = window12[3];
  assert.match(buyerPriceTable({ ...input, types: typeStats(rows) }), /Fewer than<br>10 sales<\/td><td><b>\$300,000<\/b><br>10 sales/);
  assert.equal(buyerPriceTable({ ...input, types: typeStats(rows.slice(1)) }), '');
  rows[10].month = window12[3];
  const sparse = { ...input, types: typeStats(rows) };
  assert.equal(buyerPriceTable(sparse), '');
  assert.match(buyerGuide(sparse), /href="#2-room"/);
  assert.doesNotMatch(buyerGuide(sparse), /href="#medians"/);
  assert.equal(buyerSearchCopy({ ...sparse, types: typeStats(rows.slice(1)), n: rows.length - 1,
    latestFullMonth: window12[0], models: [] }), null);
});

test('Hougang separates recent 3-room budgets from annual sales on the two named streets', () => {
  const t = 'Hougang';
  const make = extra => sale({ town: 'HOUGANG', flat_type: '3 ROOM', resale_price: '450000',
    street_name: 'HOUGANG AVE 8', remaining_lease: '60 years 00 months', ...extra });
  const rows = [2, 4, 5].flatMap(n => Array.from({ length: 10 }, () =>
    make({ flat_type: `${n} ROOM`, resale_price: String(n * 150000) })));
  rows.push(...Array.from({ length: 10 }, () => make({})));
  rows.push(make({ resale_price: '450001' }), make({ remaining_lease: '59 years 11 months' }),
    make({ street_name: 'HOUGANG CTRL', month: window12[3] }));
  const input = () => ({ t, types: typeStats(rows), window12, esc });
  const table = buyerPriceTable(input());
  assert.match(table, /<strong>11 of 12<\/strong> 3-room flats in Hougang sold for \$450,000 or less\. Of those, 10 had at least 60 years left/);
  assert.match(table, /href="#2-room">2-room/);
  const detail = flatTypeSections(input());
  assert.match(detail, /12 of 13 in the 12 months/);
  assert.match(detail, /1 of these sales on Hougang Central \(HOUGANG CTRL\) and 12 on Hougang Ave 8/);
  assert.equal(detail.match(/HOUGANG CTRL/g).length, 1);
  const copy = buyerSearchCopy({ ...input(), n: rows.length, latestFullMonth: window12[0], models: [] });
  assert.match(copy.desc, /2-room \$300k, 3-room \$450k, 4-room \$600k, 5-room \$750k/);

  rows.at(-2).remaining_lease = '';
  assert.doesNotMatch(buyerPriceTable(input()), /at least 60 years/);
  rows.at(-1).street_name = '';
  assert.doesNotMatch(flatTypeSections(input()), /HOUGANG CTRL/);
  rows[0].month = window12[3];
  const quiet = buyerPriceTable(input());
  assert.match(quiet, /href="#2-room">2-room<\/a><\/th><td>Fewer than<br>10 sales/);
  assert.match(quiet, /11 of 12<\/strong> 3-room flats in Hougang/);
  assert.match(buyerGuide({ ...input(), compareFourSizes: Boolean(quiet) }), /href="#medians"/);
});

test('Yishun counts the lease left on recent 3-room sales within budget and keeps maisonettes separate', () => {
  const rows = [2, 3, 4, 5].flatMap(size => Array.from({ length: 11 }, (_, i) =>
    sale({ month: window12[0], flat_type: `${size} ROOM`, resale_price: i === 10 ? '400001' : '400000',
      remaining_lease: i < 4 ? '59 years 11 months' : '60 years 00 months' })));
  rows.push(sale({ month: window12[3], flat_type: '3 ROOM', resale_price: '390000' }));
  const render = () => buyerPriceTable({ t: 'Yishun', types: typeStats(rows), window12 });
  assert.match(render(), /<strong>10 of 11<\/strong> 3-room flats in Yishun sold for \$400,000 or less\. Of those, 6 had at least 60 years left on the lease\./);
  assert.match(render(), /href="#2-room"/);
  assert.match(render(), /href="#for-sale"/);
  const copy = buyerSearchCopy({ t: 'Yishun', types: typeStats(rows), n: rows.length, latestFullMonth: window12[0],
    models: [{ model: 'Maisonette', tx: Array.from({ length: 5 }, () => sale({ resale_price: '910000' })) }] });
  assert.match(copy.desc, /2-room \$400k, 3-room \$400k, 4-room \$400k, 5-room \$400k\. Maisonette \$910k/);
  const first = rows.find(row => row.flat_type === '3 ROOM');
  first.remaining_lease = '';
  assert.match(render(), /10 of 11/);
  assert.doesNotMatch(render(), /years left/);
  first.resale_price = '400001';
  assert.doesNotMatch(render(), /or less/);
  assert.match(render(), /Median prices/);
  rows[0].month = rows[1].month = window12[3];
  assert.match(render(), /Fewer than<br>10 sales/);
  for (const row of rows.filter(r => r.flat_type === '2 ROOM')) row.month = window12[3];
  assert.match(render(), /Fewer than<br>10 sales<\/td><td><b>\$400,000<\/b><br>11 sales/);
  rows[0].resale_price = '';
  assert.equal(render(), '');
});

test('optional 2-room medians follow annual and recent thresholds independently', () => {
  for (const t of ['Sengkang', 'Tampines', 'Woodlands']) {
    const town = t.toUpperCase();
    const rows = [3, 4, 5].flatMap(size => Array.from({ length: 10 }, () =>
      sale({ town, flat_type: `${size} ROOM` })));
    const two = () => sale({ town, flat_type: '2 ROOM', resale_price: '375000' });
    const render = () => {
      const input = { t, types: typeStats(rows), window12, inWin: rows };
      return {
        table: buyerPriceTable(input),
        copy: buyerSearchCopy({ ...input, n: rows.length, latestFullMonth: window12[0], models: [] }),
      };
    };
    rows.push(...Array.from({ length: 9 }, two));
    const sparse = render();
    assert.match(sparse.table, /href="#3-room"/);
    assert.doesNotMatch(sparse.table + sparse.copy.desc, /2-room/);
    assert.match(sparse.copy.title, /3- to 5-Room/);
    rows.push({ ...two(), month: window12[3] });
    const annual = render();
    assert.match(annual.table, /href="#2-room">2-room<\/a><\/th><td>Fewer than<br>10 sales<\/td><td><b>\$375,000<\/b><br>10 sales/);
    assert.match(annual.copy.title, /2- to 5-Room/);
    assert.match(annual.copy.desc, /2-room \$375k, 3-room/);
    rows.push(two());
    assert.match(render().table, /href="#2-room">2-room<\/a><\/th><td><b>\$375,000<\/b><br>10 sales<\/td><td><b>\$375,000<\/b><br>11 sales/);
  }
});

test('Woodlands compares 4-room and 5-room sales at the same budget over three complete months', () => {
  const rows = [[3, 12], [4, 11], [5, 10]].flatMap(([size, inBudget]) => Array.from({ length: 13 }, (_, i) =>
    sale({ town: 'WOODLANDS', flat_type: `${size} ROOM`, month: window12[i % 3],
      floor_area_sqm: String(i < inBudget ? 22 * size : 164), resale_price: String(i < inBudget ? 600000 : 600001) })));
  rows.push(sale({ town: 'WOODLANDS', flat_type: '5 ROOM', month: window12[3] }));
  const input = () => ({ t: 'Woodlands', types: typeStats(rows), window12 });
  const table = buyerPriceTable(input());
  assert.match(table, /data-ts-recent="600000">From May 2026 to Jul 2026, <strong data-ts-flat="4-room" data-ts-area="88">11 of 13<\/strong>/);
  assert.match(table, /<span>4-room<\/span> flats and <strong data-ts-flat="5-room" data-ts-area="110">10 of 13<\/strong> <span>5-room<\/span> flats in Woodlands sold for \$600,000 or less/);
  assert.match(table, /88\s*m² for <span>4-room<\/span> flats and 110\s*m² for <span>5-room<\/span> flats/);
  assert.match(table, /href="#for-sale">Check an asking price/);
  const copy = buyerSearchCopy({ ...input(), n: rows.length, latestFullMonth: window12[0], models: [] });
  assert.match(copy.title, /Woodlands 3- to 5-Room HDB Resale Prices/);
  assert.match(copy.desc, /40 sales, 12 months to Jul 2026/);
  rows.find(r => r.flat_type === '5 ROOM').resale_price = '600001';
  assert.doesNotMatch(buyerPriceTable(input()), /or less/);
  assert.match(buyerPriceTable(input()), /Median prices/);
  assert.equal(buyerPriceTable({ ...input(), types: input().types.filter(s => s.id !== '4-room') }), '');
});

test('Tampines reports sales strictly below $500k only from a complete register', () => {
  const rows = [3, 4, 5].flatMap(size => window12.flatMap(month =>
    Array.from({ length: 4 }, () => sale({ town: 'TAMPINES', flat_type: `${size} ROOM`, month }))));
  const render = (inWin = rows) => buyerPriceTable({ t: 'Tampines', window12, types: typeStats(inWin), inWin });
  rows[0].resale_price = '499999';
  assert.match(render(), /From Aug 2025 to Jul 2026, <strong>0 of 48<\/strong> 4-room flats in Tampines sold below \$500,000\. The lowest 4-room price was \$500,000\. For 3-room flats, <strong>1 of 48<\/strong>/);
  rows.find(r => r.flat_type === '4 ROOM' && r.month === window12[11]).resale_price = '475000';
  assert.match(render(), /1 of 48<\/strong> 4-room flats in Tampines sold below \$500,000\. The lowest 4-room price was \$475,000/);
  const oneRoom = sale({ town: 'TAMPINES', flat_type: '1 ROOM', resale_price: '250000' });
  assert.equal(render([...rows, oneRoom]), render(), 'a valid 1-room sale leaves the comparison intact');
  for (const incomplete of [
    rows.filter(r => r.month !== window12[11]),
    [...rows, sale({ town: 'TAMPINES', flat_type: 'UNKNOWN' })],
    [...rows, sale({ town: 'TAMPINES', resale_price: 'missing' })],
    [...rows, sale({ town: 'SENGKANG', resale_price: '499999' })],
  ]) {
    assert.doesNotMatch(render(incomplete), /sold below/);
  }
});

test('Sengkang compares 3- and 4-room sales at the same inclusive $550k cap', () => {
  const rows = [3, 4, 5].flatMap(size => Array.from({ length: 14 }, (_, i) =>
    sale({ town: 'SENGKANG', flat_type: `${size} ROOM`, month: window12[i % 3],
      floor_area_sqm: String(i < size + 7 ? size * 23 + i % 2 : 147), resale_price: i < size + 7 ? '550000' : '550001' })));
  rows.push(sale({ month: window12[3], flat_type: '4 ROOM' }));
  const render = () => buyerPriceTable({ t: 'Sengkang', types: typeStats(rows), window12 });
  assert.match(render(), /data-ts-recent="550000">From May 2026 to Jul 2026, <strong data-ts-flat="3-room" data-ts-area="69\.5">10 of 14<\/strong>/);
  assert.match(render(), /<span>3-room<\/span> flats and <strong data-ts-flat="4-room" data-ts-area="92">11 of 14<\/strong> <span>4-room<\/span> flats in Sengkang sold for \$550,000 or less/);
  assert.match(render(), /69\.5\s*m² for <span>3-room<\/span> flats and 92\s*m² for <span>4-room<\/span> flats/);
  rows[0].resale_price = '550001';
  assert.doesNotMatch(render(), /or less/);
  assert.match(render(), /Median prices/);
});

test('Ang Mo Kio and Bukit Panjang compare lease years for recent sales within budget only', () => {
  const rows = [3, 4, 5].flatMap(size => Array.from({ length: 12 }, (_, i) =>
    sale({ flat_type: `${size} ROOM`, month: window12[i % 3], remaining_lease: `${49 + i} years 11 months`,
      resale_price: size === 3 ? (i === 11 ? '400001' : '400000') : '550000' })));
  const render = t => buyerPriceTable({ t, types: typeStats(rows), window12 });
  assert.match(render('Ang Mo Kio'), /11 of 12<\/strong> 3-room flats in Ang Mo Kio sold for \$400,000 or less\. Those flats had 49 to 59 whole years/);
  assert.match(render('Bukit Panjang'), /12 of 12<\/strong> 4-room flats in Bukit Panjang sold for \$550,000 or less\. Of those, 1 had at least 60 years/);
  rows[0].remaining_lease = '';
  assert.doesNotMatch(render('Ang Mo Kio'), /whole years/);
  assert.match(render('Ang Mo Kio'), /11 of 12/);
});

test('town guides distinguish recent budgets from annual prices near MRT stations', () => {
  const rows = [3, 4, 5].flatMap(size => Array.from({ length: 12 }, (_, i) =>
    sale({ flat_type: `${size} ROOM`, month: i === 11 ? window12[3] : window12[i % 3],
      resale_price: String((size === 3 ? 400000 : 550000) + (i === 10 ? 1 : 0)),
      remaining_lease: `${45 + i} years 11 months` })));
  const render = (t, nearStations = false) => buyerPriceTable({ t, types: typeStats(rows), window12, nearStations });
  const east = render('Jurong East');
  assert.doesNotMatch(east, /jurong-east-mrt/);
  assert.match(render('Jurong East', true), /href="#jurong-east-mrt">Compare 12 months of 3-room sales/);
  assert.match(east, /10 of 11<\/strong> 3-room flats in Jurong East sold for \$400,000 or less\. Those flats had 45 to 54 whole years/);
  assert.match(east, /href="#for-sale"/);
  assert.doesNotMatch(east, /sembawang-mrt/);
  const north = render('Sembawang', true);
  assert.match(north, /10 of 11<\/strong> 4-room flats in Sembawang sold for \$550,000 or less/);
  assert.match(north, /href="#sembawang-mrt">Compare 12-month prices near Sembawang and Canberra MRT/);
  assert.doesNotMatch(render('Sembawang'), /sembawang-mrt/);
  assert.match(render('Queenstown', true), /href="#queenstown-mrt">See 12 months of 4-room sales near Queenstown MRT/);
  assert.doesNotMatch(render('Queenstown'), /queenstown-mrt/);
  rows[0].remaining_lease = '';
  assert.doesNotMatch(render('Jurong East'), /whole years/);
  rows.find(row => row.flat_type === '4 ROOM').resale_price = '550001';
  assert.doesNotMatch(render('Sembawang', true), /sold for \$550,000/);
  assert.match(render('Sembawang', true), /href="#for-sale"/);
});

test('quieter towns use six full months for price, size and remaining lease with a sample check', () => {
  for (const t of ['Bukit Timah', 'Central Area', 'Marine Parade']) {
    const rows = [3, 4, 5].flatMap(size => Array.from({ length: 12 }, (_, i) => sale({
      town: t.toUpperCase(), flat_type: `${size} ROOM`,
      month: window12[i >= 10 || (size === 3 && i === 9) ? 6 : i % 6],
      floor_area_sqm: String(i < 5 ? 83 : 90),
      remaining_lease: i >= 10 ? '99 years' : i < 5 ? '48 years 11 months' : '55 years',
      resale_price: i < 5 ? '600000' : '700000',
    })));
    const render = () => buyerPriceTable({t, types:typeStats(rows), window12});
    const html = render();
    assert.match(html, /6 months<\/th><th scope="col">12 months/);
    assert.match(html, /3-room<\/a><\/th><td>Fewer than<br>10 sales<\/td><td><b>\$700,000<\/b><br>12 sales/);
    assert.match(html, /4-room<\/a><\/th><td><b>\$650,000<\/b><br>10 sales/);
    assert.match(html, /Feb 2026 to Jul 2026.*10 4-room flats.*86\.5\s*m².*48 to 55 whole years/);
    assert.doesNotMatch(html, /or less|3 months/);
    const four = rows.filter(r => r.flat_type === '4 ROOM');
    four[1].remaining_lease = '';
    assert.doesNotMatch(render(), /whole years/);
    assert.match(render(), /86\.5\s*m²/);
    four[1].floor_area_sqm = '0';
    assert.doesNotMatch(render(), /m²/);
    assert.match(render(), /6 months/);
    four[1].month = window12[6];
    assert.equal(render(), '');
  }
});

test('a common 4- and 5-room budget uses only matching recent sales for the floor areas', () => {
  for (const t of ['Choa Chu Kang', 'Pasir Ris', 'Punggol']) {
    const rows = [3,4,5].flatMap(size => Array.from({ length: 13 }, (_, i) => sale({
      town: t.toUpperCase(), flat_type: `${size} ROOM`,
      month: window12[i === 12 || (size === 3 && i > 2) ? 3 : i % 3],
      floor_area_sqm: String(i >= 10 ? 165 : size * 25 + (i % 2)),
      resale_price: i === 10 || i === 11 ? '700001' : '700000',
    })));
    const render = () => buyerPriceTable({ t, types: typeStats(rows), window12 });
    const html = render();
    assert.match(html, /3-room<\/a><\/th><td>Fewer than<br>10 sales<\/td><td><b>\$700,000<\/b><br>13 sales/);
    assert.match(html, /data-ts-recent="700000">From May 2026 to Jul 2026, <strong data-ts-flat="4-room" data-ts-area="100\.5">10 of 12<\/strong>/);
    assert.match(html, /<span>4-room<\/span> flats and <strong data-ts-flat="5-room" data-ts-area="125\.5">10 of 12<\/strong> <span>5-room<\/span> flats/);
    assert.ok(html.includes(`in ${t} sold for $700,000 or less.`));
    assert.match(html, /100\.5\s*m² for <span>4-room<\/span> flats and 125\.5\s*m² for <span>5-room<\/span> flats/);
    const large = rows.filter(r => r.flat_type === '5 ROOM');
    large[0].floor_area_sqm = '';
    assert.doesNotMatch(render(), /m²/);
    assert.doesNotMatch(render(), /data-ts-flat/);
    assert.match(render(), /10 of 12/);
    large[0].floor_area_sqm = '125';
    large[0].resale_price = '700001';
    assert.doesNotMatch(render(), /or less|m²/);
    assert.match(render(), /12 sales/);
    for (const r of large.slice(0,3)) r.month = window12[3];
    assert.equal(render(), '');
  }
});

test('Bishan and Serangoon compare four-room sales with the same lease and price limits', () => {
  const sample = (n, price, area) => [
    ...Array.from({ length: n }, () => sale({ remaining_lease: '60 years', resale_price: price, floor_area_sqm: area })),
    sale({ remaining_lease: '59 years 11 months', resale_price: '600000' }),
    sale({ flat_type: '5 ROOM', resale_price: '700000' }),
    sale({ resale_price: '750000.01' }),
  ];
  const b = sample(10, '750000', '84'), s = sample(12, '640000', '103');
  const render = () => bishanSerangoonBudgets(b, s, '2026-07');
  const { Bishan, Serangoon } = render();
  assert.match(Bishan, /year to Jul 2026, 10 of 11 Bishan/);
  assert.match(Serangoon, /year to Jul 2026, 12 of 13 Serangoon/);
  for (const html of [Bishan, Serangoon]) {
    assert.match(html, /4-room flats up to \$750,000/);
    assert.match(html, /\$750,000 and 84 m²/);
    assert.match(html, /\$640,000 and 103 m²/);
  }
  // A thin or incomplete group on either side must suppress both cross-links.
  for (const change of [{ remaining_lease: '' }, { floor_area_sqm: '0' }, { resale_price: '750001' }]) {
    const first = b[0];
    b[0] = { ...first, ...change };
    assert.deepEqual(render(), {});
    b[0] = first;
  }
  s.length = 9;
  assert.deepEqual(render(), {});
});

test('the 100 m² comparison keeps the price and lease boundaries and omits thin or incomplete samples', () => {
  const make = extra => sale({ floor_area_sqm: '100', remaining_lease: '60 years', resale_price: '750000', ...extra });
  const rows = [
    ...Array.from({ length: 10 }, () => make()),
    make({ floor_area_sqm: '99' }), make({ remaining_lease: '59 years 11 months' }),
    make({ resale_price: '750000.01' }), make({ flat_type: '5 ROOM' }),
  ];
  const render = (tx, t = 'Bishan') => flatTypeSections({ t, types: typeStats(tx), window12, esc });
  const pair = tx => bishanSerangoonBudgets(rows, tx, window12[0]);
  assert.match(render(rows), /data-ts-area="100" data-ts-limit="750000" data-ts-matches="10" data-ts-total="11" data-ts-median="750000"/);
  assert.match(pair(rows).Bishan, /href="#4-room">10 in Bishan.*href="\/hdb-prices\/serangoon\/#4-room">10 in Serangoon/);
  assert.doesNotMatch(render(rows, 'Bedok'), /data-ts-area="100"/);
  const thin = rows.slice(1);
  assert.match(pair(thin).Bishan, /10 of 11 met both limits/);
  assert.doesNotMatch(pair(thin).Bishan + pair(thin).Serangoon, /measured at least/);
  assert.doesNotMatch(render(thin), /data-ts-matches/);
  for (const change of [{ floor_area_sqm: '' }, { floor_area_sqm: 'NaN' }, { remaining_lease: '' },
    { remaining_lease: '100 years' }, { resale_price: '0' }]) {
    assert.doesNotMatch(render([...rows, make(change)]), /data-ts-matches/);
  }
});

test('both town comparisons agree with the sales shown when the reader opens each list', () => {
  const towns = ['bishan', 'serangoon'];
  const type = '4-room';
  const samples = towns.map(town => {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'hdb-prices', town, 'sales.json'), 'utf8'));
    const rows = parseTownSales(data, { town, to: data.to, type, count: data.sales[type].length });
    const tx = rows.map(r => ({ flat_type: '4 ROOM', resale_price: r.cents / 100, floor_area_sqm: r.area, remaining_lease: r.years }));
    return { town, to: data.to, rows, tx };
  });
  const [b, s] = samples;
  assert.equal(b.to, s.to);
  const notes = bishanSerangoonBudgets(b.tx, s.tx, b.to);
  for (const { town, rows } of samples) {
    const html = readTown(town);
    const filters = { lease: '60plus', minArea: 100 };
    const all = searchTownSales(rows, filters);
    const matches = searchTownSales(rows, { ...filters, budget: '750,000' });
    const section = html.split('id="4-room">')[1]?.split('</section>')[0] || '';
    const example = section.match(/data-ts-area="100" data-ts-limit="750000" data-ts-matches="(\d+)" data-ts-total="(\d+)" data-ts-median="(\d+)"/);
    assert.equal(Boolean(example), matches.length >= MIN_TYPE_SALES, town);
    if (example) assert.deepEqual(example.slice(1).map(Number), [matches.length, all.length, matchedMedian(matches)], town);
    const note = notes[titleCase(town)];
    assert.equal(html.includes(`href="#${town}-budget"`), Boolean(note));
    assert.equal(html.includes(`id="${town}-budget"`), Boolean(note));
    if (!note) continue;
    assert.ok(html.includes(note));
    const other = towns.find(t => t !== town);
    assert.ok(note.includes(`href="/hdb-prices/${other}/#${other}-budget"`));
    const value = key => Number(note.match(new RegExp(`data-ts-${key}="([0-9.]+)"`))[1]);
    assert.match(note, /data-ts-flat="4-room" data-ts-band="60plus"/);
    assert.ok(matchesAnnualBudget(rows, {
      band: '60plus', limit: value('ceiling'), total: value('total'), within: value('within'),
      median: value('median'), area: value('area'), lease: value('lease'),
    }), town);
  }
});

test('the Bukit Merah comparison splits by lease before counting sales within budget', () => {
  const group = (n, years, price, street) => Array.from({ length: n }, () =>
    sale({ remaining_lease: years, resale_price: price, street_name: street }));
  const tx = [
    ...group(10, '59 years 11 months', '620000', 'A & B'),
    ...group(10, '60 years', '800000', 'Depot Road'),
    ...group(1, '61 years', '800000.01', 'Depot Road'),
  ];
  const render = () => bukitMerahBudget([{ id: '4-room', tx }], '2026-07', name => name, esc);
  const { html, summary } = render();
  assert.match(html, /20 of 21/);
  assert.match(html, /10 of 10<\/td><td>10 of 11/);
  assert.match(html, /\$620,000<\/td><td>\$800,000/);
  assert.match(html, /including 10 on A &amp; B/);
  assert.match(summary, /10 four-room flats sold for \$800,000 or less/);
  tx[0].street_name = 'Another street';
  assert.doesNotMatch(render().html, /A &amp; B|Another street/);
  tx[20].remaining_lease = '';
  assert.equal(render(), null);
  tx.pop();
  tx.pop();
  assert.equal(render(), null);
});

test('the annual Pasir Ris size and lease comparison uses only flats within the cap, including shorter leases', () => {
  const group = (id, price, area) => ({ id, tx: Array.from({ length: 11 }, (_, i) => sale({
    resale_price: i === 10 ? '700000.01' : String(price),
    remaining_lease: i < 5 ? '56 years 11 months' : '67 years 01 month',
    floor_area_sqm: String(i === 10 ? 155 : area),
  })) });
  const small = group('4-room', 625000, 105), large = group('5-room', 700000, 125);
  const render = () => pasirRisBudget([large, small], '2026-07');
  const both = render();
  assert.match(both, /12 months to Jul 2026.*10 of 11.*4-room.*10 of 11.*5-room.*\$75,000 apart.*20 m² more/);
  assert.match(both, /Price<\/th><td>\$625,000<\/td><td>\$700,000/);
  assert.match(both, /Floor area<\/th><td>105 m²<\/td><td>125 m²/);
  assert.match(both, /61.5 years<\/td><td>61.5 years/);
  assert.equal(pasirRisBudget([large], '2026-07'), '');
  for (const invalid of [{ remaining_lease: '' }, { floor_area_sqm: '0' }, { resale_price: '700001' }]) {
    const first = large.tx[0];
    large.tx[0] = { ...first, ...invalid };
    assert.equal(render(), '');
    large.tx[0] = first;
  }
  assert.doesNotMatch(pasirRisBudget([small, group('5-room', 625000, 100)], '2026-08'), /more floor space|apart/);
});

test('the lease split includes every recent 4-room sale, even above the example budget', () => {
  const examples = [
    ['Bedok', 550000], ['Bishan', 800000], ['Serangoon', 650000],
    ['Bukit Merah', 800000], ['Clementi', 800000], ['Geylang', 800000], ['Kallang/Whampoa', 800000], ['Toa Payoh', 800000],
  ];
  for (const [t, cap] of examples) {
    const rows = [3, 4, 5].flatMap(size => Array.from({length: 21}, (_, i) => sale({
      town: t.toUpperCase(), flat_type: `${size} ROOM`, month: window12[i === 20 ? 3 : i % 3],
      remaining_lease: i < 10 ? '59 years 11 months' : '60 years',
      resale_price: String(i === 20 ? 300000 : i < 11 ? cap : cap + 1),
    })));
    const render = () => buyerPriceTable({ t, types: typeStats(rows), window12 });
    const html = render();
    const amount = price => '$' + price.toLocaleString('en-SG');
    assert.ok(html.includes(`11 of 20</strong> 4-room flats in ${t} sold for ${amount(cap)} or less. Of those, 1 had at least 60 years`));
    assert.ok(html.includes(`All 20 4-room sales in ${t}, May 2026 to Jul 2026`));
    assert.ok(html.includes(`Under 60</th><td>${amount(cap)}</td><td>10</td>`));
    assert.ok(html.includes(`60 or more</th><td>${amount(cap + 1)}</td><td>10</td>`));
    assert.match(html, /href="#for-sale"/);
    const four = rows.filter(r => r.flat_type === '4 ROOM');
    four[10].resale_price = String(cap + 1);
    assert.match(render(), /10 of 20<\/strong>.*All 10 had under 60 years left on the lease/);
    four[10].resale_price = String(cap);
    four[0].remaining_lease = '';
    assert.doesNotMatch(render(), /lease-split|at least 60/);
    assert.match(render(), /11 of 20/);
    four[0].remaining_lease = '60 years';
    assert.doesNotMatch(render(), /lease-split/);
    four[0].remaining_lease = '59 years';
    four[1].resale_price = four[2].resale_price = String(cap + 1);
    assert.doesNotMatch(render(), /or less/);
    assert.match(render(), /lease-split/);
    for (const r of four.slice(0, 11)) r.month = window12[3];
    assert.equal(render(), '');
  }
});

test('the one-bedroom shortcut and answer need a complete register and enough 2-room sales', () => {
  for (const t of ['Woodlands', 'Yishun']) {
    const town = t.toUpperCase();
    const two = window12.map(month => sale({ month, town, flat_type: '2 ROOM' }));
    const other = ['3 ROOM', '4 ROOM', '5 ROOM'].flatMap(flat_type =>
      Array.from({ length: 12 }, () => sale({ town, flat_type, resale_price: '390000' })));
    const render = (rows, months = window12) => {
      const inWin = [...rows, ...other];
      const params = { t, inWin, types: typeStats(inWin), window12: months, esc };
      return buyerPriceTable(params) + flatTypeSections(params);
    };
    const html = render(two);
    assert.match(html, /href="#one-bedroom">Which flat has one bedroom\?/);
    const answer = html.split('id="one-bedroom">')[1].split('</section>')[0];
    assert.ok(answer.includes(`no 1-room resales in ${t} from Aug 2025 to Jul 2026`));
    assert.match(answer, /www\.hdb\.gov\.sg\/[^"]+\/types-of-flats">HDB’s 2-room layout<\/a> has one bedroom/);
    assert.match(answer, /href="#2-room">See 12 2-room sales/);
    assert.match(answer, /href="\/buy\/#resale-listings"/);
    assert.match(render([...two, two[0]]), /See 13 2-room sales/);
    const omitted = /no 1-room|one-bedroom/;
    assert.doesNotMatch(render(two.slice(0, -1)), omitted);
    assert.doesNotMatch(render(two, [window12[0], ...window12.slice(0, -1)]), omitted);
    assert.doesNotMatch(render(two.map((r, i) => i < 4 ? { ...r, flat_type: '4 ROOM' } : r)), omitted);
    for (const change of [{ flat_type: '1 ROOM' }, { flat_type: '' }, { flat_type: 'UNKNOWN' }, { month: '2025-07' }, { town: 'BEDOK' }]) {
      assert.doesNotMatch(render([...two, { ...two[0], ...change }]), omitted);
    }
  }
});

test('the first price comparison links to each flat type and repeats its published annual figures', () => {
  let compared = 0;
  for (const town of townDirs()) {
    const html = readTown(town);
    const summary = html.match(/<div class="tbl" id="medians">[\s\S]*?<\/table>/)?.[0];
    if (!summary) {
      assert.ok(html.includes('<p class="lede">'), town);
      continue;
    }
    const quiet = ['bukit-timah', 'central-area', 'marine-parade'];
    const areaTowns = ['choa-chu-kang', 'pasir-ris', 'punggol', ...quiet];
    const period = quiet.includes(town) ? 6 : 3;
    assert.ok(summary.includes(`>${period} months</th>`) && html.includes(`The last ${period} months are part of that total.`), town);
    const byPrice = ['ang-mo-kio', 'bedok', 'bishan', 'bukit-merah', 'bukit-panjang', 'clementi', 'geylang', 'jurong-east',
      'kallang-whampoa', 'sembawang', 'sengkang', 'serangoon', 'tampines', 'toa-payoh', ...areaTowns];
    assert.ok([...byPrice, 'bukit-batok', 'hougang', 'jurong-west', 'queenstown', 'woodlands', 'yishun'].includes(town));
    compared++;
    assert.ok(html.includes('href="/assets/town-sales.css"'), town);
    assert.match(townCss, /#medians\{[^}]*scroll-margin-top:max\(72px,3rem\)/, town);
    assert.ok(townCss.includes('#medians tbody th') && html.indexOf(summary) < html.indexOf('data-jt-value-card'));
    const month = html.match(/Data to (\w+ \d{4}) \(data.gov.sg\)/)[1];
    assert.ok(summary.includes(`<caption>Median prices to ${month}</caption>`));
    assert.match(html, /median for all flat types<\/h2>/);
    const optionalTwo = ['sengkang', 'tampines', 'woodlands'].includes(town) && html.includes('<section data-est="type" id="2-room">');
    if (byPrice.includes(town)) {
      if (town === 'bukit-merah' && html.includes('id="bukit-merah-budget"')) {
        assert.match(html, /<title>Bukit Merah HDB Resale Prices by Lease \| PropertySG<\/title>/);
        assert.match(html, /href="#bukit-merah-budget">Compare 12 months of 4-room sales by lease/);
      } else if (town === 'pasir-ris' && html.includes('id="pasir-ris-budget"')) {
        assert.match(html, /<title>Pasir Ris 4-Room vs 5-Room HDB Resale Prices \| PropertySG<\/title>/);
        assert.match(html, /href="#pasir-ris-budget">Compare 12 months of sales/);
      } else if (town === 'jurong-east' && html.includes('id="jurong-east-mrt"')) {
        assert.match(html, /<title>Jurong East HDB Resale Prices by Type and MRT \| PropertySG<\/title>/);
        assert.match(html, /href="#jurong-east-mrt">3-room near MRT/);
        assert.doesNotMatch(html, /sembawang-mrt|4-room near MRT/);
      } else if (town === 'sembawang' && html.includes('id="sembawang-mrt"')) {
        assert.match(html, /<title>Sembawang HDB Resale Prices by Type and MRT \| PropertySG<\/title>/);
      } else if (optionalTwo) {
        assert.match(html, /<title>[^<]+ 2- to 5-Room HDB Resale Prices \| PropertySG<\/title>/);
      } else {
        assert.match(html, /<title>[^<]+ 3- to 5-Room HDB Resale Prices \| PropertySG<\/title>/);
      }
      assert.match(html, /href="#for-sale">Check an asking price<\/a>/);
      assert.equal(html.split('id="for-sale"').length, 2);
    }
    const rows = [...summary.matchAll(/<a href="#([^"]+)">([^<]+)<\/a><\/th><td>(?:<b>\$[\d,]+<\/b><br>(\d+) sales|Fewer than<br>10 sales)<\/td><td><b>(\$[\d,]+)<\/b><br>(\d+) sales/g)];
    const sizes = optionalTwo || ['bukit-batok', 'hougang', 'yishun'].includes(town) ? ['2-room', '3-room', '4-room', '5-room'] : ['3-room', '4-room', '5-room'];
    assert.deepEqual(rows.map(r => r[1]), sizes);
    for (const [, id, label, recent, med, n] of rows) {
      assert.equal(label, id);
      assert.ok(Number(n) >= MIN_TYPE_SALES);
      if (recent === undefined) assert.equal(id, areaTowns.includes(town) ? '3-room' : '2-room');
      else assert.ok(Number(recent) >= MIN_TYPE_SALES && Number(recent) <= Number(n));
      const section = html.split(`<section data-est="type" id="${id}">`)[1].split('</section>')[0];
      assert.ok(section.includes(`median <strong>${med}</strong>`) && section.includes(`${Number(n).toLocaleString('en-SG')} sales,`), town + ' ' + id);
    }
  }
  assert.ok(compared > 0, 'no town has a price comparison');
});

test('the Yishun shortcut compares maisonettes and 5-room flats over the same year', () => {
  const homes = Array.from({ length: 10 }, (_, i) => sale({ flat_type: 'EXECUTIVE', flat_model: 'Maisonette',
    remaining_lease: '60 years 11 months', resale_price: i < 5 ? '800000' : '900000' }));
  const five = Array.from({ length: 12 }, () => sale({ flat_type: '5 ROOM', remaining_lease: '73 years 01 month', resale_price: '690000' }));
  const input = { t: 'Yishun', tx: homes, types: typeStats(five), window12 };
  const render = (extra = {}) => yishunMaisonettes({ ...input, ...extra });
  const { link, answer } = render();
  assert.match(link, /href="#maisonettes"/);
  assert.ok(link.includes('$850,000 median') && link.includes('10 sales') && link.includes('Aug 2025 to Jul 2026'));
  assert.ok(answer.includes('10 Yishun maisonettes') && answer.includes('$850,000'));
  assert.ok(answer.includes('$160,000 more') && answer.includes('12 5-room flats') && answer.includes('$690,000'));
  assert.ok(answer.includes('60 years for maisonettes and 73 for 5-room flats'));
  assert.equal(render({ t: 'Hougang' }), null);
  assert.equal(render({ tx: homes.slice(1) }), null);
  assert.equal(render({ types: typeStats(five.slice(0, 9)) }), null);
  assert.equal(render({ tx: [...homes, sale({ flat_type: '5 ROOM', flat_model: 'Model A-Maisonette' })] }), null);
  assert.equal(render({ tx: [...homes, { ...homes[0], flat_model: 'Premium Maisonette' }] }), null);
  assert.equal(render({ tx: [...homes, { ...homes[0], month: '2024-12' }] }), null);
  assert.equal(render({ tx: [...homes, { ...homes[0], town: 'HOUGANG' }] }), null);
  const block = flatModelBlock({ t: 'Yishun', inWin: homes, esc, comparison: render() });
  assert.ok(block.includes(answer) && block.includes('HDB recorded these maisonettes as Executive flats'));
  assert.match(block, /id="maisonettes"/);
  assert.equal(render({ window12: window12.slice(1) }), null);
  homes[0].remaining_lease = '';
  assert.doesNotMatch(render().answer, /lease/i);
  for (const row of homes) row.resale_price = '690000';
  assert.doesNotMatch(render().answer, /more|less/);
  for (const row of homes) row.resale_price = '680000';
  assert.match(render().answer, /\$10,000 less/);
  homes[0].resale_price = '';
  assert.equal(render(), null);
});

test('the maisonette block appears only when a model has enough sales', () => {
  const four = Array.from({ length: 4 }, () => sale({ flat_type: 'EXECUTIVE', flat_model: 'Maisonette' }));
  assert.equal(flatModelBlock({ t: 'Yishun', inWin: four, esc }), '');
  const five = [...four, sale({ flat_type: 'EXECUTIVE', flat_model: 'Maisonette' })];
  const block = flatModelBlock({ t: 'Yishun', inWin: five, esc });
  assert.match(block, /<h2>Maisonettes in Yishun<\/h2>/);
  assert.match(block, /<tr><td>Maisonette<\/td><td>\$500,000<\/td><td>93 sqm<\/td><td>5<\/td><\/tr>/);
  // Yishun has traded maisonettes for years; its page must say so.
  assert.match(readTown('yishun'), /<h2>Maisonettes[^<]* in Yishun<\/h2>/);
  assert.ok(/maisonette/i.test(readTown('yishun')));
});

test('flat-model headings start with a capital letter', () => {
  const rows = [
    ...Array.from({ length: 5 }, () => sale({ flat_type: '3 ROOM', flat_model: 'Adjoined flat' })),
    ...Array.from({ length: 5 }, () => sale({ flat_type: 'EXECUTIVE', flat_model: 'Premium Apartment Loft' })),
  ];
  const block = flatModelBlock({ t: 'Ang Mo Kio', inWin: rows, esc });
  assert.match(block, /<h2>Jumbo flats and other flat models in Ang Mo Kio<\/h2>/);
  for (const town of townDirs()) {
    const h2 = readTown(town).match(/<section data-est="models"[^>]*>\s*<h2>(.)/);
    if (h2) assert.match(h2[1], /[A-Z]/, `${town}: flat-model heading starts lower case`);
  }
});

test('jumbo prices and the shortcut use the same minimum of five adjoined sales across flat types', () => {
  const regular = [3, 4, 5].flatMap((n) => Array.from({ length: 12 }, () =>
    sale({ flat_type: `${n} ROOM`, month: window12[0], floor_area_sqm: '165' })));
  const adjoined = Array.from({ length: 4 }, () => sale({ flat_type: '5 ROOM', flat_model: 'Adjoined flat', floor_area_sqm: '134' }));
  const t = 'Ang Mo Kio';
  const render = () => {
    const inWin = [...regular, ...adjoined];
    return buyerPriceTable({ t, types: typeStats(inWin), window12, inWin })
      + flatModelBlock({ t, inWin, esc });
  };
  assert.doesNotMatch(render(), /Jumbo flats|#jumbo-flats/);
  adjoined.push(sale({ flat_type: 'EXECUTIVE', flat_model: 'Adjoined flat', floor_area_sqm: '158', resale_price: '1200000' }));
  const html = render();
  assert.match(html, /href="#maisonettes">Jumbo flats<\/a>/);
  assert.match(html, /5 jumbo flats \(134–158 m²\) sold for \$500,000 to \$1,200,000/);
  assert.ok(html.includes('href="/hdb-prices/executive-flat-prices.html#jumbo-flats"'));
  adjoined[4] = adjoined[0];
  assert.ok(render().includes('5 jumbo flats (134 m²) sold for $500,000.'));
});

test('jumbo records use the adjoined model across flat types and include the $1 million boundary', () => {
  const homes = ['5 ROOM', '4 ROOM', 'EXECUTIVE', 'EXECUTIVE', '5 ROOM'].map((flat_type, i) =>
    sale({ flat_type, block: String(i + 1), flat_model: 'Adjoined flat', resale_price: String(1_000_000 + (2 - i) * 5000) }));
  const regular = sale({ flat_type: 'EXECUTIVE', floor_area_sqm: '190', block: '99' });
  const render = inWin => flatModelBlock({ t: 'Yishun', inWin, esc, includeJumboSales: true });
  assert.ok(!render([regular, ...homes.slice(0, 4)]).includes('id="jumbo-sales"'));
  const html = render([regular, ...homes]);
  assert.ok(html.includes('3 of 5 sold for $1 million or less.'));
  const sales = html.split('id="jumbo-sales"')[1].split('</details>')[0];
  assert.deepEqual([...sales.matchAll(/Blk (\d+)/g)].map(m => m[1]), ['5', '4', '3', '2', '1']);
  assert.match(sales, /\$1,000,000<\/b> Blk 3 Yishun Ring Rd<br>Jul 2026 · Executive · 93 m² · 61 yrs left/);
  assert.equal(homes[0].block, '1');
});

test('jumbo examples keep the cheapest ten, count all sales and omit unknown lease or area', () => {
  const inWin = Array.from({ length: 12 }, (_, i) => sale({
    flat_model: 'Adjoined flat', block: String(i + 1), resale_price: String(830000 + i * 10000),
    remaining_lease: null, floor_area_sqm: '', street_name: 'A & B RD',
  }));
  const html = flatModelBlock({ t: 'Yishun', inWin, esc, includeJumboSales: true });
  assert.ok(html.includes('12 of 12 sold for $1 million or less.'));
  const sales = html.split('id="jumbo-sales"')[1].split('</details>')[0];
  assert.ok(sales.includes('10 lowest jumbo prices by block'));
  assert.equal(sales.match(/<li>/g).length, 10);
  assert.ok(sales.includes('Blk 10 A &amp; B Rd'));
  assert.doesNotMatch(sales, /Blk 11|yrs left|m²|NaN/);
});

test('the optional jumbo list does not change the model table or its counts', () => {
  const inWin = Array.from({ length: 6 }, () => sale({ flat_model: 'Adjoined flat' }));
  const render = includeJumboSales => flatModelBlock({ t: 'Yishun', inWin, esc, includeJumboSales });
  const basic = render(false);
  assert.ok(!basic.includes('id="jumbo-sales"'));
  assert.ok(render(true).includes('id="jumbo-sales"'));
  assert.equal(basic.match(/<table[\s\S]*?<\/table>/)[0], render(true).match(/<table[\s\S]*?<\/table>/)[0]);
});

test('pages with rents credit the rental dataset under the Open Data Licence', () => {
  const rentUrl = 'https://data.gov.sg/datasets/d_c9f57187485a850908655db0e8cfe651/view';
  let seen = 0;
  for (const town of townDirs()) {
    const html = readTown(town);
    const section = html.match(/<section data-est="rent"[\s\S]*?<\/section>/);
    const dataset = ldNodes(html).find((node) => node['@type'] === 'Dataset');
    if (!section) {
      assert.equal(typeof dataset.isBasedOn, 'string', `${town}: no rents shown but the rental dataset is cited`);
      continue;
    }
    seen += 1;
    assert.match(section[0], /Renting Out of Flats<\/a> dataset accessed via data\.gov\.sg, made available under the <a href="https:\/\/data\.gov\.sg\/open-data-licence"[^>]*>Singapore Open Data Licence v1\.0<\/a>/, town);
    assert.ok(Array.isArray(dataset.isBasedOn) && dataset.isBasedOn.includes(rentUrl), `${town}: Dataset isBasedOn lacks the rental dataset`);
  }
  assert.ok(seen > 0, 'no town page shows rents');
});

test('the block index lists blocks with at least the stated sales, grouped by street, collapsed', () => {
  const rows = [
    sale({ block: '510A', street_name: 'YISHUN ST 51' }), sale({ block: '510A', street_name: 'YISHUN ST 51', month: '2026-06' }),
    sale({ block: '511', street_name: 'YISHUN ST 51' }),
  ];
  const { html, blocks } = blockIndex({ t: 'Yishun', inWin: rows, latestFullMonth: '2026-07', esc, minSales: 2 });
  assert.equal(blocks, 1);
  assert.match(html, /<details class="blk"><summary>Yishun St 51 · 1 block, 2 sales<\/summary>/);
  assert.match(html, /<tr id="blk-510a"><td>510A<\/td><td>1988<\/td><td>2<\/td><td>Jul 2026 · 4-room · 4 to 6 · \$500,000<\/td>/);
  assert.doesNotMatch(html, /blk-511/);
  // /neighbour-prices/ prefills only from a postal code, so one link after the streets, not one per street.
  assert.equal((html.match(/href="\/neighbour-prices\/"/g) || []).length, 1);
  assert.match(html, /<\/details>\n  <p class="src"><a href="\/neighbour-prices\/">Look up every sale in your block<\/a><\/p>\n  <\/section>/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  for (const town of townDirs()) {
    const page = readTown(town);
    const stated = page.match(/block with at least (\d+) resale sales/);
    assert.ok(stated && Number(stated[1]) >= 2, `${town}: block index missing or below 2 sales a block`);
  }
});

test('the buyer section uses "an" before a town that starts with a vowel', () => {
  assert.match(buyerSection({ t: 'Ang Mo Kio', esc }), /found an Ang Mo Kio flat for sale/);
  assert.match(buyerSection({ t: 'Yishun', esc }), /found a Yishun flat for sale/);
});

test('the original buyer note used for the block budget excludes only the listing help link', () => {
  const params = { t: 'Bedok', esc };
  const original = buyerSection({ ...params, showHelp: false });
  assert.ok(!original.includes('#listing-help'));
  assert.equal(buyerSection(params).replace(' <a href="/buy/#listing-help">HDB not loading?</a>', ''), original);
});

test('the hub call-outs and the block panels have dark-theme rules', () => {
  for (const html of [readHub(), readTown(townDirs()[0])]) {
    assert.match(html, /html\.jt-theme-dark :is\(\.callouts p,details\.blk\)\{background:#102447;border-color:rgba\(255,255,255,\.12\)/);
    assert.match(html, /html\.jt-theme-dark :is\(\.callouts strong,details\.blk summary\)\{color:#f8fafc\}/);
  }
});

test('the detail sections stay within their byte budget on every town page', () => {
  for (const town of townDirs()) {
    const html = readTown(town);
    const added = [...html.matchAll(/<section data-est="\w+"[\s\S]*?<\/section>/g)]
      .reduce((sum, m) => sum + Buffer.byteLength(m[0]), 0);
    assert.ok(added > 0, `${town}: no detail sections`);
    const budget = DETAIL_BUDGET + (html.includes('data-est="rent"') ? RENT_ANSWER_ALLOWANCE : 0) + (html.includes('data-cta-location="estate_buyer_price"') ? BUYER_GUIDE_ALLOWANCE : 0);
    assert.ok(added <= budget, `${town}: detail sections are ${added} bytes, budget ${budget}`);
    // About 25KB over the pre-JOE-469 pages (36–39KB) at most, plus 2KB for the
    // seller block and FAQ footer link added in November 2026, which sit
    // outside the detail sections. The block list fills its budget, so the
    // busiest towns land near 67KB, plus 1KB for the rent answers (JOE-503).
    assert.ok(Buffer.byteLength(html) <= 68 * 1024, `${town}: page is ${Buffer.byteLength(html)} bytes`);
  }
});

test('rents need enough approvals and the yield is labelled indicative', () => {
  const rents = [
    ...Array.from({ length: 10 }, () => ({ flat_type: '4-ROOM', monthly_rent: '3000' })),
    ...Array.from({ length: 9 }, () => ({ flat_type: '3-ROOM', monthly_rent: '2500' })),
  ];
  const types = [{ ft: '4 ROOM', med: 600000 }];
  const html = rentalSection({ t: 'Yishun', rents, rentMonths: ['2026-07', '2025-08'], types, esc });
  assert.match(html, /<tr><td>4-room<\/td><td>\$3,000<\/td><td>10<\/td><td>6\.0%<\/td><\/tr>/);
  assert.doesNotMatch(html, /3-room/);
  assert.match(html, /Indicative gross yield/);
  assert.match(html, /Thinking of renting out your Yishun flat\?<\/strong> <a href="\/rent-out\/">/);
  assert.match(html, /Aug 2025 to Jul 2026/);
  assert.equal(rentalSection({ t: 'Yishun', rents: rents.slice(0, 9), rentMonths: ['2026-07'], types, esc }), '');
});

test('rents are answered in a sentence from the same rows as the table', () => {
  const of = (type, n, rent) => Array.from({ length: n }, (_, i) => ({ flat_type: type, monthly_rent: String(rent(i)) }));
  const rents = [
    ...of('3-ROOM', 19, () => 2500), ...of('4-ROOM', 21, (i) => 3000 + i * 50),
    ...of('5-ROOM', 20, () => 3600), ...of('EXECUTIVE', 30, () => 4000),
  ];
  const html = rentalSection({ t: 'Yishun', rents, rentMonths: ['2026-07', '2025-08'], types: [], esc });
  assert.ok(html.includes('<h3>How much does a 4-room HDB flat in Yishun rent for?</h3>'));
  assert.ok(html.includes('A 4-room flat in Yishun rented for a median <strong>$3,500</strong> a month (21 rentals approved by HDB, Aug 2025–Jul 2026). Half rented for between $3,250 and $3,750.'));
  // The range rounds like the median, so it always contains it.
  const tight = rentalSection({ t: 'Yishun', rents: of('4-ROOM', 21, (i) => (i < 11 ? 3004 : 3100)), rentMonths: ['2026-07'], types: [], esc });
  assert.ok(tight.includes('<strong>$3,004</strong>') && tight.includes('between $3,004 and $3,100.'));
  // One rent for every approval has no spread to report.
  assert.ok(html.includes('median <strong>$3,600</strong> a month (20 rentals approved by HDB, Aug 2025–Jul 2026).</p>'));
  // 19 approvals is enough for the table, not for a sentence; Executive stays table-only.
  assert.match(html, /<tr><td>3-room<\/td><td>\$2,500<\/td><td>19<\/td>/);
  assert.doesNotMatch(html, /How much does a (3-room|Executive)/);

  let answered = 0;
  for (const town of townDirs()) {
    const section = readTown(town).match(/<section data-est="rent"[\s\S]*?<\/section>/)?.[0];
    if (!section) continue;
    for (const [, type, med, n] of section.matchAll(/<p>An? (\S+) flat in [^<]+ rented for a median <strong>(\$[\d,]+)<\/strong> a month \(([\d,]+) rentals/g)) {
      answered += 1;
      assert.ok(section.includes(`<tr><td>${type}</td><td>${med}</td><td>${n.replace(/,/g, '')}</td>`), `${town}: the ${type} rent sentence disagrees with the table`);
    }
  }
  assert.ok(answered > 0, 'no town page answers a rent question');
});

test('descriptions lead with flat-type medians, end in a full stop and fit 160 characters', () => {
  const types = [
    { ft: '3 ROOM', label: '3-room', med: 433000 }, { ft: '4 ROOM', label: '4-room', med: 550000 },
    { ft: '5 ROOM', label: '5-room', med: 1108000 },
  ];
  assert.equal(
    townDescription({ t: 'Yishun', types, n: 1575, latestFullMonth: '2026-09' }),
    'Yishun HDB resale prices: 3-room $433k, 4-room $550k, 5-room $1.11m median (1,575 sales, 12 months to Sep 2026). Selling in Yishun? Check your block.',
  );
  for (const town of townDirs()) {
    const desc = decode(readTown(town).match(/<meta name="description" content="([^"]*)">/)[1]);
    assert.ok(desc.length <= 160, `${town}: description is ${desc.length} characters`);
    assert.ok(desc.endsWith('.'), `${town}: description does not end in a full stop`);
    assert.match(desc, /\d-room \$/, `${town}: description has no flat-type median`);
  }
});

// Tables round to whole dollars. Snippets round the raw median independently
// to $1k or $10k, so compare the displayed values at their actual precision.
function checkSnippetPrices(desc, medians) {
  const prices = [...desc.matchAll(/(\d-room|Maisonette) \$([\d.]+)([km])/g)];
  assert.ok(prices.length > 0, desc);
  for (const [, label, amount, suffix] of prices) {
    const dollars = Number(amount) * (suffix === 'k' ? 1000 : 1000000);
    const halfStep = suffix === 'k' ? 500 : 5000;
    assert.ok(Math.abs(medians.get(label) - dollars) <= halfStep, label + ' in ' + desc);
  }
}

test('snippet prices allow independent rounding at a half-dollar boundary', () => {
  const types = [{ id: '3-room', med: 388499.5 }, { id: '4-room', med: 994999.5 }];
  const copy = buyerSearchCopy({ t: 'Queenstown', types, models: [], n: 100, latestFullMonth: '2026-11' });
  assert.match(copy.desc, /3-room \$388k, 4-room \$995k/);
  const table = new Map(types.map(({id, med}) => [id, Math.round(med)]));
  checkSnippetPrices(copy.desc, table);
  assert.throws(() => checkSnippetPrices(copy.desc.replace('$388k', '$387k'), table));
});

test('titles carry the flat-type wording; no title or H1 says "for sale"', () => {
  for (const town of [...townDirs()]) {
    const html = readTown(town);
    const title = decode(html.match(/<title>([^<]*)<\/title>/)[1]);
    const standard = /HDB Resale Prices (\d{4} )?by Flat Type \| PropertySG$/;
    if (!standard.test(title)) {
      const titles = {
        'ang-mo-kio': 'Ang Mo Kio 3- to 5-Room HDB Resale Prices | PropertySG',
        bedok: 'Bedok 3- to 5-Room HDB Resale Prices | PropertySG',
        bishan: 'Bishan 3- to 5-Room HDB Resale Prices | PropertySG',
        'bukit-batok': 'Bukit Batok 2- to 5-Room HDB Resale Prices | PropertySG',
        'bukit-merah': html.includes('id="bukit-merah-budget"') ? 'Bukit Merah HDB Resale Prices by Lease | PropertySG'
          : 'Bukit Merah 3- to 5-Room HDB Resale Prices | PropertySG',
        'bukit-panjang': 'Bukit Panjang 3- to 5-Room HDB Resale Prices | PropertySG',
        'bukit-timah': 'Bukit Timah 3- to 5-Room HDB Resale Prices | PropertySG',
        'central-area': 'Central Area 3- to 5-Room HDB Resale Prices | PropertySG',
        'choa-chu-kang': 'Choa Chu Kang 3- to 5-Room HDB Resale Prices | PropertySG',
        clementi: 'Clementi 3- to 5-Room HDB Resale Prices | PropertySG',
        geylang: 'Geylang 3- to 5-Room HDB Resale Prices | PropertySG',
        hougang: 'Hougang 2- to 5-Room HDB Resale Prices | PropertySG',
        'jurong-east': html.includes('id="jurong-east-mrt"') ? 'Jurong East HDB Resale Prices by Type and MRT | PropertySG'
          : 'Jurong East 3- to 5-Room HDB Resale Prices | PropertySG',
        'jurong-west': 'Jurong West 3- to 5-Room HDB Resale Prices | PropertySG',
        'kallang-whampoa': 'Kallang/Whampoa 3- to 5-Room HDB Resale Prices | PropertySG',
        'marine-parade': 'Marine Parade 3- to 5-Room HDB Resale Prices | PropertySG',
        'pasir-ris': html.includes('id="pasir-ris-budget"') ? 'Pasir Ris 4-Room vs 5-Room HDB Resale Prices | PropertySG'
          : 'Pasir Ris 3- to 5-Room HDB Resale Prices | PropertySG',
        punggol: 'Punggol 3- to 5-Room HDB Resale Prices | PropertySG',
        queenstown: 'Queenstown HDB Resale Prices by Block and Type | PropertySG',
        sembawang: html.includes('id="sembawang-mrt"') ? 'Sembawang HDB Resale Prices by Type and MRT | PropertySG'
          : 'Sembawang 3- to 5-Room HDB Resale Prices | PropertySG',
        sengkang: `Sengkang ${html.includes('<section data-est="type" id="2-room">') ? 2 : 3}- to 5-Room HDB Resale Prices | PropertySG`,
        serangoon: 'Serangoon 3- to 5-Room HDB Resale Prices | PropertySG',
        tampines: `Tampines ${html.includes('<section data-est="type" id="2-room">') ? 2 : 3}- to 5-Room HDB Resale Prices | PropertySG`,
        'toa-payoh': 'Toa Payoh 3- to 5-Room HDB Resale Prices | PropertySG',
        woodlands: `Woodlands ${html.includes('<section data-est="type" id="2-room">') ? 2 : 3}- to 5-Room HDB Resale Prices | PropertySG`,
        yishun: html.includes('<section data-est="type" id="2-room">') && html.includes('<section data-est="type" id="3-room">')
          ? 'Yishun 2- to 5-Room HDB and Maisonette Prices | PropertySG'
          : 'Yishun 5-Room HDB and Maisonette Prices | PropertySG',
      };
      assert.equal(title, titles[town]);
      const medians = new Map([...html.matchAll(/<section data-est="type" id="([^"]+)">[\s\S]*?<strong>\$([\d,]+)<\/strong>/g)]
        .map(([,id,price]) => [id, Number(price.replaceAll(',', ''))]));
      const model = html.match(/<td>Maisonette<\/td><td>\$([\d,]+)<\/td>/);
      if (model) medians.set('Maisonette', Number(model[1].replaceAll(',', '')));
      const desc = html.match(/<meta name="description" content="([^"]*)">/)[1];
      const month = html.match(/Data to ([A-Z][a-z]{2} \d{4}) \(data\.gov\.sg\)/)[1];
      assert.ok(desc.includes(`12 months to ${month}`));
      checkSnippetPrices(desc, medians);
      assert.ok(html.includes(`<meta property="og:title" content="${title}">`));
      assert.ok(html.includes(`<meta property="og:description" content="${desc}">`));
      assert.equal(ldNodes(html).find(n => n['@type'] === 'WebPage').description, desc);
    }
    assert.ok(title.length <= 60, `${town}: title is ${title.length} characters`);
    // price-links.mjs and patch-new-launches-block.mjs read the town from this H1.
    assert.match(html, /<h1>[^<]+ HDB resale prices<\/h1>/);
  }
  for (const html of [...townDirs().map(readTown), readHub()]) {
    assert.doesNotMatch(html.match(/<title>[^<]*<\/title>/)[0], /for sale/i);
    assert.doesNotMatch(html.match(/<h1>[^<]*<\/h1>/)[0], /for sale/i);
  }
});

test('pages show the data month and mark dateModified on the WebPage and Dataset nodes', () => {
  for (const html of [...townDirs().map(readTown), readHub()]) {
    assert.match(html, /<p class="src">Data to [A-Z][a-z]{2} \d{4} \(data\.gov\.sg\)/);
    const nodes = ldNodes(html);
    const page = nodes.find((n) => n['@type'] === 'WebPage');
    const dataset = nodes.find((n) => n['@type'] === 'Dataset');
    assert.match(page.dateModified, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(dataset.dateModified, page.dateModified);
    assert.equal(dataset.isAccessibleForFree, true);
    // One agent entity across the site: the homepage's RealEstateAgent node.
    assert.equal(page.publisher['@id'], 'https://joetay.com/#agent');
    assert.equal(page.publisher['@type'], 'RealEstateAgent');
  }
  const home = ldNodes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
  assert.ok(home.some((n) => n['@id'] === 'https://joetay.com/#agent' && n['@type'] === 'RealEstateAgent'));
});

test('the download counts small samples without a median, rounds once and separates Singapore from the towns', () => {
  const sample = { med: 500000.5, psf: 529.9, yoy: -1.33, n: 19,
    typeCounts: { '3 ROOM': 9, '4 ROOM': 10, '1 ROOM': 0, 'MULTI-GENERATION': 0 },
    types: { '3 ROOM': { med: 345000, n: 9 }, '4 ROOM': { med: 493500.5, n: 10 } } };
  const settings = {
    indexRows: [{ town: 'Jurong East', ...sample }], singapore: { ...sample, yoy: null },
    flatTypes: ['3 ROOM', '4 ROOM'], window12, sourceUrl: 'https://data.gov.sg/', licence: 'https://data.gov.sg/open-data-licence',
  };
  const [header, first, total] = townPricesCsv(settings).trimEnd().split('\n');
  assert.ok(header.includes('3_room_median_sgd,3_room_sales,4_room_median_sgd,4_room_sales'));
  assert.match(first, /^Jurong East,town,2025-08,2026-07,19,500001,530,-1\.3,,9,493501,10,/);
  assert.match(total, /^Singapore,country,2025-08,2026-07,19,500001,530,,,9,493501,10,/);
  const render = values => townPricesCsv({ ...settings, indexRows: [{ ...settings.indexRows[0], ...values }] });
  assert.match(render({ town: 'Test, "Area"', yoy: -0.01 }), /"Test, ""Area""",town,.*530,0\.0,/);
  assert.throws(() => render({ town: '=1+2' }), /Invalid field/);
  assert.throws(() => render({ med: NaN }), /Invalid field/);
  assert.throws(() => render({ n: 17 }), /inconsistent/);
  assert.throws(() => townPricesCsv({ ...settings, window12: window12.slice(1) }), /incomplete/);
});

test('a town with zero sales is distinct from a missing count and the counts must reconcile', () => {
  const town = { town: 'Bedok', n: 21, med: 543000, psf: 583, yoy: null, types: {},
    typeCounts: { '2 ROOM': 0, '1 ROOM': 1, 'MULTI-GENERATION': 20 } };
  const settings = { window12, flatTypes: ['2 ROOM'], sourceUrl: 'https://data.gov.sg/', licence: 'https://data.gov.sg/' };
  const csv = (a, b) => townPricesCsv({ ...settings, indexRows: [a], singapore: b });
  assert.deepEqual(csv(town, town).trimEnd().split('\n')[1].split(',').slice(8, 10), ['', '0']);
  const changed = n => ({ ...town, typeCounts: { ...town.typeCounts, '2 ROOM': n } });
  assert.throws(() => csv(town, changed(1)), /do not add up/);
  assert.throws(() => csv({ ...town, typeCounts: {} }, town), /do not add up/);
  for (const count of [-1, 0.5, 10]) {
    assert.throws(() => csv(changed(count), changed(count)), /Inconsistent 2 ROOM/);
  }
  const wrong = { ...town, types: { '2 ROOM': { n: 10, med: 350000 } } };
  assert.throws(() => csv(wrong, town), /Inconsistent 2 ROOM/);
});

test('count-only sales complete each town total and reconcile to Singapore independently', () => {
  const town = { town: 'Bedok', n: 15, med: 500000, psf: 583, yoy: null, types: {},
    typeCounts: { '2 ROOM': 3, '1 ROOM': 1, 'MULTI-GENERATION': 11 } };
  const csv = (row, singapore = row) => townPricesCsv({ window12, flatTypes: ['2 ROOM'], indexRows: [row],
    singapore, sourceUrl: 'https://data.gov.sg/', licence: 'https://data.gov.sg/' });
  const [header, row] = csv(town).trimEnd().split('\n');
  assert.ok(header.endsWith('2_room_sales,hdb_source,licence,1_room_sales,multi_generation_sales'));
  assert.ok(row.endsWith(',1,11'));
  assert.throws(() => csv({ ...town, n: 14 }), /counts do not add up/);
  const changed = n => ({ ...town, typeCounts: { ...town.typeCounts, '1 ROOM': n } });
  assert.throws(() => csv(changed(-1)), /Inconsistent 1 ROOM/);
  assert.throws(() => csv(changed(1.5)), /Inconsistent 1 ROOM/);
  assert.throws(() => csv(town, changed(0)), /do not add up.*1 ROOM/);
});

test('the HDB download, table and dataset describe the same prices, months and sales counts', () => {
  const html = readHub();
  const data = ldNodes(html).find(n => n['@type'] === 'Dataset');
  const [from, through] = data.temporalCoverage.split('/');
  assert.deepEqual(data.distribution, [{
    '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: 'https://joetay.com/hdb-prices/' + HUB_CSV,
  }, {
    '@type': 'DataDownload', name: '3-month and 12-month town rankings by flat type',
    encodingFormat: 'text/csv', contentUrl: 'https://joetay.com/hdb-prices/hdb-town-rankings.csv',
  }]);
  const file = `href="/hdb-prices/${HUB_CSV}" download="hdb-resale-prices-${from}-to-${through}.csv"`;
  assert.equal(html.split(file).length - 1, 2);
  assert.ok(html.includes('Can I download HDB resale prices by town and flat type?'));
  assert.ok(html.includes('Below 10 sales, the file shows the count and leaves the median blank.'));
  const raw = fs.readFileSync(path.join(ROOT, 'hdb-prices', HUB_CSV), 'utf8');
  const [names, ...rows] = raw.trimEnd().split('\n').map(line => line.split(','));
  const table = html.split('<table id="town-table">')[1].split('</table>')[0];
  const records = [...table.matchAll(/<tr><td(?: data-v="[^"]+")?>(.*?)<\/td>(.*?)<\/tr>/g)];
  assert.equal(rows.length, townDirs().length + 1);
  assert.equal(records.length, rows.length);
  assert.equal(new Set(names).size, 22);
  assert.deepEqual(names.slice(20), ['1_room_sales', 'multi_generation_sales']);
  const counts = [9, 11, 13, 15, 17, 20, 21];
  for (const col of counts) {
    for (const row of rows) {
      assert.match(row[col], /^\d+$/);
      if (col < 18) assert.equal(row[col - 1] === '', Number(row[col]) < 10);
    }
    assert.equal(rows.slice(0, -1).reduce((sum, row) => sum + Number(row[col]), 0), Number(rows.at(-1)[col]));
  }
  let total = 0;
  for (const [i, row] of rows.entries()) {
    const [, area, body] = records[i];
    const cells = [...body.matchAll(/<td data-v="([^"]*)"(?: data-n="(\d+)")?>/g)];
    const national = i === rows.length - 1;
    assert.equal(row.length, names.length);
    assert.deepEqual(row.slice(0, 4), [decode(area.replace(/<[^>]+>/g, '')), national ? 'country' : 'town', from, through]);
    assert.deepEqual(row.slice(4, 7), [cells[8][1], cells[0][1], cells[2][1]]);
    assert.equal(row[7], cells[1][1] === '-0.0' ? '0.0' : cells[1][1]);
    assert.deepEqual(row.slice(8, 18), cells.slice(3, 8).flatMap(cell => [cell[1], cell[2] || '']));
    assert.deepEqual(row.slice(18, 20), [data.isBasedOn, data.license]);
    assert.equal(counts.reduce((sum, col) => sum + Number(row[col]), 0), Number(row[4]), row[0]);
    if (national) assert.equal(Number(row[4]), total);
    else total += Number(row[4]);
  }
});

test('the hub tables every town plus Singapore, and its FAQ names the cheapest town per flat type', () => {
  const html = readHub();
  const table = html.match(/<table id="town-table">[\s\S]*?<\/table>/)[0];
  const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  const rows = [...body.matchAll(/<tr><td data-v="[^"]*"><a href="\/hdb-prices\/([a-z-]+)\/">([^<]+)<\/a><\/td>([\s\S]*?)<\/tr>/g)];
  assert.equal(rows.length, townDirs().length);
  assert.match(table.match(/<tfoot>[\s\S]*<\/tfoot>/)[0], /<tr><td>Singapore<\/td>/);
  assert.equal(rows.length + 1, 27, 'expected 26 towns and a Singapore row');

  const heads = [...table.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th scope="col">([^<]+)<\/th>/g)].map((m) => m[1]);
  const faq = ldNodes(html).find((n) => n['@type'] === 'FAQPage');
  const national = faq.mainEntity.find(item => item.name === 'What is the median HDB resale price in Singapore?');
  assert.match(national.acceptedAnswer.text, /\$[\d,]+ for 2-room flats/);
  const ranks = faq.mainEntity.find(item => item.name === 'How are HDB towns ranked by resale price?');
  assert.match(ranks.acceptedAnswer.text, /at least 10 sales.*nearest dollar share a rank.*ranks third/);
  for (const label of ['2-room', '3-room', 'Executive']) {
    const col = heads.indexOf(label);
    const ranked = rows
      .map(([, , town, cells]) => ({ town: decode(town), v: [...cells.matchAll(/data-v="([^"]*)"/g)][col - 1][1] }))
      .filter((r) => r.v !== '')
      .sort((a, b) => Number(a.v) - Number(b.v));
    const q = faq.mainEntity.find(item => item.name === `Which towns had the lowest median prices for ${label} HDB flats?`);
    assert.ok(q, `missing ${label} comparison`);
    const [leaders, following] = q.acceptedAnswer.text.split(' the lowest ');
    for (const row of ranked) {
      assert.equal(leaders.includes(`${row.town} (`), row.v === ranked[0].v, `${label}: ${row.town}`);
    }
    assert.ok(following.includes(`median resale price for ${label} flats at $${Number(ranked[0].v).toLocaleString('en-SG')}`));
    assert.ok(following.includes(`We compared ${ranked.length} towns`));
  }
  // 4-room and 5-room: one link to the insights article, not a competing FAQ answer.
  for (const label of ['4-room', '5-room']) {
    assert.ok(!faq.mainEntity.some(q => q.name.includes(label) && /lowest|cheapest/.test(q.name)), `hub FAQ repeats the cheapest-${label} article`);
  }
  assert.match(html, /<div class="callouts">[\s\S]*?<\/section>\s*<p>For a six-month comparison with remaining lease, see <a href="\/insights\/cheapest-4-room-5-room-hdb-resale-flats\.html">the cheapest towns for 4-room and 5-room resale flats<\/a>/);
  assert.ok(html.includes(faqHtml(faq, esc)), 'visible hub FAQ differs from the FAQPage JSON-LD');
  assert.match(html, /<h2>Selling\? Check what flats like yours transacted for<\/h2>[\s\S]*?href="\/valuation\.html"/);
});

test('station medians match town, street, block and flat type, including repeated sales in a block', () => {
  const town = 'Sembawang';
  const groups = [
    { town, station:'Sembawang', street:'A ST', blocks:['1','2','3'] },
    { town, station:'Canberra', street:'B ST', blocks:['1','2','3'] },
    { town:'Woodlands', station:'Woodlands', street:'A ST', blocks:['1'] },
  ];
  const sales = (street, price, n = 10, blocks = 3) => Array.from({length:n}, (_, i) => ({
    street_name: street, block: String(1 + (i % blocks)), resale_price: String(price + i * 1000),
    remaining_lease: (61 + i) + ' years 11 months', floor_area_sqm: '93',
  }));
  const a = sales('A ST', 500000), b = sales('B ST', 700000);
  const compare = (tx, map = groups) => mrtComparison(town, [
    { id:'5-room', tx:sales('A ST', 900000, 20) }, { id:'4-room', tx },
  ], map);
  const input = [...a, ...b, ...sales('OTHER', 250000), {...a[0], block:'1B'}];
  const comparison = compare(input);
  assert.deepEqual(comparison.rows, [
    { station:'Sembawang', n:10, price:504500, lease:65.5, area:93, budget:550000, within:10, lowest:500000 },
    { station:'Canberra', n:10, price:704500, lease:65.5, area:93, budget:550000, within:0, lowest:700000 },
  ]);
  assert.deepEqual(compare(input.reverse()), comparison);
  assert.throws(() => compare(input, [...groups, groups[0]]), /Two MRT assignments/);
  assert.equal(compare([...a, ...b.slice(1)]), null);
  assert.equal(compare([...a, ...sales('B ST', 700000, 50, 2)]), null);
  assert.equal(compare([...a, ...b.slice(1), {...b[0], resale_price:'0'}]), null);
  const note = mrtNote(comparison, '2026-06');
  assert.match(note, /12 months to Jun 2026/);
  assert.match(note, /\$504,500[\s\S]*\$704,500/);
  assert.match(note, /93 sqm/);
  assert.match(note, /10 of 10.*Sembawang MRT.*0 of 10.*Canberra MRT/);
  assert.match(note, /lowest sale price near Canberra MRT was \$700,000/);
  assert.doesNotMatch(note, /lowest sale price near Sembawang/);
  const next = compare([...sales('A ST', 550000.01), ...sales('B ST', 549000)]);
  const updated = mrtNote(next, '2026-07');
  assert.match(updated, /Jul 2026.*0 of 10.*Sembawang MRT.*2 of 10.*Canberra MRT/);
  assert.match(updated, /lowest sale price near Sembawang MRT was \$550,000\.01/);
  assert.doesNotMatch(updated, /lowest sale price near Canberra/);
  const partial = compare([...a, ...b.slice(1), {...b[0], remaining_lease:'', floor_area_sqm:''}]);
  assert.doesNotMatch(mrtNote(partial, '2026-06'), /93 sqm|median remaining lease/);
  assert.equal(mrtNote(null, '2026-06'), '');
  assert.equal(mrtTables({comparisons:[]}), '');
  assert.equal(buyerSearchCopy({t:town,types:[{id:'4-room',med:500000},{id:'5-room',med:630000}],
    latestFullMonth:'2026-06',models:[],n:200,nearStations:false}), null);
});

test('Sembawang pairs the named MRT stations and compares rounded medians in either order', () => {
  const paths = { '4-room': '/four/', '5-room': '/five/' };
  const guide = (id, rows) => ({ page: { id }, rail: { network: 'MRT', rows } });
  const five = { station: 'Sembawang', n: 23, price: 640000.5, area: 111.5, lease: 73 };
  const four = { station: 'Canberra', n: 19, price: 708000, area: 93, lease: 91.5 };
  const other = { ...five, price: 410000 };
  const render = price => sembawangMrtSizes([
    guide('4-room', [other, four]), guide('5-room', [{ ...five, price }]),
  ], paths, '2026-12');
  const html = render(five.price);
  assert.match(html, /12 months to Dec 2026.*\$67,999 lower/);
  assert.match(html, /href="\/five\/#mrt-prices"><span>5-room near Sembawang MRT.*\$640,001.*23 sales.*111.5 m² · 73 years left<\/a>/);
  assert.match(html, /href="\/four\/#mrt-prices"><span>4-room near Canberra MRT.*\$708,000.*19 sales.*93 m² · 91.5 years left<\/a>/);
  assert.match(html, /500 m.*straight line/);
  assert.doesNotMatch(html, /410,000|data-ts-/);
  assert.match(render(710000), /\$2,000 higher/);
  assert.match(render(708000.2), /same median resale price of <strong>\$708,000/);
});

test('Sembawang omits a size comparison without two matching MRT samples, areas and leases', () => {
  const sample = { station: 'Canberra', price: 708000, area: 93, lease: 91, n: 15 };
  const four = { page: { id: '4-room' }, rail: { network: 'MRT', rows: [sample] } };
  const render = rail => sembawangMrtSizes([four, { page: { id: '5-room' }, rail }], {}, '2026-12');
  const five = { ...sample, station: 'Sembawang' };
  assert.equal(sembawangMrtSizes([four], {}, '2026-12'), '');
  assert.equal(render(null), '');
  assert.equal(render({ network: 'LRT', rows: [five] }), '');
  for (const row of [sample, { ...five, area: null }, { ...five, lease: null }]) {
    assert.equal(render({ network: 'MRT', rows: [row] }), '');
  }
});

test('Jurong East uses each named station and only the leases of flats at or below the price limit', () => {
  const town = 'Jurong East';
  const groups = ['Jurong East', 'Chinese Garden', 'Other'].map(station =>
    ({ town, station, street: station, blocks: ['1', '2', '3'] }));
  const sales = (street_name, years, price) => Array.from({ length: 10 }, (_, i) => ({
    street_name, block: String(i % 3 + 1), resale_price: String(price), remaining_lease: years + ' years 10 months',
  }));
  const east = sales('Jurong East', 57, 400000);
  east[0] = { ...east[0], resale_price: '400000.01', remaining_lease: '83 years' };
  const garden = sales('Chinese Garden', 54, 385000);
  const compare = tx => mrtComparison(town, [{ id: '3-room', tx }], groups);
  const note = tx => mrtNote(compare(tx), '2026-06', esc);
  const html = note([...garden, ...east]);
  assert.match(html, /9 of 10.*Jurong East MRT.*10 of 10.*Chinese Garden MRT.*\$400,000 or less/);
  assert.match(html, /19 flats had 54 to 57 whole years/);
  assert.doesNotMatch(note([...east, ...garden.slice(1), { ...garden[0], remaining_lease: '' }]), /whole years/);
  const expensive = sales('Jurong East', 71, 420000);
  assert.match(note([...garden, ...expensive]), /10 flats had 54 whole years.*lowest sale price near Jurong East MRT was \$420,000/);
  assert.doesNotMatch(note([...east, ...sales('Chinese Garden', 67, 440000)]), /whole years/);
  assert.equal(stationBudgetRows(compare([...garden, ...east.slice(1)])), null);
  const other = sales('Other', 74, 530000);
  assert.doesNotMatch(note([...garden, ...other]), /jurong-east-mrt|data-ts-limit/);
  assert.match(note([...garden, ...east, ...other]), /Compare all 3 stations/);
});

test('Queenstown uses the named MRT exit, the inclusive budget and leases at sale', () => {
  const town = 'Queenstown';
  const groups = ['Queenstown', 'Commonwealth', 'Buona Vista'].map(station =>
    ({ town, station, street: station, blocks: ['1', '2', '3'] }));
  const sales = (street_name, price) => Array.from({ length: 10 }, (_, i) => ({
    street_name, block: String(i % 3 + 1), resale_price: String(price),
    remaining_lease: i ? '60 years' : '59 years 11 months',
  }));
  const others = [...sales('Commonwealth', 920000), ...sales('Buona Vista', 715000)];
  const local = sales('Queenstown', 1000000);
  const note = rows => mrtNote(mrtComparison(town, [{ id: '4-room', tx: [...rows, ...others] }], groups), '2026-11', esc);
  const above = { ...local[0], resale_price: '1000000.01', remaining_lease: '87 years' };
  const html = note([above, ...local]);
  assert.match(html, /id="queenstown-mrt">4-room sales near Queenstown MRT/);
  assert.match(html, /data-ts-limit="1000000".*12 months to Nov 2026/);
  assert.match(html, /data-ts-station="Queenstown"[^>]+>10 of 11.*500 m.*straight line.*\$1,000,000 or less.*9 had at least 60 years/);
  assert.doesNotMatch(note([...local, { ...local[0], remaining_lease: '' }]), /60 years/);
  assert.doesNotMatch(note([above, ...local.slice(1)]), /60 years/);
  assert.match(note(sales('Queenstown', 1100000)), /data-ts-within="0".*0 of 10/);
  assert.doesNotMatch(note(local.slice(1)), /queenstown-mrt|data-ts-limit/);
});

test('a third eligible station contributes to the whole price range, including ties', () => {
  const comparison = { town: 'Hougang', id: '4-room', anchor: 'mrt-hougang' };
  const note = prices => mrtNote({ ...comparison, rows: prices.map(price => ({ price })) }, '2026-11', esc);
  const range = note([501000, 520000, 610000]);
  assert.match(range, /ranged from \$501,000 to \$610,000/);
  assert.match(range, /href="\/hdb-prices\/#mrt-hougang">Compare all 3 stations/);
  assert.match(note([500000, 500000, 500000]), /were all \$500,000/);
});

test('MRT comparisons link both ways, retain source and period, and omit thin samples', () => {
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/lib/hdb-mrt-blocks.json'), 'utf8'));
  const seen = new Set();
  for (const group of map.groups) {
    assert.match(group.station, /^[A-Za-z ]+$/);
    assert.ok(group.blocks.length);
    for (const block of group.blocks) {
      const key = [group.town, group.street, block].join('|');
      assert.ok(!seen.has(key), key);
      seen.add(key);
    }
  }
  const hub = readHub();
  const month = hub.match(/Data to (\w+ \d{4}) \(data.gov.sg\)/)[1];
  const section = hub.match(/<section id="near-mrt">([\s\S]*?)<\/section>/)[1];
  assert.ok(hub.includes('href="#near-mrt"'));
  assert.ok(section.includes(map.accessed));
  assert.match(section, /straight line/);
  assert.match(section, /Singapore Land Authority/);
  assert.match(section, /data\.gov\.sg\/open-data-licence/);
  assert.match(section, /onemap\.gov\.sg\/legal\/opendatalicence\.html/);
  const threeRoom = ['bukit-batok', 'jurong-east', 'yishun', 'ang-mo-kio', 'tampines'];
  const fourRoom = ['bedok', 'bishan', 'choa-chu-kang', 'serangoon', 'hougang',
    'bukit-merah', 'central-area', 'geylang', 'kallang-whampoa', 'marine-parade', 'toa-payoh'];
  const slugs = ['sembawang', 'jurong-west', 'queenstown', 'woodlands', ...threeRoom, ...fourRoom];
  const nav = section.match(/<nav class="town-nav" aria-label="MRT prices by town and flat type">([\s\S]*?)<\/nav>/)[1];
  assert.equal((nav.match(/<a href=/g) || []).length, slugs.length);
  for (const slug of slugs) {
    const town = readTown(slug);
    const id = slug === 'jurong-west' ? '5-room' : threeRoom.includes(slug) ? '3-room' : '4-room';
    const group = section.split(`<h3 id="mrt-${slug}">`)[1].split('<h3')[0];
    const place = slug === 'kallang-whampoa' ? 'Kallang/Whampoa' : slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    assert.ok(nav.includes(`href="#mrt-${slug}">${place} <span>${id}</span></a>`));
    assert.ok(group.includes('href="#near-mrt">Choose another town</a>'));
    assert.ok(group.includes(`/hdb-prices/${slug}/#${id}`));
    assert.ok(group.includes('12 months to ' + month));
    assert.ok(group.includes(`role="table" aria-labelledby="mrt-${slug}"`));
    assert.equal((group.match(/role="columnheader"/g) || []).length, 4);
    const sales = [...group.matchAll(/data-mrt-label="Sales">(\d+)<\/td>/g)];
    assert.ok(sales.length >= 2 && sales.every(([, n]) => Number(n) >= MIN_TYPE_SALES));
    const detail = town.split(`<section data-est="type" id="${id}">`)[1].split('</section>')[0];
    assert.ok(detail.includes(`/hdb-prices/#mrt-${slug}`));
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'hdb-prices', slug, 'sales.json'), 'utf8'));
    const rows = parseTownSales(data, { town: slug, to: data.to, type: id, count: data.sales[id].length });
    const samples = stationSamples(data.mrt, id, rows);
    assert.equal(samples.size, sales.length, slug);
    const locations = map.groups.filter(g => g.town === place);
    const tx = rows.map(r => ({ block: r.block, street_name: r.raw, resale_price: r.cents / 100, remaining_lease: r.years }));
    const comparison = mrtComparison(locations[0].town, [{ id, tx }], locations);
    assert.deepEqual(stationSales(comparison, data), data.mrt);
    const [limit, names] = {
      sembawang: [550000, ['Sembawang', 'Canberra']],
      'jurong-east': [400000, ['Jurong East', 'Chinese Garden']],
      queenstown: [1000000, ['Queenstown']],
    }[slug] || [0, []];
    if (names.length && (names.length === 1 || samples.size === 2) && names.every(name => samples.has(name))) {
      const note = mrtNote(comparison, data.to, esc).split('<p data-ts-limit=')[1].split('</p>')[0];
      assert.ok(detail.includes('<p data-ts-limit=' + note + '</p>'));
      assert.ok(note.startsWith(`"${limit}"`) && note.includes('12 months to ' + month));
      for (const name of names) {
        const sales = samples.get(name);
        const matches = sales.filter(s => s.cents <= limit * 100);
        const text = note.split(`data-ts-station="${name}"`)[1].split('</span>')[0];
        assert.ok(text.endsWith(`>${matches.length} of ${sales.length}`));
        if (name === 'Queenstown') {
          assert.doesNotMatch(town, /#sembawang-mrt/);
          if (matches.length >= MIN_TYPE_SALES && matches.every(s => s.years !== null)) {
            assert.ok(note.includes(`Of those, ${matches.filter(s => s.years >= 60).length} had at least 60 years`));
          }
        }
      }
    } else assert.doesNotMatch(town, /data-ts-station/);
    for (const [name, selected] of samples) {
      const blocks = locations.filter(g => g.station === name);
      assert.deepEqual(selected, rows.filter(r => blocks.some(g => g.street === r.raw && g.blocks.includes(r.block))));
      const price = '$' + matchedMedian(selected).toLocaleString('en-SG');
      const sample = group.split(`role="rowheader">${name}</th>`)[1].split('</tr>')[0];
      assert.ok(sample.includes(`data-mrt-label="Median price">${price}</td>`), name);
      assert.ok(sample.includes(`data-mrt-label="Sales">${selected.length}</td>`), name);
      assert.ok(sample.includes('data-mrt-label="Lease left"'), name);
    }
    if (threeRoom.includes(slug) || fourRoom.includes(slug)) {
      assert.match(detail, /500 m of an MRT exit in a straight line/);
      assert.ok(detail.includes('12 months to ' + month));
      if (samples.size > 2) {
        assert.ok(detail.includes(`Compare all ${samples.size} stations`));
      } else {
        for (const [name, selected] of samples) {
          assert.ok(detail.includes(`$${matchedMedian(selected).toLocaleString('en-SG')} near ${name} (${selected.length} sales)`));
        }
      }
    }
  }
  assert.match(readTown('sembawang'), /href="#sembawang-mrt"[\s\S]*id="sembawang-mrt"/);
});

test('street counts keep tied leaders for all leases and for the separate 60+ sample', () => {
  const rows = (n, street_name, years = 60, ft = '5 ROOM') => Array.from({ length: n }, () =>
    sale({ street_name, resale_price: '600000', flat_type: ft, remaining_lease: years + ' years' }));
  const short = rows(2, 'WEST AVE 10', 59);
  const first = rows(10, 'WEST AVE 10'), second = rows(10, 'WEST AVE 3');
  const render = tx => {
    const types = typeStats(tx);
    return budgetExample('Jurong West', types.find(s => s.id === '5-room'), '2026-12', esc, types);
  };
  const all = [...first, ...second, ...rows(10, 'A & B'), ...rows(9, 'C')];
  const html = render(all);
  assert.ok(html.includes('A &amp; B, West Ave 3 and West Ave 10 tied for the most with 10 sales each.'));
  assert.equal(render(all.reverse()), html);
  assert.doesNotMatch(render([...all, ...rows(1, null)]), /tied for|accounted for/);
  assert.doesNotMatch(render([...first.slice(1), ...second.slice(1)]), /tied for|accounted for/);
  const leases = render([...first, ...second, ...short, ...rows(12, 'SOUTH', 65, '4 ROOM')]);
  assert.ok(leases.includes('West Ave 10 accounted for 12 of the 22.'));
  assert.ok(leases.includes('West Ave 3 and West Ave 10 tied for the most with 10 of those 5-room sales each.'));
});

test('three-room budget links use every qualifying lease and the same prices as the town list', () => {
  for (const [town, limit] of [['Ang Mo Kio', 400000], ['Choa Chu Kang', 400000], ['Sembawang', 500000]]) {
    const tx = Array.from({ length: 21 }, (_, i) => sale({
      flat_type: '3 ROOM', street_name: i % 2 ? 'LANE A' : 'LANE B',
      remaining_lease: i % 2 ? '59 years 11 months' : '60 years',
      resale_price: i < 20 ? limit : limit + .01,
    }));
    const render = rows => budgetExample(town, { id: '3-room', tx: rows }, '2026-12', esc);
    const html = render(tx);
    assert.ok(html.includes(`data-ts-ceiling="${limit}"`));
    assert.ok(html.includes(`data-ts-flat="3-room" data-ts-total="21" data-ts-within="20" data-ts-median="${limit}" data-ts-area="93" data-ts-lease="59.5"`));
    assert.ok(html.includes('20 of 21 in the 12 months to Dec 2026. Of those, 10 had at least 60 years'));
    assert.ok(html.includes('Lane A and Lane B tied for the most with 10 sales each.'));
    assert.doesNotMatch(render(tx.map(r => ({ ...r, remaining_lease: null }))), /data-ts-ceiling|60 years/);
    assert.doesNotMatch(render(tx.map(r => ({ ...r, floor_area_sqm: '' }))), /data-ts-ceiling/);
    assert.equal(render(tx.slice(11)), '');
  }
});

test('only matching 3-room budget examples link to the national lease comparison', () => {
  const link = 'href="/hdb-prices/3-room-flat-prices.html#budget-by-lease"';
  const tx = Array.from({ length: 10 }, () => sale({ flat_type: '3 ROOM', resale_price: '400000', remaining_lease: '59 years' }));
  const render = (town, id, rows = tx) => budgetExample(town, { id, tx: rows }, '2026-12', esc);
  for (const town of ['Jurong West', 'Bukit Batok', 'Jurong East', 'Yishun', 'Woodlands', 'Choa Chu Kang', 'Ang Mo Kio']) {
    const example = render(town, '3-room');
    assert.equal(example.split(link).length, 2, town);
    assert.ok(example.includes('href="/buy/#resale-listings"'), town);
    assert.ok(!render(town, '3-room', tx.slice(1)).includes(link), town);
  }
  assert.ok(!render('Jurong West', '5-room', tx.map(r => ({ ...r, flat_type: '5 ROOM' }))).includes(link));
  assert.ok(!render('Sengkang', '3-room').includes(link));
});

test('budget examples count the exact threshold, compare lease years and handle missing evidence', () => {
  const row = { resale_price: '600000', remaining_lease: '60 years 00 months', street_name: 'A & B' };
  const sample = Array.from({ length: 10 }, (_, i) => ({ ...row, remaining_lease: i ? '59 years 11 months' : row.remaining_lease }));
  const tx = [...sample, { ...row, resale_price: '600001' }];
  const render = rows => budgetExample('Jurong West', {id: '5-room', tx: rows}, '2026-11', esc);
  const result = render(tx);
  assert.match(result, /\$600,000 or less\?<\/strong> 10 of 11 in the 12 months to Nov 2026/);
  assert.match(result, /1 had at least 60 years/);
  assert.match(result, /A &amp; B accounted for 10 of the 10/);
  assert.match(result, /href="\/buy\/#resale-listings"/);
  assert.match(render(sample.map(r => ({...r, remaining_lease: '59 years'}))), /All had under 60 years/);
  assert.doesNotMatch(render([...sample, { ...row, street_name: null, remaining_lease: '' }]), /years left/);
  assert.doesNotMatch(render(sample.map((r, i) => ({...r, street_name: i ? 'A' : 'B'}))), /accounted for/);
  assert.equal(render(tx.slice(1)), '');
  assert.equal(render([...sample, { ...row, resale_price: '' }]), '');
  assert.equal(budgetExample('Jurong West', {id: '4-room', tx}, '2026-11', esc), '');
  assert.equal(budgetExample('Tampines', {id: '5-room', tx}, '2026-11', esc), '');
});

test('size and storey examples count only sales satisfying every limit and suppress sparse samples', () => {
  const small = Array.from({ length: 10 }, () => sale({ flat_type: '4 ROOM' }));
  const flat = sale({ flat_type: '5 ROOM', floor_area_sqm: '120', storey_range: '07 TO 09',
    remaining_lease: '60 years', resale_price: '600000' });
  const render = (n, extra = {}) => {
    const tx = Array.from({ length: n }, () => ({ ...flat, ...extra }));
    tx.push({ ...flat, floor_area_sqm: '119.5' }, { ...flat, storey_range: '04 TO 06' },
      { ...flat, remaining_lease: '59 years 11 months' }, { ...flat, resale_price: '600001' });
    const types = typeStats([...small, ...tx]);
    return budgetExample('Jurong West', types.find(row => row.id === '5-room'), '2026-11', esc, types);
  };
  assert.match(render(10), /data-ts-area="120" data-ts-storey="7" data-ts-matches="10".*Of 12 5-room flats.*11 met the size limit and 10 met both/);
  assert.doesNotMatch(render(9), /data-ts-area/);
  for (const storey_range of ['', '7', '09 TO 07', '00 TO 03']) {
    assert.doesNotMatch(render(10, { storey_range }), /data-ts-area/);
  }
});

test('a buyer can compare two flat sizes at one price cap, including the exact price and lease cutoffs', () => {
  const rows = (flat_type, area, long) => Array.from({ length: 10 }, (_, i) => sale({
    flat_type, resale_price: '400000', floor_area_sqm: String(i < 5 ? area : area + 1),
    remaining_lease: i < long ? '60 years 00 months' : '59 years 11 months',
  }));
  const two = rows('2 ROOM', 46, 9);
  const three = rows('3 ROOM', 67, 2);
  const render = (smaller, larger) => {
    const types = typeStats([...smaller, ...larger]);
    return budgetExample('Yishun', types.find(row => row.id === '3-room'), '2026-11', esc, types);
  };
  const above = row => ({ ...row, resale_price: '400001', floor_area_sqm: '200' });
  const html = render([...two, above(two[0])], [...three, above(three[0])]);
  assert.match(html, /10 of 11 in the 12 months to Nov 2026/);
  assert.ok(html.includes('2-room or 3-room for up to $400,000?'));
  assert.ok(html.includes('For <a href="#2-room">2-room flats</a>, the median floor area was 46.5\u00a0sqm and 9 of 10 had at least 60 years left on the lease.'));
  assert.ok(html.includes('For 3-room flats, the median was 67.5\u00a0sqm and 2 of 10 had at least 60 years left.'));
  assert.equal(html.split('years left').length, 3);
  assert.ok(!html.includes('data-ts-budget'));
  const qualified = render(
    rows('2 ROOM', 48, 10).map((r, i) => ({ ...r, resale_price: String(i < 5 ? 350000 : 360000) })),
    [...rows('3 ROOM', 68, 10), { ...three[9], resale_price: '300000' }, above(three[0])]);
  assert.ok(qualified.includes('data-ts-budget="400000" data-ts-types="2-room 3-room"'));
  assert.ok(qualified.includes('2-room</a> (10 of 10)<br><b>$355,000</b> · 48.5 m² · $680\u00a0psf'));
  assert.ok(qualified.includes('3-room (10 of 11)<br><b>$400,000</b> · 68.5 m² · $543\u00a0psf'));
  assert.ok(qualified.includes('price per square foot (psf) are separate medians'));
  // The median rate is $650. Dividing the two medians would give $588.
  const varied = rows('2 ROOM', 40, 10).map((r, i) => ({
    ...r, resale_price: i < 5 ? '360000' : '400000', floor_area_sqm: i < 5 ? '40' : '80',
  }));
  const comparison = render([...varied, above(two[0]), two[9]], rows('3 ROOM', 68, 10));
  assert.ok(comparison.includes('2-room</a> (10 of 11)<br><b>$380,000</b> · 60 m² · $650\u00a0psf'));
  assert.doesNotMatch(html, /\bpsf\b/);
  // Two more long leases above budget change only the denominator. The
  // smaller, cheap flat below 60 years must not move either median.
  const match = render(rows('2 ROOM', 48, 10), [
    ...rows('3 ROOM', 68, 10).map(r => ({ ...r, street_name: 'TEST ST' })),
    { ...three[9], resale_price: '300000', floor_area_sqm: '24', street_name: 'TEST ST' },
    above(three[0]), above(three[1]), above(three[9]),
  ]);
  assert.ok(match.includes('3-room (10 of 12)<br><b>$400,000</b> · 68.5 m²'));
  assert.ok(match.includes('Test St had 10 of those 10 3-room sales.'));
  const few = rows('3 ROOM', 68, 10).map((r, i) => ({ ...r, street_name: i ? 'TEST ST' : 'OTHER ST' }));
  assert.doesNotMatch(render(rows('2 ROOM', 48, 10), [...few, three[9]]), /had 9 of those 10/);
  const special = few.map(r => ({ ...r, street_name: 'A & B' }));
  assert.match(render(rows('2 ROOM', 48, 10), [...special, three[9]]), /A &amp; B had 10 of those 10/);
  assert.ok(!render(two, rows('3 ROOM', 68, 10)).includes('data-ts-budget'));
  assert.match(render(rows('2 ROOM', 48, 10), three), /all 10 had at least 60 years left/);
  assert.ok(html.includes('href="/buy/#resale-listings"'));
  for (const extra of [{ resale_price: '0' }, { remaining_lease: '' }, { floor_area_sqm: '' }, { floor_area_sqm: 'bad' }]) {
    const sparse = render([{ ...two[0], ...extra }, ...two.slice(1)], three);
    assert.doesNotMatch(sparse, /2-room or 3-room/);
    assert.match(sparse, /Of those, 2 had at least 60 years left/);
  }
  assert.doesNotMatch(render(two.slice(1), three), /2-room or 3-room/);
  assert.doesNotMatch(render([above(two[0]), ...two.slice(1)], three), /2-room or 3-room/);
  assert.doesNotMatch(render(two, [{ ...three[0], remaining_lease: '' }, ...three.slice(1)]), /2-room or 3-room|years left/);
  assert.doesNotMatch(render(two, [{ ...three[0], floor_area_sqm: '-1' }, ...three.slice(1)]), /2-room or 3-room/);
});

test('town comparisons use one published budget and link to the other flat type on the same page', () => {
  let compared = 0;
  for (const town of townDirs()) {
    const html = readTown(town);
    const pairs = [...html.matchAll(/<strong>(\d-room) or (\d-room) for up to (\$[\d,]+)\?<\/strong>/g)];
    assert.ok(pairs.length <= 1, town);
    for (const [, small, large, cap] of pairs) {
      assert.ok(html.includes(`<section data-est="type" id="${small}">`));
      const section = html.split(`<section data-est="type" id="${large}">`)[1].split('</section>')[0];
      assert.ok(section.includes(`sold for ${cap} or less?</strong>`));
      const example = section.includes('data-ts-budget');
      assert.ok(section.includes(`<a href="#${small}">${example ? small : small + ' flats'}</a>`));
      if (example) {
        assert.ok(section.includes(`data-ts-budget="${cap.replace(/[^0-9]/g, '')}" data-ts-types="${small} ${large}"`));
        assert.ok(section.includes('at least 60 years left') && section.includes('medians for those sales'));
        assert.ok(section.includes(`href="#${small}">${small}</a> (`) && section.includes(`<br>${large} (`));
      } else assert.ok(section.includes(`For ${large} flats, the median was`));
      const shares = example
        ? [...section.matchAll(/\((\d+ of) (\d+)\)/g)]
        : [...section.matchAll(/(all|\d+ of) (\d+) had at least 60 years left/g)];
      assert.equal(shares.length, 2, town);
      for (const [,long,count] of shares) {
        assert.ok(Number(count) >= MIN_TYPE_SALES);
        assert.ok(long === 'all' || parseInt(long, 10) <= Number(count));
      }
      compared++;
    }
  }
  assert.ok(compared > 0);
});

test('hub budgets count all sales nationally but link only to sufficiently sampled towns and types', () => {
  const batch = (town, n, remaining_lease) => Array.from({ length: n }, () => sale({
    town, flat_type: '3 ROOM', resale_price: '400000', remaining_lease,
  }));
  const indexRows = ['A & B', 'Bedok', 'Clementi'].map((town, i) =>
    ({ town, s: ['a-b', 'bedok', 'clementi'][i], types: { '3 ROOM': { n: [12, 10, 10][i] } } }));
  const example = (inWin, rows = indexRows) => budgetTables({ inWin, indexRows: rows, latestFullMonth: '2026-11', DATASET, esc });
  const sales = [
    ...batch('A & B', 12, '59 years 11 months'), ...batch('BEDOK', 10, '60 years 00 months'),
    ...batch('CLEMENTI', 9, '61 years'), ...batch('OTHER', 4, '61 years'),
    sale({ town: 'CLEMENTI', flat_type: '3 ROOM', resale_price: '400001', remaining_lease: '' }),
    sale({ flat_type: '4 ROOM', resale_price: '200000' }),
  ];
  const result = example(sales);
  assert.match(result, /Nov 2026, <strong>35 of 36<\/strong> 3-room flats in Singapore sold for \$400,000 or less/);
  assert.match(result, /<strong>23<\/strong> had at least 60 years/);
  assert.match(result, /a-b\/#3-room">A &amp; B<\/a><\/td><td>12 of 12<\/td><td>0/);
  assert.match(result, /Bedok had the most 3-room sales at \$400,000 or less with at least 60 years left on the lease \(10 of 23 nationwide\)/);
  assert.match(result, /All 12 sales within budget in A &amp; B had under 60 years left/);
  assert.doesNotMatch(result, /Clementi|Other|4-room|A & B/);
  assert.equal(example(sales, indexRows.slice(0, 1)), '');
  for (const bad of [{ resale_price: '' }, { remaining_lease: '' }, { town: null }]) {
    assert.equal(example([{ ...sales[0], ...bad }, ...sales.slice(1)]), '');
  }
});

test('the lease leader can be outside the six displayed towns and must lead all towns outright', () => {
  const towns = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const indexRows = towns.map(town => ({ town, s: town.toLowerCase(), types: { '3 ROOM': { n: 16 } } }));
  const sold = (town, n, remaining_lease) => Array.from({ length: n }, () =>
    sale({ town, flat_type: '3 ROOM', resale_price: '400000', remaining_lease }));
  const short = towns.slice(0, 6).flatMap((town, i) => sold(town, 16 - i, '59 years 11 months'));
  const render = extras => budgetTables({ inWin: [...short, ...extras], indexRows, latestFullMonth: '2026-11', DATASET, esc });
  const leader = sold('G', 10, '60 years');
  const html = render(leader);
  assert.match(html, /G had the most 3-room sales .* \(10 of 10 nationwide\)/);
  assert.doesNotMatch(html, /data-slug="g"/);
  for (const other of [sold('F', 10, '61 years'), sold('H', 10, '61 years'), sold('H', 11, '61 years')]) {
    assert.doesNotMatch(render([...leader, ...other]), /had the most 3-room sales/);
  }
  assert.doesNotMatch(render(leader.slice(1)), /had the most 3-room sales/);
});

test('hub budget rankings keep ties at the cutoff, even with shuffled input', () => {
  const towns = ['Z', 'G', 'E', 'F', 'A', 'B', 'C', 'D'];
  const indexRows = towns.map(town => ({ town, s: town.toLowerCase(), types: { '4 ROOM': { n: 12 } } }));
  const inWin = indexRows.flatMap(({ town }) => Array.from({ length: 12 }, (_, i) =>
    sale({ town, resale_price: i < (town === 'Z' ? 10 : 'FG'.includes(town) ? 11 : 12) ? '550000' : '550001' })));
  const html = budgetTables({ inWin, indexRows, latestFullMonth: '2026-11', DATASET, esc });
  assert.deepEqual([...html.matchAll(/\/#4-room">(\w+)<\/a>/g)].map(m => m[1]), [...'ABCDEFG']);
  assert.doesNotMatch(html, /All \d+ 4-room/);
  assert.match(html, /<details class="blk" open>/);
});

test('buyers can read the rendered budget comparisons and follow each town link without JavaScript', () => {
  const hub = readHub();
  const section = hub.match(/<section id="resale-budgets">([\s\S]*?)<\/section>/)[1];
  assert.ok(hub.includes('href="#resale-budgets"'));
  assert.ok(section.includes('href="/buy/#resale-listings"'));
  const month = hub.match(/Data to (\w+ \d{4}) \(data.gov.sg\)/)[1];
  const panels = [...section.matchAll(/<summary>(\d-room) flats at [^<]+<\/summary>([\s\S]*?)<\/details>/g)];
  assert.ok(panels.length);
  for (const [, type, panel] of panels) {
    assert.ok(panel.includes('12 months to ' + month));
    const links = [...panel.matchAll(/href="\/hdb-prices\/([a-z-]+)\/#([^"]+)"/g)];
    assert.ok(links.length >= 2);
    for (const [, slug, anchor] of links) {
      assert.equal(anchor, type);
      assert.ok(readTown(slug).includes(`<section data-est="type" id="${type}">`));
    }
  }
});

test('every town links its asking price shortcut to the two-listing comparison', () => {
  const buy = fs.readFileSync(path.join(ROOT, 'buy', 'index.html'), 'utf8');
  assert.equal(buy.split('id="compare-listings"').length, 2);
  assert.match(buy, /<h2 id="compare-listings">Compare two asking prices<\/h2>/);
  for (const town of townDirs()) {
    const html = readTown(town);
    const [before, buyer, extra] = html.split('<section data-est="buyer" id="for-sale">');
    assert.equal(extra, undefined, town);
    assert.ok(buyer && before.includes('id="medians"'), town);
    assert.match(before.split('id="medians"')[1], /href="#for-sale">Check an asking price<\/a>/);
    const section = buyer.split('</section>')[0];
    assert.equal(section.split('href="/buy/#compare-listings"').length, 2, town);
    assert.match(section, /href="\/buy\/#compare-listings">Compare two asking prices<\/a>/);
    assert.match(section, /data-cta="whatsapp-estate"/);
    if (section.includes('class="est-sell-wa"')) {
      assert.match(section, /data-cta-location="estate_buyer_price"/);
    }
  }
});

test('each town directs buyers to HDB’s live listings separately from its registered sales', () => {
  for (const town of townDirs()) {
    const section = readTown(town).split('data-est="buyer" id="for-sale">')[1].split('</section>')[0];
    const name = section.match(/flats for sale in (.+?)\?/)[1];
    // Both layouts underline unclassed links inside paragraphs.
    assert.ok(section.includes('<p><a href="https://homes.hdb.gov.sg/home/finding-a-flat"'), town);
    assert.ok(readTown(town).includes('main p a:not([class])'), town);
    const location = town === 'central-area' ? 'Central' : name;
    assert.ok(section.includes('Set Mode of sale to Resale and Location to ' + location + '.'), town);
    const help = '<a href="/buy/#listing-help">HDB not loading?</a>';
    assert.ok(section.split('</p>')[0].endsWith(help), town);
    assert.equal(section.split(help).length, 2, town);
    assert.match(section, /registered sales, not live listings/);
    assert.ok(section.includes('https://wa.me/'), town);
  }
});

test('the price checks use the sale period of the flat type', () => {
  for (const town of ['jurong-west', 'queenstown', 'bukit-batok', 'hougang', 'jurong-east', 'sembawang', 'sengkang', 'woodlands', 'yishun']) {
    const html = readTown(town);
    const month = html.match(/Data to (\w+ \d{4}) \(data.gov.sg\)/)[1];
    for (const [, section] of html.matchAll(/<section data-est="type"[^>]*>([\s\S]*?)<\/section>/g)) {
      if (!section.includes('/buy/#resale-listings')) continue;
      const total = section.match(/sqm, ([\d,]+) sales/)[1].replaceAll(',', '');
      assert.ok(section.includes(' of ' + total + ' in the 12 months to ' + month));
    }
  }
});

test('buyer shortcuts match the same town sales and only link to published sections', () => {
  const towns = ['Jurong West', 'Yishun', 'Queenstown', 'Woodlands', 'Bedok', 'Bishan', 'Bukit Batok', 'Bukit Merah', 'Hougang',
    'Jurong East', 'Sembawang', 'Sengkang', 'Serangoon', 'Clementi', 'Geylang', 'Kallang/Whampoa', 'Toa Payoh',
    'Choa Chu Kang', 'Pasir Ris', 'Punggol', 'Bukit Timah', 'Central Area', 'Marine Parade'];
  for (const t of towns) {
    const html = readTown(t.toLowerCase().replace(/[ /]/g, '-'));
    const types = [...html.matchAll(/<section data-est="type" id="([^"]+)">[\s\S]*?<strong>\$([\d,]+)<\/strong>/g)]
      .map(([,id,price]) => ({id, label: id, med: Number(price.replaceAll(',', ''))}));
    // The "Executive (incl. maisonette)" row label is not a maisonette section.
    const hasMaisonette = /<td>(?![^<]*incl\.)[^<]*maisonette/i.test(html);
    const compareFourSizes = ['Bukit Batok', 'Hougang', 'Yishun'].includes(t) && html.includes('id="medians"');
    const areaTowns = ['Choa Chu Kang', 'Pasir Ris', 'Punggol', 'Bukit Timah', 'Central Area', 'Marine Parade'];
    const compareThreeSizes = (compareFourRoomLeases(t) || areaTowns.includes(t)) && html.includes('id="medians"');
    const nearStations = /id="(?:jurong-east|sembawang)-mrt"/.test(html);
    const guide = buyerGuide({t, types, hasMaisonette, compareFourSizes, compareThreeSizes, nearStations, esc});
    assert.ok(guide && html.includes(guide), t);
    assert.ok(html.includes('href="/assets/town-sales.css"') && townCss.includes('#for-sale .est-sell-alt'));
    assert.equal(html.split('id="for-sale"').length, 2);
    assert.ok(html.indexOf(guide) < html.indexOf('class="est-sell"'));
    assert.match(guide, /registered sales, not live listings/);
    assert.match(guide, /data-cta-location="estate_buyer_price" data-lead-type="hdb_buyer"/);
    assert.ok(decodeURIComponent(guide).includes('HDB flat in ' + t));
    assert.match(guide, /data-calculator="repayment"/);
    assert.match(guide, /href="\/buy\/"/);
    if (compareFourSizes || compareThreeSizes) {
      assert.ok(guide.includes(`href="#medians">Compare ${compareFourSizes ? 2 : 3}- to 5-room prices`));
      assert.doesNotMatch(guide, /12-month resale medians/);
      assert.match(townCss, /#medians\{[^}]*scroll-margin-top:max\(72px,3rem\)/);
      assert.match(html, /href="#for-sale">Check an asking price/);
    } else {
      assert.match(guide, /href="#5-room"/);
      if (['Bukit Batok', 'Hougang', 'Yishun', 'Woodlands', 'Sengkang'].includes(t)) {
        assert.equal(guide.includes('href="#2-room"'), types.some(s => s.id === '2-room'));
      }
    }
    assert.equal(guide.includes('href="#maisonettes"'), hasMaisonette);
    for (const [,id] of guide.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes('id="' + id + '"'));
  }
  const types = [{id: '4-room', label: '4-room', med: 505050}];
  const sparse = buyerGuide({t: 'Woodlands', types, hasMaisonette: false, esc});
  assert.match(sparse, /4-room · \$505,050/);
  assert.doesNotMatch(sparse, /#2-room|#5-room|#maisonettes/);
  assert.equal(buyerGuide({t: 'Tampines', types, esc}), '');
});

test('buyer snippets fall back without a reliable median and price checks match the section', () => {
  const t = 'Yishun';
  const types = [{id: '4-room', med: 500000}, {id: '5-room', med: 710000}];
  const latestFullMonth = '2026-11';
  assert.equal(buyerSearchCopy({ t, types, latestFullMonth, n: 300, models: [] }), null);
  assert.equal(buyerSearchCopy({ t: 'Jurong West', types, latestFullMonth, n: 300, models: [] }), null);
  const models = [{model: 'Maisonette', tx: [500000, 700000, 690000, 950000, 980000].map(resale_price => ({resale_price}))}];
  const copy = buyerSearchCopy({ t, types, latestFullMonth, n: 300, models });
  assert.match(copy.desc, /Maisonette \$700k/);
  assert.equal(priceCheck('Bedok', '5-room'), '');
  for (const [town, ids] of [['Jurong West', ['3-room', '5-room']], ['Queenstown', ['4-room']], ['Yishun', ['5-room', 'maisonette']]]) {
    const html = readTown(town.toLowerCase().replace(' ', '-'));
    for (const id of ids) {
      const section = html.split(`id="${id === 'maisonette' ? 'maisonettes' : id}">`)[1]?.split('</section>')[0];
      if (!section || (id === 'maisonette' && !/<td>[^<]*maisonette/i.test(section))) continue;
      const detail = `/hdb-prices/${town.toLowerCase().replace(' ', '-')}/${id}/`;
      const guide = section.includes(`href="${detail}"`) ? detail : undefined;
      const link = priceCheck(town, id, guide);
      assert.ok(link && section.includes(link), town + ' ' + id);
      assert.equal(section.split('data-lead-type="hdb_buyer"').length, 2);
      const after = id === 'maisonette' ? '</table></div>' : '</p>';
      assert.ok(section.includes(after + link), town + ' ' + id);
      if (guide) {
        const page = readTown(guide.slice('/hdb-prices/'.length));
        assert.match(page, /id="for-sale"[\s\S]*?>Search HDB listings<\/a>/);
        assert.ok(section.includes(`href="${guide}#for-sale"`));
      } else {
        assert.ok(!section.includes(`href="${detail}#for-sale"`));
      }
      const url = new URL(link.match(/href="(https:\/\/wa\.me\/[^"]+)"/)[1]);
      assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
      assert.ok(url.searchParams.get('text').includes(town));
      assert.ok(url.searchParams.get('text').includes(id));
      assert.match(link, /data-cta-location="estate_[a-z0-9_]+" data-lead-type="hdb_buyer"/);
    }
  }
});

test('a missing flat guide leaves the same price enquiry without a dead listing link', () => {
  const guide = '/hdb-prices/jurong-west/5-room/';
  const withGuide = priceCheck('Jurong West', '5-room', guide);
  const without = priceCheck('Jurong West', '5-room');
  const help = `<a class="est-sell-alt" href="${guide}#for-sale">Where to find 5-room flats for sale</a><br>`;
  assert.ok(withGuide.includes(help));
  assert.equal(withGuide.replace(help, ''), without);
  assert.ok(!without.includes('#for-sale'));
  assert.equal(priceCheck('Bedok', '5-room', guide), '');
});

test('keyboard focus in the HDB price table clears fixed bars and the pinned town column', () => {
  const hub = readHub();
  assert.ok(hub.includes('html:has(.hub-tbl:focus-within){scroll-padding-block:'));
  const listener = hub.match(/table\.addEventListener\('focusin',[\s\S]*?\n    \}\);/)[0];
  const container = { clientWidth: 360, scrollWidth: 790, scrollLeft: 200,
    getBoundingClientRect: () => ({ left: 20, right: 380 }) };
  let focus;
  runInNewContext(listener, { container, getComputedStyle: element => element,
    table: { addEventListener: (_, fn) => { focus = fn; } } });
  function move(left, { pinned = true, keyboard = true, town = false } = {}) {
    container.scrollLeft = 200;
    const first = { position: pinned ? 'sticky' : 'static', contains: () => town,
      getBoundingClientRect: () => ({ right: 150 }) };
    focus({ target: {
      matches: selector => keyboard && selector.includes(':focus-visible'),
      closest: () => ({ cells: [first] }),
      getBoundingClientRect: () => ({ left, right: left + 60 }),
    } });
    return container.scrollLeft;
  }
  assert.ok(move(100) <= 150, 'uncover the leading digits when tabbing back');
  assert.ok(move(355) >= 235, 'reveal the right edge when tabbing forward');
  assert.equal(move(100, { pinned: false }), 200);
  assert.equal(move(25, { town: true }), 200);
  assert.equal(move(100, { keyboard: false }), 200);
  assert.equal(move(225), 200);
});

test('the hub names every town tied at each end of the annual median range for its flat type', () => {
  const html = readHub();
  const [fields, ...rows] = fs.readFileSync(path.join(ROOT, 'hdb-prices', HUB_CSV), 'utf8')
    .trimEnd().split('\n').map(row => row.split(','));
  const types = ['2-room', '3-room', '4-room', '5-room', 'executive'];
  const groups = [...html.matchAll(/<details class="town-range" id="range-([^"]+)">([\s\S]*?)<\/details>/g)];
  assert.deepEqual(groups.map(m => m[1]), types);
  for (const [, id, group] of groups) {
    const col = fields.indexOf(id.replace('-', '_') + '_median_sgd');
    const towns = rows.filter(row => row[1] === 'town' && Number(row[col + 1]) >= MIN_TYPE_SALES);
    const prices = towns.map(row => Number(row[col]));
    const bounds = [...new Set([Math.min(...prices), Math.max(...prices)])];
    const cards = [...group.matchAll(/<p>(Lowest|Highest|Shared) ([^ ]+) median <strong>([^<]+)<\/strong>(.*?)<\/p>/g)];
    assert.ok(group.includes('· ' + towns.length + ' towns '));
    assert.equal(cards.length, bounds.length);
    assert.ok(group.includes('href="/hdb-prices/' + id + '-flat-prices.html"'));
    for (const [i, [, label, type, price, places]] of cards.entries()) {
      assert.equal(type.toLowerCase(), id);
      assert.equal(label, bounds.length === 1 ? 'Shared' : ['Lowest', 'Highest'][i]);
      assert.equal(price, '$' + bounds[i].toLocaleString('en-SG'));
      const actual = [...places.matchAll(/<a href="\/hdb-prices\/([a-z-]+)\/#([^"]+)">([^<]+)<\/a> · ([\d,]+) sales/g)]
        .map(([, slug, section, town, count]) => {
          assert.equal(section, id);
          assert.ok(readTown(slug).includes('id="' + id + '"'));
          return [decode(town), count];
        });
      const expected = towns.filter(row => Number(row[col]) === bounds[i])
        .map(row => [row[0], Number(row[col + 1]).toLocaleString('en-SG')]);
      assert.deepEqual(actual.sort(), expected.sort());
    }
    const links = [...group.matchAll(/href="\/hdb-prices\/([a-z-]+)\/([\w-]+)\/"/g)];
    const expected = townDirs().filter(town => fs.existsSync(path.join(ROOT, 'hdb-prices', town, id, 'index.html')));
    assert.ok(links.every(m => m[2] === id));
    assert.deepEqual(links.map(m => m[1]).sort(), expected.sort());
  }
  assert.ok(html.includes('href="/hdb-prices/yishun/maisonette/"'));
});

test('the HDB sales dialogs link to town comparisons before a buyer selects a town', () => {
  const hub = readHub();
  assert.match(hub, /id="compare-towns"/);
  const pages = ['2-room', '3-room', '4-room', '5-room', 'executive'].map(type =>
    fs.readFileSync(path.join(ROOT, 'hdb-prices', type + '-flat-prices.html'), 'utf8'));
  for (const page of [hub, ...pages]) {
    assert.ok(page.includes('<a data-town-sales href="/hdb-prices/#compare-towns">Compare sales across towns</a>'));
  }
});

test('the rank and range shortcuts follow the flat type, including a repeated jump and a direct link', () => {
  const html = readHub();
  const ranges = ['2-room', '3-room', '4-room', '5-room', 'executive'].map(id => {
    const group = html.split(`id="range-${id}">`)[1].split('</details>')[0];
    const href = group.match(/<a href="([^"]+)" data-type-guide>/)[1];
    assert.equal(href, `/hdb-prices/${id}-flat-prices.html`);
    assert.ok(fs.readFileSync(path.join(ROOT, href), 'utf8').includes('id="by-town"'));
    return { id: 'range-' + id, querySelector(selector) {
      assert.equal(selector, '[data-type-guide]');
      return { getAttribute(name) { assert.equal(name, 'href'); return href; } };
    } };
  });
  const anchor = () => ({
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  });
  const link = anchor(), rank = anchor();
  assert.ok(!html.includes('<a id="rank-link"'));
  link.before = (el) => {
    assert.equal(el, rank);
    assert.equal(el.id, 'rank-link');
    assert.ok(el.href && el.textContent);
    el.isConnected = true;
  };
  rank.remove = () => { rank.isConnected = false; };
  const ctx = {
    document: {
      createElement(tag) { assert.equal(tag, 'a'); return rank; },
      getElementById(id) { assert.equal(id, 'range-link'); return link; },
      querySelectorAll(selector) { assert.equal(selector, '.town-range'); return ranges; },
    },
    location: { hash: '#range-2-room' },
  };
  runInNewContext(html.slice(html.indexOf('    var rankLink ='), html.indexOf('    var applied;')), ctx);
  assert.equal(ctx.openTarget(), ranges[0]);
  assert.equal(ranges[0].open, true);
  for (const type of ['All flats', '2-room', '3-room', '4-room', '5-room', 'Executive', 'All columns']) {
    ctx.showRange(type);
    const id = 'range-' + type.toLowerCase();
    if (type.startsWith('All')) {
      assert.equal(link.href, '#town-ranges');
      assert.equal(rank.isConnected, false);
      assert.ok(ranges.every(r => !r.open));
    } else {
      assert.equal(link.href, '#' + id);
      assert.equal(link['aria-label'], 'Lowest and highest ' + type + ' medians');
      assert.equal(rank.isConnected, true);
      assert.equal(rank.textContent, type + ' ranks');
      assert.equal(rank['aria-label'], type + ' ranks by median price');
      assert.equal(rank.href, '/hdb-prices/' + type.toLowerCase() + '-flat-prices.html#by-town');
      assert.deepEqual(ranges.filter(r => r.open).map(r => r.id), [id]);
      const target = ranges.find(r => r.id === id);
      target.open = false;
      ctx.location.hash = link.href;
      assert.equal(ctx.openTarget(), target);
      assert.equal(target.open, true);
    }
  }
  assert.match(html, /showRange\(selected\);/);
});

test('the hub skips measuring an oversized table on phones and checks the actual fit on larger screens', () => {
  const html = readHub();
  assert.match(html, /\.hub-tbl table\{min-width:760px/);
  const initial = html.slice(html.indexOf('    var compact ='), html.indexOf('    view.parentElement.hidden'));
  const choose = (innerWidth, clientWidth, tableWidth) => {
    const view = {};
    const table = { get scrollWidth() {
      assert.ok(innerWidth >= 760, 'a smaller viewport already rules out the full table');
      return tableWidth;
    } };
    runInNewContext(initial, { view, window: { innerWidth }, table, container: { clientWidth } });
    return view.value;
  };
  assert.equal(choose(759, 719, 760), '1');
  assert.equal(choose(760, 720, 760), '1');
  assert.equal(choose(1024, 940, 940), '0');
  assert.equal(choose(1024, 940, 1350), '1');
});

test('every shared town comparison points to an available column and order', () => {
  const hub = readHub();
  const orders = new Map([...hub.matchAll(/<span id="(compare-[^"]+)" data-order="([^"]+)"><\/span>/g)]
    .map(([, id, order]) => [order, id]));
  const ids = new Set(orders.values());
  assert.equal(orders.size, 56);
  assert.equal(ids.size, orders.size);
  for (const view of [0, 1, 4, 5, 6, 7, 8]) {
    const columns = view ? [0, view, 9] : Array.from({ length: 10 }, (_, i) => i);
    for (const col of columns) {
      for (const dir of ['asc', 'desc']) {
        const key = [view, col, dir].join(' ');
        const id = orders.get(key);
        assert.ok(id, key);
        assert.equal(hub.split('id="' + id + '"').length, 2);
      }
    }
  }
  assert.equal(orders.get('7 7 asc'), 'compare-5-room');
  assert.equal(orders.get('8 9 desc'), 'compare-executive-sales-desc');
  assert.equal(orders.get('0 2 asc'), 'compare-columns-change-asc');
  assert.equal(orders.get('1 1 desc'), 'compare-all-flats-median-desc');
});

test('the hub carries an explicit ranking to section links and restores each entry on Back', () => {
  const hub = readHub();
  const script = hub.slice(hub.indexOf('    var orders = Array.from('), hub.indexOf('    function fitTable()'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'scripts/generate-estate-pages.mjs'), 'utf8').includes(script));
  const first = { view: '7', sort: 7, asc: false };
  const history = { state: { townPrices: first }, replaceState(next, title, hash) { this.state = next; this.hash = hash; } };
  const links = [...hub.matchAll(/<span id="(compare-[^"]+)" data-order="([^"]+)"><\/span>/g)]
    .map(([, id, order]) => ({ id, dataset: { order } }));
  const view = { options: ['0', '1', '5', '7'].map(value => ({ value })), parentElement: {}, addEventListener() {} };
  const events = {}, notice = { hidden: true };
  let sort, asc, moves = 0;
  const heads = Array.from({ length: 10 }, (_, cellIndex) => ({
    cellIndex, getAttribute: () => sort !== cellIndex ? null : asc ? 'ascending' : 'descending',
  }));
  const ctx = {
    history, view, heads, location: { hash: '' }, container: { clientWidth: 320 }, applied: undefined,
    table: { scrollWidth: 800, querySelector: () => heads[sort] },
    openTarget() {}, rangeLink: { hash: '#range-5-room', addEventListener(name, fn) { events[name] = fn; } },
    document: {
      querySelector: () => ({}), querySelectorAll: () => links,
      getElementById: id => id === 'town-link-note' ? notice : null,
    },
    window: { addEventListener: (name, fn) => { events[name] = fn; } },
    setTimeout: fn => fn(),
    sortBy(col, up) { sort = col; asc = up; moves++; },
    showView() {
      ctx.applied = view.value;
      heads.forEach(h => { h.hidden = view.value !== '0' && ![0, Number(view.value), 9].includes(h.cellIndex); });
      ctx.sortBy(Number(view.value) > 1 ? Number(view.value) : 0, true);
    },
  };
  runInNewContext(script, ctx);
  assert.deepEqual([view.value, sort, asc], ['7', 7, false]);
  const before = moves;
  history.state = { extra: 'keep' };
  events.popstate();
  assert.equal(history.state.extra, 'keep');
  assert.equal(history.hash, null, 'preserve the new section link');
  assert.deepEqual({ ...history.state.townPrices }, first);
  assert.equal(moves, before, 'no reordering while following a section link');
  // Only a repeated, unmodified jump should bypass fragment navigation.
  const calls = [];
  ctx.location = { hash: '#compare-towns' };
  const event = { preventDefault() { calls.push('prevent'); } };
  events.click(event);
  ctx.location.hash = '#range-5-room';
  events.click({ ...event, ctrlKey: true });
  assert.deepEqual(calls, []);
  const summary = { focus() { calls.push('focus'); }, scrollIntoView() { calls.push('scroll'); } };
  ctx.openTarget = () => ({ querySelector(selector) { assert.equal(selector, 'summary'); return summary; } });
  events.click(event);
  assert.deepEqual(calls, ['prevent', 'focus', 'scroll']);
  assert.deepEqual({ ...history.state.townPrices }, first);
  history.state = { townPrices: { view: '5', sort: 5, asc: true } };
  events.popstate();
  assert.deepEqual([view.value, sort, asc], ['5', 5, true]);
  history.state = { townPrices: first };
  events.popstate();
  assert.deepEqual([view.value, sort, asc], ['7', 7, false]);
  history.state = { townPrices: { view: '5', sort: 7, asc: true } };
  events.popstate();
  assert.deepEqual([sort, asc], [5, true], 'a hidden column must leave the new flat type in rank order');
  history.state = { unrelated: 'keep' };
  ctx.location.hash = '#compare-5-room-sales-desc';
  events.popstate();
  assert.deepEqual([view.value, sort, asc], ['7', 9, false]);
  ctx.sortBy(7, true);
  ctx.remember();
  assert.equal(history.hash, '#compare-5-room');
  assert.equal(history.state.unrelated, 'keep');
  assert.deepEqual({ ...history.state.townPrices }, { view: '7', sort: 7, asc: true });
  const write = history.replaceState;
  history.replaceState = () => { throw new Error('history blocked'); };
  ctx.sortBy(7, false);
  ctx.remember();
  assert.equal(notice.hidden, false);
  assert.deepEqual([view.value, sort, asc], ['7', 7, false]);
  history.replaceState = write;
  ctx.remember();
  assert.equal(notice.hidden, true);
  assert.equal(history.hash, '#compare-5-room-median-desc');
  ctx.location.hash = '#compare-3-room';
  events.popstate();
  assert.deepEqual([view.value, sort, asc], ['5', 5, true], 'a shared link wins over unrelated saved choices');
  let ready, pinned = true, width = 80;
  ctx.document.readyState = 'loading';
  ctx.document.addEventListener = (name, fn) => { events[name] = fn; };
  ctx.document.fonts = { ready: { then: fn => { ready = fn; } } };
  ctx.getComputedStyle = () => ({ position: pinned ? 'sticky' : 'static' });
  ctx.container.scrollLeft = 0;
  ctx.container.getBoundingClientRect = () => ({ right: 320 });
  for (const h of heads) h.getBoundingClientRect = () => {
    const left = h.cellIndex ? h.cellIndex * width - ctx.container.scrollLeft : 0;
    return { left, right: left + width };
  };
  ctx.location.hash = '#compare-columns-sales-asc';
  events.popstate();
  assert.deepEqual([view.value, sort, asc], ['0', 9, true]);
  assert.equal(ctx.container.scrollLeft, 0);
  ctx.document.readyState = 'interactive';
  events.DOMContentLoaded();
  assert.equal(heads[9].getBoundingClientRect().right, 320);
  width = 100;
  ready();
  assert.equal(heads[9].getBoundingClientRect().right, 300, 'account for fonts changing column widths');
  ctx.container.scrollLeft = 40;
  ready();
  assert.equal(ctx.container.scrollLeft, 40, 'leave manual scrolling alone');
  pinned = false;
  events.popstate();
  assert.equal(ctx.container.scrollLeft, 0, 'start at the town names with enlarged text');
});

test('town comparison ranks match each flat-type download, including shared ranks and omitted towns', () => {
  const hub = readHub();
  const table = hub.split('<table id="town-table">')[1].split('</table>')[0];
  const rows = [...table.matchAll(/<tr><td data-v="([^"]+)">.*?<\/td>(.*?)<\/tr>/g)];
  assert.equal(rows.length, townDirs().length);
  assert.match(hub, /Rank 1 is the lowest median for each flat type\. Ties share a rank\./);
  assert.ok(hub.includes('<span id="town-rank-tip" hidden>Choose a flat type to see town rankings.</span>'));
  assert.ok(hub.includes("document.getElementById('town-rank-tip').hidden = col !== 1;"));
  assert.ok(hub.includes("document.getElementById('town-rank-help').hidden = col === 1;"));
  assert.doesNotMatch(table.split('<tfoot>')[1], /<small>|[Rr]ank /);
  const types = ['2-room', '3-room', '4-room', '5-room', 'Executive'];
  for (const [index, type] of types.entries()) {
    const file = path.join(ROOT, 'hdb-prices', type.toLowerCase() + '-town-rankings.csv');
    const csv = fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(1).map(row => row.split(','));
    const byTown = new Map(csv.map(row => [row[0], row]));
    for (const [, town, body] of rows) {
      const cells = [...body.matchAll(/<td data-v="([^"]*)"(?: data-n="(\d+)")?>(.*?)<\/td>/g)];
      const [, price, count, value] = cells[3 + index];
      const entry = byTown.get(decode(town));
      if (!entry) {
        assert.deepEqual([price, value], ['', '–'], town + ' ' + type);
        assert.match(count, /^[0-9]$/, town + ' ' + type);
        continue;
      }
      const rank = `${entry[4] === 'yes' ? 'Joint rank' : 'Rank'} ${entry[2]} of ${csv.length}`;
      const amount = '$' + Number(price).toLocaleString('en-SG');
      assert.equal(entry[3], String(csv.length));
      assert.equal(price, entry[5]);
      assert.equal(count, entry[9]);
      assert.ok(value.includes(`aria-label="${town} ${type} median ${amount}, ${rank}"`), town + ' ' + type);
      assert.ok(value.endsWith(`<span>${amount}</span><small>${rank}</small></a>`), town + ' ' + type);
      byTown.delete(decode(town));
    }
    assert.equal(byTown.size, 0);
  }
});

test('the price selector links only published samples and pairs each median with its own sales count', () => {
  const hub = readHub();
  assert.ok(hub.includes('<label for="town-view">Flat type</label>'));
  assert.ok(hub.includes('<select id="town-view" aria-controls="town-table town-ranges">'));
  assert.ok(hub.includes('class="tbl hub-tbl" tabindex="0" role="region" aria-labelledby="compare-towns"'));
  // Only full views pin the first column. Both views need a readable dark surface.
  assert.match(hub, /\.hub-tbl:where\(:not\(\.town-compact\)\) :is\(th,td\):first-child\{position:sticky/);
  assert.ok(hub.includes('html.jt-theme-dark .hub-tbl :is(th,td):first-child{background:#102447}'));
  // Sorting on desktop is an explicit choice too, even if fonts finish loading later.
  assert.match(hub, /sortBy\(col, th\.getAttribute\('aria-sort'\) !== 'ascending'\);\s*remember\(\);/);
  assert.match(hub, /function remember\(keepSection\) \{\s*chosen = true;/);
  const table = hub.split('<table id="town-table">')[1].split('</table>')[0];
  const columns = [...table.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m => m[1]);
  const choices = [...hub.split('<select id="town-view"')[1].split('</select>')[0]
    .matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)].map(m => [Number(m[1]), m[2]]);
  assert.deepEqual(choices, [[1, 'All flats'], [4, '2-room'], [5, '3-room'], [6, '4-room'], [7, '5-room'], [8, 'Executive'], [0, 'All columns']]);
  const rows = [...table.matchAll(/<tr><td data-v="[^"]*"><a href="\/hdb-prices\/([a-z-]+)\/">[^<]+<\/a><\/td>(.*?)<\/tr>/g)];
  assert.equal(rows.length, townDirs().length);
  for (const [, slug, row] of rows) {
    const source = readTown(slug);
    const cells = [...row.matchAll(/<td data-v="([^"]*)"(?: data-n="(\d+)")?>(.*?)<\/td>/g)];
    assert.equal(cells.length, columns.length - 1, slug);
    for (const [col, label] of choices.slice(1, -1)) {
      assert.equal(columns[col], label);
      const [, price, sales, text] = cells[col - 1];
      const id = label.toLowerCase();
      const panel = source.split('<section data-est="type" id="' + id + '">')[1]?.split('</section>')[0];
      if (!panel) {
        assert.deepEqual([price, text], ['', '–'], slug + ' ' + label);
        assert.match(sales, /^[0-9]$/, slug + ' ' + label);
        continue;
      }
      const amount = '$' + Number(price).toLocaleString('en-SG');
      assert.ok(Number(sales) >= MIN_TYPE_SALES);
      const guide = `/hdb-prices/${slug}/${id}/`;
      const section = `/hdb-prices/${slug}/#${id}`;
      const target = fs.existsSync(path.join(ROOT, guide, 'index.html')) ? guide : section;
      assert.ok(text.includes(`href="${target}"`) && text.includes('<span>' + amount + '</span>'), slug);
      assert.equal(text.includes(`data-town-section="${section}"`), target === guide, slug);
      const intro = panel.split('</p>')[0];
      assert.ok(intro.includes('<strong>' + amount + '</strong>'), slug + ' ' + label);
      assert.ok(intro.includes(Number(sales).toLocaleString('en-SG') + ' sales'), slug + ' ' + label);
    }
  }
});

test('budget amounts accept SGD, commas, cents and shorthand without rounding the limit up', () => {
  for (const [value, expected] of [
    ['550000', 550000], ['550,000', 550000], [' $600,000 ', 600000], ['S$ 600k', 600000],
    ['sgd 1.05 M', 1050000], ['1,125.55k', 1125550], ['288888.88', 288888.88], ['0.01', 0.01],
  ]) assert.equal(parseBudget(value), expected, value);
  for (const value of ['', '0', '$0.00', '-52', '6e5', '550,00', '1,23,456', '45..6', '2.555',
    '1.000001k', '1 m $', '100 500', 'NaN', '∞', '99'.repeat(22), '<img>']) {
    assert.equal(parseBudget(value), null, value);
  }
});

test('budget sales preserve cents, exact lease years, ties and unpublished towns in the total', () => {
  const month = '2026-11';
  const sold = (town, n, resale_price, remaining_lease = '60 years') =>
    Array.from({ length: n }, () => sale({ town, resale_price, remaining_lease }));
  const inWin = [
    ...sold('YISHUN', 8, '500000'), ...sold('YISHUN', 2, '500000', '59 years 11 months'),
    ...sold('YISHUN', 1, '500000.01'), ...sold('BEDOK', 10, '500000'),
    ...sold('GEYLANG', 9, '499999'), ...sold('GEYLANG', 3, '510000'),
    ...sold('SMALL', 1, '499999'), sale({ flat_type: '3 ROOM' }),
  ];
  const indexRows = ['Yishun', 'Geylang', 'Bedok'].map(town => ({ town, s: town.toLowerCase(), types: { '4 ROOM': {} } }));
  const build = rows => budgetSales({ inWin: rows, indexRows, types: ['4 ROOM', '3 ROOM'], latestFullMonth: month });
  const dataset = build(inWin);
  assert.deepEqual(Object.keys(dataset.sales), ['4-room']);
  assert.doesNotMatch(JSON.stringify(dataset), /small|block|street_name|remaining_lease/i);
  const opts = { month, type: '4-room', minimum: MIN_TYPE_SALES, limit: 500000, count: 34 };
  const expected = {
    total: 34, matched: 30, long: 28,
    towns: [
      { town: 'Bedok', slug: 'bedok', total: 10, matched: 10, long: 10 },
      { town: 'Yishun', slug: 'yishun', total: 11, matched: 10, long: 8 },
    ],
  };
  assert.deepEqual(compareBudget(dataset, opts), expected);
  assert.deepEqual(compareBudget(build(inWin.slice().reverse()), opts), expected);
  assert.equal(compareBudget(dataset, { ...opts, limit: 500000.01 }).matched, 31);
  assert.deepEqual(compareBudget(dataset, { ...opts, limit: 499999 }),
    { total: 34, matched: 10, long: 10, towns: [], firstLimit: 500000 });
  assert.deepEqual(compareBudget(dataset, { ...opts, limit: 1 }),
    { total: 34, matched: 0, long: 0, towns: [], firstLimit: 500000 });
  for (const bad of [{ town: null }, { resale_price: '' }, { remaining_lease: '' }]) {
    assert.deepEqual(build([sale(bad), ...inWin]).sales, {});
  }
  for (const invalid of [{ month: '2026-12' }, { count: 32 }, { type: '2-room' }, { limit: 0 }, { minimum: -1 }]) {
    assert.equal(compareBudget(dataset, { ...opts, ...invalid }), null);
  }
  for (const bad of [{ prices: null }, { prices: [[500000, 11, 12]] }, { prices: [[500000, 11, -1]] },
    { prices: [[500000, 10, 9], [500000, 1, 1]] }, { slug: 'bedok' }, { slug: '../test' }]) {
    const corrupted = structuredClone(dataset);
    Object.assign(corrupted.sales['4-room'][0], bad);
    assert.equal(compareBudget(corrupted, opts), null);
  }
});

test('choosing a flat type orders towns by median and counts only published ranks', () => {
  const hub = readHub();
  const script = hub.slice(hub.indexOf('    var applied;'), hub.indexOf('    var orders = Array.from('));
  const heads = Array.from({ length: 10 }, () => ({ firstChild: {} }));
  const row = price => ({ cells: heads.map(() => ({
    textContent: '$450,000',
    getAttribute(name) { return name === 'data-n' ? (price ? '10' : '9') : price; },
    setAttribute() {},
  })) });
  const townRows = [row('450000'), row('450000'), row('')];
  const sg = row('450000');
  sg.cells[5].getAttribute = key => key === 'data-n' ? '29' : '450000';
  const nodes = {};
  const get = id => nodes[id] ??= {};
  const view = { selectedIndex: 0, options: [{ text: '3-room' }] };
  const sorts = [];
  const show = runInNewContext(script + '\nshowView', {
    heads, view, names: [], townRows, sales: 9, table: { tFoot: { rows: [sg] } },
    records: [...townRows, sg].map(row => ({ row, total: '100' })),
    container: { classList: { toggle() {} } },
    document: { querySelector: get, getElementById: get },
    showRange(label) { sorts.push(label); },
    sortBy(col, asc) { sorts.push([col, asc]); },
  });
  view.value = '5';
  show();
  assert.deepEqual(sorts, ['3-room', [5, true]]);
  assert.match(get('.town-summary').textContent, /29 sales · 2 of 3 towns ranked$/);
  assert.equal(get('town-small-sample').hidden, false);
  townRows[2].cells[5].getAttribute = key => key === 'data-n' ? '10' : '460000';
  sg.cells[5].getAttribute = key => key === 'data-n' ? '30' : '450000';
  show();
  assert.match(get('.town-summary').textContent, /30 sales · All 3 towns ranked$/);
  assert.equal(get('town-small-sample').hidden, true);
  for (const value of ['1', '0']) {
    view.value = value;
    view.options[0].text = value === '1' ? 'All flats' : 'All columns';
    show();
    assert.deepEqual(sorts.slice(-2), [view.options[0].text, [0, true]]);
    assert.doesNotMatch(get('.town-summary').textContent, /towns ranked/);
    assert.equal(get('town-small-sample').hidden, false);
  }
});

test('sorting the hub keeps tied towns alphabetical and missing samples last after any earlier sort', () => {
  const html = readHub();
  const table = html.split('<table id="town-table">')[1].split('</tbody>')[0];
  const names = [...table.matchAll(/<tr><td data-v="([^"]+)"/g)].map(m => m[1]);
  assert.equal(names.length, townDirs().length);
  assert.deepEqual(names, names.slice().sort((a, b) => a.localeCompare(b)));
  const cell = value => ({ getAttribute() { return value; } });
  const townRows = [['Bedok', '400000'], ['Bishan', ''], ['Clementi', '400000'], ['Hougang', '350000'], ['Yishun', '']]
    .map(([town, price]) => ({ town, cells: [cell(town), cell(price)] }));
  const body = {
    rows: townRows.slice(),
    appendChild(row) { this.rows.splice(this.rows.indexOf(row), 1); this.rows.push(row); },
  };
  const heads = [0, 1].map(() => ({ removeAttribute() {}, setAttribute() {} }));
  const hint = {};
  const sort = runInNewContext(html.slice(html.indexOf('    function sortBy('), html.indexOf('    // Keep the table hierarchy')) + '\nsortBy',
    { heads, townRows, body, applied: '0', names: ['Town', 'Median'], container: { querySelector: () => hint } });
  const order = (column, asc) => {
    sort(column, asc);
    return body.rows.map(row => row.town);
  };
  assert.deepEqual(order(0, false), ['Yishun', 'Hougang', 'Clementi', 'Bishan', 'Bedok']);
  assert.deepEqual(order(1, false), ['Bedok', 'Clementi', 'Hougang', 'Bishan', 'Yishun']);
  assert.match(hint.textContent, /Median, highest first/);
  assert.deepEqual(order(1, true), ['Hougang', 'Bedok', 'Clementi', 'Bishan', 'Yishun']);
  assert.match(hint.textContent, /Median, lowest first/);
  assert.deepEqual(order(0, true), townRows.map(row => row.town));
  assert.match(hint.textContent, /Town, A to Z/);
});

test('sale counts and whole-dollar budgets avoid locale setup and keep the same formatting as cents', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const ctx = { calls: 0 };
  const number = runInNewContext(`
    const original = Number.prototype.toLocaleString;
    Number.prototype.toLocaleString = function (...args) { calls++; return original.apply(this, args); };
    ${script.slice(script.indexOf('const number ='))}
    number`, ctx);
  for (const n of [0, 10, 999, 1000, 25922, 400000, 1234567]) assert.equal(number(n), n.toLocaleString('en-SG'));
  assert.equal(ctx.calls, 0);
  for (const n of [0.01, 500000.05, 888888.8, 1000000.125]) {
    assert.equal(number(n), n.toLocaleString('en-SG', { maximumFractionDigits: 2 }));
  }
});

test('budget headings order by sale count, keep zeroes and break ties by town in either direction', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const rank = runInNewContext(script.slice(script.indexOf('const number =')) + '\nrankTowns');
  const rows = [
    { town: 'Yishun', matched: 12, total: 30, long: 7 },
    { town: 'Toa Payoh', matched: 110, total: 140, long: 0 },
    { town: 'Bedok', matched: 12, total: 15, long: 7 },
    { town: 'Clementi', matched: 13, total: 155, long: 10 },
  ];
  const order = (...args) => {
    rank(rows, ...args);
    return rows.map(row => row.town);
  };
  assert.deepEqual(order(), ['Toa Payoh', 'Clementi', 'Bedok', 'Yishun']);
  assert.deepEqual(order('long'), ['Clementi', 'Bedok', 'Yishun', 'Toa Payoh']);
  assert.deepEqual(order('long', true), ['Toa Payoh', 'Bedok', 'Yishun', 'Clementi']);
  assert.deepEqual(order('matched', true), ['Bedok', 'Yishun', 'Clementi', 'Toa Payoh']);
});

test('budget positions share first place and skip to third even when the fewest sales appear first', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const { rankTowns, budgetRank } = runInNewContext(script.slice(script.indexOf('const number =')) + '\n({ rankTowns, budgetRank })');
  const rows = [
    { town: 'Toa Payoh', matched: 20, total: 25, long: 0 },
    { town: 'Geylang', matched: 12, total: 15, long: 0 },
    { town: 'Bukit Merah', matched: 20, total: 32, long: 0 },
    { town: 'Queenstown', matched: 11, total: 24, long: 0 },
  ];
  const labels = key => rows.map(row => budgetRank(rows, row, key));
  rankTowns(rows);
  assert.deepEqual(labels('matched'), ['Joint rank 1', 'Joint rank 1', 'Rank 3', 'Rank 4']);
  rankTowns(rows, 'matched', true);
  assert.deepEqual(labels('matched'), ['Rank 4', 'Rank 3', 'Joint rank 1', 'Joint rank 1']);
  assert.deepEqual(labels('long'), rows.map(() => 'Unranked'));
});

test('budget positions use the selected lease count, skip shared middle places and leave zeros unranked', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const rank = runInNewContext(script.slice(script.indexOf('const number =')) + '\nbudgetRank');
  const rows = [
    { matched: 80, long: 0 }, { matched: 50, long: 12 }, { matched: 40, long: 10 },
    { matched: 30, long: 20 }, { matched: 20, long: 12 }, { matched: 10, long: 0 },
  ];
  assert.deepEqual(rows.map(row => rank(rows, row, 'long')),
    ['Unranked', 'Joint rank 2', 'Rank 4', 'Rank 1', 'Joint rank 2', 'Unranked']);
  assert.equal(rank(rows, rows[0], 'matched'), 'Rank 1');
});

test('a small budget shows the first qualifying price without combining sparse towns or rounding cents', () => {
  const groups = [
    { town: null, slug: null, prices: [[200000, 12, 8]] },
    { town: 'Bedok', slug: 'bedok', prices: [[250000, 9, 3], [390000, 6, 0]] },
    { town: 'Bishan', slug: 'bishan', prices: [[260000, 9, 9]] },
    { town: 'Yishun', slug: 'yishun', prices: [[305000, 7, 1], [305000.01, 5, 5]] },
  ];
  const source = { to: '2026-12', sales: { '3-room': groups } };
  const opts = { month: source.to, type: '3-room', count: 48, minimum: 10 };
  const low = compareBudget(source, { ...opts, limit: 305000 });
  assert.deepEqual(low, { total: 48, matched: 37, long: 21, towns: [], firstLimit: 305000.01 });
  const result = compareBudget(source, { ...opts, limit: low.firstLimit });
  assert.equal(result.firstLimit, undefined);
  assert.deepEqual(result.towns, [{ town: 'Yishun', slug: 'yishun', total: 12, matched: 12, long: 6 }]);
  assert.equal(compareBudget(source, { ...opts, minimum: 16, limit: 100000 }).firstLimit, undefined);
  assert.equal(compareBudget(source, { ...opts, minimum: 9, limit: 100000 }).firstLimit, 250000);
  groups[3].prices[1][0] = 305000.001;
  assert.equal(compareBudget(source, { ...opts, limit: 305000 }).firstLimit, undefined);
});

test('the budget table distinguishes national sales from towns that meet the minimum', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const { budgetCoverage, budgetRank } = runInNewContext(script.slice(script.indexOf('const number =')) +
    '\n({ budgetCoverage, budgetRank })');
  const source = { to: '2026-12', sales: { '3-room': [
    { town: 'Bedok', slug: 'bedok', prices: [[350000, 10, 0]] },
    { town: 'Yishun', slug: 'yishun', prices: [[350000, 11, 1]] },
    { town: 'Bukit Batok', slug: 'bukit-batok', prices: [[350000, 8, 5], [370000, 12, 4]] },
  ] } };
  const result = compareBudget(source, { month: source.to, type: '3-room', count: 41, limit: 350000, minimum: 10 });
  assert.deepEqual(result.towns.map(x => x.town), ['Yishun', 'Bedok']);
  const note = ' The table covers 21 of 29 sales, including 1 of 6 with 60+ years left.';
  assert.equal(budgetCoverage(result), note);
  assert.equal(budgetRank(result.towns, result.towns[0], 'long'), 'Rank 1');
  result.towns.reverse();
  assert.equal(budgetCoverage(result), note);
  assert.match(script, /among the towns shown/);
});

test('coverage handles missing towns, absent long leases and complete results', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const coverage = runInNewContext(script.slice(script.indexOf('const number =')) + '\nbudgetCoverage');
  const towns = [{ matched: 1000, long: 0 }];
  assert.equal(coverage({ towns, matched: 1004, long: 0 }), ' The table covers 1,000 of 1,004 sales.');
  assert.match(coverage({ towns, matched: 1004, long: 3 }), /including 0 of 3 with 60\+ years left/);
  assert.equal(coverage({ towns, matched: 1000, long: 0 }), '');
  assert.equal(coverage({ towns: [], matched: 4, long: 3 }), '');
});

test('tapping a budget sale count sets the return focus before opening sale details', () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const events = [];
  const document = { createElement: () => Object.assign(new EventTarget(), {
    setAttribute() {}, focus(options) { events.push(['focus', this.textContent, options.preventScroll]); },
  }) };
  const view = (row, option, limit, long, href) => events.push(['open', long, href]);
  const offer = runInNewContext(script.slice(script.indexOf('function offerSales('), script.indexOf('\n  if (view) {')) +
    '\nofferSales', { document, view });
  const cells = ['Bedok', '21 of 50', '6'].map(textContent => ({
    textContent, replaceChildren(button) { this.button = button; },
  }));
  const href = '/hdb-prices/bedok/#4-room';
  offer({ cells, querySelector: () => ({ href }) }, { town: 'Bedok', long: 6 }, { text: '4-room' }, 550000);
  for (const cell of cells.slice(1)) cell.button.dispatchEvent(new Event('click'));
  assert.deepEqual(events, [
    ['focus', '21 of 50', true], ['open', false, href],
    ['focus', '6', true], ['open', true, href],
  ]);
});

test('the budget follows section navigation while loading, clears old sales and ignores unsubmitted prices', async () => {
  const script = fs.readFileSync(path.join(ROOT, 'assets/hdb-budget.mjs'), 'utf8');
  const type = new EventTarget();
  type.options = ['3-room', '5-room'].map(value => ({ value, text: value, dataset: { count: '1' } }));
  Object.defineProperty(type, 'selectedOptions', { get: () => type.options.filter(o => o.value === type.value) });
  const price = Object.assign(new EventTarget(), { removeAttribute() {} });
  const status = {};
  const fields = {
    form: new EventTarget(), '#budget-type': type, '#budget-price': price, '#budget-error': {}, '[role=status]': status,
    '.budget-matches': { querySelector: () => ({ replaceChildren() {} }), querySelectorAll: () => [] },
    '.budget-next': { querySelector: () => new EventTarget() },
  };
  const month = '2026-11';
  const finder = { dataset: { month, min: '10' }, querySelector: key => fields[key] };
  const sale = [{ town: null, slug: null, prices: [[500000, 1, 1]] }];
  const data = { to: month, sales: { '3-room': sale, '5-room': sale } };
  const first = { month, type: '5-room', limit: 650000 };
  const history = { state: { townBudget: first }, replaceState(next) { this.state = next; } };
  const dialog = { open: false, close() { this.open = false; } };
  const window = new EventTarget();
  let finish;
  runInNewContext(script.slice(script.indexOf('const number =')), {
    AbortController, history, window, parseBudget, compareBudget,
    document: { getElementById: () => dialog, querySelector: () => finder },
    fetch: () => new Promise(resolve => { finish = resolve; }),
    setTimeout(fn, delay) { if (!delay) fn(); }, clearTimeout() {},
  });
  const visit = state => { history.state = state; window.dispatchEvent(new Event('popstate')); };
  assert.match(status.textContent, /Loading/);
  visit({ other: 1 });
  assert.deepEqual({ ...history.state.townBudget }, first);
  assert.equal(history.state.other, 1);
  finish({ ok: true, json: async () => data });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(status.textContent, /1 of 1 5-room/);
  dialog.open = true;
  visit({ townBudget: { month, type: '3-room', limit: 400000.95 } });
  assert.equal(dialog.open, false);
  assert.equal(price.value, '400,000.95');
  assert.match(status.textContent, /0 of 1 3-room/);
  price.value = '555000';
  price.dispatchEvent(new Event('input'));
  visit(null);
  assert.equal(history.state, null);
  assert.equal(status.textContent, '');
  visit({ townBudget: first });
  assert.match(status.textContent, /1 of 1 5-room/);
  visit({ townBudget: { ...first, order: 'long-asc' } });
  visit(null);
  assert.deepEqual({ ...history.state.townBudget }, { ...first, order: 'long-asc' });
  visit({ townBudget: first });
  visit(null);
  assert.deepEqual({ ...history.state.townBudget }, first);
  visit({ townBudget: null });
  assert.equal(status.textContent, '');
  assert.equal(price.value, '');
});

test('the on-demand budget file matches the sale period, samples and links in the static directory', () => {
  const hub = readHub();
  const dataset = JSON.parse(fs.readFileSync(path.join(ROOT, 'hdb-prices', 'budget-sales.json'), 'utf8'));
  assert.ok(hub.includes('class="budget-finder" hidden data-month="' + dataset.to + '"'));
  assert.ok(hub.includes('type="module" src="/assets/hdb-budget.mjs"'));
  for (const html of [hub, ...fs.readdirSync(path.join(ROOT, 'hdb-prices'))
    .filter(file => file.endsWith('-flat-prices.html'))
    .map(file => fs.readFileSync(path.join(ROOT, 'hdb-prices', file), 'utf8'))]) {
    const result = html.split('id="budget-result"')[1].split('</table>')[0];
    assert.match(result, /data-rank="matched">In budget<\/th>/);
    assert.match(result, /data-rank="long"[^>]*>60\+ yrs left<\/th>/);
  }
  assert.match(hub, /#town-view,#budget-type\{\s*appearance:none/);
  const selector = hub.split('<select id="budget-type">')[1].split('</select>')[0];
  const options = [...selector.matchAll(/value="([^"]+)" data-count="(\d+)"/g)];
  assert.deepEqual(options.map(m => m[1]), Object.keys(dataset.sales));
  for (const [, type, count] of options) {
    const whole = compareBudget(dataset, { type, month: dataset.to, count: Number(count),
      minimum: MIN_TYPE_SALES, limit: Number.MAX_SAFE_INTEGER });
    assert.equal(whole.matched, Number(count));
    const targets = [...hub.split('<table id="town-table">')[1].split('</table>')[0]
      .matchAll(/<td data-v="\d+" data-n="(\d+)"><a href="\/hdb-prices\/([a-z-]+)\/#?([a-z0-9-]+)\/?"/g)]
      .filter(m => m[3] === type).map(m => m[2] + ' ' + m[1]).sort();
    assert.deepEqual(whole.towns.map(row => row.slug + ' ' + row.total).sort(), targets);
  }
});
