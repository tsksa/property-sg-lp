import { priceCents } from './property-amount.mjs';
import { saleFilter } from './estate-sales.mjs';

const pageSize = 6;
const monthLabel = date => new Date(date + '-01T00:00:00Z').toLocaleDateString('en-SG', {
  month: 'short', year: 'numeric', timeZone: 'UTC',
});
const money = cents => '$' + (cents / 100).toLocaleString('en-SG', {
  minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2,
});

export function parseTownSales(data, { town, to, type, count }) {
  // A cached file from a different month must not contradict the page.
  if (!data || data.town !== town || data.to !== to || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to)) return null;
  const start = new Date(to + '-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth() - 11);
  if (data.from !== start.toISOString().slice(0, 7)) return null;
  const entries = data.sales?.[type];
  if (!Array.isArray(entries) || !Array.isArray(data.streets) || entries.length !== count || count < 1) return null;
  const rows = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 7) return null;
    const [month, block, index, floor, area, years, price] = entry;
    const street = data.streets[index];
    const cents = typeof price === 'number' && priceCents(String(price));
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < data.from || month > to ||
        typeof block !== 'string' || !/^\d+[a-z]?$/i.test(block) || !Number.isInteger(index) ||
        !Array.isArray(street) || street.length !== 2 || street.some(name => typeof name !== 'string' || !name.trim()) ||
        typeof floor !== 'string' || !/^\d+ to \d+$/.test(floor) || !Number.isFinite(area) || area <= 0 ||
        (years !== null && (!Number.isInteger(years) || years < 0)) || !cents) return null;
    rows.push({ month, block, raw: street[0], street: street[1], floor, area, years, cents });
  }
  return rows;
}

const leases = [
  ['any', 'Any', () => true],
  ['60plus', '60 or more', years => years >= 60],
  ['under60', 'Under 60', years => years < 60],
  ['60to79', '60 to 79', years => years >= 60 && years < 80],
  ['80plus', '80 or more', years => years >= 80],
];

