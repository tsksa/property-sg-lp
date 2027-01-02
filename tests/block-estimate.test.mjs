import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as core from '../assets/block-estimate-core.mjs';
import { priceCents } from '../assets/property-amount.mjs';
import { fetchSales, SALES_FETCH_LIMITS } from '../assets/block-sales-data.mjs';

import {
  abbrevRoad, normalisePostal, median, quantile, monthsBetween, flatTypesByVolume,
  summarise, netProceeds, basisLabel, PROCEEDS_DEFAULTS,
} from '../assets/block-estimate-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const NOW = new Date('2026-09-18T12:00:00+08:00');
const sale = (month, price, type = '4 ROOM', extra = {}) => ({ month, resale_price: String(price), flat_type: type, floor_area_sqm: '93', storey_range: '07 TO 09', block: '123', ...extra });

test('postal codes and road names normalise the way the data sources expect', () => {
  assert.equal(normalisePostal(' 520 123 '), '520123');
  assert.equal(normalisePostal('52012'), null);
  assert.equal(normalisePostal('5201234'), null);
  assert.equal(abbrevRoad('Ang Mo Kio Avenue 3'), 'ANG MO KIO AVE 3');
  assert.equal(abbrevRoad('Commonwealth Crescent'), "C'WEALTH CRES");
});

test('median, quantile and month arithmetic', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2);
  assert.equal(quantile([10, 20, 30, 40], 0.75), 32.5);
  assert.equal(monthsBetween('2026-09', NOW), 0);
  assert.equal(monthsBetween('2025-09', NOW), 12);
  assert.equal(monthsBetween('bad', NOW), Infinity);
});

// data.gov.sg d_8b84c4ee58e3cfc0ece0d773c8ca6abc, block 640 ANG MO KIO AVE 6,
// 4 ROOM, Dec 2025–Nov 2026. Fixed example checked 29 Dec 2026.
test('the public block example reconciles to the six sales and the live summary method', () => {
  const page = read('neighbour-prices/index.html');
  const example = page.split('id="block-example"')[1].split('</section>')[0];
  const leases = example.split('id="lease-at-sale"')[1].split('</h3>')[1];
  assert.match(leases, /52 years 10 months to 53 years 5 months/);
  assert.match(leases, /91 m² flat at Block 640 sold for \$560,000 in October 2026 with 52 years 10 months left/);
  assert.match(leases, /Block 700B, a 90 m² flat sold for \$900,000 in July 2026 with 76 years 2 months left/);
  assert.match(leases, /19–21 compared with 10–12.*HDB records.*lease alone/);
  const rows = [...example.matchAll(/<tr><td>(\w+) 2026<\/td><td>([\d–]+)<\/td><td>(\d+) m²<\/td><td class="price">\$([\d,]+)<\/td><\/tr>/g)]
    .map(([, month, storeys, area, amount]) => [month, storeys, +area, Number(amount.replaceAll(',', ''))]);
  assert.deepEqual(rows, [
    ['Oct', '10–12', 91, 560000], ['Jun', '04–06', 91, 528000],
    ['May', '13–15', 91, 560000], ['May', '01–03', 91, 500000],
    ['Apr', '04–06', 91, 568000], ['Mar', '10–12', 92, 568000],
  ]);
  const sales = rows.map(([m,,, price]) => sale('2026-' + ({ Oct: '10', Jun: '06', May: '05', Apr: '04', Mar: '03' })[m], price));
  const { range } = summarise({ blockRecords: sales, streetRecords: [], flatType: '4 ROOM', now: new Date('2026-11-30T08:00:00Z') });
  const prices = rows.map(row => row[3]);
  const money = n => '$' + n.toLocaleString('en-SG');
  const guide = read('insights/hdb-valuation-explained.html').split('id="block-price-range"')[1].split('</section>')[0];
  assert.ok(guide.includes(money(Math.min(...prices)) + ' to ' + money(Math.max(...prices))));
  assert.ok(guide.includes('both ' + money(range.median)));
  assert.ok(guide.includes(money(range.low) + ' to ' + money(range.high)));
  assert.ok(example.includes(money(Math.min(...prices)) + ' to ' + money(Math.max(...prices))));
  assert.ok(example.includes('median was <strong>' + money(range.median)));
  assert.ok(example.includes(money(rows[4][3] - rows[1][3]) + ' more'));
  const asking = 565000;
  const nearest = prices.reduce((a, b) => Math.abs(a - asking) < Math.abs(b - asking) ? a : b);
  assert.equal(prices.filter(price => price < asking).length, 4);
  assert.equal(prices.filter(price => price > asking).length, 2);
  assert.ok(example.includes('Four of the six flats sold for less than ' + money(asking) + ', none sold at that price and two sold for more.'));
  assert.ok(example.includes('closest sale price was <strong>' + money(nearest) + '</strong>, or ' + money(nearest - asking) + ' higher'));
  const cov = example.split('id="block-median"')[1].split('</p>')[0];
  assert.ok(cov.includes('pay the ' + money(range.median) + ' median'));
  assert.ok(cov.includes('HDB values the flat at $550,000'));
  assert.ok(cov.includes(money(range.median - 550000) + ' in cash'));
  assert.ok(cov.includes('href="https://www.cpf.gov.sg/'));
  assert.match(example, /Using CPF or a home loan\? The buyer must submit the <a href="\/sell\/guide\/#hdb-valuation-request">HDB valuation request<\/a> by the next working day after the Option Date\. A cash-only buyer can skip this step\./);
  assert.ok(example.includes('href="/insights/hdb-valuation-explained.html#cov-calculator"'));
  assert.ok(example.includes('href="/buy/#offer-budget"'));
  assert.ok(example.includes('href="/valuation.html?propType=HDB"'));
  assert.ok(example.includes('https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view'));
  const app = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(app['@type'], 'WebApplication');
  assert.ok(app.description.includes('Compare an asking price with registered sales'));
  assert.ok(page.includes(`<meta name="description" content="${app.description}">`));
  assert.ok(page.includes(`<meta property="og:description" content="${app.description}">`));
  assert.ok(page.includes(`<meta name="twitter:description" content="${app.description}">`));
  assert.match(app.dateModified, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(example.includes(`<time datetime="${app.dateModified}">`));
  assert.ok(example.includes(`<a href="/about-joe/">${app.provider.alternateName}</a>`));
  assert.ok(example.includes('CEA R009618D'));
  assert.ok(page.indexOf('id="block-example"') > page.indexOf('id="npWa"'));
});

test('the block search explains daily updates and the difference from full town months', () => {
  const html = read('neighbour-prices/index.html');
  const app = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const answer = html.split('<h3 id="price-updates">')[1].split('<h3')[0];
  assert.ok(html.includes('href="#price-updates"'));
  assert.ok(answer.includes(`href="${app.isBasedOn}"`));
  assert.ok(answer.includes('href="#block-search"'));
  assert.match(answer, /daily.*current registration month.*town guides.*complete months/);
  const december = new Date('2026-12-10T00:00:00+08:00');
  assert.deepEqual(core.registrationWindow(12, december), { startMonth: '2026-01', endMonth: '2026-12' });
  assert.deepEqual(core.registrationWindow(12, december, 1), { startMonth: '2025-12', endMonth: '2026-11' });
});

test('flat types are offered most-traded first', () => {
  assert.deepEqual(flatTypesByVolume([sale('2026-01', 1, '3 ROOM'), sale('2026-01', 1), sale('2026-02', 1)]), ['4 ROOM', '3 ROOM']);
});

test('the range comes from the block when it has three recent sales of the type', () => {
  const block = [sale('2026-08', 600000), sale('2026-05', 620000), sale('2026-02', 640000), sale('2026-01', 660000), sale('2025-06', 500000), sale('2026-07', 400000, '3 ROOM')];
  const s = summarise({ blockRecords: block, streetRecords: block, flatType: '4 ROOM', now: NOW });
  assert.equal(s.range.scope, 'block');
  assert.equal(s.range.months, 12);
  assert.equal(s.range.count, 4);
  assert.equal(s.range.low, 615000);
  assert.equal(s.range.high, 645000);
  assert.equal(s.range.median, 630000);
  assert.deepEqual(s.sample, {lowest:600000, middle:[620000,640000], highest:660000});
  assert.equal('sample' in s.range, false);
  assert.equal(s.latest.month, '2026-08');
  assert.equal(s.recent.length, 5);
  assert.ok(s.recent.every((r) => r.flat_type === '4 ROOM'));
});

test('the sale list keeps the median sample, its location and dates separate from the latest sales', () => {
  const block = [sale('2026-09', 625123.45), sale('2026-02', 600000)];
  const old = sale('2024-10', 600000);
  const street = [...block, sale('2026-01', 650000, '4 ROOM', { block: '124' })];
  const bad = [sale('2026-05', 1, '3 ROOM'), sale('2026-10', 3), sale('2024-09', 4), sale('2026-02', 'bad')];
  const check = (blockRecords, streetRecords, scope, months, sorted) => {
    const before = JSON.stringify([blockRecords, streetRecords]);
    const s = summarise({ blockRecords, streetRecords, flatType: '4 ROOM', now: NOW });
    assert.equal(JSON.stringify([blockRecords, streetRecords]), before);
    assert.equal(s.range.scope, scope);
    assert.equal(s.range.months, months);
    assert.equal(s.sampleSales.length, s.range.count);
    assert.deepEqual(s.sampleSales.map(r => Number(r.resale_price)), sorted);
    assert.ok(s.sampleSales.every(r => r.month >= s.range.startMonth && r.month <= s.range.endMonth));
    assert.equal(s.range.median, Math.round(median(sorted) / 1000) * 1000);
    assert.equal('sampleSales' in s.range, false);
    assert.equal(s.recent[0].month, '2026-09');
  };
  check([...block, ...bad, sale('2025-10', 630000), old], street, 'block', 12, [600000, 625123.45, 630000]);
  check([...block, old, ...bad], street, 'block', 24, [600000, 600000, 625123.45]);
  check(block, [...street, old, ...bad], 'street', 12, [600000, 625123.45, 650000]);
  check([], [...block, old, ...bad], 'street', 24, [600000, 600000, 625123.45]);
  const thin = summarise({ blockRecords: block, streetRecords: block, flatType: '4 ROOM', now: NOW });
  assert.deepEqual(thin.sampleSales, []);
});

test('a thin block falls back to the street, and too few sales give no range', () => {
  const block = [sale('2026-08', 600000)];
  const street = [...block, sale('2026-06', 580000, '4 ROOM', { block: '125' }), sale('2026-03', 590000, '4 ROOM', { block: '127' })];
  const s = summarise({ blockRecords: block, streetRecords: street, flatType: '4 ROOM', now: NOW });
  assert.equal(s.range.scope, 'street');
  assert.equal(s.range.count, 3);
  assert.equal(s.range.low, 580000);
  assert.equal(s.range.high, 600000);
  assert.deepEqual(s.sample, {lowest:580000, middle:[590000], highest:600000});
  assert.equal(basisLabel(s.range, 'Ang Mo Kio Ave 3'), 'Lowest to highest of 3 4-room sales along Ang Mo Kio Ave 3, Oct 2025–Sep 2026 (12 registration months).');
  assert.equal(basisLabel({ ...s.range, scope: 'block', count: 8 }, 'x'), 'Based on 8 4-room sales in your block, Oct 2025–Sep 2026 (12 registration months).');
  const none = summarise({ blockRecords: block, streetRecords: block, flatType: '4 ROOM', now: NOW });
  assert.equal(none.range, null);
  assert.equal(none.sample, null);
  assert.equal(none.recent.length, 1);
});

test('year-on-year change needs five sales in each window', () => {
  const recent = ['2026-08', '2026-07', '2026-05', '2026-03', '2025-11'].map((m) => sale(m, 660000));
  const prior = ['2025-08', '2025-06', '2025-03', '2025-01', '2024-11'].map((m) => sale(m, 600000));
  assert.equal(summarise({ blockRecords: [], streetRecords: [...recent, ...prior], flatType: '4 ROOM', now: NOW }).change, 10);
  assert.equal(summarise({ blockRecords: [], streetRecords: [...recent, ...prior.slice(1)], flatType: '4 ROOM', now: NOW }).change, null);
});

test('the market count and sale labels keep Singapore grouping, cents and zero', () => {
  for (const amount of [0, -0, 9, 999, 1000, 2105, 641000, 1234567, 1950000.5, 555555.55, Number.MAX_SAFE_INTEGER]) {
    assert.equal(core.groupedAmount(amount), amount.toLocaleString('en-SG'));
    const expected = amount.toLocaleString('en-SG', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 });
    assert.equal(core.salePriceLabel(amount), '$' + expected);
  }
  assert.equal(core.salePriceLabel('399999.01'), '$399,999.01');
  assert.equal(core.salePriceLabel('invalid'), '—');
});

