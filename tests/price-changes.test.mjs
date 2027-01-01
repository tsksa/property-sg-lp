import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ARTICLE, CSV, SLUG, data, render, signed } from '../scripts/generate-price-changes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const html = read(`insights/${SLUG}.html`);
const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the page is current and covers all 26 towns in the chart, table and download', () => {
  assert.equal(html, render());
  assert.equal(data.towns.length, 26);
  assert.equal(html.match(/<span class="pc-t">/g).length, 26);
  const table = html.match(/<table class="pc-table"[\s\S]*?<\/table>/)[0];
  const jumps = [...html.replaceAll('<wbr>', '').matchAll(/<a href="#prices-([^"]+)"[^>]*><span class="pc-t">([^<]+)<\/span>.*?<span class="pc-v">([^<]+)<\/span><\/a>/g)];
  const rows = [...table.matchAll(/<tr role="row"><th scope="row" role="rowheader">(.+?)<\/tr>/g)];
  const labels = ['Rank', 'Sales', 'Median price', 'Median change', 'Similar flats', 'Same street'];
  assert.deepEqual([...table.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)].map(m => m[1]), ['Town', ...labels]);
  assert.match(html, /class="table-scroll quarterly-figures" role="region" aria-label="HDB price changes by town" tabindex="0"/);
  assert.equal(rows.length, 26);
  assert.equal(jumps.length, 26);
  assert.match(html, /\.pc-table tr:has\(a:target\) td::before\{[^}]*content:attr\(data-label\)/);
  assert.equal(new Set(jumps.map(m => m[1])).size, 26);
  const csv = read(CSV.slice(1)).trim().split('\n').slice(1).map((line) => line.split(','));
  assert.equal(csv.length, 26);
  for (const [i, t] of data.towns.entries()) {
    assert.deepEqual(jumps[i].slice(1), [t.slug, t.town, signed(t.similar)]);
    assert.ok(i === 0 || data.towns[i - 1].similar >= t.similar, t.town);
    assert.ok(rows[i][1].startsWith(`<a class="price-rank" id="prices-${t.slug}" href="/hdb-prices/${t.slug}/">${t.town}</a></th>`), t.town);
    const cells = [...rows[i][1].matchAll(/<td role="cell" data-label="([^"]+)">([^<]+)<\/td>/g)];
    assert.deepEqual(cells.map(m => m[1]), labels);
    const rank = 1 + data.towns.filter(other => other.similar > t.similar).length;
    const tied = data.towns.some(other => other.town !== t.town && other.similar === t.similar);
    assert.equal(t.rank, rank, t.town);
    assert.deepEqual(cells.map(m => m[2]), [
      tied ? `Joint ${rank}` : String(rank),
      t.sales.toLocaleString('en-SG'), '$' + t.median.toLocaleString('en-SG'), signed(t.plain), signed(t.similar), signed(t.street),
    ], t.town);
    assert.ok(fs.existsSync(path.join(ROOT, 'hdb-prices', t.slug, 'index.html')), `${t.slug} page missing`);
    assert.deepEqual([csv[i][0], ...csv[i].slice(1).map(Number)], [
      t.town, t.sales, t.salesBefore, t.median, t.medianBefore, t.plain, t.similar, t.street, t.million, rank,
    ], t.town);
  }
  assert.equal(data.towns.reduce((n, t) => n + t.sales, 0), data.national.sales);
});

test('town change links lead to the matching calendar year and highlight the like-for-like figure', () => {
  assert.ok(html.includes('aria-describedby="change-ranking"'));
  assert.ok(html.includes('id="change-ranking">Rank 1 is the largest rise in price per square foot for similar flats.'));
  assert.ok(html.includes('2026 vs 2025 · Similar flats ranked by change in price per sq ft, highest first'));
  assert.ok(html.includes('.pc-table tr:has(a:target) td[data-label="Similar flats"]'));
  const ending = new RegExp(`"temporalCoverage":\\s*"${data.period.from}/${data.period.to}"`);
  for (const t of data.towns) {
    const page = read(`hdb-prices/${t.slug}/index.html`);
    const card = page.split('data-jt-value-card')[1].split('</section>')[0];
    const href = `/insights/${SLUG}.html#prices-${t.slug}`;
    const matches = ending.test(page) && card.includes(`data-vc-median>$${t.median.toLocaleString('en-SG')}<`) &&
      card.includes(`<dt>Sales</dt><dd>${t.sales.toLocaleString('en-SG')}</dd>`) &&
      card.includes(`>${signed(t.similar)}</dd>`);
    assert.equal(card.includes(`href="${href}"`), matches, t.town);
    if (matches) {
      assert.ok(card.includes('2026 vs 2025 · Changes in price per sq ft by town'), t.town);
      assert.ok(html.includes(`id="prices-${t.slug}" href="/hdb-prices/${t.slug}/"`), t.town);
    }
  }
});