export function searchTownSales(rows, { address = '', budget = '', order = 'newest', lease = 'any' } = {}) {
  const limit = budget.trim() ? priceCents(budget) : Infinity;
  if (limit === null) return null;
  const band = leases.find(([value]) => value === lease);
  if (!band) return [];
  const withinLease = band[2];
  const matches = saleFilter(address.replace(/\bc['’]wealth\b/gi, 'Commonwealth'));
  const selected = rows.filter(sale => sale.cents <= limit &&
    (lease === 'any' || (sale.years !== null && withinLease(sale.years))) &&
    matches(sale.block, sale.raw, sale.street));
  // The source is sorted by month. Keep that order for ties.
  if (order === 'low') selected.sort((a, b) => a.cents - b.cents);
  if (order === 'high') selected.sort((a, b) => b.cents - a.cents);
  return selected;
}

// As in the town's lease table, show a median only for five or more sales.
// Use the entire filtered set and round once to the nearest dollar.
export function matchedMedian(rows) {
  if (rows.length < 5) return null;
  const prices = rows.map(r => r.cents).sort((a, b) => a - b);
  const low = prices[Math.floor((prices.length - 1) / 2)];
  const high = prices[Math.floor(prices.length / 2)];
  return Number((BigInt(low) + BigInt(high) + 100n) / 200n);
}

// A missing or inconsistent optional comparison must not hide town-wide results.
export function stationSamples(mrt, type, rows) {
  const samples = new Map();
  if (mrt?.type !== type || !Array.isArray(mrt.stations) || mrt.stations.length < 2) return samples;
  const assigned = new Map();
  for (const entry of mrt.stations) {
    const { name, medianPrice, indices } = entry || {};
    if (typeof name !== 'string' || !/^[A-Za-z]+(?: [A-Za-z]+)*$/.test(name) || samples.has(name) ||
        !Array.isArray(indices) || indices.length < 10) return new Map();
    const blocks = new Set();
    const sales = [];
    let previous = -1;
    for (const i of indices) {
      if (!Number.isInteger(i) || i <= previous || i >= rows.length) return new Map();
      previous = i;
      const sale = rows[i];
      const key = sale.raw + '|' + sale.block;
      if (assigned.has(key) && assigned.get(key) !== name) return new Map();
      assigned.set(key, name);
      blocks.add(key);
      sales.push(sale);
    }
    if (blocks.size < 3 || matchedMedian(sales) !== medianPrice) return new Map();
    samples.set(name, sales);
  }
  return samples;
}

function node(tag, label, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (label) el.textContent = label;
  return el;
}

export function townSaleItem(sale) {
  const li = node('li');
  const line = node('div', '', 'ts-line');
  line.append(node('strong', `Blk ${sale.block} ${sale.street}`), node('strong', money(sale.cents)));
  const time = node('time', monthLabel(sale.month));
  time.dateTime = sale.month;
  const facts = node('p');
  facts.append(time, ` · ${sale.area} m² · Storeys ${sale.floor}`);
  if (sale.years !== null) facts.append(` · ${sale.years} years left at sale`);
  li.append(line, facts);
  return li;
}


function mount(panel, rows, data, type, samples) {
  const filters = node('div', '', 'ts-filters');
  filters.setAttribute('role', 'search');
  filters.setAttribute('aria-label', `${type} sales`);
  const field = (title, control) => {
    const label = node('label', title);
    label.append(control);
    filters.append(label);
    return control;
  };
  const budget = field('Maximum price (S$)', node('input'));
  budget.inputMode = 'decimal';
  budget.placeholder = 'e.g. 600,000';
  const address = field('Block or street', node('input'));
  address.type = 'search';
  address.spellcheck = false;
  address.maxLength = 80;
  address.placeholder = 'e.g. ' + rows[0].block;
  const lease = field('Years left on lease at sale', node('select'));
  for (const [value, title] of leases) lease.add(new Option(title, value));
  let station;
  if (samples.size) {
    station = field('MRT exit within 500 m', node('select'));
    station.add(new Option('All locations', ''));
    for (const name of samples.keys()) station.add(new Option(name, name));
    const method = node('a', 'How we matched blocks to MRT stations');
    method.href = '/hdb-prices/#mrt-method';
    const info = node('p', '', 'ts-distance');
    info.id = 'ts-distance-' + type;
    info.append('Distances are in a straight line. The walk can be longer. ', method, '.');
    station.setAttribute('aria-describedby', info.id);
    filters.append(info);
  }
  const order = field('Sort by', node('select'));
  for (const [value, title] of [['newest', 'Most recent'], ['low', 'Lowest price'], ['high', 'Highest price']]) {
    order.add(new Option(title, value));
  }
  const clear = node('button', 'Clear');
  clear.type = 'button';
  filters.append(clear);
  const status = node('p', '', 'ts-count');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  status.tabIndex = -1;
  status.id = 'ts-count-' + type;
  budget.setAttribute('aria-describedby', status.id);
  const list = node('ul');
  const pages = node('div', '', 'ts-pages');
  const prev = node('button', 'Previous');
  const next = node('button', 'Next');
  prev.type = next.type = 'button';
  pages.append(prev, next);
  const source = node('a', 'HDB resale records');
  source.href = 'https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view';
  const note = node('p', '', 'ts-note');
  note.append(source, `, ${monthLabel(data.from)} to ${monthLabel(data.to)}. Floor areas are approximate. These homes have sold.`);
  panel.replaceChildren(filters, status, list, pages, note);

  let page = 0;
  function render(index = 0) {
    const selected = station?.value;
    const matches = searchTownSales(selected ? samples.get(selected) : rows, {
      address: address.value, budget: budget.value, order: order.value, lease: lease.value,
    });
    page = index;
    const count = matches?.length || 0;
    const end = Math.min(page + pageSize, count);
    clear.disabled = !selected && !address.value && !budget.value && order.value === 'newest' && lease.value === 'any';
    list.hidden = !count;
    pages.hidden = count <= pageSize;
    prev.disabled = page === 0;
    next.disabled = end === count;
    if (!matches) {
      budget.setAttribute('aria-invalid', 'true');
      status.textContent = 'Enter a positive price, such as 600,000 or 600k.';
    } else {
      budget.removeAttribute('aria-invalid');
      const range = count > pageSize ? `${page + 1}–${end} of ` : '';
      const where = selected ? ` near ${selected} MRT` : '';
      status.textContent = count ? `${range}${count} ${count === 1 ? 'sale' : 'sales'}${where}`
        : `No matching sales${where}. Change or clear the filters.`;
      const median = matchedMedian(matches);
      if (median !== null) status.append(node('span', `Median of ${count} matching sales · $${median.toLocaleString('en-SG')}`, 'ts-median'));
    }
    list.replaceChildren(...(matches || []).slice(page, end).map(townSaleItem));
  }

  function showResults() {
    status.focus({ preventScroll: true });
    status.scrollIntoView({ block: 'start' });
  }
  for (const input of [address, budget]) {
    input.autocomplete = 'off';
    input.enterKeyHint = 'search';
    input.addEventListener('input', () => render());
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) showResults();
    });
  }
  function setFilters(cap, years) {
    address.value = '';
    budget.value = cap;
    lease.value = years;
    if (station) station.value = '';
    order.value = 'newest';
    render();
  }
  for (const select of [lease, order, station]) select?.addEventListener('change', () => render());
  clear.addEventListener('click', () => {
    setFilters('', 'any');
    budget.focus();
  });
  prev.addEventListener('click', () => { render(page - pageSize); showResults(); });
  next.addEventListener('click', () => { render(page + pageSize); showResults(); });
  render();
  return cap => setFilters(cap, '60plus');
}

// The directory and town data can be cached independently. Only display a
// sample that explains both counts in the selected row for the same period.
export function salesWithinBudget(data, { row, month, type, limit, longOnly }) {
  const rows = parseTownSales(data, { town: row.slug, to: month, type, count: row.total });
  if (!rows || !Number.isFinite(limit) || limit <= 0) return null;
  const matches = searchTownSales(rows, { budget: String(limit) });
  if (!matches || matches.length !== row.matched) return null;
  const longer = searchTownSales(matches, { lease: '60plus' });
  if (longer.length !== row.long) return null;
  return longOnly ? longer : matches;
}

