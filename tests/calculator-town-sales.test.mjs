import assert from 'node:assert/strict';
import test from 'node:test';
import { compareTownSales } from '../assets/calculator-town-sales.mjs';

const example = { dataset: { month: '2026-09', period: 'Sep 2026', min: '10' } };
const data = { to: '2026-09', sales: { '4-room': [
  { town: 'Yishun', slug: 'yishun', prices: [[500000, 10, 8], [520001, 9, 9]] },
  { town: 'Bedok', slug: 'bedok', prices: [[520000, 10, 5]] },
  { town: 'Woodlands', slug: 'woodlands', prices: [[520000, 13, 3]] },
  { town: null, slug: null, prices: [[480000, 2, 0]] },
] } };

function fixture(count = 44) {
  const option = { value: '4-room', textContent: '4-room', dataset: { count: String(count) } };
  const status = {};
  const rows = [];
  const body = {
    replaceChildren() { rows.length = 0; },
    insertRow() {
      const row = {};
      rows.push(row);
      return { append(th) { row.link = th.child; }, insertCell() { return row; } };
    },
  };
  const table = { tBodies: [body], caption: {} };
  const nodes = { select: { selectedOptions: [option] }, '#townSalesStatus': status, table };
  const dialog = {
    ownerDocument: { createElement: () => ({ append(child) { this.child = child; } }) },
    querySelector: selector => nodes[selector],
  };
  const run = (price, signal = new AbortController().signal) => compareTownSales(dialog, example, price, signal);
  return { status, rows, table, run };
}

test('discards a stale, incomplete, cancelled or unavailable response before rendering a town', async t => {
  const { status, rows, run } = fixture();
  const parts = [{ ok: false }, { ok: true, json: async () => ({ ...data, to: '2026-08' }) },
    { ok: true, json: async () => data }, { ok: true, json: async () => data }];
  t.mock.method(globalThis, 'fetch', async () => parts.shift());
  await assert.rejects(run('$520,000'), /Could not load/);
  await assert.rejects(run('$520,000'), /differ/);
  await assert.rejects(run('$520,000', AbortSignal.abort()), /cancelled/);
  await assert.rejects(fixture(43).run('$520,000'), /differ/);
  assert.equal(status.textContent, undefined);
  assert.deepEqual(rows, []);
});

test('only loads public data once, includes exact prices and anonymous totals and replaces out-of-budget results', async t => {
  const { status, rows, table, run } = fixture();
  const load = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => data }));
  await run('$520,000');
  assert.match(status.textContent, /35 of 44 4-room HDB flats sold for S\$520,000 or less across Singapore in the 12 months to Sep 2026/);
  assert.deepEqual(rows.map(row => [row.link.href, row.textContent]), [
    ['/hdb-prices/woodlands/#4-room', '13'], ['/hdb-prices/bedok/#4-room', '10'], ['/hdb-prices/yishun/#4-room', '10'],
  ]);
  assert.equal(table.hidden, false);
  assert.match(table.caption.textContent, /at least 10 sales/);
  await run('$519,999');
  assert.deepEqual(rows.map(row => row.link.textContent), ['Yishun']);
  await run('$480,000');
  assert.match(status.textContent, /2 of 44.*No town recorded 10/);
  assert.equal(table.hidden, true);
  assert.deepEqual(rows, []);
  await run('$479,999');
  assert.match(status.textContent, /^0 of 44/);
  assert.doesNotMatch(status.textContent, /No town/);
  assert.equal(load.mock.callCount(), 1);
  const [url, options] = load.mock.calls[0].arguments;
  assert.equal(url, '/hdb-prices/budget-sales.json');
  assert.deepEqual(options, { signal: options.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
});
