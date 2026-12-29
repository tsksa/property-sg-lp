import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { summariseProject } = require('../netlify/functions/lib/era-launches.js');
const script = fs.readFileSync(new URL('../new-launches/project-live.js', import.meta.url), 'utf8');

function node(text = '') {
  return {
    textContent: text, hidden: false, style: {}, children: [], attributes: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    classList: { values: new Set(), add(value) { this.values.add(value); } },
    appendChild(child) { this.children.push(child); this.textContent += child.textContent; },
  };
}
function setup(fetchImpl) {
  const rows = new Map(['Sold out', 'Available', 'Unknown', 'Awaiting price'].map((type) => {
    const row = node();
    Object.defineProperty(row, 'cells', { get: () => Object.fromEntries(row.children.map(cell => [cell.attributes['data-live'], cell])) });
    row.getAttribute = () => type;
    row.querySelector = (selector) => row.cells[selector.match(/data-live="([^"]+)"/)[1]];
    return [type, row];
  }));
  const summary = node(); summary.hidden = true;
  const header = node(); const footer = node();
  const caption = node();
  const table = { querySelector: selector => ({ 'thead tr': header, 'tfoot tr': footer })[selector], createCaption: () => caption };
  header.querySelector = () => header.children.find(cell => 'data-live' in cell.attributes);
  const status = node("Live prices load here; ask Joe for today's price list.");
  const section = node();
  section.getAttribute = key => ({ 'data-slug': 'pinery-residences', 'data-home-count': '588' })[key];
  section.querySelectorAll = () => [...rows.values()];
  section.querySelector = (selector) => ({
    '.project-unitmix-table': table,
    '[data-live-summary]': summary, '[data-live-status]': status,
  })[selector];
  const requests = [];
  const fetch = (...args) => { requests.push(args); return fetchImpl(...args); };
  vm.runInNewContext(script, {
    window: { fetch }, fetch, Intl, Date,
    document: { title: 'Pinery Residences', querySelector: () => section, createElement: () => node(), createTextNode: node },
  });
  return {
    rows, summary, status, header, footer, caption, section, requests,
    get totals() {
      return Object.fromEntries(summary.children.filter(n => n.className === 'project-live-stat')
        .map(n => [n.children[0].attributes['data-live-total'], n.children[0]]));
    },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
function liveData({ available = 35, mix } = {}) {
  const summary = summariseProject({
    id: 123, launchDate: '2026-01-01',
    unitSummary: { numberOfUnits: 588, numberOfSoldUnits: 588 - available, numberOfAvailableUnits: available },
    unitMix: mix || [
      { unitType: 'Sold out', numberOfAvailableUnits: null, minPrice: 1486000, minPsf: 2340 },
      { unitType: 'Available', numberOfAvailableUnits: 35, minPrice: 2842000, maxPrice: 3100000, minPsf: 2378, maxPsf: 2784 },
    ],
  }, { now: new Date('2026-10-22T12:00:00Z') });
  return { ...summary, slug: 'pinery-residences', source: { url: summary.detailUrl }, fetchedAt: '2026-10-22T12:00:00Z' };
}
const response = (data) => ({ ok: true, json: async () => data });

test('delayed live prices leave static fallback intact, then show only available prices', async () => {
  let resolve;
  const ui = setup(() => new Promise((done) => { resolve = done; }));
  assert.equal(ui.summary.hidden, true);
  assert.equal(ui.header.children.length, 0);
  assert.equal(ui.summary.children.length, 0);
  assert.equal(ui.footer.children.length, 0);
  assert.equal(ui.rows.get('Available').children.length, 0);
  assert.match(ui.status.textContent, /ask Joe/);
  resolve(response(liveData()));
  await settle();
  assert.equal(ui.summary.hidden, false);
  assert.match(ui.caption.textContent, /Scroll across for prices and availability/);
  assert.deepEqual(ui.summary.children.slice(0, 4).map(stat => stat.children[1].textContent),
    ['sold', 'units left', 'available units from', 'available units psf']);
  assert.deepEqual(ui.header.children.map(th => th.textContent), ['From', 'PSF', 'Available']);
  assert.ok(ui.header.children.every(th => th.scope === 'col'));
  assert.equal(ui.footer.children[0].colSpan, 3);
  for (const row of ui.rows.values()) assert.deepEqual(Object.keys(row.cells), ['price', 'psf', 'available']);
  assert.equal(ui.rows.get('Unknown').cells.available.textContent, 'Unconfirmed');
  assert.equal(ui.summary.children[4].children[0].style.width, '94%');
  assert.equal(ui.status.children.at(-2).attributes['data-cta-location'], 'launch_unit_mix');
  assert.equal(ui.totals.from.textContent, '$2.842m');
  assert.equal(ui.totals.psf.textContent, '$2,378–2,784');
  assert.equal(ui.totals.available.textContent, '35 of 588');
  assert.equal(ui.rows.get('Sold out').cells.price.textContent, 'Sold out');
  assert.equal(ui.rows.get('Available').cells.price.textContent, '$2.842m');
  assert.match(ui.status.textContent, /22 Oct 2026/);
  assert.equal(ui.requests.length, 1);
});

test('an agency count that includes other units cannot replace the residential figures', async () => {
  const data = liveData();
  data.totals.units += 4;
  const ui = setup(async () => response(data));
  await settle();
  assert.equal(ui.summary.hidden, true);
  assert.equal(ui.rows.get('Available').children.length, 0);
  assert.equal(ui.section.classList.values.has('is-live'), false);
  assert.match(ui.status.textContent, /ask Joe/);
});

test('cached unit tables with existing price cells do not gain duplicate columns', async () => {
  const ui = setup(async () => response(liveData()));
  for (const key of ['price', 'psf', 'available']) {
    const th = node(key);
    th.setAttribute('data-live', '');
    ui.header.appendChild(th);
    for (const row of ui.rows.values()) {
      const td = node('—');
      td.setAttribute('data-live', key);
      row.appendChild(td);
    }
  }
  await settle();
  assert.equal(ui.header.children.length, 3);
  for (const row of ui.rows.values()) assert.equal(row.children.length, 3);
  assert.equal(ui.rows.get('Available').cells.price.textContent, '$2.842m');
  assert.equal(ui.rows.get('Sold out').cells.price.textContent, 'Sold out');
});

test('unknown row availability never displays its launch price as purchasable stock', async () => {
  const ui = setup(async () => response(liveData({ mix: [
    { unitType: 'Unknown', numberOfAvailableUnits: null, minPrice: 1486000, minPsf: 2340 },
    { unitType: 'Available', numberOfAvailableUnits: 20, minPrice: 2842000, minPsf: 2378 },
  ] })));
  await settle();
  assert.equal(ui.rows.get('Unknown').cells.price.textContent, 'Confirm');
  assert.equal(ui.rows.get('Unknown').cells.available.textContent, 'Unconfirmed');
  assert.equal(ui.rows.get('Unknown').cells.psf.textContent, '—');
  assert.equal(ui.rows.get('Unknown').classList.values.has('is-sold-out'), false);
  assert.equal(ui.totals.from.textContent, '$2.842m');
});

test('unknown or unpriced available inventory shows a confirmation state rather than a minimum', async () => {
  for (const mix of [
    [{ unitType: 'Unknown', numberOfAvailableUnits: null, minPrice: 1486000, minPsf: 2340 }],
    [{ unitType: 'Sold out', numberOfAvailableUnits: 0, minPrice: 1486000, minPsf: 2340 },
      { unitType: 'Awaiting price', numberOfAvailableUnits: 35, minPrice: null, minPsf: null }],
  ]) {
    const ui = setup(async () => response(liveData({ mix })));
    await settle();
    assert.equal(ui.totals.from.textContent, 'Confirm price');
    assert.equal(ui.totals.psf.textContent, '—');
    assert.match(ui.status.textContent, /starting price for confirmed available units is not listed/);
  }
});

test('a fully sold-out response does not advertise its historical starting price', async () => {
  const ui = setup(async () => response(liveData({ available: 0, mix: [
    { unitType: 'Sold out', numberOfAvailableUnits: null, minPrice: 1486000, minPsf: 2340 },
  ] })));
  await settle();
  assert.equal(ui.totals.from.textContent, 'Sold out');
  assert.equal(ui.totals.psf.textContent, '—');
  assert.match(ui.status.textContent, /No units are listed as available/);
});

test('HTTP, network, malformed and non-live responses preserve the static fallback', async () => {
  for (const fetchImpl of [
    async () => ({ ok: false }),
    async () => { throw new Error('offline'); },
    async () => ({ ok: true, json: async () => { throw new Error('invalid JSON'); } }),
    async () => response({ live: false }),
    async () => response({ live: true, totals: {}, mix: [] }),
    async () => response({ ...liveData(), slug: 'another-project' }),
    async () => response({ ...liveData(), fetchedAt: 'invalid' }),
    async () => response({ ...liveData(), totals: { ...liveData().totals, soldPercent: null } }),
    async () => response({ ...liveData(), totals: { ...liveData().totals, available: -1 } }),
    async () => response({ ...liveData(), mix: [{ type: 'Unknown', available: -1 }] }),
    async () => response({ ...liveData(), mix: [{ type: 'Unknown', available: 36 }] }),
  ]) {
    const ui = setup(fetchImpl);
    await settle();
    assert.equal(ui.summary.hidden, true);
    assert.equal(ui.header.children.length, 0);
    assert.equal(ui.summary.children.length, 0);
    assert.equal(ui.rows.get('Available').children.length, 0);
    assert.equal(ui.section.classList.values.has('is-live'), false);
    assert.match(ui.status.textContent, /ask Joe/);
  }
});
