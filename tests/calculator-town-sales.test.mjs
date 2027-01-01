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
  const status = {}, coverage = {};
  const rows = [];
  const element = () => Object.assign(new EventTarget(), {
    children: [],
    append(child) { this.children.push(child); },
    replaceChildren(button) { this.textContent = button.textContent; this.button = button; },
    querySelector() { return this.button; },
    removeAttribute(key) { delete this[key]; },
    getAttribute(key) { return this[key]; },
    setAttribute(key, value) { this[key] = value; },
  });
  const ownerDocument = { createElement: element };
  const headings = ['matched', 'long'].map(rank =>
    Object.assign(element(), { dataset: { rank }, textContent: rank === 'matched' ? 'In budget' : '60+ yrs left' }));
  const body = {
    ownerDocument,
    replaceChildren(...content) { rows.splice(0, rows.length, ...content); },
    insertRow() {
      const row = element();
      row.cells = row.children;
      row.insertCell = () => { const cell = element(); row.append(cell); return cell; };
      rows.push(row);
      return row;
    },
  };
  const table = { tBodies: [body], caption: {}, querySelectorAll: () => headings };
  const nodes = { select: { selectedOptions: [option] }, '#townSalesStatus': status, '#townSalesCoverage': coverage, table };
  const dialog = {
    ownerDocument,
    querySelector: selector => nodes[selector],
  };
  const run = (price, signal = new AbortController().signal) => compareTownSales(dialog, example, price, signal);
  return { status, coverage, rows, table, run, headings };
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
  const { status, coverage, rows, table, run } = fixture();
  const load = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => data }));
  await run('$520,000');
  assert.match(status.textContent, /35 of 44 4-room HDB flats sold for S\$520,000 or less across Singapore in the 12 months to Sep 2026/);
  assert.deepEqual(rows.map(row => [row.cells[0].children[0].href, row.cells[1].textContent]), [
    ['/hdb-prices/woodlands/#4-room', '13'], ['/hdb-prices/bedok/#4-room', '10'], ['/hdb-prices/yishun/#4-room', '10'],
  ]);
  assert.match(status.textContent, /16 had at least 60 years left at sale/);
  assert.match(coverage.textContent, /33 of 35 sales, including 16 of 16 with 60\+ years left/);
  assert.deepEqual(rows.map(row => row.cells[2].textContent), ['3', '5', '8']);
  assert.equal(table.hidden, false);
  assert.match(table.caption.textContent, /at least 10 sales/);
  await run('$519,999');
  assert.deepEqual(rows.map(row => row.cells[0].children[0].textContent), ['Yishun']);
  await run('$480,000');
  assert.match(status.textContent, /2 of 44.*No town recorded 10/);
  assert.match(status.textContent, /None had 60 years.*lowest limit with at least 10 sales in one town was S\$500,000/);
  assert.equal(table.hidden, true);
  assert.equal(coverage.textContent, '');
  assert.deepEqual(rows, []);
  await run('$479,999');
  assert.match(status.textContent, /^0 of 44/);
  assert.doesNotMatch(status.textContent, /No town/);
  assert.match(status.textContent, /lowest limit with at least 10 sales in one town was S\$500,000/);
  assert.equal(load.mock.callCount(), 1);
  const [url, options] = load.mock.calls[0].arguments;
  assert.equal(url, '/hdb-prices/budget-sales.json');
  assert.deepEqual(options, { signal: options.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
});

test('in-budget ranks keep ties, respond to the lease column and reset on the next comparison', async t => {
  const { headings: [matched, long], rows, table, run } = fixture();
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => data }));
  const ranks = () => rows.map(row => row.cells[0].children.map(el => el.textContent));
  await run('520k');
  assert.deepEqual(ranks(), [['Woodlands', 'Rank 1'], ['Bedok', 'Joint rank 2'], ['Yishun', 'Joint rank 2']]);
  assert.equal(matched['aria-sort'], 'descending');
  long.button.dispatchEvent(new Event('click'));
  assert.deepEqual(ranks(), [['Yishun', 'Rank 1'], ['Bedok', 'Rank 2'], ['Woodlands', 'Rank 3']]);
  assert.equal(long['aria-sort'], 'descending');
  assert.equal(matched['aria-sort'], undefined);
  assert.match(table.caption.textContent, /60\+ years left among the towns shown/);
  long.button.dispatchEvent(new Event('click'));
  assert.equal(long['aria-sort'], 'ascending');
  assert.deepEqual(ranks()[0], ['Woodlands', 'Rank 3']);
  await run('500k');
  assert.deepEqual(ranks(), [['Yishun']]);
  assert.equal(long['aria-sort'], undefined);
  assert.doesNotMatch(table.caption.textContent, /Select a heading/);
  await run('520k');
  assert.equal(matched['aria-sort'], 'descending');
});