test('the current resale month changes at midnight in Singapore, including New Year', () => {
  const calendar = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' });
  for (const year of [1980, 1981, 1982, 2024, 2026, 2027, 2028]) {
    for (let month = 1; month <= 12; month++) {
      for (const delta of [-1, 0, 1800000]) {
        const now = new Date(Date.UTC(year, month, 1, -8) + delta);
        const parts = Object.fromEntries(calendar.formatToParts(now).map(({ type, value }) => [type, value]));
        const expected = parts.year + '-' + parts.month;
        assert.equal(core.registrationWindow(12, now).endMonth, expected, now.toISOString());
        assert.equal(monthsBetween(expected, now), 0);
      }
    }
  }
});

test('the latest five sales keep same-month ties in source order across New Year', () => {
  const rows = [
    sale('2026-12', 510000), sale('2027-01', 520000), sale('2026-09', 490000),
    sale('2026-12', 500000), sale('2026-10', 530000), sale('2026-11', 540000),
  ];
  const original = rows.slice();
  const lookup = time => summarise({ blockRecords: rows, streetRecords: [], flatType: '4 ROOM', now: new Date(time) });
  const before = lookup('2026-12-31T15:59:59.999Z');
  const after = lookup('2026-12-31T16:00:00Z');
  assert.deepEqual(before.recent, [rows[0], rows[3], rows[5], rows[4], rows[2]]);
  assert.deepEqual(after.recent, [rows[1], rows[0], rows[3], rows[5], rows[4]]);
  assert.equal(before.latest, rows[0]);
  assert.equal(after.latest, rows[1]);
  assert.deepEqual(rows, original);
});

test('registration windows include exactly 12 or 24 Singapore calendar months', () => {
  const now = new Date('2026-10-22T04:00:00Z');
  assert.deepEqual(core.registrationWindow(12, now), { startMonth: '2025-11', endMonth: '2026-10' });
  assert.deepEqual(core.registrationWindow(24, now), { startMonth: '2024-11', endMonth: '2026-10' });
  assert.deepEqual(core.registrationWindow(12, now, 12), { startMonth: '2024-11', endMonth: '2025-10' });
  const recent = [sale('2026-10', 600000), sale('2026-01', 600000), sale('2025-11', 600000)];
  const older = [sale('2025-10', 300000), sale('2024-11', 300000), sale('2024-10', 100000)];
  const args = { blockRecords: [...recent, ...older], streetRecords: [], flatType: '4 ROOM', now };
  assert.equal(summarise(args).range.count, 3, 'offset 11 is recent; offset 12 is not');
  const fallback = summarise({ ...args, blockRecords: [...recent.slice(1), ...older] }).range;
  assert.equal(fallback.months, 24);
  assert.equal(fallback.count, 4, 'offset 23 is included; offset 24 is not');
  const changeRecords = [...Array.from({ length: 5 }, () => sale('2025-11', 660000)), ...Array.from({ length: 5 }, () => sale('2025-10', 600000)), ...Array.from({ length: 5 }, () => sale('2024-10', 1))];
  assert.equal(summarise({ ...args, blockRecords: [], streetRecords: changeRecords }).change, 10, 'adjacent recent and prior windows do not overlap');
  for (const tz of ['UTC', 'America/Los_Angeles']) {
    const result = execFileSync(process.execPath, ['--input-type=module', '-e', "import {registrationWindow,monthsBetween} from './assets/block-estimate-core.mjs'; const now=new Date('2026-10-31T16:00:00Z'); console.log(JSON.stringify([registrationWindow(12,now),monthsBetween('2026-11',now)]));"], { cwd: ROOT, env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(result), [{ startMonth: '2025-12', endMonth: '2026-11' }, 0], tz);
  }
});

test('invalid and future rows cannot inflate a sample, appear as latest, or create a flat type', () => {
  const invalid = ['2026-10', '2026-13', '2026-00', '2026-09-extra', '2026-9', 'bad'].map((m) => sale(m, 999999, '5 ROOM'));
  invalid.push(...['', 'bogus', 'Infinity', '0', '-1'].map((p) => sale('2026-08', p, '5 ROOM')));
  const valid = [sale('2026-09', 600000), sale('2026-08', 600900), sale('2026-07', 610000)];
  assert.deepEqual(core.validSalesRecords([...valid, ...invalid], NOW), valid);
  assert.deepEqual(flatTypesByVolume([...valid, ...invalid], NOW), ['4 ROOM']);
  const thin = summarise({ blockRecords: [valid[0], ...invalid], streetRecords: [], flatType: '4 ROOM', now: NOW });
  assert.equal(thin.range, null);
  assert.equal(thin.latest, valid[0]);
  assert.equal(thin.blockCount, 1);
  const noArea = valid.map((r) => ({ ...r, floor_area_sqm: 'unknown' }));
  const s = summarise({ blockRecords: noArea, streetRecords: noArea, flatType: '4 ROOM', now: NOW });
  assert.equal(s.range.count, 3, 'a missing area does not discard a valid sale price');
  assert.equal(s.range.psf, null, 'missing areas never show a zero-dollar PSF');
});

test('basis priority is applied per flat type, with block 24 ahead of street 12', () => {
  const block = [sale('2026-09', 500000), sale('2025-03', 510000), sale('2024-10', 520000)];
  const street = [...block, sale('2026-08', 900000), sale('2026-07', 910000)];
  const args = { blockRecords: block, streetRecords: street, flatType: '4 ROOM', now: NOW };
  assert.equal(summarise(args).range.scope, 'block');
  assert.equal(summarise(args).range.months, 24);
  assert.equal(summarise(args).range.median, 510000);
  const fallback = summarise({ ...args, blockRecords: block.slice(0, 1), streetRecords: block }).range;
  assert.equal(fallback.scope, 'street');
  assert.equal(fallback.months, 24);
});

const response = (records, total = records.length) => ({ success: true, result: { records, total } });

test('both surfaces fetch the same block and street records and expose capped samples', async () => {
  const urls = [];
  const block = [sale('2026-09', 600000)];
  const street = [...block, sale('2026-08', 700000, '4 ROOM', { block: '125' })];
  const sales = await fetchSales({ block: '123', road: 'ANG MO KIO AVENUE 3' }, async (url) => {
    urls.push(new URL(url));
    return urls.length === 1 ? response(block, 250) : response(street, 700);
  });
  assert.deepEqual(sales, { road: 'ANG MO KIO AVE 3', block, street, blockTruncated: true, streetTruncated: true });
  assert.deepEqual(SALES_FETCH_LIMITS, { block: 200, street: 600 });
  assert.deepEqual(urls.map((u) => u.searchParams.get('limit')), ['200', '600']);
  assert.deepEqual(urls.map((u) => JSON.parse(u.searchParams.get('filters'))), [{ block: '123', street_name: 'ANG MO KIO AVE 3' }, { street_name: 'ANG MO KIO AVE 3' }]);
  for (const u of urls) {
    assert.equal(u.searchParams.get('sort'), 'month desc');
    assert.equal(u.searchParams.get('fields'), 'month,town,flat_type,block,street_name,storey_range,floor_area_sqm,resale_price,remaining_lease,flat_model');
  }
  for (const rel of ['assets/block-estimate.js', 'neighbour-prices/index.html']) {
    const source = read(rel);
    assert.match(source, /import \{ fetchSales \} from ['"][^'"]*block-sales-data\.mjs['"]/);
    assert.match(source, /fetchSales\(addr, fetchJSON, \{ allowBlockOnly: true \}\)/);
    assert.doesNotMatch(source, /datastore_search|since January 2017|See every sale/);
  }
});

test('shared retrieval handles raw-road fallback, empty results, missing totals and failures', async () => {
  const seen = [];
  const block = [sale('2026-09', 600000)];
  const fallback = await fetchSales({ block: '123', road: 'ANG MO KIO AVENUE 3' }, async (url) => {
    seen.push(JSON.parse(new URL(url).searchParams.get('filters')));
    return response(seen.length === 1 ? [] : block);
  });
  assert.equal(fallback.road, 'ANG MO KIO AVENUE 3');
  assert.equal(seen[2].street_name, 'ANG MO KIO AVENUE 3');
  const addr = { block: '123', road: 'ANG MO KIO AVE 3' };
  const empty = await fetchSales(addr, async () => response([]));
  assert.deepEqual(empty, { road: addr.road, block: [], street: [], blockTruncated: false, streetTruncated: false });
  const capped = await fetchSales(addr, async (url) => ({ success: true, result: { records: Array.from({ length: Number(new URL(url).searchParams.get('limit')) }, () => block[0]) } }));
  assert.equal(capped.blockTruncated, true);
  assert.equal(capped.streetTruncated, true);
  for (const bad of [{ success: false }, { success: true, result: {} }]) await assert.rejects(fetchSales(addr, async () => bad), /bad response/);
  let call = 0;
  await assert.rejects(fetchSales(addr, async () => { if (++call === 1) return response(block); throw new Error('street unavailable'); }), /street unavailable/, 'a partial request failure must not masquerade as a complete result');
});

test('an unavailable street comparison can preserve a usable block but cannot produce a false empty result', async () => {
  const addr = { block: '123', road: 'TEST RD' };
  const block = [550000, 575000, 600000].map(price => sale('2026-08', price, '4 ROOM', { street_name: addr.road }));
  const lookup = (records, fail) => fetchSales(addr, async url => {
    const filters = JSON.parse(new URL(url).searchParams.get('filters'));
    if (filters.block) return response(records, records.length + 1);
    return fail();
  }, { allowBlockOnly: true });
  const limited = () => { throw new Error('HTTP 429'); };
  const partial = await lookup(block, limited);
  assert.deepEqual(partial, { road: addr.road, block, street: [], blockTruncated: true, streetTruncated: false, streetUnavailable: true });
  assert.deepEqual(await lookup(block, () => ({ success: false })), partial);
  await assert.rejects(lookup([], limited), /HTTP 429/);
  for (const invalid of [{ resale_price: '0' }, { month: 'bad' }, { month: '9999-01' },
    { block: '124' }, { street_name: 'OTHER RD' }, { flat_type: ' ' }]) {
    await assert.rejects(lookup([{ ...block[0], ...invalid }], limited), /HTTP 429/);
  }
  const mixed = await lookup([...block, { ...block[0], month: 'bad' }], limited);
  assert.deepEqual(mixed, partial);
  await assert.rejects(fetchSales(addr, limited, { allowBlockOnly: true }), /HTTP 429/);
  const complete = await lookup(block, () => response([]));
  assert.equal(complete.streetUnavailable, undefined);
  assert.deepEqual(complete.street, []);
});

// Small DOM harness: execute both production renderers without making requests.
class RenderNode {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attributes = {}; this.style = {}; this.className = ''; this.classList = { add() {}, remove() {}, toggle() {} }; }
  set textContent(value) { this.children = []; this.text = String(value); }
  get textContent() { return (this.text || '') + this.children.map((n) => typeof n === 'string' ? n : n.textContent).join(''); }
  get childElementCount() { return this.children.filter((n) => n instanceof RenderNode).length; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.append(child); return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, callback) { this[type] = callback; }
  focus() {}
  scrollIntoView() {}
  querySelector(selector) { return descend(this).find((n) => selector.startsWith('.') ? n.className.split(' ').includes(selector.slice(1)) : n.tagName === selector) || null; }
}
function descend(node) { return node.children.flatMap((n) => n instanceof RenderNode ? [n, ...descend(n)] : []); }