export async function loadTown(town) {
  if (!/^[a-z0-9-]+$/.test(town)) throw new Error('Invalid town');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`/hdb-prices/${town}/sales.json`, {
      signal: controller.signal, cache: 'no-cache',
    });
    if (!response.ok) throw new Error('Sales unavailable');
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Narrow tables use the published column headers as visual labels. Keep the
// original headers and table roles when CSS changes how rows are displayed.
export function labelTownTable(table) {
  const head = table.tHead;
  if (head?.rows.length !== 1 || table.tBodies.length !== 1 || table.tFoot) return;
  const columns = Array.from(head.rows[0].cells);
  const labels = columns.map(cell => cell.textContent.trim());
  const body = table.tBodies[0];
  const rows = Array.from(body.rows);
  if (!columns.length || !rows.length || labels.some(label => !label)) return;
  if (columns.some(cell => cell.tagName !== 'TH' || cell.colSpan !== 1 || cell.rowSpan !== 1)) return;
  if (rows.some(row => row.cells.length !== labels.length ||
    Array.from(row.cells).some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1))) return;

  table.setAttribute('role', 'table');
  head.setAttribute('role', 'rowgroup');
  head.rows[0].setAttribute('role', 'row');
  for (const cell of columns) {
    cell.scope = 'col';
    cell.setAttribute('role', 'columnheader');
  }
  body.setAttribute('role', 'rowgroup');
  for (const row of rows) {
    row.setAttribute('role', 'row');
    for (const cell of row.cells) {
      cell.setAttribute('role', cell.tagName === 'TH' ? 'rowheader' : 'cell');
      cell.dataset.tsLabel = labels[cell.cellIndex];
    }
  }
  table.classList.add('ts-labelled');
}

export function isTownPage(town, pathname) {
  if (typeof town !== 'string' || !/^[a-z0-9-]+$/.test(town)) return false;
  const path = `/hdb-prices/${town}`;
  return [path, path + '/', path + '/index.html'].includes(pathname);
}

function setup({ town, to, counts }) {
  if (!isTownPage(town, location.pathname)) return;
  document.querySelectorAll('main .tbl > table').forEach(labelTownTable);
  let request;
  for (const pair of counts.split(',')) {
    const [type, size] = pair.split(':');
    const count = Number(size);
    const section = document.getElementById(type);
    const intro = section?.querySelector('p');
    if (section?.dataset.est !== 'type' || !intro || !Number.isInteger(count) || count <= 0) continue;
    const details = node('details', '', 'town-sales');
    const name = type === 'executive' ? 'Executive' : type;
    const nearMrt = section.querySelector('a[href^="/hdb-prices/#mrt-"]');
    const title = hasMrt => `Search ${count} ${name} sales by ${hasMrt ? 'price, street, lease or MRT' : 'price, street or lease'}`;
    const summary = node('summary', title(nearMrt));
    const panel = node('div', '', 'ts-body');
    details.append(summary, panel);
    intro.after(details);
    let loading = false;
    let applyExample;
    const example = document.querySelector(`[data-ts-budget][data-ts-types~="${type}"]`);
    let pendingBudget;
    if (example) {
      const parent = example.parentElement;
      let actions = parent.querySelector('.ts-examples');
      if (!actions) {
        actions = node('span', '', 'ts-examples');
        parent.append(actions);
      }
      const button = node('button', `See ${type} sales`, 'ts-example');
      button.type = 'button';
      button.addEventListener('click', () => {
        const cap = Number(example.dataset.tsBudget).toLocaleString('en-SG');
        if (applyExample) applyExample(cap);
        else pendingBudget = cap;
        details.open = true;
        summary.focus({ preventScroll: true });
        summary.scrollIntoView({ block: 'start' });
        open();
      });
      actions.append(button);
    }
    async function open() {
      if (!details.open || loading || applyExample) return;
      loading = true;
      const progress = node('p', 'Loading registered sales…');
      progress.setAttribute('role', 'status');
      panel.replaceChildren(progress);
      const shared = request ||= loadTown(town);
      try {
        const data = await shared;
        const rows = parseTownSales(data, { town, to, type, count });
        if (!rows) throw new Error('Sales do not match this page');
        const samples = stationSamples(data.mrt, type, rows);
        summary.textContent = title(samples.size);
        applyExample = mount(panel, rows, data, type, samples);
        if (pendingBudget) applyExample(pendingBudget);
        details.removeEventListener('toggle', open);
      } catch {
        summary.textContent = title(false);
        if (request === shared) request = null;
        const retry = node('button', 'Try again');
        retry.type = 'button';
        retry.addEventListener('click', () => { summary.focus(); open(); });
        progress.textContent = 'The full sales list is unavailable. You can still use the tables below.';
        panel.append(retry);
      } finally {
        loading = false;
      }
    }
    details.addEventListener('toggle', open);
  }
}

if (typeof document !== 'undefined') {
  const script = document.querySelector('script[data-town][data-to][data-counts]');
  if (script) setup(script.dataset);
}
