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
  const csv = read(CSV.slice(1)).trim().split('\n').slice(1).map((line) => line.split(','));
  assert.equal(csv.length, 26);
  for (const [i, t] of data.towns.entries()) {
    assert.ok(table.includes(`<a href="/hdb-prices/${t.slug}/">${t.town}</a></td><td>${t.sales.toLocaleString('en-SG')}</td>`), t.town);
    assert.ok(fs.existsSync(path.join(ROOT, 'hdb-prices', t.slug, 'index.html')), `${t.slug} page missing`);
    assert.deepEqual([csv[i][0], Number(csv[i][1]), Number(csv[i][6])], [t.town, t.sales, t.similar]);
  }
  assert.equal(data.towns.reduce((n, t) => n + t.sales, 0), data.national.sales);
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
