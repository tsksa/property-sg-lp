import { priceCents } from './property-amount.mjs';
import { formatPrice, leaseHint, matchedLease, matchedMedian, saleFilter } from './estate-sales.mjs';

export { matchedMedian };

const pageSize = 6;
const flatName = type => type === 'executive' ? 'Executive' : type;

// Match the printed table. The records already have a validated YYYY-MM
// and integer cents, so opening a list needs no date or currency formatter.
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(date) {
  const [year, month] = date.split('-');
  return `${months[Number(month) - 1]} ${year}`;
}

function money(cents) {
  const tail = cents % 100;
  return '$' + formatPrice(Math.floor(cents / 100)) + (tail ? '.' + String(tail).padStart(2, '0') : '');
}

const validStreet = street => Array.isArray(street) && street.length === 2 &&
  street.every(name => typeof name === 'string' && name.trim());

export function parseTownSales(data, { town, to, type, count }) {
  // A cached file from a different month must not contradict the page.
  if (!data || data.town !== town || data.to !== to || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to)) return null;
  if (data.from !== firstMonth(to, 12)) return null;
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
        !validStreet(street) ||
        typeof floor !== 'string' || !/^\d+ to \d+$/.test(floor) || !Number.isFinite(area) || area <= 0 ||
        (years !== null && (!Number.isInteger(years) || years < 0)) || !cents) return null;
    const [from, through] = floor.split(' to ').map(Number);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(through) || from < 1 || from > through) return null;
    rows.push({ month, block, raw: street[0], street: street[1], floor, area, years, cents });
  }
  // The model breakdown is optional. A stale or incomplete list must
  // never hide otherwise valid sales or mislabel part of the sample.
  const { names, indexes } = data.models?.[type] || {};
  if (Array.isArray(names) && names.every(name => typeof name === 'string' && name.trim()) &&
      Array.isArray(indexes) && indexes.length === rows.length &&
      indexes.every(i => Number.isInteger(i) && i >= 0 && i < names.length)) {
    rows.forEach((row, i) => { row.model = names[indexes[i]]; });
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

// HDB gives a storey range, not an exact floor. Count only ranges that
// lie entirely at or above the selected minimum.
const firstStorey = row => parseInt(row.floor, 10);
const streetNames = rows => new Map(rows.map(sale => [sale.raw, sale.street]));

export function searchTownSales(rows, filters) {
  return townSelection(rows, filters)?.sales ?? null;
}

// Compare against the same homes before applying the price ceiling.
// The caller has already restricted the sample to the chosen period and MRT.
function townSelection(rows, {
  address = '', streets, budget = '', order = 'newest', lease = 'any', model = '', minArea = 0, minStorey = 0,
} = {}) {
  const limit = budget.trim() ? priceCents(budget) : Infinity;
  if (limit === null) return null;
  const band = leases.find(([value]) => value === lease);
  if (!band || !Number.isFinite(minArea) || minArea < 0 || !Number.isSafeInteger(minStorey) || minStorey < 0) {
    return { sales: [], total: 0, limit };
  }
  const withinLease = band[2];
  const names = address.trim() ? streets ?? streetNames(rows) : undefined;
  const matches = saleFilter(address.replace(/\bc['’]wealth\b/gi, 'Commonwealth'), names);
  const comparable = rows.filter(sale =>
    (!model || sale.model === model) &&
    (!minArea || sale.area >= minArea) && (!minStorey || firstStorey(sale) >= minStorey) &&
    (lease === 'any' || (sale.years !== null && withinLease(sale.years))) &&
    matches(sale.block, sale.raw, sale.street));
  const selected = limit === Infinity ? comparable : comparable.filter(sale => sale.cents <= limit);
  // Offer a price only when the limit alone rules out every matching sale.
  const lowest = !selected.length && comparable.length
    ? comparable.reduce((min, sale) => Math.min(min, sale.cents), Infinity) : null;
  // The source is sorted by month. Keep that order for ties.
  if (order === 'low') selected.sort((a, b) => a.cents - b.cents);
  if (order === 'high') selected.sort((a, b) => b.cents - a.cents);
  return { sales: selected, comparable, total: comparable.length, limit, lowest };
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

// The page and the sales file can be cached separately. Check the counts
// even for a station where the shortcut opens the lowest prices instead.
export function matchesStationBudget(samples, { name, limit, total, within, median, lowest }) {
  const sales = samples.get(name);
  const cents = priceCents(String(limit));
  return !!cents && sales?.length === total && total >= 10 && matchedMedian(sales) === median &&
    Math.min(...sales.map(r => r.cents)) === priceCents(String(lowest)) &&
    sales.filter(r => r.cents <= cents).length === within;
}

function middle(rows, key) {
  const values = rows.map(r => r[key]).sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

// The denominator covers the selected leases before the budget is applied.
// The sales file and the comparison can be cached independently.
export function matchesAnnualBudget(rows, { limit, total, within, median, area, lease, band, street, streetSales }) {
  if (band) {
    if (!['under60', '60plus'].includes(band) || rows.some(r => r.years === null)) return false;
    rows = searchTownSales(rows, { lease: band });
  }
  const cents = priceCents(String(limit));
  if (!cents || total !== rows.length || within < 10) return false;
  const selected = rows.filter(r => r.cents <= cents);
  if (selected.length !== within || matchedMedian(selected) !== median || selected.some(r => r.years === null)) return false;
  if (street && selected.filter(r => r.street === street).length !== streetSales) return false;
  return Math.round(middle(selected, 'area') * 10) / 10 === area && middle(selected, 'years') === lease;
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
  if (sale.model) facts.append(` · ${sale.model}`);
  li.append(line, facts);
  return li;
}


// The top table shows a recent window alongside the full year. Use the
// published month (not today's date), and check the count and price before
// presenting any rows as the evidence for a particular cell.
export function comparisonSales(rows, to, { months, count, median, limit, within, area }) {
  if (![1, 3, 6, 12].includes(months) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to) || count < 10) return null;
  const from = firstMonth(to, months);
  const sales = rows.filter(r => r.month >= from && r.month <= to);
  if (sales.length !== count || matchedMedian(sales) !== median) return null;
  if (limit === undefined) return sales;
  // Verify the full period first, then the subset described below the table.
  const cents = priceCents(String(limit));
  if (months !== 3 || !cents || within < 10 || !(area > 0)) return null;
  const matches = sales.filter(r => r.cents <= cents);
  if (matches.length !== within || Math.round(middle(matches, 'area') * 10) / 10 !== area) return null;
  return matches;
}

function firstMonth(to, months) {
  const date = new Date(to + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() - months + 1);
  return date.toISOString().slice(0, 7);
}

function tableButtons(table, selector, type, show, ranked = false) {
  const row = table?.querySelector(selector)?.closest('tr');
  const periods = [];
  if (!row) return periods;
  for (const cell of Array.from(row.cells).slice(1)) {
    const header = table.tHead?.rows[0]?.cells[cell.cellIndex]?.textContent.trim();
    const months = Number(header?.match(/^(3|6|12) months$/)?.[1]);
    const caption = cell.lastChild?.nodeValue?.trim();
    const sales = caption?.match(/^(\d{1,3}(?:,\d{3})+|\d+) sales$/)?.[1];
    const count = Number(sales?.replaceAll(',', ''));
    // Ranked cells add a line for the place between the price and sale count.
    const place = ranked && cell.childNodes[2]?.nodeValue;
    if (ranked && (cell.childNodes.length !== 5 || cell.childNodes[1].nodeName !== 'BR' ||
        cell.childNodes[3].nodeName !== 'BR' || !/^(?:Joint rank|Rank) \d+ of \d+$/.test(place))) continue;
    const price = ranked ? cell.firstChild.nodeValue : cell.querySelector('b')?.textContent;
    const cents = price && priceCents(price);
    // A suppressed median or an unfamiliar layout stays plain text.
    if (!months || !count || count < 10 || !cents || cents % 100) continue;
    const button = node('button', '', 'ts-comparison');
    button.type = 'button';
    const label = place ? `${price} ${place} ${caption}` : `${price} ${caption}`;
    button.setAttribute('aria-label', `${label} · View ${flatName(type)} flat sales over ${header}`);
    button.append(node('b', price));
    if (place) button.append(node('br'), place);
    button.append(' ', node('span', caption));
    const comparison = { months, count, median: cents / 100, ranked, button };
    periods.push(comparison);
    button.addEventListener('click', () => show({ comparison }));
    cell.replaceChildren(button);
  }
  return periods;
}

function priceButtons(type, to, show) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(to)) return [];
  const periods = tableButtons(document.querySelector('#medians table.mini'), `th a[href="#${type}"]`, type, show);
  const figure = document.querySelector(`[data-ts-recent] strong[data-ts-flat="${type}"]`);
  const recent = periods.find(p => p.months === 3);
  if (figure && recent) {
    const label = figure.textContent.trim();
    const counts = label.match(/^(\d+) of (\d+)$/);
    const limit = Number(figure.closest('[data-ts-recent]').dataset.tsRecent);
    const area = Number(figure.dataset.tsArea);
    const within = counts && Number(counts[1]);
    if (counts && Number(counts[2]) === recent.count && within >= 10 && within <= recent.count &&
        Number.isSafeInteger(limit) && limit > 0 && Number.isFinite(area) && area > 0) {
      const button = node('button', '', 'ts-comparison');
      button.type = 'button';
      button.setAttribute('aria-label', `${label} · View ${type} sales at $${formatPrice(limit)} or less over 3 months`);
      button.append(node('span', label));
      const comparison = { ...recent, limit, within, area, button };
      periods.push(comparison);
      button.addEventListener('click', () => show({ comparison }));
      figure.replaceChildren(button);
    }
  }
  return periods;
}

function annualBudgetButton(head, type, show) {
  const box = head.closest('[data-ts-ceiling]');
  const { tsTotal, tsWithin, tsMedian, tsArea, tsLease } = head.dataset;
  const { tsBand, tsStreet, tsStreetSales } = head.dataset;
  const annual = {
    limit: Number(box.dataset.tsCeiling), total: Number(tsTotal), within: Number(tsWithin),
    median: Number(tsMedian), area: Number(tsArea), lease: Number(tsLease),
    band: tsBand, street: tsStreet, streetSales: Number(tsStreetSales),
  };
  let group = box.querySelector('.ts-examples');
  if (!group) {
    group = node('div', '', 'ts-examples');
    box.append(group);
  }
  const label = tsBand ? `See ${annual.within} sales · ${head.textContent.toLowerCase()} years left`
    : `See ${annual.within} ${type} sales`;
  const button = node('button', label, 'ts-example');
  button.type = 'button';
  button.addEventListener('click', () => show({ annual, button }));
  group.append(button);
}

function stationButtons(section, show) {
  const note = section.querySelector('[data-ts-limit]');
  if (!note) return;
  const limit = Number(note.dataset.tsLimit);
  const actions = node('span', '', 'ts-examples');
  for (const sample of note.querySelectorAll('[data-ts-station]')) {
    const { tsStation: name, tsTotal, tsWithin, tsMedian, tsLow } = sample.dataset;
    const total = Number(tsTotal), within = Number(tsWithin);
    const near = { name, limit, total, within, median: Number(tsMedian), lowest: Number(tsLow) };
    const caption = within
      ? `See ${within} ${within === 1 ? 'sale' : 'sales'} near ${name} MRT`
      : `See all ${total} near ${name} MRT, lowest first`;
    const button = node('button', caption, 'ts-example');
    button.type = 'button';
    button.addEventListener('click', () => show({ near, button }));
    actions.append(button);
  }
  note.append(actions);
}

function recentWindows(verified, to) {
  // A town can show a six-month summary and a three-month rank.
  // Offer each verified window once, even when both tables use it.
  const windows = new Map();
  for (const p of verified) {
    if (p.months < 12 && !p.limit) windows.set(firstMonth(to, p.months), p);
  }
  return windows;
}

function mount(panel, rows, data, type, samples, periods, space, heading, saved) {
  // A street can have sales in another flat type only. Keep its name so
  // the search can return zero instead of picking a similarly named road.
  const streets = data.streets.filter(validStreet);
  const filters = node('div', '', 'ts-filters');
  filters.setAttribute('role', 'search');
  filters.setAttribute('aria-label', `${type} sales`);
  const field = (title, control, caption) => {
    const label = node('label', title);
    label.append(control);
    if (caption) label.append(caption);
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
  // Keep the options stable when the price, lease or period changes.
  function minimum(title, name, values, unit) {
    const control = field(title, node('select', '', name));
    control.add(new Option('Any', ''));
    const choices = new Set(values.filter(n => Number.isFinite(n) && n > 0));
    for (const n of [...choices].sort((a, b) => a - b)) control.add(new Option(n + unit, String(n)));
    return control;
  }
  const area = minimum('Minimum area', 'ts-area', [...rows.map(r => r.area), space?.minArea], ' m²');
  const storey = minimum('Minimum storey', 'ts-storey', [...rows.map(firstStorey), space?.minStorey], '');
  const models = [...new Set(rows.map(r => r.model))];
  let model, caption;
  if (models.length > 1) {
    // A native select clips names like Premium Apartment Loft at large
    // text sizes. Let the visible name wrap, keeping the native control.
    caption = node('span', '', 'ts-model-name');
    caption.setAttribute('aria-hidden', 'true');
    model = field('Flat model', node('select', '', 'ts-model'), caption);
    model.add(new Option('All models', ''));
    for (const name of models.sort()) model.add(new Option(name, name));
  }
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
  const verified = new Set(periods.filter(p => comparisonSales(rows, data.to, p)));
  const windows = recentWindows(verified, data.to);
  let period;
  if (windows.size) {
    period = field('Registration period', node('select', '', 'ts-period'));
    period.add(new Option('12 months', data.from));
    for (const [from, { months }] of windows) {
      period.add(new Option(`${months} months`, from));
    }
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
  const useLowest = node('button', '', 'ts-lowest');
  useLowest.type = 'button';
  useLowest.addEventListener('click', () => {
    budget.value = useLowest.value;
    render();
    showResults();
  });
  const clearLease = node('button', 'Clear lease filter', 'ts-lease-reset');
  clearLease.type = 'button';
  clearLease.addEventListener('click', () => {
    lease.value = 'any';
    render();
    showResults();
  });
  const list = node('ul');
  const pages = node('div', '', 'ts-pages');
  const prev = node('button', 'Previous');
  const next = node('button', 'Next');
  prev.type = next.type = 'button';
  pages.append(prev, next);
  const source = node('a', 'HDB resale records');
  source.href = 'https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view';
  const compare = node('a', 'Compare two asking prices', 'ts-compare');
  compare.href = '/buy/#compare-listings';
  let comparing = false;
  compare.addEventListener('click', event => {
    comparing = !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  });
  const note = node('p', '', 'ts-note');
  const tools = node('div', '', 'ts-tools');
  const back = node('button', 'Back to comparison', 'ts-back');
  const toggle = node('button', 'Filter and sort', 'ts-toggle');
  back.type = toggle.type = 'button';
  tools.hidden = true;
  filters.id = 'ts-filters-' + type;
  toggle.setAttribute('aria-controls', filters.id);
  function expand(show) {
    filters.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.textContent = show ? 'Hide filters' : 'Filter and sort';
  }
  toggle.addEventListener('click', () => expand(filters.hidden));
  tools.append(toggle, back);
  panel.replaceChildren(tools, filters, status, useLowest, clearLease, list, pages, note);

  let page = 0, current = false, comparingPeriod = false;
  function render(index = 0) {
    if (model) caption.textContent = model.selectedOptions[0].text;
    const selected = station?.value;
    const from = period?.value || data.from;
    const full = from === data.from;
    const recent = windows.get(from);
    const periodTitle = full && !comparingPeriod ? ''
      : `${flatName(type)} · ${recent?.count ?? rows.length} sales over ${recent?.months ?? 12} months`;
    heading(selected ? `${flatName(type)} near ${selected} MRT` : periodTitle);
    const local = selected ? samples.get(selected) : rows;
    const sample = full ? local : local.filter(r => r.month >= from);
    const criteria = {
      address: address.value, streets, budget: budget.value, order: order.value, lease: lease.value,
      minArea: Number(area.value), minStorey: Number(storey.value), model: model?.value,
    };
    const selection = townSelection(sample, criteria);
    note.replaceChildren(source, `, ${monthLabel(from)} to ${monthLabel(data.to)}. Floor areas are approximate. These homes have sold. `, compare);
    current = true;
    const matches = selection?.sales;
    const count = matches?.length || 0;
    page = Number.isInteger(index) && index > 0 && index < count && index % pageSize === 0 ? index : 0;
    const end = Math.min(page + pageSize, count);
    clear.disabled = full && !selected && !model?.value && !address.value && !budget.value && !area.value && !storey.value &&
      order.value === 'newest' && lease.value === 'any';
    list.hidden = !count;
    useLowest.hidden = !selection?.lowest;
    clearLease.hidden = true;
    pages.hidden = count <= pageSize;
    prev.disabled = page === 0;
    next.disabled = end === count;
    if (!matches) {
      budget.setAttribute('aria-invalid', 'true');
      status.textContent = 'Enter a positive price, such as 600,000 or 600k.';
    } else {
      budget.removeAttribute('aria-invalid');
      const range = count > pageSize ? `${page + 1}–${end}` : '';
      const where = selected ? ` near ${selected} MRT` : '';
      const capped = Number.isFinite(selection.limit) && selection.total > 0;
      if (capped) {
        const price = money(selection.limit);
        status.textContent = selection.total === 1
          ? `The only sale${where} was ${count ? 'at or below' : 'above'} ${price}.`
          : `${count} of ${selection.total} sales${where} at ${price} or less`;
      } else if (count) {
        status.textContent = `${range ? range + ' of ' : ''}${count} ${count === 1 ? 'sale' : 'sales'}${where}`;
      } else {
        status.textContent = `No matching sales${where}.`;
      }
      if (!count) {
        const hint = lease.value === 'any' ? ''
          : leaseHint(searchTownSales(sample, { ...criteria, lease: 'any' }), lease.value);
        clearLease.hidden = !hint;
        if (hint) status.append(node('span', hint, 'ts-lease-hint'));
        else if (!capped) status.textContent += ' Change or clear the filters.';
      }
      if (!full || capped || comparingPeriod) {
        const dates = `${monthLabel(from)} to ${monthLabel(data.to)}`;
        const context = capped ? `${flatName(type)} · ${dates}` : dates;
        const line = node('span', context, 'ts-dates');
        if (capped && range) line.append(' · ', node('span', `Showing ${range}`));
        status.append(line);
      }
      const limits = [
        !capped && budget.value.trim() && `Up to ${money(selection.limit)}`,
        lease.value !== 'any' && `${lease.selectedOptions[0].text} years left at sale`,
        area.value && `${area.value} m² or larger`,
        storey.value && `Storey ${storey.value} or higher`,
        model?.value,
        address.value.trim(),
      ].filter(Boolean);
      if (limits.length) status.append(node('span', limits.join(' · '), 'ts-limits'));
      const median = matchedMedian(matches);
      if (median !== null) {
        const label = capped ? 'Median within budget' : `Median of ${count} matching sales`;
        status.append(node('span', `${label} · $${formatPrice(median)}`, 'ts-median'));
        const term = capped && matchedLease(matches);
        if (term) status.append(node('span', term, 'ts-lease-hint'));
        if (capped && count < selection.total) {
          const allPrices = matchedMedian(selection.comparable);
          if (allPrices !== null) {
            status.append(node('span',
              `Median at all prices · $${formatPrice(allPrices)}`,
              'ts-median ts-all-prices'));
          }
        }
      }
      if (selection.lowest) {
        const price = money(selection.lowest);
        const label = selection.total === 1 ? 'Sale price' : 'Lowest sale';
        status.append(node('span', `${label} · ${price}`, 'ts-limits'));
        useLowest.value = price.slice(1);
        useLowest.textContent = `Set limit to ${price}`;
      }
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
  function setFilters({ cap, comparison, size, near, annual } = {}) {
    address.value = '';
    const limit = comparison?.limit || annual?.limit || (near?.within ? near.limit : null);
    budget.value = limit ? formatPrice(limit) : cap || '';
    area.value = size ? String(size.minArea) : '';
    storey.value = size?.minStorey ? String(size.minStorey) : '';
    lease.value = cap ? '60plus' : annual?.band || 'any';
    if (model) {
      model.value = '';
      caption.textContent = model.selectedOptions[0].text;
    }
    if (station) station.value = near?.name || '';
    order.value = near && !near.within ? 'low' : 'newest';
    comparingPeriod = !!comparison;
    if (period) period.value = data.from;
    const sample = size && townSelection(rows, {
      budget: cap, lease: '60plus', minArea: size.minArea, minStorey: size.minStorey,
    });
    const stale = size && (sample?.sales.length !== size.count || (size.total !== undefined &&
      (sample.total !== size.total || matchedMedian(sample.sales) !== size.median)));
    if ((comparison && !verified.has(comparison)) || (near && !matchesStationBudget(samples, near)) ||
        (annual && !matchesAnnualBudget(rows, annual)) || stale) {
      current = false;
      heading('');
      expand(true);
      budget.removeAttribute('aria-invalid');
      list.replaceChildren();
      useLowest.hidden = true;
      clearLease.hidden = true;
      note.replaceChildren();
      pages.hidden = true;
      clear.disabled = false;
      status.textContent = 'The sales file does not match this comparison. Refresh the page to try again, or clear the filters for the full year.';
      return;
    }
    if (period && comparison) period.value = firstMonth(data.to, comparison.months);
    render();
  }
  const selects = { lease, area, storey, order, station, period, model };
  for (const select of Object.values(selects)) select?.addEventListener('change', () => render());
  clear.addEventListener('click', () => {
    setFilters();
    budget.focus();
  });
  prev.addEventListener('click', () => { render(page - pageSize); showResults(); });
  next.addEventListener('click', () => { render(page + pageSize); showResults(); });

  // Save only controls from this sales list. A street or block must match
  // published records, even if the other filters rule out every sale.
  function validInputs(text, price) {
    return typeof price === 'string' && price.length <= 24 && (!price || priceCents(price)) &&
      typeof text === 'string' && text.length <= 80 && (!text || (/^[a-z0-9 .#'’-]+$/i.test(text) &&
        searchTownSales(rows, { address: text, streets }).length > 0));
  }
  // The same period can occur in the price table, the rankings and a
  // budget example. Match an existing verified button, never a saved URL.
  function comparisonKey(p) {
    return [p.ranked ? 'rank' : 'price', p.months, p.count, p.median, p.limit, p.within, p.area].join('/');
  }
  let sourcePeriod;
  function navigation(button, expanded) {
    tools.hidden = !button;
    expand(expanded);
    back.onclick = button ? () => {
      const group = button.closest('details');
      if (group) group.open = true;
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'center' });
    } : null;
  }
  function snapshot() {
    const text = address.value.trim(), price = budget.value.trim();
    if (!current || !validInputs(text, price)) return null;
    const state = { address: text, budget: price, page };
    if (sourcePeriod && verified.has(sourcePeriod)) {
      state.returnTo = comparisonKey(sourcePeriod);
      state.filtersOpen = !filters.hidden;
      state.showPeriod = comparingPeriod;
    }
    if (comparing) state.comparing = true;
    comparing = false;
    for (const [name, select] of Object.entries(selects)) if (select) state[name] = select.value;
    return state;
  }
  if (period && saved && saved.period === undefined) saved = { ...saved, period: data.from };
  if (model && saved && saved.model === undefined) saved = { ...saved, model: '' };
  if (saved && validInputs(saved.address, saved.budget) && Object.entries(selects).every(([name, select]) =>
    select ? [...select.options].some(option => option.value === saved[name]) : saved[name] === undefined)) {
    address.value = saved.address;
    budget.value = saved.budget;
    for (const [name, select] of Object.entries(selects)) if (select) select.value = saved[name];
    sourcePeriod = [...verified].find(p => p.button && comparisonKey(p) === saved.returnTo);
    if (sourcePeriod) {
      comparingPeriod = saved.showPeriod === true;
      navigation(sourcePeriod.button, saved.filtersOpen === true);
    }
    render(saved.page);
  } else render();
  function apply(choice) {
    const button = choice.comparison?.button || choice.button;
    sourcePeriod = choice.comparison;
    navigation(button, !button);
    setFilters(choice);
  }
  return { apply, snapshot };
}

// The monthly hub must agree with both the annual total and the selected month's figures.
export function salesInMonth(data, { row, month, type }) {
  const rows = parseTownSales(data, { town: row.slug, to: month, type, count: row.total });
  return rows && comparisonSales(rows, month, { months: 1, count: row.matched, median: row.median });
}

// Start both columns with the same size and lease criteria as the town page.
// Reject a stale file even when the annual town total still matches.
export function salesBySpace(data, { row, month, type, limit, allPrices }) {
  const rows = parseTownSales(data, { town: row.slug, to: month, type, count: row.total });
  const { area, comparable, median } = row.space;
  if (!rows || rows.some(r => r.years === null || r.years > 99) ||
      !Number.isFinite(area) || area <= 0 || !Number.isSafeInteger(limit) || limit <= 0) return null;
  const sample = townSelection(rows, { minArea: area, lease: '60plus', budget: String(limit) });
  if (!sample || sample.total !== comparable || sample.sales.length !== row.matched ||
      sample.sales.length < 10 || matchedMedian(sample.sales) !== median) return null;
  return allPrices ? sample.comparable : sample.sales;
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

// On a cold Back the browser may restore the old scroll position before the
// sales arrive. Only return to this list if the visitor has not moved on.
function comparisonReturn() {
  if (window.performance?.getEntriesByType?.('navigation')[0]?.type !== 'back_forward') return;
  const stop = new AbortController();
  for (const type of ['pointerdown', 'touchstart', 'keydown', 'wheel', 'pagehide', 'hashchange']) {
    window.addEventListener(type, () => stop.abort(), { once: true, signal: stop.signal, passive: true });
  }
  return (details, status) => {
    function reveal() {
      if (stop.signal.aborted) return;
      stop.abort();
      if (!details.open || !status?.isConnected) return;
      // WebKit can focus the original fragment during a history restore.
      // Respect other focus and all new input, including a change of hash.
      if (document.activeElement !== document.body && !document.activeElement?.matches?.('#recent-ranks:target')) return;
      status.focus({ preventScroll: true });
      const compact = details.querySelector?.('.ts-tools:not([hidden]) .ts-toggle[aria-expanded="false"]');
      const start = compact ? details.querySelector('summary') : status;
      start.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
    // Let the browser finish restoring layout and text size before scrolling.
    const ready = async () => {
      if (document.fonts) await document.fonts.ready;
      requestAnimationFrame(() => requestAnimationFrame(reveal));
    };
    if (document.readyState === 'complete') ready();
    else window.addEventListener('pageshow', ready, { once: true, signal: stop.signal });
  };
}

function setup({ town, to, counts }) {
  if (!isTownPage(town, location.pathname)) return;
  document.querySelectorAll('main .tbl > table').forEach(labelTownTable);
  // Remember open searches only in this history entry. A new visit still
  // waits for the visitor to open a list before requesting the sales file.
  const readers = new Map();
  let previous;
  try {
    const saved = window.history.state?.townSales;
    if (saved?.town === town && saved.to === to) previous = saved.searches;
  } catch { /* History access can be restricted. */ }
  window.addEventListener('pagehide', () => {
    const searches = {};
    for (const [type, read] of readers) {
      const filters = read();
      if (filters) searches[type] = filters;
    }
    try {
      const { history } = window;
      const state = { ...history.state };
      if (Object.keys(searches).length) state.townSales = { town, to, searches };
      else if (state.townSales) delete state.townSales;
      else return;
      history.replaceState(state, '');
    } catch { /* Normal navigation still works. */ }
  });
  let request;
  for (const pair of counts.split(',')) {
    const [type, size] = pair.split(':');
    const count = Number(size);
    const section = document.getElementById(type);
    const intro = section?.querySelector('p');
    if (section?.dataset.est !== 'type' || !intro || !Number.isInteger(count) || count <= 0) continue;
    const details = node('details', '', 'town-sales');
    const name = flatName(type);
    const nearMrt = section.querySelector('a[href^="/hdb-prices/#mrt-"]');
    const title = hasMrt => `Search ${count} ${name} sales by price, size, storey, street${hasMrt ? ', lease or MRT' : ' or lease'}`;
    const summary = node('summary', title(nearMrt));
    const panel = node('div', '', 'ts-body');
    const resume = previous?.[type]?.comparing && comparisonReturn();
    details.append(summary, panel);
    intro.after(details);
    let loading = false;
    let view, pending;
    function reveal(choice) {
      if (view) view.apply(choice);
      else pending = choice;
      details.open = true;
      summary.focus({ preventScroll: true });
      summary.scrollIntoView({ block: 'start' });
      open();
    }
    const periods = priceButtons(type, to, reveal);
    const ranks = document.querySelector('details.town-comparison table.mini');
    periods.push(...tableButtons(ranks, `th a[href="/hdb-prices/${type}-flat-prices.html#recent-${town}"]`, type, reveal, true));
    // A single comparison may open lists in two different flat-type sections.
    document.querySelectorAll(`[data-ts-ceiling] [data-ts-flat="${type}"]`)
      .forEach(head => annualBudgetButton(head, type, reveal));
    if (nearMrt) stationButtons(section, reveal);
    const example = document.querySelector(`[data-ts-budget][data-ts-types~="${type}"]`);
    let space;
    if (example) {
      const parent = example.parentElement;
      let actions = parent.querySelector('.ts-examples');
      if (!actions) {
        actions = node('span', '', 'ts-examples');
        parent.append(actions);
      }
      const button = node('button', `See ${type} sales`, 'ts-example');
      button.type = 'button';
      const cap = formatPrice(example.dataset.tsBudget);
      button.addEventListener('click', () => reveal({ cap, button }));
      actions.append(button);
    }
    const sample = section.querySelector('[data-ts-area][data-ts-matches]');
    const limit = sample?.dataset.tsLimit || example?.dataset.tsBudget;
    if (sample && limit) {
      const { tsArea, tsStorey, tsMatches, tsTotal, tsMedian } = sample.dataset;
      const cap = formatPrice(limit);
      const openSample = node('button', `See ${tsMatches} matching ${type} sales`, 'ts-example');
      openSample.type = 'button';
      space = { minArea: Number(tsArea), minStorey: Number(tsStorey || 0), count: Number(tsMatches) };
      if (sample.dataset.tsLimit) {
        space.total = Number(tsTotal);
        space.median = Number(tsMedian);
      }
      openSample.addEventListener('click', () => reveal({ cap, size: space, button: openSample }));
      const group = node('span', '', 'ts-examples');
      group.append(openSample);
      sample.parentElement.append(group);
    }
    async function open() {
      if (!details.open || loading || view) return;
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
        view = mount(panel, rows, data, type, samples, periods, space, text => {
          const next = text || title(samples.size);
          if (summary.textContent !== next) summary.textContent = next;
        }, previous?.[type]);
        if (pending) view.apply(pending);
        else if (resume) resume(details, panel.querySelector('.ts-count'));
        readers.set(type, () => details.open && view.snapshot());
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
    if (previous?.[type]) details.open = true;
  }
}

if (typeof document !== 'undefined') {
  const script = document.querySelector('script[data-town][data-to][data-counts]');
  if (script) setup(script.dataset);
}
