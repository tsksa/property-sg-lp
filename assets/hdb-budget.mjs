import { priceCents } from './property-amount.mjs';

export function parseBudget(value) {
  const cents = priceCents(value);
  return cents === null ? null : cents / 100;
}

// Include every recorded sale in the national totals. Named results use only
// published town sections with enough sales at or below this precise limit.
export function compareBudget(source, { month, type, count, limit, minimum }) {
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isSafeInteger(count) || count <= 0 ||
    !Number.isSafeInteger(minimum) || minimum < 1) return null;
  const groups = source?.sales?.[type];
  if (source?.to !== month || !Array.isArray(groups) || !groups.length) return null;
  const towns = [];
  const seen = new Set();
  let total = 0, matched = 0, long = 0;
  let firstLimit = Infinity;
  for (const group of groups) {
    if (!Array.isArray(group?.prices) || !group.prices.length) return null;
    const { town, slug, prices } = group;
    if (slug === null ? town !== null :
      typeof slug !== 'string' || !/^[a-z]+(?:-[a-z]+)*$/.test(slug) || typeof town !== 'string' || !town) return null;
    if (seen.has(slug)) return null;
    seen.add(slug);
    const row = { town, slug, total: 0, matched: 0, long: 0 };
    let lastPrice = 0;
    for (const priceGroup of prices) {
      if (!Array.isArray(priceGroup) || priceGroup.length !== 3) return null;
      const [price, n, lease] = priceGroup;
      if (!Number.isFinite(price) || price <= lastPrice || !Number.isSafeInteger(n) || n < 1 ||
        !Number.isSafeInteger(lease) || lease < 0 || lease > n) return null;
      lastPrice = price;
      // Count sales, not distinct prices. The unnamed group can span several towns.
      if (slug && row.total < minimum && row.total + n >= minimum) firstLimit = Math.min(firstLimit, price);
      row.total += n;
      if (price <= limit) {
        row.matched += n;
        row.long += lease;
      }
    }
    if (slug && row.matched >= minimum) towns.push(row);
    total += row.total;
    matched += row.matched;
    long += row.long;
  }
  if (total !== count) return null;
  rankTowns(towns);
  const result = { total, matched, long, towns };
  if (!towns.length && Number.isFinite(firstLimit) && parseBudget(number(firstLimit)) === firstLimit) {
    result.firstLimit = firstLimit;
  }
  return result;
}

export { budgetCoverage, prepareBudgetRanking };

// Counts and whole-dollar budgets need only grouping. Medians can have fractional cents.
const number = n => Number.isSafeInteger(n)
  ? String(n).replace(/\B(?=(\d{3})+$)/g, ',')
  : n.toLocaleString('en-SG', { maximumFractionDigits: 2 });

// Rank by the count itself. The total after “of” is never the sort key.
function rankTowns(towns, key = 'matched', ascending = false) {
  const sign = ascending ? 1 : -1;
  towns.sort((a, b) => sign * (a[key] - b[key]) || (a.town === b.town ? 0 : a.town < b.town ? -1 : 1));
}

// Reversing the table changes the reading order, not which town has the most sales.
function budgetRank(towns, row, key) {
  const count = row[key];
  if (!count) return 'Unranked';
  const position = 1 + towns.filter(town => town[key] > count).length;
  const shared = towns.some(town => town !== row && town[key] === count);
  return (shared ? 'Joint rank ' : 'Rank ') + position;
}

// The minimum applies to all sales within budget, before checking the lease.
// A town below the cutoff can have more long leases than any displayed town.
function budgetCoverage({ towns, matched, long }) {
  const shown = towns.reduce((sum, row) => sum + row.matched, 0);
  if (!towns.length || shown === matched) return '';
  const leases = towns.reduce((sum, row) => sum + row.long, 0);
  const share = long ? ', including ' + number(leases) + ' of ' + number(long) + ' with 60+ years left' : '';
  return ' The table covers ' + number(shown) + ' of ' + number(matched) + ' sales' + share + '.';
}