function saleDialogHarness() {
  let active;
  class Control extends RenderNode {
    isConnected = true;
    closest() { return null; }
    addEventListener(type, callback) { this[type === 'close' ? 'onClose' : type] = callback; }
    showModal() { this.open = true; }
    close() { this.open = false; this.onClose(); }
    remove() { this.isConnected = false; }
    focus() { active = this; }
  }
  const head = new Control('head'), body = new Control('body');
  const context = { ...core, priceCents, requestAnimationFrame: fn => fn(),
    document: { head, body, createElement: tag => new Control(tag) } };
  const js = read('assets/block-sale-sample.mjs').replace(/^import .*$/gm, '').replace('export async function', 'async function');
  vm.runInNewContext(js, context);
  return { Control, head, body, context, focused: () => active };
}

test('lease labels preserve the HDB registration months and skip missing or invalid terms', () => {
  assert.equal(core.leaseAtSale('52 years 10 months'), '52 yr 10 mo');
  assert.equal(core.leaseAtSale(' 53 years 01 month '), '53 yr 1 mo');
  assert.equal(core.leaseAtSale('77 years'), '77 yr');
  assert.equal(core.leaseAtSale('63 years 00 months'), '63 yr');
  for (const value of [null, undefined, 52, '', '0 years', '104 years', '56 years 12 months', '7', '-1 year', '51 years <img>']) {
    assert.equal(core.leaseAtSale(value), '');
  }
});

test('the block and street sale list marks the middle rows and never submits the surrounding form', async () => {
  const { Control, head, body, context, focused } = saleDialogHarness();
  const street = [sale('2026-08', 543210.25, '4 ROOM', { remaining_lease: '52 years 10 months' }),
    sale('2026-05', 510000), sale('2026-04', 575000)];
  for (const extra of [[], [sale('2026-03', 555000)]]) {
    const s = summarise({ blockRecords: street.slice(0, 1), streetRecords: [...street, ...extra], flatType: '4 ROOM', now: NOW });
    const host = new Control();
    const added = context.offerSales(host, s, 'Test Road', { streetTruncated: true });
    head.children[0].onload();
    await added;
    const trigger = host.querySelector('button');
    assert.equal(trigger.attributes['aria-haspopup'], 'dialog');
    trigger.click();
    const dialog = body.children.at(-1);
    assert.ok(dialog.open && dialog.textContent.includes('Along Test Road'));
    assert.match(dialog.textContent, /Older sales may be missing/);
    const rows = dialog.querySelector('ol').children;
    assert.equal(rows.length, 3 + extra.length);
    assert.doesNotMatch(rows[0].textContent, /left at sale/);
    assert.match(rows[1].textContent, /\$543,210\.25.*52 yr 10 mo left at sale/);
    assert.deepEqual(rows.filter(r => r.querySelector('.bss-mark')).map(r => r.querySelector('strong').textContent),
      extra.length ? ['$543,210.25', '$555,000'] : ['$543,210.25']);
    const buttons = [trigger, ...descend(dialog).filter(n => n.tagName === 'button')];
    assert.ok(buttons.every(b => b.type === 'button'));
    buttons.find(b => b.textContent === 'Middle').click();
    assert.equal(focused(), rows[1]);
    buttons.find(b => b.textContent === 'Close').click();
    assert.equal(focused(), trigger);
    assert.equal(dialog.isConnected, false);
    host.isConnected = false;
    await context.offerSales(host, s, 'Test Road', {});
    assert.equal(host.childElementCount, 1);
    const thin = new Control();
    await context.offerSales(thin, { ...s, sampleSales: [] }, 'Test Road', {});
    assert.equal(thin.childElementCount, 0);
  }
  assert.equal(head.childElementCount, 1);
  for (const file of ['neighbour-prices/index.html', 'assets/block-estimate.js']) {
    assert.match(read(file), /import\('[^']+block-sale-sample\.mjs'\).*offerSales/);
  }
});

test('compare an asking price using the exact registered amounts, including ties and cents', () => {
  const { context, focused } = saleDialogHarness();
  let target;
  const records = [500000, 528000, 560000, 560000, 568000, 568000].map(price => sale('2026-08', price));
  const box = context.priceComparison(records, i => { target = i; });
  const input = box.querySelector('input');
  const answer = box.querySelector('.bss-answer');
  const links = box.querySelector('.bss-nearest');
  const compare = box.querySelector('button');
  assert.equal(answer.attributes.role, 'status');
  assert.equal(input.autocomplete, 'off');
  assert.equal(compare.type, 'button');
  assert.equal(box.querySelector('form'), null);
  for (const [price, counts, nearest] of [
    ['565,000', [4, 0, 2], [4]],
    ['S$560k', [2, 2, 2], [2]],
    ['564000', [4, 0, 2], [3, 4]],
    ['563999.99', [4, 0, 2], [3]],
    ['564000.01', [4, 0, 2], [4]],
    ['1.2m', [6, 0, 0], [5]],
    ['499999.99', [0, 0, 6], [0]],
  ]) {
    input.value = price;
    input.input();
    assert.equal(answer.textContent + links.textContent, '');
    compare.click();
    assert.deepEqual(descend(answer).filter(n => n.tagName === 'dd').map(n => +n.textContent), counts);
    const buttons = descend(links).filter(n => n.tagName === 'button');
    assert.equal(buttons.length, nearest.length);
    buttons.forEach((button, i) => {
      assert.equal(button.type, 'button');
      assert.equal(button.textContent, 'View ' + core.salePriceLabel(records[nearest[i]].resale_price));
      button.click();
      assert.equal(target, nearest[i]);
    });
  }
  for (const bad of ['', '0', '-500', '10,0', '5e5', '123.456', '<b>500</b>']) {
    input.value = bad;
    compare.click();
    assert.equal(focused(), input);
    assert.equal(input.attributes['aria-invalid'], 'true');
    assert.equal(links.textContent, '');
    assert.match(answer.textContent, /Enter a positive price/);
  }
  input.input();
  assert.equal(input.attributes['aria-invalid'], undefined);
  const exact = context.priceComparison([543210.24, 543210.25, 543210.26].map(price => sale('2026-04', price)), () => {});
  const field = exact.querySelector('input');
  field.value = '543,210.25';
  let prevented = false;
  const event = { key: 'Enter', preventDefault() { prevented = true; } };
  field.keydown({ ...event, isComposing: true });
  assert.equal(prevented, false);
  field.keydown(event);
  assert.equal(prevented, true);
  assert.equal(exact.querySelector('dl').textContent, 'Below1Same price1Above1');
  assert.equal(exact.querySelector('.bss-nearest').querySelector('button').textContent, 'View $543,210.25');
  assert.equal(context.priceComparison([...records, sale('2026-08', 'not a price')], () => {}), null);
});

test('a dated block suggestion requires an explicit choice and discards edits and stale clicks', () => {
  let active;
  class Control extends RenderNode {
    isConnected = true;
    addEventListener(type, callback) { this[type] = callback; }
    focus() { active = this; }
    remove() { this.isConnected = false; }
    closest() { return null; }
    getBoundingClientRect() { return {top:150}; }
  }
  const input = Object.assign(new Control('input'), { id:'postal', value:'560640' });
  const form = new Control('form');
  const head = new Control('head');
  const context = { blockAddress:core.blockAddress, requestAnimationFrame:fn=>fn(),
    window:{scrollBy:options=>assert.equal(options.top, 62)}, document:{
    get activeElement() { return active; }, head,
    createElement:tag=>new Control(tag), querySelector:s=>s.startsWith('link') ? head.querySelector('link') : null,
  }};
  const js = read('assets/block-suggestion.mjs').replace(/^import .*$/m, '').replace('export function', 'function');
  vm.runInNewContext(js, context);
  const suggestion = {block:'640', street:'ANG MO KIO AVE 6', accessed:'2026-12-27'};
  const calls = [];
  const offer = (data = suggestion) => context.offerBlock(form, input, data, (address, search) => calls.push([address, search]));
  assert.throws(() => offer({...suggestion, street:'<b>wrong</b>'}), /address/);
  const first = offer();
  assert.equal(active, first.querySelector('h3'));
  assert.match(active.textContent, /640, Ang Mo Kio Ave 6/);
  assert.equal(active.attributes['aria-describedby'], first.querySelector('p').id);
  assert.match(first.textContent, /couldn’t verify it live/);
  assert.ok(descend(first).filter(n=>n.tagName==='a').every(a=>a.rel.includes('noreferrer')));
  first.keydown({key:'Escape'});
  assert.equal(active, input);
  first.querySelector('button').click();
  const second = offer();
  input.value = '560641';
  second.querySelector('button').click();
  assert.deepEqual(calls, []);
  input.value = '560640';
  for (const search of [false,true]) {
    const card = offer();
    const buttons = descend(card).filter(n=>n.tagName==='button');
    assert.ok(buttons.every(b=>b.type==='button'));
    buttons[search ? 0 : 1].click();
    buttons[0].click();
    assert.equal(card.isConnected, false);
    assert.deepEqual(calls.splice(0), [[core.blockAddress('640','ANG MO KIO AVE 6'),search]]);
  }
  assert.equal(head.childElementCount, 1);

  // A lead form only asks: the visitor keeps typing where they were.
  active = null;
  for (const yes of [true, false]) {
    const card = context.offerBlock(form, input, suggestion, (address, confirmed) => calls.push([address, confirmed]), true);
    assert.equal(active, null);
    assert.match(card.querySelector('p').textContent, /couldn’t check it live.*HDB records saved on 27 Dec 2026/);
    assert.match(card.querySelector('details').textContent, /^Sources.*HDB Existing Building.*Open Data Licence/);
    const buttons = descend(card).filter(n=>n.tagName==='button');
    assert.deepEqual(buttons.map(b=>[b.type, b.textContent]), [['button','Yes, this is my block'], ['button','No']]);
    buttons[yes ? 0 : 1].click();
    assert.deepEqual(calls.splice(0), [[core.blockAddress('640','ANG MO KIO AVE 6'), yes]]);
  }

  // Condos and landed homes keep their full road name, and only a lead form may ask.
  const home = {number:'35', road:'MANDALAY ROAD', archived:'2026-06-04'};
  assert.throws(() => offer(home), /address/, 'never offered to the HDB sales tools');
  for (const yes of [true, false]) {
    const card = context.offerBlock(form, input, home, (address, confirmed) => calls.push([address, confirmed]), true);
    assert.equal(active, null);
    assert.equal(card.querySelector('h3').textContent, '35 Mandalay Road');
    assert.match(card.querySelector('p').textContent, /^Is this your address\?.*Singapore Land Authority records saved on 4 Jun 2026/);
    assert.match(card.querySelector('details').textContent, /^Sources.*OpenAddresses.*OneMap licence/);
    assert.doesNotMatch(card.textContent, /HDB|block/i);
    const buttons = descend(card).filter(n=>n.tagName==='button');
    assert.deepEqual(buttons.map(b=>b.textContent), ['Yes, this is my address', 'No']);
    buttons[yes ? 0 : 1].click();
    const [[address, confirmed]] = calls.splice(0);
    assert.deepEqual([address.block, address.road, confirmed], ['35', 'MANDALAY ROAD', yes]);
  }
});

function renderHarness(salesLookup = fetchSales) {
  const nodes = new Map();
  const link = Object.assign(new RenderNode('a'), {className:'np-val'});
  const results = new RenderNode(); results.append(link); nodes.set('results', results);
  const handoffs = [];
  const document = {
    createElement: (tag) => new RenderNode(tag), createTextNode: (text) => String(text), createDocumentFragment: () => new RenderNode('fragment'),
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, new RenderNode()); return nodes.get(id); }, querySelectorAll: () => [],
  };
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [NOW])); } }
  const context = { ...core, fetchSales, document, window: {}, location: { search: '' }, URLSearchParams, Date: FixedDate };
  const imports = /^import[\s\S]*?from ['"][^'"]+['"];\s*/gm;
  const widget = { ...context, CustomEvent };
  vm.runInNewContext(read('assets/block-estimate.js').replace(imports, '') + '\nglobalThis.renderWidget = renderResult;', widget);
  const neighbour = { ...context, fetchSales:salesLookup, window:{jtBindWrittenValuation:(...args)=>handoffs.push(args)} };
  const page = read('neighbour-prices/index.html').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(page.replace(imports, '').replace(/\}\)\(\);\s*$/, 'globalThis.runLookup = startSearch; globalThis.renderNeighbour = render;\n})();'), neighbour);
  for (const id of ['npBlock', 'npStreet']) nodes.get(id).parentElement = new RenderNode();
  return { nodes, link, handoffs, runLookup:neighbour.runLookup, widget: widget.renderWidget, neighbour: neighbour.renderNeighbour };
}

