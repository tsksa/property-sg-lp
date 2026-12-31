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
  const labels = ['Sales', 'Median price', 'Median change', 'Similar flats', 'Same street'];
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
    assert.ok(rows[i][1].startsWith(`<a id="prices-${t.slug}" href="/hdb-prices/${t.slug}/">${t.town}</a></th>`), t.town);
    const cells = [...rows[i][1].matchAll(/<td role="cell" data-label="([^"]+)">([^<]+)<\/td>/g)];
    assert.deepEqual(cells.map(m => m[1]), labels);
    assert.deepEqual(cells.map(m => m[2]), [
      t.sales.toLocaleString('en-SG'), '$' + t.median.toLocaleString('en-SG'), signed(t.plain), signed(t.similar), signed(t.street),
    ], t.town);
    assert.ok(fs.existsSync(path.join(ROOT, 'hdb-prices', t.slug, 'index.html')), `${t.slug} page missing`);
    assert.deepEqual([csv[i][0], ...[1, 3, 5, 6, 7].map(col => Number(csv[i][col]))], [t.town, t.sales, t.median, t.plain, t.similar, t.street]);
  }
  assert.equal(data.towns.reduce((n, t) => n + t.sales, 0), data.national.sales);
});

test('the flat type comparison leads directly to each guide’s town table', () => {
  const comparison = html.split('<h2 id="did-smaller-or-larger-flats-do-better">')[1].split('<h2')[0];
  for (const type of ['3-room', '4-room', '5-room', 'executive']) {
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
  assert.match(text, /\+0\.2% across Singapore/);
  assert.match(text, /median rose 27\.5%, from \$611,944 to \$780,000/);
  assert.equal(signed(-2.1), '−2.1%');
  assert.equal(signed(null), '–');
});

test('the page says how it was worked out and does not pass itself off as the official index', () => {
  assert.match(text, /not HDB’s Resale Price Index/);
  assert.match(text, /too few sales for a firm reading/);
  assert.match(text, /not a forecast or a valuation/);
  assert.match(text, /credit “PropertySG analysis of HDB resale data”/);
  const dataset = ARTICLE.extraSchemas[0];
  assert.equal(dataset.distribution[0].contentUrl, `https://joetay.com${CSV}`);
  assert.match(html, /"@type": "Dataset"/);
});