// The price guides and the affordability calculator rank the same qualifying
// towns. Only the guides save a buyer's chosen sort in the current history entry.
function prepareBudgetRanking({ entries, rows, headings, description, action, order, onSort }) {
  function rank(order) {
    const key = order === 'long' || order === 'long-asc' ? 'long' : 'matched';
    const ascending = order === 'long-asc' || order === 'matched-asc';
    rankTowns(entries, key, ascending);
    for (const row of entries) row.place.textContent = budgetRank(entries, row, key);
    const lease = key === 'long' ? ' with 60+ years left' : '';
    const hint = entries.some(row => row[key])
      ? 'Rank 1 has the most sales in budget' + lease + ' among the towns shown. Select a heading to sort.'
      : 'No sales shown had 60+ years left. Select “In budget” to see ranks.';
    description.textContent = hint + ' ' + action;
    rows.replaceChildren(...entries.map(entry => entry.tr));
    for (const th of headings) {
      const active = key === th.dataset.rank;
      if (active) th.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
      const label = th.textContent;
      th.querySelector('button').setAttribute('aria-label', label + (active && !ascending ? ', sort fewest first' : ', sort most first'));
    }
  }

  const sortable = entries.length > 1 && headings.length === 2;
  if (!sortable) description.textContent = action;
  for (const th of headings) {
    th.removeAttribute('aria-sort');
    const label = th.textContent;
    if (!sortable) {
      th.textContent = label;
      continue;
    }
    const button = rows.ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      const by = th.dataset.rank;
      const nextOrder = th.getAttribute('aria-sort') === 'descending' ? by + '-asc' : by;
      rank(nextOrder);
      onSort?.(nextOrder);
    });
    th.replaceChildren(button);
  }
  if (sortable) rank(order);
}

function saleViewer(dialog, month, period) {
  if (!dialog?.showModal) return null;
  const title = dialog.querySelector('h3');
  const dates = dialog.querySelector('#budget-sales-period');
  const status = dialog.querySelector('[role=status]');
  const list = dialog.querySelector('ul');
  const pages = dialog.querySelector('.budget-pages');
  const prev = dialog.querySelector('[data-prev]');
  const next = dialog.querySelector('[data-next]');
  const townLink = dialog.querySelector('[data-town-sales]');
  const size = 6;
  let request, cached;

  function reset() {
    request = null;
    list.replaceChildren();
    pages.hidden = true;
    prev.onclick = next.onclick = null;
    status.textContent = '';
  }
  dialog.querySelector('[data-dismiss]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (!dialog.open) reset(); });

  return async (row, option, limit, narrowed, href) => {
    const longOnly = !row.space && narrowed;
    const allPrices = row.space && !narrowed;
    const criteria = row.space ? ` · ${row.space.area} m² or larger · 60+ years left at sale`
      : longOnly ? ' · 60+ years left at sale' : '';
    reset();
    const current = {};
    request = current;
    title.textContent = row.monthly
      ? `${row.town} · ${option.text} sales in ${period}`
      : allPrices ? `${row.town} · ${option.text} sales at all prices`
      : `${row.town} · ${option.text} sales up to S$${number(limit)}`;
    dates.textContent = row.monthly
      ? `Registered HDB sales in ${period}. The rank compares town medians for this month only.`
      : `HDB sales · 12 months to ${period}${criteria}. Newest first.`;
    status.textContent = 'Loading registered sales…';
    townLink.href = href;
    townLink.textContent = row.monthly
      ? `Compare 12 months of ${option.text} prices in ${row.town}`
      : `See all ${option.text} sales in ${row.town}`;
    dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const { loadTown, salesWithinBudget, salesBySpace, salesInMonth, matchedMedian, townSaleItem } = await import('./town-sales.mjs');
      if (request !== current || !dialog.open) return;
      const data = cached?.town === row.slug ? cached : await loadTown(row.slug);
      if (request !== current || !dialog.open) return;
      const sales = row.monthly
        ? salesInMonth(data, { row, type: option.value, month })
        : row.space ? salesBySpace(data, { row, type: option.value, month, limit, allPrices })
        : salesWithinBudget(data, { row, type: option.value, month, limit, longOnly });
      if (!sales?.length) throw new Error('Sales do not match the comparison');
      cached = data;
      const median = matchedMedian(sales);
      const count = sales.length;
      pages.hidden = count <= size;
      function show(start, focus) {
        const end = Math.min(start + size, count);
        const range = count > size ? `${start + 1}–${end} of ` : '';
        status.textContent = `${range}${count} ${count === 1 ? 'sale' : 'sales'}` +
          (median === null ? '' : ` · Median S$${number(median)}`);
        list.replaceChildren(...sales.slice(start, end).map(townSaleItem));
        prev.disabled = start === 0;
        next.disabled = end === count;
        prev.onclick = () => show(start - size, true);
        next.onclick = () => show(end, true);
        if (focus) {
          status.focus({ preventScroll: true });
          status.scrollIntoView({ block: 'start' });
        }
      }
      show(0, false);
    } catch {
      if (request !== current || !dialog.open) return;
      cached = null;
      reset();
      status.textContent = 'These sales could not be verified. Close and try again, or check the town page.';
    }
  };
}

