import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { sellerStampDuty, ssdAmount, ssdRates } from '../assets/ssd-calculator.mjs';

const at = (iso) => Date.parse(`${iso}T00:00:00Z`);
const ssd = (bought, sold, price = 1_500_000) => sellerStampDuty({ bought: at(bought), sold: at(sold), price });

// Examples 2 and 3 on the IRAS page, read 24 Dec 2026.
test('matches the worked examples on the IRAS page', () => {
  assert.equal(ssd('2017-03-17', '2018-02-01').duty, 180_000);
  assert.equal(ssd('2017-03-17', '2020-03-16').duty, 60_000);
  assert.equal(ssd('2017-03-17', '2020-03-17').duty, 0);
  assert.equal(ssd('2025-07-07', '2026-05-09', 1_800_000).duty, 288_000);
  assert.equal(ssd('2025-07-07', '2029-07-06', 1_800_000).duty, 72_000);
  assert.equal(ssd('2025-07-07', '2029-07-07', 1_800_000).duty, 0);
});

test('sale prices accept cents and grouped amounts, and reject invalid or incomplete entries', () => {
  for (const value of ['S$1,550,000.50', '$ 1,550,000.5', ' 1550000.50 ']) {
    assert.equal(ssdAmount(value), 1_550_000.50);
  }
  assert.equal(ssdAmount('100,000,000'), 100_000_000);
  for (const value of ['', ' ', '0', '-10', '2,00,000', '1500000.009', '1e6', '100000000.01', '0.99']) {
    assert.equal(ssdAmount(value), null, value);
  }
});

test('use the higher value for both SSD and any difference from waiting', () => {
  const terms = { bought: at('2025-08-10'), sold: at('2027-10-01'), price: 1_500_000 };
  for (const marketValue of [null, 1_400_000, 1_500_000]) {
    const result = sellerStampDuty({ ...terms, marketValue });
    assert.equal(result.basis, 1_500_000);
    assert.equal(result.duty, 120_000);
  }
  const higher = sellerStampDuty({ ...terms, marketValue: 1_550_000 });
  assert.equal(higher.basis, 1_550_000);
  assert.equal(higher.duty, 124_000);
  assert.equal(higher.next.saves, 62_000);
  assert.equal(ssd('2025-07-07', '2029-07-06', 1).duty, 1);
  assert.equal(ssd('2025-07-07', '2029-07-07', 1).duty, 0);
  for (const marketValue of [-1, 0, NaN, Infinity]) {
    assert.throws(() => sellerStampDuty({ ...terms, marketValue }), /market value/);
  }
});

test('the rules change for purchases on 4 July 2025', () => {
  assert.deepEqual(ssdRates(at('2025-07-03')), [12, 8, 4]);
  assert.deepEqual(ssdRates(at('2025-07-04')), [16, 12, 8, 4]);
  assert.deepEqual(ssdRates(at('2017-03-11')), [12, 8, 4]);
  assert.equal(ssdRates(at('2017-03-10')), null);
});

test('says when the rate next falls and what waiting saves', () => {
  const r = ssd('2025-08-10', '2027-10-01');
  assert.equal(r.rate, 8);
  assert.equal(r.duty, 120_000);
  assert.deepEqual(r.next, { from: at('2028-08-10'), rate: 4, saves: 60_000 });
  assert.equal(r.freeFrom, at('2029-08-10'));
  assert.equal(ssd('2025-08-10', '2029-01-01').next.rate, 0);
});

test('flags an earlier anniversary, rounds down and handles older or impossible dates', () => {
  assert.equal(ssd('2025-08-10', '2026-08-10').onAnniversary, true);
  assert.equal(ssd('2025-08-10', '2025-08-10').onAnniversary, false);
  assert.equal(ssd('2025-08-10', '2029-08-10').onAnniversary, false);
  assert.equal(ssd('2025-08-10', '2026-01-01', 1_000_009).duty, 160_001);
  assert.equal(ssd('2028-02-29', '2029-02-28').rate, 16);
  assert.equal(ssd('2028-02-29', '2029-03-01').rate, 12);
  assert.equal(ssd('2010-01-01', '2026-12-24').duty, 0);
  assert.throws(() => ssd('2016-01-01', '2017-01-01'), /IRAS page/);
  assert.throws(() => ssd('2026-01-02', '2026-01-01'), /on or after/);
  assert.throws(() => ssd('2026-01-01', '2026-02-01', 0), RangeError);
});

test('the guide loads the calculator and its rates agree with the printed table', () => {
  const html = fs.readFileSync(new URL('../insights/seller-stamp-duty-singapore.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="module" src="\/assets\/ssd-calculator\.mjs"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/assets\/decision-tools\.css">/);
  const table = html.split('aria-label="Seller\'s Stamp Duty rates')[1].split('</table>')[0];
  const rows = [...table.matchAll(/<th scope="row" role="rowheader" data-label="[^"]+">[^<]+<\/th><td role="cell" data-label="[^"]+">([^<]+)<\/td><td role="cell" data-label="[^"]+">([^<]+)<\/td>/g)].map((m) => [parseInt(m[1], 10) || 0, parseInt(m[2], 10) || 0]);
  const [older, newer] = [ssdRates(at('2020-01-01')), ssdRates(at('2026-01-01'))];
  assert.deepEqual(rows, rows.map((_, i) => [older[i] ?? 0, newer[i] ?? 0]));
  assert.equal(rows.length, 5);
  assert.equal((table.match(/<th scope="col" role="columnheader">/g) || []).length, 3);
  assert.match(html, /<form id="ssdForm" hidden novalidate autocomplete="off">/);
  assert.match(html, /<p id="ssdManual">.*href="#ssd-rates-by-purchase-date".*href="#what-ssd-is-charged-on"/);
  assert.match(html, /id="ssdMarket" type="text" inputmode="decimal" aria-describedby="ssdMarketHelp"/);
  assert.match(html, /<strong>\$124,000<\/strong>/);
  const links = html.match(/<nav class="seller-jumps"[\s\S]*?<\/nav>/)[0];
  for (const id of ['ssd-calculator', 'ssd-rates-by-purchase-date', 'does-ssd-apply-to-hdb-flats', 'sales-that-are-exempt']) {
    assert.ok(links.includes(`href="#${id}"`));
    assert.ok(html.includes(`id="${id}"`));
  }
});