test('only opted-in block comparisons open separately and announce the new tab', () => {
  const h = renderHarness();
  for (const optedIn of [true, false]) {
    for (const postal of ['', '560640']) {
      const root = new RenderNode(), result = new RenderNode();
      root.dataset = optedIn ? {compareInNewTab: 'true'} : {};
      result.className = 'jte-result';
      root.append(result);
      h.widget(root, {addr:{block:'125',road:'TEST ROAD'}, sales:{block:[sale('2026-08',515000)], street:[]},
        flatType:'4 ROOM', postal, now:NOW});
      const link = result.querySelector('.jte-foot').querySelector('a');
      assert.equal(link.attributes.href, postal ? '/neighbour-prices/?postal=560640' : '/neighbour-prices/#block-search');
      assert.equal(link.attributes.target, optedIn ? '_blank' : undefined);
      assert.equal(link.attributes.rel, optedIn ? 'noopener' : undefined);
      assert.equal(link.textContent.endsWith('(new tab)'), optedIn);
      assert.equal(result.querySelector('.jte-primary').attributes.target, undefined);
    }
  }
});

test('range details explain the actual sample, even if the table shows just one block sale', () => {
  const { widget } = renderHarness();
  const root = new RenderNode(), result = new RenderNode();
  root.dataset = {context:'hdb-valuation-guide'};
  result.className = 'jte-result';
  root.append(result);
  const block = [sale('2026-08', 543210.25)];
  const street = [...block, sale('2026-03', 512555), sale('2025-02', 555123),
    sale('2024-08', 888000), sale('2026-06', 750000, '5 ROOM')];
  const render = records => widget(root, { addr:{block:'123', road:'TEST ROAD'}, flatType:'4 ROOM',
    sales:{block, street:records}, postal:'', now:NOW });
  render(street);
  const source = result.querySelector('.jte-source');
  assert.match(source.textContent, /HDB updates its resale records on data\.gov\.sg daily\..*current month/);
  assert.equal(source.querySelector('a').attributes.href,
    'https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view');
  assert.match(result.textContent, /3 4-room sales along Test Road.*24 registration months/);
  assert.match(result.querySelector('caption').textContent, /Latest 4-room sale in your block/);
  const details = result.querySelector('details');
  assert.equal(details.querySelector('summary').textContent, 'How we calculated this range');
  assert.match(details.textContent, /lowest and highest prices/);
  assert.match(details.textContent, /median is the middle price/);
  const values = () => descend(result.querySelector('details')).filter(n=>n.tagName==='dd').map(n=>n.textContent);
  assert.deepEqual(values(), ['$512,555', '$543,210.25', '$555,123']);
  render([...street, sale('2025-04', 545000)]);
  assert.deepEqual(values(), ['$512,555', '$543,210.25 and $545,000', '$555,123']);
  assert.match(result.textContent, /25th to the 75th percentile/);
  assert.match(result.textContent, /median is the average of the two middle prices/);
  assert.match(result.querySelector('tbody').textContent, /\$543,210\.25/);
  assert.match(result.querySelector('.jte-stats').textContent, /Latest sale\$543,210\.25/);
  render([...street, sale('2025-04', 543210.25)]);
  assert.equal(values()[1], '$543,210.25 each');
  render(block);
  assert.equal(result.querySelector('details'), null);
});

test('the block widget and both sales tables pair the right lease with each sale even when a lease is missing', () => {
  const h = renderHarness();
  const addr = { block: '123', road: 'TEST ROAD' };
  const block = [sale('2026-08', 610000, '4 ROOM', { remaining_lease: '51 years 06 months' }), sale('2026-07', 630000)];
  const street = [...block, sale('2026-06', 645000, '4 ROOM', { block: '124', remaining_lease: '68 years' })];
  h.neighbour(addr, { block, street }, '');
  const root = new RenderNode(), result = new RenderNode();
  result.className = 'jte-result';
  root.append(result);
  h.widget(root, { addr, sales: { block, street }, flatType: '4 ROOM', postal: '', now: NOW });
  for (const view of [h.nodes.get('blockTableWrap'), result]) {
    const table = view.querySelector('table');
    assert.match(table.querySelector('caption').textContent, /Lease left at sale/);
    const [first, second] = table.querySelector('tbody').children;
    assert.match(first.textContent, /51 yr 6 mo.*\$610,000/);
    assert.doesNotMatch(second.textContent, / yr| mo|undefined/);
    assert.match(second.textContent, /\$630,000/);
  }
  assert.match(h.nodes.get('streetTableWrap').textContent, /68 yr.*\$645,000/);
  h.neighbour(addr, { block: block.slice(1), street: [] }, '');
  assert.doesNotMatch(h.nodes.get('blockTableWrap').textContent, /Lease left at sale|51 yr/);
});

test('the sold prices table keeps recorded cents separate from estimated medians', () => {
  const h = renderHarness();
  const block = [sale('2026-08', 543210.5), sale('2026-07', 530000), sale('2026-06', 550000)];
  h.neighbour({block:'123', road:'TEST ROAD'}, {block, street:block}, '');
  assert.match(h.nodes.get('blockTableWrap').textContent, /\$543,210\.50/);
  assert.match(h.nodes.get('npSummary').textContent, /Median \(nearest \$1,000\) \$543,000/);
});

test('manual HDB sales filters accept block suffixes and exclude unit numbers and postcodes', () => {
  assert.deepEqual(core.blockAddress(' 123a ', ' Ang  Mo Kio Avenue 6 '), {
    block: '123A', road: 'ANG MO KIO AVENUE 6', building: '',
  });
  for (const block of ['', '12345', '1X1', '560640']) {
    assert.equal(core.blockAddress(block, 'Ang Mo Kio Avenue 6').field, 'block');
  }
  for (const street of ['', 'Rowell Road #01-01', 'Rowell Road 02-123', 'Rowell Road 200640',
    'Rowell Road 200 640', 'Rowell Road unit 123', 'Road?x=2']) {
    assert.equal(core.blockAddress('640', street).field, 'street');
  }
});

test('a street-only result labels its scope and does not assume the property is an HDB', () => {
  const h = renderHarness();
  const root = new RenderNode(), result = new RenderNode();
  result.className = 'jte-result';
  root.append(result);
  const sales = {block: [], street: [500000, 535000, 540000].map(n => sale('2026-08', n))};
  h.widget(root, {addr: {block: '125', road: 'TEST ROAD'}, sales, flatType: '4 ROOM', postal: '', now: NOW});
  assert.match(result.textContent, /No sales matched this block/);
  assert.match(result.textContent, /along Test Road/);
  assert.match(result.textContent, /Search another block/);
  const table = result.querySelector('.jte-table');
  assert.match(table.querySelector('caption').textContent, /3 .*sales along Test Road/);
  assert.match(table.textContent, /Blk 123/);
  assert.doesNotMatch(table.textContent, /Blk 125/);
  const links = descend(result).filter(n => n.tagName === 'a').map(n => n.attributes.href);
  assert.ok(links.includes('/valuation.html#valForm'));
  assert.ok(links.includes('/neighbour-prices/#block-search'));
  assert.doesNotMatch(links.join(' '), /propType=|postal=|125|TEST/);
});

test('postal valuation keeps the address but only suggests an HDB flat for a matched block', () => {
  const { widget } = renderHarness();
  const street = [500000, 535000, 540000].map(n => sale('2026-08', n));
  for (const block of [[], street]) {
    const root = new RenderNode(), result = new RenderNode();
    let event;
    root.dispatchEvent = e => { event = e; };
    result.className = 'jte-result';
    root.append(result);
    widget(root, {addr:{block:block.length ? '123' : '125', road:'TEST ROAD'}, sales:{block, street},
      flatType:'4 ROOM', postal:'123456', now:NOW});
    result.querySelector('.jte-primary').click();
    assert.equal(event.type, 'jte:valuation');
    const { postal, propType, flatType, range } = event.detail;
    assert.equal(postal, '123456');
    if (block.length) {
      assert.doesNotMatch(result.textContent, /No sales matched/);
      assert.deepEqual([propType, flatType, range.median], ['HDB', '4 ROOM', 535000]);
    } else {
      assert.deepEqual([propType, flatType, range], ['', '', null]);
      assert.match(result.textContent, /No sales matched this block.*other blocks on the same street/);
      assert.match(result.textContent, /Indicative range, 4-room/i);
    }
  }
});

test('a block match links to HDB without the address and keeps valuation visitors on their current form', () => {
  const h = renderHarness();
  for (const context of ['home', 'estate-page', 'valuation']) {
    const root = new RenderNode(), result = new RenderNode();
    root.dataset = {context};
    result.className = 'jte-result';
    root.append(result);
    h.widget(root, {addr:{block:'125',road:'TEST ROAD'}, sales:{block:[sale('2026-08',515000)], street:[]},
      flatType:'4 ROOM', postal:'', now:NOW});
    assert.equal(result.querySelector('.jte-primary').attributes.href,
      context === 'valuation' ? '#valForm' : '/valuation.html?propType=HDB#valForm');
  }
});

test('one sale shows a single caption and skips an unavailable floor area', () => {
  const root = new RenderNode(), result = new RenderNode();
  result.className = 'jte-result';
  root.append(result);
  renderHarness().widget(root, {addr:{block:'123', road:'TEST ROAD'}, flatType:'4 ROOM', postal:'', now:NOW,
    sales:{block:[sale('2026-07',600000,'4 ROOM',{floor_area_sqm:'N/A'})], street:[]}});
  assert.equal(result.querySelector('caption').textContent, 'Latest 4-room sale in your block');
  assert.deepEqual(descend(result).filter(n=>n.tagName==='td').map(n=>n.textContent), ['Jul 2026','07–09','—','$600,000']);
});

