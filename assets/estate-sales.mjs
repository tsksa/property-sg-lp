import { priceCents } from './property-amount.mjs';

// Filter registered sales in place. The separate price check reads the same
// rows, including the ones currently hidden from the full list.
const words = text => text.toLowerCase().match(/[a-z]+|\d+[a-z]?/g) || [];

// Street and station buttons use whole-dollar budgets at startup.
// Group those digits without loading locale data for every page visit.
export function formatPrice(dollars) {
  const amount = Number(dollars);
  if (Number.isSafeInteger(amount) && amount > 0) {
    return String(amount).replace(/\B(?=(\d{3})+$)/g, ',');
  }
  return amount.toLocaleString('en-SG');
}

export function saleFilter(text, streets = []) {
  const terms = words(text.trim()
    .replace(/^(?:block|blk)[.\s#]*(?=\d)/i, '')
    .replace(/^(\d{1,4})[\s-]+([a-z])\b/i, '$1$2'));
  const block = /^\d/.test(terms[0]) ? terms.shift() : '';
  // A complete name such as Serangoon Avenue 3 excludes Serangoon North
  // Avenue 3. For incomplete input, keep matching words in order.
  const address = terms.join(' ');
  let exact;
  if (address) {
    for (const [raw, name] of streets) {
      if (address === words(raw).join(' ') || address === words(name).join(' ')) {
        exact = raw;
        break;
      }
    }
  }
  return (number, raw, name) => {
    if (block && block !== number.toLowerCase() && block !== number.replace(/[a-z]$/i, '')) return false;
    if (exact) return raw === exact;
    if (!terms.length) return Boolean(block) || !text.trim();
    const short = words(raw);
    const full = words(name);
    // Match in order. The number in "Avenue 1" must not match "Avenue 11".
    let start = 0;
    for (const term of terms) {
      const at = full.findIndex((word, i) =>
        i >= start && (short[i] === term || (/^\d/.test(term) ? word === term : word.startsWith(term))));
      if (at < 0) return false;
      start = at + 1;
    }
    return true;
  };
}

// The size keys come from the same bands that generate the visible medians.
export function saleLimits({ price = '', size = '', lease = '', station = '' }) {
  const limit = price.trim() ? priceCents(price) : Infinity;
  if (limit === null) return null;
  return sale => (!size || sale.size === size) &&
    (!station || sale.station === station) &&
    (limit === Infinity || (sale.cents > 0 && sale.cents <= limit)) &&
    (!lease || (Number.isFinite(sale.years) &&
      (lease === '60plus' ? sale.years >= 60 : lease === 'under60' && sale.years < 60)));
}

// Use the full set of matching sales, even when street groups are collapsed.
// As in the town lease table, require five sales and round once to whole dollars.
export function matchedMedian(rows) {
  if (rows.length < 5 || rows.some(r => !Number.isSafeInteger(r.cents) || r.cents <= 0)) return null;
  const prices = rows.map(r => r.cents).sort((a, b) => a - b);
  const low = prices[Math.floor((prices.length - 1) / 2)];
  const high = prices[Math.floor(prices.length / 2)];
  return Number((BigInt(low) + BigInt(high) + 100n) / 200n);
}

// Block results show up to five nearby floors. For the street use all sales
// for this flat type, including any hidden by the separate table filters.
export function streetComparison(records, street, block) {
  const sales = records.filter(({ row }) => row.dataset.s === street);
  const median = matchedMedian(sales);
  if (median === null) return null;
  const address = block.trim().toUpperCase();
  const own = sales.filter(({ row }) => row.dataset.b.toUpperCase() === address).length;
  return own === sales.length ? null : { count: sales.length, median, own };
}

// Use the whole budget selection, including sales on other pages or collapsed streets.
export function matchedLease(rows) {
  if (rows.length < 5 || rows.some(r => !Number.isInteger(r.years) || r.years < 0 || r.years > 99)) return '';
  const years = rows.map(r => r.years);
  const low = Math.min(...years);
  const high = Math.max(...years);
  const range = low === high ? low : `${low} to ${high}`;
  const longer = years.filter(y => y >= 60).length;
  const split = longer && longer < years.length ? ` ${longer} of ${years.length} had 60+ years.` : '';
  return `${range} ${range === 1 ? 'year' : 'years'} left on the lease at sale.${split}`;
}

// Only offer to remove the lease filter when every other limit can stay put.
export function leaseHint(sales, band) {
  if (!sales.length) return '';
  const years = sales.map(s => s.years);
  let detail = '';
  if (years.every(y => Number.isInteger(y) && y >= 0)) {
    const low = Math.min(...years);
    const high = Math.max(...years);
    const span = band === '60to79' && low < 60 && high >= 80
      ? 'under 60 or at least 80'
      : low === high ? low : `${low} to ${high}`;
    detail = ` with ${span} ${span === 1 ? 'year' : 'years'} left at sale`;
  }
  const count = sales.length === 1 ? '1 sale' : `${sales.length} sales`;
  return `Clear the lease filter to see ${count}${detail}.`;
}

function setup(panel, list) {
  const query = panel.querySelector('#sale-query');
  const clear = panel.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  const help = status.textContent;
  const streets = [...document.querySelectorAll('[data-street-sales]')];
  const names = new Map(streets.map(span => [span.dataset.streetSales, span.textContent]));
  const rows = [...list.querySelectorAll('tr[data-b]')];
  if (!rows.length || rows.some(row => !names.has(row.dataset.s))) return;
  const limits = panel.querySelector('#sale-limits');
  const price = panel.querySelector('#sale-price');
  const size = panel.querySelector('#sale-size');
  const lease = panel.querySelector('#sale-lease');
  const station = panel.querySelector('#sale-station');
  const network = station?.dataset?.network === 'MRT' ? 'MRT' : 'LRT';
  const summary = limits?.querySelector('summary');
  const summaryText = summary?.textContent;
  const choices = document.createElement('div');
  choices.className = 'filter-controls';
  const useLowest = document.createElement('button');
  useLowest.type = 'button';
  useLowest.setAttribute('aria-controls', list.id);
  useLowest.addEventListener('click', () => {
    price.value = useLowest.value;
    update();
    showResults();
  });
  const clearLease = document.createElement('button');
  clearLease.type = 'button';
  clearLease.textContent = 'Clear lease filter';
  clearLease.setAttribute('aria-controls', list.id);
  clearLease.addEventListener('click', () => {
    lease.value = '';
    update();
    showResults();
  });
  const records = rows.map(row => ({
    row, size: row.dataset.size, station: row.dataset.station,
    years: parseInt(row.cells[2].textContent, 10),
    cents: priceCents(row.cells[3].textContent),
  }));

  const groups = [...list.querySelectorAll('details.blk')].map(group => ({
    group, title: group.querySelector('summary'), rows: [...group.querySelectorAll('tr[data-b]')],
  }));
  const fields = [query, price, size, lease, station].filter(Boolean);
  let previous, applied;
  function update() {
    applied = fields.map(field => field.value);
    const text = query.value.trim();
    const active = [price, size, lease].filter(input => input?.value.trim()).length;
    const near = station?.value;
    const filtered = text || active || near;
    clear.disabled = !query.value && !active && !near;
    if (filtered && !previous) previous = groups.map(({ group }) => group.open);
    const other = { price: price?.value, size: size?.value, station: near };
    const capped = price?.value.trim();
    const fits = saleLimits({ price: price?.value });
    const fitsOtherFilters = saleLimits({ size: size?.value, station: near, lease: lease?.value });
    if (summary) summary.textContent = summaryText + (active ? ` (${active} set)` : '');
    if (fits) price?.removeAttribute('aria-invalid');
    else price.setAttribute('aria-invalid', 'true');
    const matches = saleFilter(text, names);
    function atAddress({ row }) {
      const { b, s } = row.dataset;
      return matches(b, s, names.get(s));
    }
    const comparable = [];
    const matching = [];
    for (const sale of records) {
      const { row } = sale;
      const included = fits && fitsOtherFilters(sale) && atAddress(sale);
      if (capped && included) comparable.push(sale);
      const hidden = !included || !fits(sale);
      if (row.hidden !== hidden) row.hidden = hidden;
      if (!hidden) matching.push(sale);
    }
    const total = matching.length;
    let hint = '';
    if (fits && !total && lease?.value) {
      const keep = saleLimits(other);
      hint = leaseHint(records.filter(s => keep(s) && atAddress(s)), lease.value);
    }
    // Comparable sales already meet every filter except the price limit.
    // A missing price means we cannot identify the lowest sale reliably.
    const lowest = !total && comparable.length && comparable.every(s => s.cents > 0)
      ? Math.min(...comparable.map(s => s.cents)) : null;
    if (!hint && !lowest) choices.remove();
    list.hidden = !total;
    groups.forEach(({ group, title, rows }, i) => {
      const count = rows.filter(row => !row.hidden).length;
      const name = names.get(rows[0].dataset.s);
      const hidden = count === 0;
      if (group.hidden !== hidden) group.hidden = hidden;
      const label = name + ' (' + count + ')';
      if (title.textContent !== label) title.textContent = label;
      const open = filtered ? !hidden && (count === total || total <= 40) : previous?.[i];
      if (open !== undefined && group.open !== open) group.open = open;
    });
    if (!filtered) previous = null;
    if (!filtered) status.textContent = help;
    else if (!fits) status.textContent = 'Enter a positive price such as 400,000 or 400k.';
    else if (lowest || hint) {
      const place = near ? ' near ' + near + ' ' + network : '';
      const messages = [`No matching sales${place}.`];
      choices.style.marginTop = '10px';
      choices.replaceChildren();
      if (lowest) {
        const amount = formatPrice(lowest / 100);
        const label = comparable.length === 1 ? 'The only sale' : 'The lowest sale';
        const filters = text || near || size?.value || lease?.value;
        messages.push(`${label}${filters ? ' matching your other filters' : ''} was $${amount}.`);
        useLowest.value = amount;
        useLowest.textContent = `Set limit to $${amount}`;
        choices.append(useLowest);
      }
      if (hint) {
        messages.push(hint);
        choices.append(clearLease);
      }
      status.textContent = messages.join(' ');
      status.after(choices);
    }
    else if (!total && near) status.textContent = 'No matching sales near ' + near + ' ' + network + '. Try a different station or clear the filters.';
    else if (!total && active) status.textContent = 'No matching sales. Widen your price, area or lease range, or clear the filters.';
    else if (!total) status.textContent = 'No matching sales. Try just the block number or a shorter street name.';
    else {
      const collapsed = groups.some(({ group }) => !group.hidden && !group.open);
      const count = capped ? comparable.length : near ? records.filter(s => s.station === near).length : rows.length;
      const place = near ? ' near ' + near + ' ' + network : '';
      const quantity = near && total === count ? 'All ' + total : total + ' of ' + count;
      status.textContent = quantity + ' sales' + place + '.' + (collapsed ? ' Open a street for details.' : '');
      const median = matchedMedian(matching);
      if (median !== null) {
        const label = document.createElement('strong');
        label.textContent = (capped ? 'Median within budget' : 'Median of matching sales') + ' · $' + formatPrice(median);
        status.append(document.createElement('br'), label);
        const term = capped && matchedLease(matching);
        if (term) status.append(document.createElement('br'), term);
        if (comparable.length > total) {
          const allPrices = matchedMedian(comparable);
          if (allPrices !== null) {
            status.append(document.createElement('br'), 'Median at all prices · $' + formatPrice(allPrices));
          }
        }
      }
    }
  }

  function clearLimits() {
    if (limits) price.value = size.value = lease.value = '';
    if (station) station.value = '';
  }
  function reset() {
    query.value = '';
    clearLimits();
    update();
    query.focus();
  }
  function showResults() {
    status.focus({ preventScroll: true });
    const heading = document.getElementById('all-sales');
    const space = heading && status.getBoundingClientRect().bottom - heading.getBoundingClientRect().top;
    const target = heading && space < window.innerHeight * 0.68 ? heading :
      panel.offsetHeight > window.innerHeight * 0.65 ? status : panel;
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  const form = document.getElementById('flatCheckForm');
  const matches = form?.querySelector('[data-matches]');
  if (matches) matches.addEventListener('jte:flat-matches', () => {
    const street = form.elements.street.value;
    const name = names.get(street);
    const sample = streetComparison(records, street, form.elements.block.value);
    if (!name || !sample) return;

    const { median, count, own } = sample;
    const note = document.createElement('div');
    note.className = 'fc-street';
    const heading = document.createElement('strong');
    heading.textContent = 'Street median · $' + formatPrice(median);
    const detail = document.createElement('p');
    const included = own ? ', including ' + own + ' in this block' : '';
    detail.textContent = count + ' sales on ' + name + included + '. Compare floor area, storey and remaining lease.';
    const view = document.createElement('button');
    view.type = 'button';
    view.textContent = 'View all ' + count + ' street sales';
    view.setAttribute('aria-controls', list.id);
    view.addEventListener('click', () => {
      clearLimits();
      query.value = name;
      update();
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = 'Back to block check';
      back.setAttribute('aria-controls', form.id);
      back.addEventListener('click', () => {
        const target = view.isConnected && !matches.hidden ? view : form.elements.block;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'center' });
      });
      status.append(' ', back);
      showResults();
    });
    note.append(heading, detail, view);
    matches.append(note);
  });

  function keydown(event) {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      update();
      showResults();
    } else if (event.key === 'Escape' && !clear.disabled) {
      event.preventDefault();
      reset();
    }
  }
  query.addEventListener('input', update);
  query.addEventListener('keydown', keydown);
  clear.addEventListener('click', reset);
  station?.addEventListener('change', update);
  if (limits) {
    price.addEventListener('input', update);
    price.addEventListener('keydown', keydown);
    for (const control of [size, lease]) control.addEventListener('change', update);
    limits.hidden = false;
    for (const budget of document.querySelectorAll('[data-sale-budget]')) {
      budget.addEventListener('click', () => {
        query.value = '';
        clearLimits();
        price.value = formatPrice(budget.dataset.saleBudget);
        if (budget.dataset.saleSize) size.value = budget.dataset.saleSize;
        if (budget.dataset.saleLease) lease.value = budget.dataset.saleLease;
        limits.open = true;
        update();
        showResults();
      });
      budget.hidden = false;
    }
  }
  const sizes = limits ? [...document.querySelectorAll('[data-size-sales]')] : [];
  const budgetStreets = limits ? [...document.querySelectorAll('[data-budget-street]')] : [];
  const stops = station ? [...document.querySelectorAll('[data-station-sales],[data-station-lease]')] : [];
  for (const span of [...streets, ...sizes, ...stops, ...budgetStreets]) {
    const band = span.dataset.sizeSales;
    const longer = span.dataset.stationLease;
    const stop = span.dataset.stationSales || longer;
    const street = names.get(span.dataset.budgetStreet);
    const limit = span.dataset.stationLimit || span.dataset.streetLimit;
    if (longer && (!limit || !limits || !lease)) continue;
    if (span.dataset.budgetStreet && (!street || !limit)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = band ? 'show-size' : 'show-street';
    button.textContent = span.textContent;
    if (band) button.setAttribute('aria-label', button.textContent + ' m², show sales');
    if (street) {
      button.style.marginInlineStart = 'auto';
      button.setAttribute('aria-label', button.textContent + ' sales on ' + street + ' up to $' + formatPrice(limit));
    }
    if (stop) {
      if (longer) button.dataset.stationLease = stop;
      else button.dataset.stationSales = stop;
      if (limit) button.dataset.stationLimit = limit;
      const budget = limit ? ' up to $' + formatPrice(limit) : '';
      const name = stop + ' ' + network;
      const term = longer ? ' with at least 60 years left on the lease at sale' : '';
      const noun = /^\d+( of \d+)?$/.test(button.textContent) ? (button.textContent === '1' ? ' sale' : ' sales') : '';
      const label = limit ? button.textContent + noun + ' within 500 m of ' + name + budget + term : name + ', show sales within 500 m';
      button.setAttribute('aria-label', label);
    }
    button.setAttribute('aria-controls', list.id);
    button.addEventListener('click', () => {
      clearLimits();
      query.value = band || stop ? '' : street || button.textContent;
      if (stop) station.value = stop;
      if (longer) lease.value = '60plus';
      if (limit) {
        price.value = formatPrice(limit);
        limits.open = true;
      }
      if (band) {
        size.value = band;
        limits.open = true;
      }
      update();
      showResults();
    });
    span.replaceWith(button);
  }

  // Keep only a recognised sales search in this entry, never in the URL.
  // The separate enquiry form is deliberately outside this list of controls.
  function saveSearch() {
    const address = query.value.trim();
    const priceText = price?.value.trim() || '';
    const match = saleFilter(address, names);
    const known = !address || (/^[a-z0-9 .#'-]+$/i.test(address) &&
      rows.some(({ dataset: { b, s } }) => match(b, s, names.get(s))));
    try {
      const { history } = window;
      const state = { ...history.state };
      if (known && (!priceText || priceCents(priceText)) && fields.some(field => field.value.trim())) {
        state.estateSales = { address, price: priceText, size: size?.value, lease: lease?.value, station: station?.value };
      } else if (state.estateSales) {
        delete state.estateSales;
      } else return;
      history.replaceState(state, '');
    } catch { /* Native form restoration can still work without history access. */ }
  }

  function restoreSearch() {
    let saved;
    try { saved = window.history.state?.estateSales; } catch { return; }
    if (!saved || typeof saved.address !== 'string' || typeof saved.price !== 'string') return;
    query.value = saved.address;
    if (limits) {
      price.value = saved.price;
      size.value = saved.size || '';
      lease.value = saved.lease || '';
    }
    if (station) station.value = saved.station || '';
  }

  function syncSearch() {
    // Native controls may change after setup without any input/change event.
    // An intact page can keep its expanded streets and Back to block button.
    if (applied && fields.every((field, i) => field.value === applied[i])) return;
    if (limits && (price.value || size.value || lease.value)) limits.open = true;
    update();
  }

  if (typeof window !== 'undefined') {
    // Restore before revealing the controls. A late pageshow must not undo edits.
    restoreSearch();
    window.addEventListener('pagehide', saveSearch);
    window.addEventListener('pageshow', syncSearch);
  }
  syncSearch();
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  const panel = document.getElementById('sales-filter');
  const list = document.getElementById('sale-records');
  if (panel && list) setup(panel, list);
}