test('the flat type comparison leads directly to each guide’s town table', () => {
  const comparison = html.split('<h2 id="did-smaller-or-larger-flats-do-better">')[1].split('<h2')[0];
  for (const type of ['2-room', '3-room', '4-room', '5-room', 'executive']) {
    const file = `hdb-prices/${type}-flat-prices.html`;
    assert.ok(comparison.includes(`<a href="/${file}#by-town">${type} flats</a>`));
    assert.match(read(file), /<h2 id="by-town">/);
  }
});

// The headline claims, restated independently of the template.
test('the headline claims follow from the data', () => {
  const town = (name) => data.towns.find((t) => t.town === name);
  assert.deepEqual(data.towns.filter((t) => Math.abs(t.similar) > 2).map((t) => t.town), ['Queenstown', 'Clementi', 'Yishun']);
  assert.equal(data.towns.at(-1).town, 'Yishun');
  assert.ok(town('Yishun').street < -2);
  assert.ok(town('Queenstown').street < 2 && town('Clementi').street < 2);
  assert.match(text, /median HDB resale price rose 1\.1% from \$628,000 in 2025 to \$635,000 in 2026/);
  assert.match(text, /change in price per square foot rounded to 0\.0%/);
  assert.match(text, /median rose 25\.8%, from \$611,944 to \$770,000/);
  assert.match(text, /2,138 HDB flats sold for \$1 million or more/);
  assert.match(text, /Ang Mo Kio \(139\) and Bedok \(139\).*shared fifth place/);
  assert.equal(data.national.byType['2 ROOM'], 2.2);
  assert.match(text, /2\.2% for comparable two-room flats/);
  assert.deepEqual(data.towns.filter(t => t.rank === 15).map(t => t.town), ['Bukit Batok', 'Sengkang', 'Toa Payoh']);
  assert.equal(town('Bukit Panjang').rank, 18);
  assert.equal(signed(-2.1), '−2.1%');
  assert.equal(signed(null), '–');
});

test('the calendar-year report and original November download cover separate periods', () => {
  const old = `/assets/data/${SLUG}.csv`;
  assert.notEqual(CSV, old);
  assert.equal(ARTICLE.published, '2026-12-22');
  assert.equal(ARTICLE.modified, '2027-01-01');
  assert.equal(ARTICLE.extraSchemas[0].temporalCoverage, '2025-01/2026-12');
  for (const [file, columns] of [
    [CSV, 'sales_jan2026_dec2026,sales_jan2025_dec2025'],
    [old, 'sales_dec2025_nov2026,sales_dec2024_nov2025'],
  ]) {
    assert.ok(html.includes(`href="${file}" download`));
    const [header, ...rows] = read(file.slice(1)).trim().split('\n');
    assert.ok(header.includes(columns), file);
    assert.equal(rows.length, 26);
  }
  assert.match(text, /original figures for the 12 months to November 2026/);
  assert.equal(data.towns.reduce((n, t) => n + t.salesBefore, 0), 25084);
  assert.equal(data.towns.reduce((n, t) => n + t.million, 0), 2138);
  assert.equal(data.national.sales, 25955);
  assert.equal(data.national.millionBefore, 1593);
});

test('the page says how it was worked out and does not pass itself off as the official index', () => {
  assert.match(text, /PropertySG calculated these figures independently\. HDB publishes its Resale Price Index separately/);
  assert.match(text, /too few sales for a firm reading/);
  assert.match(text, /cannot predict future prices or value an individual flat/);
  assert.match(text, /credit “PropertySG analysis of HDB resale data”/);
  const dataset = ARTICLE.extraSchemas[0];
  assert.equal(dataset.distribution[0].contentUrl, `https://joetay.com${CSV}`);
  assert.match(html, /"@type": "Dataset"/);
});