test('written valuation receives the rendered result code even when the lookup input has changed', () => {
  const h = renderHarness();
  h.nodes.get('npPostal').value = '999999';
  h.neighbour({block:'8',road:'TEST ROAD'}, {block:[],street:[]}, '012345');
  assert.deepEqual(h.handoffs, [[h.link, '012345']]);
});

test('both actual renderers show identical per-type medians, periods and fallback scope', () => {
  const h = renderHarness();
  const addr = { block: '123', road: 'ANG MO KIO AVE 3' };
  const block = [sale('2026-09', 500000), sale('2026-08', 600000), sale('2026-07', 600900), sale('2025-10', 700000), sale('2026-08', 400000, '3 ROOM'), sale('2025-03', 410000, '3 ROOM'), sale('2024-10', 420000, '3 ROOM'), sale('2026-08', 800000, '5 ROOM')];
  const street = [...block, sale('2026-07', 810000, '5 ROOM', { block: '125' }), sale('2026-06', 820000, '5 ROOM', { block: '127' })];
  const sales = { block, street, blockTruncated: false, streetTruncated: true };
  h.neighbour(addr, sales);
  const summary = h.nodes.get('npSummary');
  for (const [type, median, period, scope] of [['4 ROOM', '$600,000', 'Oct 2025–Sep 2026', 'in your block'], ['3 ROOM', '$410,000', 'Oct 2024–Sep 2026', 'in your block'], ['5 ROOM', '$810,000', 'Oct 2025–Sep 2026', 'along']]) {
    const root = new RenderNode(); root.id = 'test-widget';
    const result = new RenderNode(); result.className = 'jte-result'; root.append(result);
    h.widget(root, { addr, sales, flatType: type, postal: '560123', now: NOW });
    const stat = descend(result).find((n) => n.tagName === 'dt' && n.textContent === core.MEDIAN_ROUNDING_LABEL);
    const pair = descend(result).find((n) => n.children.includes(stat));
    assert.equal(pair.children[1].textContent, median, `${type} widget median`);
    const item = summary.children.find((n) => n.textContent.startsWith(type + ':'));
    assert.ok(item.textContent.includes(core.MEDIAN_ROUNDING_LABEL + ' ' + median), `${type} neighbour median uses the same $1,000 rounding`);
    for (const text of [period, scope, 'registration months']) {
      assert.ok(result.textContent.includes(text), `${type} widget labels ${text}`);
      assert.ok(item.textContent.includes(text), `${type} neighbour labels ${text}`);
    }
    assert.match(result.textContent, /older sales within the stated periods may be missing/);
    const table = result.querySelector('.jte-table-wrap');
    assert.equal(table.attributes.tabindex, '0');
    assert.equal(table.attributes.role, 'region');
    assert.equal(table.attributes['aria-describedby'], 'test-widget-p-table-hint');
    assert.deepEqual(descend(table).filter(n => n.tagName === 'th').map(n => n.textContent), ['Sold', 'Storey', 'Size', 'Price']);
    assert.match(table.textContent, /93 m²/);
    if (scope === 'in your block') assert.doesNotMatch(table.textContent, /Blk 123/);
  }
  assert.match(h.nodes.get('npBasisNote').textContent, /current month.*older sales within the stated periods may be missing/);
  assert.equal(h.nodes.get('resultsSub').textContent, '8 sales in this block.');
});

test('both result views label block-only prices when other street sales could not load', () => {
  const h = renderHarness();
  const addr = { block: '123', road: 'TEST ROAD' };
  const block = [550000, 575000, 600000].map(price => sale('2026-08', price));
  const sales = { block, street: [], streetUnavailable: true };
  const root = new RenderNode();
  root.id = 'test-widget';
  const result = new RenderNode();
  result.className = 'jte-result';
  root.append(result);
  const notice = 'The street comparison is temporarily unavailable.';
  const show = data => {
    h.neighbour(addr, data, '');
    h.widget(root, { addr, sales: data, flatType: '4 ROOM', postal: '', now: NOW });
  };
  const complete = { block, street: [...block, sale('2026-08', 510000, '4 ROOM', { block: '125' })] };
  show(complete);
  assert.equal(h.nodes.get('npCompare').hidden, false);
  show(sales);
  assert.equal(h.nodes.get('npCompare').hidden, true);
  assert.equal(h.nodes.get('streetTableWrap').style.display, 'none');
  assert.equal(h.nodes.get('resultsSub').textContent, '3 sales in this block. ' + notice);
  const heading = result.querySelector('h3');
  const id = heading.attributes['aria-describedby'];
  assert.equal(id, 'test-widget-p-scope');
  assert.ok(descend(result).some(n => n.attributes.id === id && n.textContent.includes(notice)));
  for (const view of [h.nodes.get('npSummary'), result]) {
    assert.ok(view.textContent.includes('$575,000'));
    assert.match(view.textContent, /in your block/);
    assert.doesNotMatch(view.textContent, /Street change|along Test Road|No sales matched/);
  }
  show(complete);
  assert.equal(h.nodes.get('npCompare').hidden, false);
  assert.equal(h.nodes.get('resultsSub').textContent, '3 sales in this block.');
  assert.equal(result.querySelector('h3').attributes['aria-describedby'], undefined);
  assert.ok(!result.textContent.includes(notice));
});

test('result shortcuts, counts and HDB prefill follow the current block, even after a postal lookup', () => {
  const h = renderHarness();
  const addr = { block:'123', road:'TEST ROAD' };
  const block = Array.from({length:34}, () => sale('2026-09', 600000));
  const others = Array.from({length:20}, () => sale('2026-08', 515000, '4 ROOM', {block:'125'}));
  const street = [...block, ...others];
  h.neighbour(addr, {block,street}, '012345');
  assert.equal(h.nodes.get('npEdit').href, '#npPostal');
  assert.equal(h.nodes.get('npCompare').hidden, false);
  assert.equal(h.link.href, '/valuation.html?propType=HDB#valForm');
  assert.equal(h.nodes.get('resultsSub').textContent, '34 sales in this block. Showing the latest 30.');
  assert.match(h.nodes.get('streetTableWrap').textContent, /Latest 15 of 20 sales/);
  h.neighbour(addr, {block,street:block,blockTruncated:true}, '');
  assert.equal(h.nodes.get('npEdit').href, '#npBlock');
  assert.equal(h.nodes.get('npCompare').hidden, true);
  assert.match(h.nodes.get('resultsSub').textContent, /30 recent sales.*Older sales may be missing/);
  assert.equal(h.link.href, '/valuation.html?propType=HDB#valForm');
  h.neighbour(addr, {block:[sale('2026-10', 740000)],street:others}, '');
  assert.match(h.nodes.get('resultsSub').textContent, /No sales matched this block.*other blocks/);
  assert.equal(h.nodes.get('npCompare').hidden, true);
  assert.equal(h.nodes.get('blockTableWrap').style.display, 'none');
  assert.equal(h.nodes.get('streetTableWrap').style.display, '');
  assert.equal(h.link.href, '/valuation.html#valForm');
  assert.deepEqual(h.handoffs.map(([,code])=>code), ['012345', '', '']);
});

test('the sold-prices renderer handles empty, thin and invalid samples without misleading medians', () => {
  const h = renderHarness();
  const addr = { block: '123', road: 'ANG MO KIO AVE 3' };
  h.neighbour(addr, { block: [], street: [] });
  assert.match(h.nodes.get('resultsSub').textContent, /No HDB sales matched this block or street/);
  assert.equal(h.nodes.get('npBasisNote').hidden, true);
  assert.equal(h.link.href, '/valuation.html#valForm');
  assert.equal(h.nodes.get('npSummary').style.display, 'none');
  assert.equal(h.nodes.get('blockTableWrap').style.display, 'none');
  h.neighbour(addr, { block: [sale('2026-09', 600000), sale('2026-10', 900000), sale('2026-08', 'bogus')], street: [] });
  assert.equal(h.nodes.get('resultsSub').textContent, '1 sale in this block.');
  assert.equal(h.nodes.get('npBasisNote').hidden, false);
  assert.match(h.nodes.get('npSummary').textContent, /Too few recent sales/);
  assert.doesNotMatch(h.nodes.get('npSummary').textContent, /Median/);
  assert.doesNotMatch(h.nodes.get('blockTableWrap').textContent, /900,000|NaN/);
});

test('model counts use complete records and never infer a model from the flat type', () => {
  const mix = (...models) => core.modelBreakdown(models.map(flat_model => ({ flat_type: 'EXECUTIVE', flat_model })));
  assert.equal(mix(), '');
  assert.equal(mix('Apartment', ' Apartment '), '');
  assert.equal(mix('Maisonette', 'Apartment', 'Maisonette'), 'Flat models · Maisonette (2) · Apartment (1)');
  for (const value of [null, undefined, '  ', 42, {}]) {
    assert.equal(core.flatModelLabel(value), '');
    assert.equal(mix('Apartment', 'Maisonette', value), '');
  }
});

test('both result tables show each model and count only the sales behind the median', () => {
  const h = renderHarness();
  const addr = { block: '123', road: 'TEST ROAD' };
  const block = [
    sale('2026-08', 640000, 'EXECUTIVE', { flat_model: 'Maisonette' }),
    sale('2026-07', 600000, 'EXECUTIVE', { flat_model: 'Apartment' }),
    sale('2026-01', 650000, 'EXECUTIVE', { flat_model: 'Maisonette' }),
    sale('2025-03', 630000, 'EXECUTIVE', { flat_model: 'Adjoined flat' }),
  ];
  const street = [...block, sale('2026-06', 665000, 'EXECUTIVE', { block: '124', flat_model: 'Premium Apartment' })];
  h.neighbour(addr, { block, street }, '');
  const root = new RenderNode(), result = new RenderNode();
  result.className = 'jte-result';
  root.append(result);
  h.widget(root, { addr, sales: { block, street }, flatType: 'EXECUTIVE', postal: '', now: NOW });
  for (const view of [h.nodes.get('npSummary'), result.querySelector('.jte-range')]) {
    assert.ok(view.textContent.includes('Flat models · Maisonette (2) · Apartment (1)'));
    assert.doesNotMatch(view.textContent, /Adjoined flat|Premium Apartment/);
  }
  for (const view of [h.nodes.get('blockTableWrap'), result]) {
    const rows = view.querySelector('tbody').children;
    assert.match(rows[0].textContent, /Maisonette.*\$640,000/);
    assert.match(rows[1].textContent, /Apartment.*\$600,000/);
    assert.match(rows[3].textContent, /Adjoined flat.*\$630,000/);
  }
  assert.match(h.nodes.get('streetTableWrap').textContent, /Premium Apartment.*\$665,000/);
});