function setup(finder) {
  const form = finder.querySelector('form');
  const type = finder.querySelector('#budget-type');
  const price = finder.querySelector('#budget-price');
  const error = finder.querySelector('#budget-error');
  const status = finder.querySelector('[role=status]');
  const matches = finder.querySelector('.budget-matches');
  const rows = matches.querySelector('tbody');
  const headings = [...matches.querySelectorAll('th[data-rank]')];
  const next = finder.querySelector('.budget-next');
  const { month, period, min } = finder.dataset;
  const dialog = document.getElementById('budget-sales');
  const view = saleViewer(dialog, month, period);
  let data, pending, comparison, tryLimit;
  const entries = [];

  function offerSales(tr, row, option, limit) {
    if (!view) return;
    const link = tr.querySelector('a');
    for (const i of [1, 2]) {
      if (i === 2 && !row.long && !row.space) continue;
      const cell = tr.cells[i];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'budget-view';
      button.textContent = cell.textContent;
      button.setAttribute('aria-haspopup', 'dialog');
      const years = i === 2 ? ' with at least 60 years left' : '';
      const scope = row.monthly ? `in ${period}`
        : row.space ? `of at least ${row.space.area} m² with 60+ years left ${i === 1 ? 'at all prices' : 'up to S$' + number(limit)}`
        : `within budget${years}`;
      button.setAttribute('aria-label', `${cell.textContent} · View ${row.town} ${option.text} sales ${scope}`);
      button.addEventListener('click', () => {
        // A tap may leave focus on the page. Let the dialog return it to this count.
        button.focus({ preventScroll: true });
        view(row, option, limit, i === 2, link.href);
      });
      cell.replaceChildren(button);
    }
  }

  if (view) {
    const hint = document.querySelector('#latest-sales [data-month-sales]');
    if (hint && hint.dataset.monthSales === month) {
      // A ranked price can open a dedicated guide. Match the monthly row by town section even after sorting.
      const totals = new Map([...document.querySelectorAll('#town-table tbody td[data-n] a')]
        .map(link => [link.dataset.townSection || link.getAttribute('href'), Number(link.closest('td').dataset.n)]));
      for (const tr of document.querySelectorAll('#latest-sales tbody tr')) {
        const link = tr.querySelector('a');
        const total = totals.get(link?.getAttribute('href'));
        if (!total) continue;
        const option = [...type.options].find(o => '#' + o.value === link.hash);
        const matched = Number(tr.cells[1].textContent.replaceAll(',', ''));
        const median = Number(tr.cells[2].textContent.replace(/[$,]/g, ''));
        const slug = link.pathname.match(/^\/hdb-prices\/([a-z0-9-]+)\/$/)?.[1];
        if (!option || !slug || !Number.isSafeInteger(matched) || matched < 10 || matched > total ||
            !Number.isSafeInteger(median) || median <= 0) continue;
        offerSales(tr, { town: link.textContent, slug, total, matched, median, monthly: true }, option);
        hint.hidden = false;
      }
    }
    for (const group of document.querySelectorAll('#resale-budgets [data-space-example]')) {
      const option = [...type.options].find(o => o.value === group.dataset.spaceExample);
      if (!option) continue;
      for (const link of group.querySelectorAll('a[data-town]')) {
        const { town, total, matched, comparable, median } = link.dataset;
        const space = { area: Number(group.dataset.area), comparable: Number(comparable), median: Number(median) };
        const row = { town: link.textContent, slug: town, total: Number(total), matched: Number(matched), space };
        offerSales(link.closest('tr'), row, option, Number(group.dataset.limit));
      }
      group.querySelector('[data-space-hint]').hidden = false;
    }
    for (const table of document.querySelectorAll('#resale-budgets table[data-budget-example]')) {
      const option = [...type.options].find(o => o.value === table.dataset.budgetExample);
      if (!option) continue;
      for (const tr of table.tBodies[0].rows) {
        const { slug, total, matched, long } = tr.dataset;
        const row = { town: tr.cells[0].textContent, slug, total: Number(total), matched: Number(matched), long: Number(long) };
        offerSales(tr, row, option, Number(table.dataset.limit));
      }
    }
  }

  const action = view ? 'Select a count to see individual sales.' : 'Select a town for recent sales.';

  function clear() {
    if (dialog?.open) dialog.close();
    pending?.abort();
    pending = null;
    comparison = null;
    price.removeAttribute('aria-invalid');
    status.textContent = '';
    error.textContent = '';
    entries.length = 0;
    rows.replaceChildren();
    tryLimit?.remove();
    tryLimit = null;
    matches.hidden = next.hidden = true;
  }

  function show(result, option, limit, order) {
    const { matched, total, long, towns } = result;
    const facts = number(matched) + ' of ' + number(total) + ' ' + option.text + ' flats sold for $' +
      number(limit) + ' or less in the 12 months to ' + period + '.';
    let detail = '';
    if (matched) detail = long ? ' Of these, ' + number(long) + ' had at least 60 years left at sale.' :
      ' None had 60 years or more left at sale.';
    if (towns.length) {
      detail += ' ' + towns.length + (towns.length === 1 ? ' town had ' : ' towns had ') + 'at least ' + min + ' sales within budget.';
    } else if (result.firstLimit) {
      const amount = '$' + number(result.firstLimit);
      detail += ' The lowest price limit with at least ' + min + ' sales in one town was ' + amount + '.';
      tryLimit = document.createElement('button');
      tryLimit.type = 'button';
      tryLimit.textContent = 'Compare at ' + amount;
      tryLimit.setAttribute('aria-controls', 'budget-result');
      tryLimit.addEventListener('click', () => {
        price.value = number(result.firstLimit);
        compare();
        status.tabIndex = -1;
        status.focus({ preventScroll: true });
        status.scrollIntoView({ block: 'start' });
      });
      next.prepend(tryLimit);
    } else {
      detail += ' No town had ' + min + ' sales within this budget. Try another flat type.';
    }
    for (const row of towns) {
      const tr = rows.insertRow();
      const link = document.createElement('a');
      link.href = '/hdb-prices/' + row.slug + '/#' + option.value;
      link.textContent = row.town;
      const name = document.createElement('div');
      name.append(link);
      const place = document.createElement('small');
      const town = tr.insertCell();
      town.append(name);
      if (towns.length > 1) town.append(place);
      tr.insertCell().textContent = number(row.matched) + ' of ' + number(row.total);
      tr.insertCell().textContent = number(row.long);
      offerSales(tr, row, option, limit);
      // Keep row and column semantics when large text puts the town on its own line.
      tr.setAttribute('role', 'row');
      [...tr.cells].forEach((cell, i) => cell.setAttribute('role', i ? 'cell' : 'rowheader'));
      entries.push({ tr, place, town: row.town, matched: row.matched, long: row.long });
    }
    if (towns.length) prepareBudgetRanking({
      entries, rows, headings, description: matches.querySelector('p'), action, order,
      onSort(nextOrder) {
        comparison = { ...comparison, order: nextOrder };
        remember(comparison);
      },
    });
    matches.hidden = !towns.length;
    next.hidden = false;
    status.textContent = facts + detail + budgetCoverage(result);
  }

  // Keep this comparison in its own history entry. No price in the URL,
  // request, analytics, local storage or session storage.
  function remember(value) {
    try {
      history.replaceState({ ...history.state, townBudget: value }, '');
    } catch { /* A restricted history still allows a fresh comparison. */ }
  }

  async function compare(restore = false, order) {
    clear();
    const limit = parseBudget(price.value);
    if (!limit) {
      price.setAttribute('aria-invalid', 'true');
      error.textContent = 'Enter a positive price, for example 550,000, 650k or 1.1m.';
      price.focus();
      return;
    }
    const option = type.selectedOptions[0];
    const selection = { month, type: option.value, limit };
    if (['matched', 'matched-asc', 'long', 'long-asc'].includes(order)) selection.order = order;
    // A previously completed comparison can follow a section link even
    // while its sales are loading. Never save an unsubmitted edit.
    if (restore) comparison = selection;
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), 10000);
    try {
      let source = data;
      if (!source) {
        status.textContent = 'Loading recorded sales…';
        const response = await fetch('/hdb-prices/budget-sales.json', { signal: request.signal, credentials: 'omit' });
        if (!response.ok) throw new Error('No sale data');
        source = await response.json();
      }
      if (pending !== request) return;
      const result = compareBudget(source, {
        month, type: option.value, count: Number(option.dataset.count), limit, minimum: Number(min),
      });
      if (!result) throw new Error('Sale data is incomplete or out of date');
      data = source;
      price.value = number(limit);
      show(result, option, limit, selection.order);
      comparison = selection;
      if (!restore) {
        remember(selection);
        if (status.getBoundingClientRect().bottom > window.innerHeight - 85) {
          status.scrollIntoView({ block: 'center' });
        }
      }
    } catch {
      if (pending !== request) return;
      comparison = null;
      data = null;
      status.textContent = '';
      error.textContent = 'The sales data could not be loaded. Try again or use the examples below.';
    } finally {
      clearTimeout(timeout);
      if (pending === request) pending = null;
    }
  }

  next.querySelector('button').addEventListener('click', () => {
    price.focus();
    price.select();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!pending) compare();
  });
  function edit() {
    clear();
    if (history.state?.townBudget) remember(null);
  }
  price.addEventListener('input', edit);
  type.addEventListener('change', edit);
  finder.hidden = false;
  function restoreBudget() {
    const saved = history.state?.townBudget;
    if (saved === undefined) {
      // Section links do not copy history state. Carry only a completed search.
      if (comparison) remember(comparison);
    } else if (saved?.month === month && [...type.options].some(option => option.value === saved.type) &&
      Number.isFinite(saved.limit) && saved.limit > 0) {
      type.value = saved.type;
      price.value = number(saved.limit);
      if (comparison?.type !== saved.type || comparison.limit !== saved.limit || comparison.order !== saved.order) {
        compare(true, saved.order);
      }
    } else if (comparison || pending) {
      // A cleared entry must not retain another section's results.
      clear();
      price.value = '';
    }
  }
  restoreBudget();
  window.addEventListener('popstate', () => setTimeout(restoreBudget, 0));
}

if (typeof document !== 'undefined') {
  const finder = document.querySelector('.budget-finder');
  if (finder) setup(finder);
}