test('the 2026 Executive median at Block 643 falls between two different flat models', async () => {
  // HDB registration data, 643 YISHUN ST 61, Jan to Dec 2026.
  const rows = [
    ['01', 825000, 'Apartment', 142], ['01', 788000, 'Maisonette', 146],
    ['03', 835000, 'Apartment', 142], ['09', 849000, 'Maisonette', 146],
    ['11', 870888, 'Apartment', 142], ['12', 858000, 'Maisonette', 146],
  ].map(([month, price, flat_model, area]) => sale('2026-' + month, price, 'EXECUTIVE', {
    block: '643', street_name: 'YISHUN ST 61', flat_model, floor_area_sqm: String(area),
  }));
  const args = { blockRecords: rows, streetRecords: [], flatType: 'EXECUTIVE' };
  const annual = summarise({ ...args, now: new Date('2026-12-31T15:59:59Z') });
  const { range, sampleSales } = annual;
  assert.equal(range.median, 842000);
  assert.equal(rows.some(r => Number(r.resale_price) === range.median), false);
  assert.equal(core.modelBreakdown(sampleSales), 'Flat models · Apartment (3) · Maisonette (3)');
  assert.doesNotMatch(JSON.stringify(range), /Maisonette|Apartment/);
  const january = summarise({ ...args, now: new Date('2026-12-31T16:00:00Z') });
  assert.equal(january.range.count, 4);
  assert.equal(january.range.median, 854000);
  assert.equal(core.modelBreakdown(january.sampleSales), 'Flat models · Apartment (2) · Maisonette (2)');
  const { Control, head, body, context } = saleDialogHarness();
  const host = new Control();
  const added = context.offerSales(host, annual, 'Yishun Street 61', {});
  head.children[0].onload();
  await added;
  host.querySelector('button').click();
  const prices = body.children.at(-1).querySelector('ol').children;
  const middle = prices.filter(r => r.querySelector('.bss-mark'));
  assert.equal(middle.length, 2);
  assert.match(middle[0].textContent, /\$835,000.*Apartment.*142 m²/);
  assert.match(middle[1].textContent, /\$849,000.*Maisonette.*146 m²/);
  const html = read('neighbour-prices/index.html');
  assert.ok(html.includes('three 142 m² apartments and three 146 m² maisonettes sold in 2026'));
  assert.match(html, /\$842,000 median.*\$835,000 apartment.*\$849,000 maisonette/);
});

test('only Executive summaries point to the model breakdown and the maisonette records', () => {
  const page = read('neighbour-prices/index.html');
  const note = page.split('id="executive-maisonettes"')[1].split('</section>')[0];
  assert.match(note, /74 Executive resales in Yishun in 2026.*38 maisonettes, 35 apartments and one adjoined flat/);
  assert.ok(note.includes('href="/hdb-prices/yishun/maisonette/#all-sales"'));
  assert.ok(read('hdb-prices/yishun/maisonette/index.html').includes('id="all-sales"'));
  const h = renderHarness();
  const addr = { block: '123', road: 'TEST ROAD' };
  const mixed = [sale('2026-08', 600000), sale('2026-07', 900000, 'EXECUTIVE')];
  h.neighbour(addr, { block: mixed, street: mixed });
  const summary = h.nodes.get('npSummary');
  const links = () => descend(summary).filter(n => n.href === '#executive-maisonettes');
  assert.equal(links().length, 1);
  assert.ok(summary.children.find(item => item.textContent.startsWith('EXECUTIVE:')).textContent.includes('maisonettes'));
  assert.doesNotMatch(summary.children.find(item => item.textContent.startsWith('4 ROOM:')).textContent, /maisonettes/);
  h.neighbour(addr, { block: [mixed[0]], street: mixed });
  assert.equal(links().length, 0);
});

test('block and street prices keep all sale details in the three phone columns', () => {
  const h = renderHarness();
  const one = sale('2026-08', 600000);
  const other = sale('2026-07', 1120000, 'EXECUTIVE', {
    block: '124A', storey_range: '10 TO 12', floor_area_sqm: '145',
  });
  h.neighbour({ block: '123', road: 'TEST ROAD' }, { block: [one], street: [one, other] });
  const phone = (row) => row.children.filter(cell => !cell.className.includes('np-wide'));
  for (const [id, wide, compact] of [
    ['blockTableWrap',
      ['Aug 2026', '4 ROOM', '07–09', '93', '$600,000', '$599'],
      [['Aug 2026', 'Storeys 07–09'], ['4 ROOM', '93 m²'], ['$600,000', '$599 psf']]],
    ['streetTableWrap',
      ['Jul 2026', '124A', 'EXECUTIVE', '10–12', '145', '$1,120,000', '$718'],
      [['Jul 2026', 'Blk 124A', 'Storeys 10–12'], ['EXECUTIVE', '145 m²'], ['$1,120,000', '$718 psf']]],
  ]) {
    const table = h.nodes.get(id).querySelector('table');
    const header = table.querySelector('thead').querySelector('tr');
    const body = table.querySelector('tbody');
    assert.equal(body.childElementCount, 1);
    const row = body.querySelector('tr');
    assert.deepEqual(row.children.map(cell => cell.text), wide);
    assert.deepEqual(phone(header).map(cell => cell.text), ['Sold', 'Flat type', 'Price']);
    assert.deepEqual(phone(row).map(cell => [cell.text, ...cell.children.map(span => span.textContent)]), compact);
    assert.equal(phone(row).at(-1).className, 'price');
  }
});

test('the lookup links to the existing valuation options before the long sales tables', () => {
  const page = read('neighbour-prices/index.html');
  assert.match(page, /id="npSummary"[\s\S]*href="#price-review"[\s\S]*id="blockTableWrap"[\s\S]*id="price-review" tabindex="-1"[\s\S]*id="npWa"[\s\S]*class="np-val"/);
  assert.match(page, /#resultsHead,#price-review,#streetTableWrap\{scroll-margin-top:\d+px/);
  assert.match(page, /href="#streetTableWrap" id="npCompare" hidden[\s\S]*href="#npBlock" id="npEdit"[\s\S]*id="blockTableWrap"/);
  assert.match(page, /id="resultsHead" tabindex="-1" aria-describedby="resultsSub"/);
  assert.match(page, /@media\(max-width:\d+px\)[^{]*\{[^@]*#results \.np-wide\{display:none\}[^@]*\.np-detail\{display:block/);
});

test('net proceeds use the site guide defaults and reject bad input', () => {
  assert.deepEqual(PROCEEDS_DEFAULTS, { commissionRate: 2, gstRate: 9, legalFees: 2500, hdbFee: 80 });
  const r = netProceeds({ salePrice: 600000, outstandingLoan: 150000, cpfRefund: 200000 });
  assert.equal(r.commission, 13080);
  assert.equal(r.deductions, 150000 + 200000 + 13080 + 2500 + 80);
  assert.equal(r.cash, 234340);
  assert.throws(() => netProceeds({ salePrice: -1 }), RangeError);
  assert.throws(() => netProceeds({ salePrice: 1, commissionRate: 50 }), RangeError);
});

test('the HDB seller application fee follows the selected flat and editable selling costs', () => {
  const sale = { salePrice: 350000, commissionRate: 0.7, deposit: 5000, legalFees: 0 };
  const larger = core.saleBudget({ ...sale, flatType: '3 ROOM' });
  assert.equal(larger.commission, 2671, 'round $2,670.50 up to the nearest dollar');
  assert.equal(larger.hdbFee, 80);
  assert.equal(larger.cash, 350000 - 2671 - 80);
  for (const flatType of ['1 ROOM', '2 ROOM', '2-room']) {
    const smaller = core.saleBudget({ ...sale, flatType });
    assert.equal(smaller.hdbFee, 40);
    assert.equal(smaller.cash, larger.cash + 40);
    assert.equal(smaller.balance, smaller.cash - sale.deposit);
  }
  assert.equal(core.saleBudget({ ...sale, flatType: 'EXECUTIVE', gstRate: 0 }).commission, 2450);
  assert.equal(core.saleBudget({ ...sale, flatType: '4 ROOM', commissionRate: 0 }).cash, 349920);
  for (const deposit of [-1, 5001, 1.1, NaN]) assert.throws(() => core.saleBudget({ ...sale, deposit }), RangeError);
  assert.throws(() => core.saleBudget({ salePrice: 0 }), RangeError);
  assert.throws(() => core.saleBudget({ salePrice: 100, deposit: 101 }), RangeError);
});

test('an HDB loan or CPF shortfall suppresses the simple cash figure, a selling cost gap does not', () => {
  const sale = { salePrice: 600000, outstandingLoan: 150000, cpfRefund: 200000, deposit: 5000, flatType: '4 ROOM' };
  for (const [outstandingLoan, reason] of [[600001, 'loan'], [400001, 'cpf']]) {
    const r = core.saleBudget({ ...sale, outstandingLoan });
    assert.equal(r.review, reason);
    assert.equal(r.cash, null);
    assert.equal(r.balance, null);
  }
  const fees = core.saleBudget({ ...sale, outstandingLoan: 400000 });
  assert.equal(fees.review, null);
  assert.equal(fees.cash, -15660);
  const alreadyPaid = core.saleBudget({ ...sale, outstandingLoan: 380000 });
  assert.equal(alreadyPaid.cash, 4340);
  assert.equal(alreadyPaid.balance, -660);
});

test('sale proceeds inputs distinguish zero from omissions, negatives and bad digit groups', () => {
  for (const text of ['600000', ' 600,000 ']) assert.equal(core.proceedsInput(text), 600000);
  assert.equal(core.proceedsInput('0'), 0);
  for (const text of ['', ' ', '1e5', '1,00,000', '1.5', '-10', '9'.repeat(17), '1a']) {
    assert.ok(Number.isNaN(core.proceedsInput(text)), text);
  }
  for (const text of ['.5', '0', '1.1255', '10']) assert.equal(core.proceedsInput(text, true), Number(text));
  for (const text of ['-1', '0.12345', '10.01', '', '3%']) assert.ok(Number.isNaN(core.proceedsInput(text, true)));
});

test('loan, CPF and legal costs allow cents without silently rounding incomplete or mistyped amounts', () => {
  for (const [text, expected] of [['150,000.30', 150000.3], [' 200000.01 ', 200000.01], ['339.95', 339.95], ['3.4', 3.4], ['.05', .05], ['0', 0]]) {
    assert.equal(core.proceedsInput(text, false, true), expected);
  }
  for (const text of ['', ' ', '1,00.00', '-.50', '3.456', '0.', '.', '1e4', '1,000..00', '90071992547409.92']) {
    assert.ok(Number.isNaN(core.proceedsInput(text, false, true)), text);
  }
  for (const legalFees of [1.001, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => core.saleBudget({ salePrice: 600000, legalFees }), RangeError);
  }
});

test('a cent can change the CPF, loan, selling cost and deposit checks', () => {
  const sale = { salePrice: 600000, outstandingLoan: 599999.90, cpfRefund: 0.10, legalFees: 0, commissionRate: 0 };
  assert.equal(core.saleBudget(sale).review, null);
  assert.equal(core.saleBudget({ ...sale, cpfRefund: 0.11 }).review, 'cpf');
  assert.equal(core.saleBudget({ ...sale, outstandingLoan: 600000.01 }).review, 'loan');
  const close = { ...sale, outstandingLoan: 599919.90 };
  assert.equal(core.saleBudget(close).cash, 0);
  assert.equal(core.saleBudget({ ...close, legalFees: .01 }).cash, -.01);
  assert.equal(core.saleBudget({ ...close, outstandingLoan: 594919.91, deposit: 5000 }).balance, -.01);
});

function renderProceeds(example = false, root) {
  const document = {
    querySelectorAll: () => [],
    createElement(tag) {
      const node = new RenderNode(tag);
      node.setAttribute = (key, value) => {
        node.attributes[key] = String(value);
        if (key === 'value' || key === 'id') node[key] = String(value);
        if (key === 'checked') node.checked = true;
      };
      node.addEventListener = (type, fn) => { node[type] = fn; };
      return node;
    },
  };
  const imports = /^import[\s\S]*?from ['"][^'"]+['"];\s*/gm;
  const js = read('assets/block-estimate.js').replace(imports, '');
  const panel = vm.runInNewContext(js + '\nproceedsPanel(example ? 600000 : 560000, "test", "4 ROOM", example, root);',
    { ...core, document, example, root });
  const nodes = descend(panel);
  const field = key => nodes.find(node => node.id === `test-${key}`);
  const out = nodes.find(node => node.tagName === 'output');
  const enter = (key, value) => {
    const input = field(key);
    input.value = value;
    input.input();
  };
  return { field, out, enter, panel };
}

test('a seller can read the worked example without closing a valuation guide comparison', () => {
  const { panel } = renderProceeds(false, {dataset:{compareInNewTab:'true'}});
  const link = panel.querySelector('a');
  assert.equal(link.attributes.href, '/insights/selling-hdb-after-mop-singapore.html#worked-sale-proceeds');
  assert.equal(link.attributes.target, '_blank');
  assert.equal(link.attributes.rel, 'noopener');
  assert.ok(link.textContent.endsWith('(new tab)'));
  const jump = renderProceeds(true).panel.querySelector('a');
  assert.equal(jump.attributes.href, '#worked-sale-proceeds');
  assert.equal(jump.attributes.target, undefined);
});

test('a sale price cannot imply zero loan or CPF, but an explicit zero is valid', () => {
  const { field, out, enter, panel } = renderProceeds();
  for (const key of ['loan', 'cpf']) {
    assert.equal(field(key).value, '');
    assert.equal(field(key).attributes['aria-invalid'], 'false');
    assert.equal(field(key).attributes['aria-describedby'], field(key + '-help').id);
  }
  assert.match(out.textContent, /Enter loan and CPF refund/);
  assert.doesNotMatch(panel.textContent, /\$545,212|Commission with GST/);
  enter('loan', '0');
  assert.equal(out.textContent, 'Enter CPF refund');
  enter('cpf', '0');
  assert.equal(out.textContent, '$545,212');
  enter('loan', '150,000');
  enter('cpf', '200000');
  assert.equal(out.textContent, '$195,212');
  enter('loan', '');
  assert.equal(out.textContent, 'Enter loan to repay');
  assert.equal(field('loan').attributes['aria-invalid'], 'true');
  assert.match(field('loan-help').textContent, /0 if none/);
  assert.doesNotMatch(panel.textContent, /\$195,212|Commission with GST/);
  enter('loan', '0');
  assert.equal(field('loan').attributes['aria-invalid'], 'false');
  assert.match(field('loan-help').textContent, /completion/);
  assert.equal(out.textContent, '$345,212');
});

test('the HDB fee example and personal loan and CPF amounts retain cents through editing and blur', () => {
  const { field, out, enter, panel } = renderProceeds(true);
  for (const key of ['price', 'deposit']) assert.equal(field(key).attributes.inputmode, 'numeric');
  for (const key of ['rate', 'loan', 'cpf', 'legal']) assert.equal(field(key).attributes.inputmode, 'decimal');
  enter('legal', '339.95');
  assert.match(panel.textContent, /legal fees \$339\.95/);
  assert.equal(out.textContent, '$236,500.05');
  assert.match(field('note').textContent, /\$231,500\.05/);
  enter('loan', '150000.1');
  field('loan').blur();
  assert.equal(field('loan').value, '150,000.10');
  enter('cpf', '200,000.02');
  assert.equal(out.textContent, '$236,499.93');
  assert.match(field('note').textContent, /\$231,499\.93/);
  enter('loan', '381500.04');
  assert.match(field('note').textContent, /exceeds this net amount by \$0\.01/);
  enter('loan', '386500.04');
  assert.equal(out.textContent, '$0.01 short of selling costs');
});

test('worked proceeds stay labelled and invalid fields clear both estimate and breakdown', () => {
  const { field, out, enter, panel } = renderProceeds(true);
  assert.match(panel.textContent, /Worked example/);
  assert.equal(out.textContent, '$234,340');
  assert.match(field('note').textContent, /\$229,340/);
  for (const [key, invalid, valid, prompt] of [
    ['price', '0', '600000', /above/],
    ['price', '600000.1', '600000', /whole dollars/],
    ['loan', '1.234', '150000', /2 decimal places/],
    ['cpf', '-1', '200000', /2 decimal places/],
    ['rate', '0.12345', '2', /4 decimal places/],
    ['legal', '10,00', '2500', /2 decimal places/],
    ['deposit', '100.15', '5000', /whole dollars/],
    ['deposit', '5001', '5000', /5,000/],
  ]) {
    enter(key, invalid);
    assert.equal(field(key).attributes['aria-invalid'], 'true');
    assert.match(field(key + '-help').textContent, prompt);
    assert.doesNotMatch(panel.textContent, /234,340|229,340|Commission with GST/);
    enter(key, valid);
    assert.equal(field(key).attributes['aria-invalid'], 'false');
    assert.equal(out.textContent, '$234,340');
  }
  enter('price', '4000');
  assert.match(field('deposit-help').textContent, /exceed the sale price/);
  enter('deposit', '4000');
  assert.equal(out.textContent, 'Check the loan balance');
  enter('price', '300000');
  assert.equal(out.textContent, 'Check the CPF refund');
});

test('the calculator has a crawlable explanation, no-script example and a separate price enquiry', () => {
  const html = read('insights/selling-hdb-after-mop-singapore.html');
  assert.match(html, /<h3 id="hdb-sale-proceeds-calculator">HDB sale proceeds calculator<\/h3>/);
  assert.match(html, /<div id="mop-budget" class="jte" data-jt-sale-budget><\/div>/);
  assert.match(html, /<script type="module" src="\/assets\/block-estimate\.js"><\/script>/);
  assert.match(html, /<noscript><p>Use the calculation below/);
  assert.match(html, /href="\/valuation\.html\?propType=HDB" data-cta-location="mop_proceeds"/);
  const widget = read('assets/block-estimate.js').split('function proceedsPanel(')[1].split('function renderResult(')[0];
  assert.match(widget, /saleBudget\(/);
  assert.doesNotMatch(widget, /\b(?:fetch|track|gtag|localStorage|sessionStorage|sendBeacon)\b/);
  assert.match(read('assets/block-estimate.js'), /proceedsPanel\(s\.range[\s\S]*?, idPrefix, flatType, false, root\);/);
  assert.match(read('insights/blog.css'), /\.article-lede a\{text-decoration:underline/);
});

test('checking comparable sales keeps the proceeds calculator available with the original inputs', () => {
  const html = read('insights/selling-hdb-after-mop-singapore.html');
  const guide = html.split('<nav class="seller-jumps"')[1].split('id="step-4-')[0];
  const blockLinks = [...guide.matchAll(/<a href="\/neighbour-prices\/#block-search"([^>]*)>([^<]+)<\/a>/g)];
  assert.equal(blockLinks.length, 3);
  for (const [, attrs, text] of blockLinks) {
    assert.match(attrs, /target="_blank"/);
    assert.match(attrs, /rel="noopener"/);
    assert.match(text, /\(new tab\)/);
  }
  const example = guide.split('id="same-block-sales"')[1];
  assert.ok(guide.includes('href="#same-block-sales"'));
  assert.ok(example.includes('href="#hdb-sale-proceeds-calculator"'));
  assert.ok(example.includes('href="/hdb-prices/jurong-west/4-room/#all-sales"'));
  assert.ok(read('hdb-prices/jurong-west/4-room/index.html').includes('id="all-sales"'));
  assert.ok(guide.includes('href="/hdb-prices/#compare-towns"'));
});

test('the Jurong West comparison uses registered prices and the same illustrative deductions', () => {
  // HDB resale register, Dec 2026, 561B Jurong West St 42. Keep the dated
  // illustration independent of the rolling 12 months in the town guide.
  const html = read('insights/selling-hdb-after-mop-singapore.html');
  const example = html.split('id="same-block-sales"')[1].split('<aside')[0];
  assert.match(example, /December 2026.*561B Jurong West Street 42/);
  assert.match(example, /93 m².*90 years and 3 months/);
  assert.match(example, /storeys 4 to 6.*\$600,000.*storeys 10 to 12.*\$635,000/);
  assert.ok(html.includes('https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view'));
  const cash = salePrice => core.saleBudget({ salePrice, outstandingLoan: 150000,
    cpfRefund: 200000, deposit: 5000, flatType: '4 ROOM' });
  const low = cash(600000);
  const high = cash(635000);
  for (const value of [low.cash, high.cash, high.cash - low.cash, high.commission - low.commission]) {
    assert.ok(example.includes(core.salePriceLabel(value)), value);
  }
});

test('the MOP guide example reconciles with production proceeds calculations without double-counting the deposit', () => {
  const guide = read('insights/selling-hdb-after-mop-singapore.html');
  const table = guide.match(/<table id="mop-proceeds-example"[\s\S]*?<tbody role="rowgroup">([\s\S]*?)<\/tbody>/)?.[1];
  assert.ok(table, 'the worked example is readable without JavaScript');
  const amounts = Object.fromEntries([...table.matchAll(/<th scope="row" role="rowheader" data-label="[^"]+">([^<]+)<\/th><td role="cell" data-label="[^"]+">\$([\d,]+)<\/td>/g)]
    .map(([, label, amount]) => [label, Number(amount.replaceAll(',', ''))]));
  assert.equal(Object.keys(amounts).length, 9);
  const result = netProceeds({
    salePrice: amounts['Sale price, including deposit'],
    outstandingLoan: amounts['Outstanding loan to redeem'],
    cpfRefund: amounts['Combined CPF refund'],
    legalFees: amounts['Legal-fee budget'],
    hdbFee: amounts["Seller's HDB application fee"],
  });
  assert.equal(result.commission, amounts['Commission including GST']);
  assert.equal(result.cash, amounts['Total net cash from the sale']);
  assert.equal(result.cash - amounts['Deposit already received'], amounts['Cash still to receive after these costs']);
  const example = core.saleBudget({ salePrice: 600000, outstandingLoan: 150000, cpfRefund: 200000, deposit: 5000, flatType: '4 ROOM' });
  assert.equal(example.cash, result.cash);
  assert.equal(example.balance, amounts['Cash still to receive after these costs']);
  const hdb = core.saleBudget({ salePrice: 600000, outstandingLoan: 150000, cpfRefund: 200000, deposit: 5000,
    flatType: '4 ROOM', legalFees: 280 + 59.95 });
  const linked = read('insights/how-to-sell-hdb-flat-singapore.html');
  assert.ok(linked.includes('id="net-proceeds-example"'));
  assert.ok(guide.includes('href="/insights/how-to-sell-hdb-flat-singapore.html#net-proceeds-example"'));
  assert.match(guide, /\$339\.95.*\$280 transfer fee and \$59\.95 mortgage discharge fee.*excludes title search/);
  for (const amount of [hdb.cash, hdb.balance]) {
    assert.ok(linked.includes(core.salePriceLabel(amount)));
    assert.ok(guide.includes(core.salePriceLabel(amount)));
  }
  assert.match(guide, /\$15,660 in fees leave <strong>\$234,340 in net cash/);
  assert.equal(amounts['Legal-fee budget'], PROCEEDS_DEFAULTS.legalFees);
  assert.equal(amounts["Seller's HDB application fee"], PROCEEDS_DEFAULTS.hdbFee);
  assert.match(guide, /2% commission plus 9% GST/);
  assert.match(guide, /Commission is negotiable, not an official fixed rate/);
  assert.match(guide, /not a profit calculation/);
});

// ── Widget wiring ────────────────────────────────────────────────────────────

import { pulseFor } from '../scripts/generate-market-pulse.mjs';

test('the homepage and valuation page carry the widget with a no-JavaScript fallback', () => {
  for (const [rel, context] of [['index.html', 'home'], ['valuation.html', 'valuation']]) {
    const html = read(rel);
    assert.match(html, new RegExp(`data-jt-estimate data-context="${context}"`), rel);
    const intro = html.split(`data-jt-estimate data-context="${context}"`)[1].split('<form')[0];
    assert.match(intro, /href="\/neighbour-prices\/#block-search">Search by block and street<\/a>/, rel + ': no postal lookup required');
    assert.match(html, /<form class="jte-form" action="\/neighbour-prices\/" method="get"/, `${rel}: fallback form`);
    assert.match(html, /<script type="module" src="\/assets\/block-estimate\.js"><\/script>/, rel);
    assert.match(html, /<link rel="stylesheet" href="\/assets\/block-estimate\.css">/, rel);
    assert.match(html, /addEventListener\('jte:valuation'/, `${rel}: valuation handoff`);
  }
});

test('block search has a real target and gives visitors without JavaScript a way to compare sales', () => {
  const html = read('neighbour-prices/index.html');
  const form = html.match(/<form id="block-search"[\s\S]*?<\/form>/)?.[0];
  assert.match(form, /id="npBlock"/);
  assert.match(form, /id="npStreet"/);
  assert.match(form, /<noscript>.*href="#block-example".*href="\/hdb-prices\/".*<\/noscript>/);
  assert.match(html, /id="block-example"/);
  assert.match(html, /<noscript><style>[\s\S]*?#block-search \.np-row,#block-search \.np-hint,#npForm\{display:none\}/);
});

test('the widget renders API data as text, keeps its figures labelled and tracks the funnel', () => {
  const js = read('assets/block-estimate.js');
  assert.doesNotMatch(js, /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/, 'API data must never be parsed as HTML');
  assert.match(js, /Not a valuation/);
  assert.doesNotMatch(js, /official records updated monthly/i);
  for (const event of ['estimate_search', 'estimate_shown', 'estimate_cta']) assert.match(js, new RegExp(`'${event}'`), event);
  assert.match(js, /new CustomEvent\('jte:valuation'/);
});

test('the content security policy admits the two data sources the widget calls', () => {
  const toml = read('netlify.toml');
  const csp = toml.match(/Content-Security-Policy-Report-Only\s*=\s*"([^"]+)"/)?.[1] || '';
  const connect = csp.match(/connect-src ([^;]+)/)?.[1] || '';
  assert.match(connect, /https:\/\/data\.gov\.sg/);
  assert.match(connect, /https:\/\/www\.onemap\.gov\.sg/);
});

test('the market line is a complete month, refreshed by the monthly workflow', () => {
  const pulse = JSON.parse(read('assets/market-pulse.json'));
  assert.match(pulse.month, /^\d{4}-\d{2}$/);
  assert.ok(Number.isInteger(pulse.deals) && pulse.deals >= 500, 'implausible monthly count');
  assert.ok(Number.isInteger(pulse.median) && pulse.median > 200000 && pulse.median < 2000000, 'implausible median');
  const flow = read('.github/workflows/refresh-estate-pages.yml');
  assert.match(flow, /node scripts\/generate-market-pulse\.mjs/);
  assert.match(flow, /git add hdb-prices\/ sitemap\.xml assets\/market-pulse\.json/);
  assert.deepEqual(pulseFor('2026-08', Array.from({ length: 501 }, (_, i) => ({ resale_price: String(500000 + i * 100) }))), {
    month: '2026-08', deals: 501, median: 525000, source: 'HDB Resale Flat Prices (d_8b84c4ee58e3cfc0ece0d773c8ca6abc) via data.gov.sg',
  });
  assert.throws(() => pulseFor('2026-08', [{ resale_price: '1' }]), /thin month/);
});

// WCAG 2.x relative luminance contrast, for the widget's colour tokens.
function contrast(fg, bg) {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

test('widget colour tokens meet WCAG AA in both themes', () => {
  const css = read('assets/block-estimate.css');
  assert.match(css, /\.jte-result\[hidden\]\{display:none\}/);
  // The generic dark theme sets the colour of links in main to the button
  // background. Manual searches render a link, unlike the postal button.
  assert.match(css, /\.jte a\.jte-primary\{[^}]*color:var\(--jte-on-accent\)/);
  const tokens = (selector) => Object.fromEntries(
    [...(css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{([^}]*)\\}`))?.[1] || '').matchAll(/--jte-([a-z-]+):(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
  );
  const light = tokens('.jte');
  const dark = tokens('html.jt-theme-dark .jte');
  for (const [name, t, grounds] of [
    ['light', light, [light.surface, '#f3f5f8', '#faf6ec']],
    ['dark', dark, [dark.surface, '#102447', '#07172f']],
  ]) {
    for (const ground of grounds) {
      for (const role of ['ink', 'muted', 'accent', 'error']) {
        assert.ok(contrast(t[role], ground) >= 4.5, `${name} ${role} ${t[role]} on ${ground}: ${contrast(t[role], ground).toFixed(2)}`);
      }
    }
    assert.ok(contrast(t['on-accent'], t.accent) >= 4.5, `${name} button text on accent`);
    assert.ok(contrast(t['on-accent'], t['accent-hover']) >= 4.5, `${name} button text on hover`);
  }
});

// The display:flex panel must honour the hidden state set by its toggle.
test('the cash-proceeds disclosure can collapse after being opened', () => {
  assert.match(read('assets/block-estimate.js'), /panel\.hidden = !open/);
  assert.match(read('assets/block-estimate.css'), /\.jte-proceeds\[hidden\]\{display:none\}/);
});

test('block search needs no postal API and cannot reuse an earlier postal code', async () => {
  const requests = [];
  const h = renderHarness(async addr => {
    requests.push([addr.block, addr.road]);
    return {block:[sale('2026-08',500000)],street:[]};
  });
  const submit = () => h.runLookup({preventDefault(){},currentTarget:h.nodes.get('block-search')});
  h.nodes.get('npPostal').value = '012345';
  h.nodes.get('npBlock').value = '123';
  h.nodes.get('npStreet').value = 'Test Road #04-23';
  await submit();
  assert.equal(requests.length,0);
  const street = h.nodes.get('npStreet');
  assert.equal(street.attributes['aria-invalid'], 'true');
  assert.equal(street.attributes['aria-describedby'], 'npError');
  assert.ok(street.parentElement.children.includes(h.nodes.get('npError')));
  h.nodes.get('npStreet').value = '  Test   Road  ';
  await submit();
  assert.equal(street.attributes['aria-invalid'], undefined);
  assert.equal(street.attributes['aria-describedby'], 'npStreetHint');
  assert.equal(h.nodes.get('npError').textContent, '');
  assert.deepEqual(requests,[['123','TEST ROAD']]);
  assert.deepEqual(h.handoffs,[[h.link,'']]);
  assert.equal(h.nodes.get('npAlert').hidden,true);
  assert.equal(h.nodes.get('npManualGo').disabled,false);
  assert.equal(h.nodes.get('resultsSub').textContent,'1 sale in this block.');
  assert.equal(h.link.href, '/valuation.html?propType=HDB#valForm');
});

test('the added method labels each control and keeps manual fields out of the fallback GET', () => {
  const js = read('assets/block-estimate.js').replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '');
  const context = {document:{createElement: tag=>{
    const node = new RenderNode(tag);
    node.addEventListener = (name, listener) => { node[name] = listener; };
    return node;
  }, querySelectorAll:()=>[]}};
  vm.runInNewContext(js + '\nglobalThis.enhance=addBlockMethod;', context);
  for (const id of ['estSellPostal','valEstimatePostal']) {
    const form = new RenderNode('form'), label = new RenderNode('label');
    label.className = 'jte-label';
    label.dataset = {};
    const postal = Object.assign(new RenderNode('input'), {id,dataset:{},value:'560640'});
    form.append(label, postal);
    const placement = [];
    form.before = () => placement.push('before');
    form.after = () => placement.push('after');
    form.prepend = n => form.children.unshift(n);
    const error = {};
    const alreadyTyping = id === 'estSellPostal';
    const modes = context.enhance(form, postal, error, alreadyTyping);
    if (alreadyTyping) {
      assert.deepEqual(placement,['after']);
      modes.change({target:{focus(){}}});
      assert.deepEqual(placement,['after','before']);
    } else {
      assert.deepEqual(placement,['before']);
    }
    assert.equal(postal.value,'560640');
    assert.equal(postal.dataset.jteFields, 'postal');
    assert.equal(label.dataset.jteFields, 'postal');
    assert.equal(postal.attributes['aria-describedby'], error.id);
    const radios = descend(modes).filter(n => n.tagName === 'input');
    const manual = form.querySelector('fieldset');
    assert.deepEqual(radios.map(n=>n.attributes['aria-controls']), [manual.attributes.id, id]);
    assert.ok('checked' in radios[0].attributes && !('checked' in radios[1].attributes));
    assert.ok('disabled' in manual.attributes && 'hidden' in manual.attributes);
    const inputs = descend(manual).filter(n=>n.tagName==='input');
    assert.equal(inputs.length,2);
    assert.ok(inputs.every(n=>!n.attributes.name && n.attributes['aria-describedby']===error.id));
    for(const group of [modes,manual]){
      const nodes = descend(group);
      assert.deepEqual(nodes.filter(n=>n.tagName==='label').map(n=>n.attributes.for),
        nodes.filter(n=>n.tagName==='input').map(n=>n.attributes.id));
    }
  }
});

test('the two-method lookup keeps its active fields and ignores a late reply from an earlier method', async () => {
  const block = {value:'640', setAttribute(){}};
  const street = {value:'Ang Mo Kio Avenue 6', setAttribute(){}};
  const postal = {id:'heroPostal', value:'', setAttribute(){}};
  const blockFields = {dataset:{jteFields:'block'}, disabled:true};
  const postalFields = {dataset:{jteFields:'postal'}};
  const mode = {value:'block'};
  const button = {}, error = {scrollIntoView(){}}, status = {}, result = {}, link = {};
  const methods = {
    querySelector: () => mode,
    addEventListener(name, fn) { this[name] = fn; },
  };
  const form = {
    querySelector(selector) {
      if (selector === 'input:enabled') return blockFields.disabled ? postal : block;
      if (selector === '.jte-street:enabled') return blockFields.disabled ? null : street;
      return { 'button[type="submit"]':button, '.jte-error':error, '.jte-status':status }[selector];
    },
    querySelectorAll: () => [blockFields, postalFields],
    addEventListener(name, fn) { this[name] = fn; },
  };
  const root = {
    dataset:{}, classList:{remove(){}},
    querySelector: key => ({'.jte-form':form, '[data-jte-methods]':methods, '.jte-result':result, '[data-jte-fallback]':link})[key],
  };
  let answerPostal, answerSales;
  const calls = [];
  const context = {
    ...core, document:{querySelectorAll:()=>[]}, window:{}, location:{hash:''},
    mockPostal: code => new Promise(resolve => { calls.push(code); answerPostal = resolve; }),
    fetchSales: addr => new Promise(resolve => { calls.push(addr.block); answerSales = resolve; }),
  };
  const js = read('assets/block-estimate.js').replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '');
  vm.runInNewContext(js + '\nlookupAddress = mockPostal; globalThis.install = mount;', context);
  context.install(root);
  const submit = () => form.submit({preventDefault(){}});
  assert.equal(methods.hidden, false);
  assert.equal(link.hidden, true);
  assert.equal(blockFields.disabled, false);
  assert.equal(postalFields.disabled, true);
  mode.value = 'postal';
  methods.change();
  assert.equal(blockFields.hidden, true);
  assert.equal(postalFields.hidden, false);
  postal.value = '560640';
  const first = submit();
  assert.equal(postal.readOnly, true);
  mode.value = 'block';
  methods.change();
  assert.equal(postal.readOnly, false);
  assert.equal(button.disabled, false);
  const second = submit();
  answerPostal({block:'OLD', road:'OTHER ROAD'});
  await first;
  assert.deepEqual(calls, ['560640','640']);
  assert.equal(button.disabled, true);
  assert.equal(street.readOnly, true);
  assert.match(status.textContent, /Looking up/);
  answerSales({block:[],street:[]});
  await second;
  assert.match(error.textContent, /No matching HDB sales/);
  assert.equal(result.hidden, true);
  assert.equal(button.disabled, false);
  assert.equal(street.readOnly, false);
  assert.equal(status.textContent, '');
});
