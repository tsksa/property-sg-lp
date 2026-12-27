// Convert a Singapore dollar amount exactly, including cents and common shorthand.
export function parseBudget(value) {
  const match = value.trim().match(/^(?:S?\$|SGD)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([km]?)$/i);
  if (!match) return null;
  const [, whole, fraction = '', suffix] = match;
  const places = { '': 2, k: 5, m: 8 }[suffix.toLowerCase()];
  if (fraction.length > places) return null;
  const cents = Number(whole.replaceAll(',', '') + fraction.padEnd(places, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents / 100 : null;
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
  towns.sort((a, b) => b.matched - a.matched || a.town.localeCompare(b.town));
  return { total, matched, long, towns };
}

const number = n => n.toLocaleString('en-SG', { maximumFractionDigits: 2 });

function setup(finder) {
  const form = finder.querySelector('form');
  const type = finder.querySelector('#budget-type');
  const price = finder.querySelector('#budget-price');
  const error = finder.querySelector('#budget-error');
  const status = finder.querySelector('[role=status]');
  const matches = finder.querySelector('.budget-matches');
  const rows = matches.querySelector('tbody');
  const next = finder.querySelector('.budget-next');
  const { month, period, min } = finder.dataset;
  let data, pending;

  function clear() {
    pending?.abort();
    pending = null;
    price.removeAttribute('aria-invalid');
    status.textContent = '';
    error.textContent = '';
    rows.replaceChildren();
    matches.hidden = next.hidden = true;
  }

  function show(result, option, limit) {
    const { matched, total, long, towns } = result;
    const facts = number(matched) + ' of ' + number(total) + ' ' + option.text + ' flats sold for $' +
      number(limit) + ' or less in the 12 months to ' + period + '.';
    let detail = ' Of these, ' + number(long) + ' had at least 60 years left at sale.';
    if (!matched) detail = ' Try a higher price or another flat type.';
    else if (!towns.length) detail += ' No town had ' + min + ' sales within this budget.';
    else detail += ' ' + towns.length + (towns.length === 1 ? ' town had ' : ' towns had ') + 'at least ' + min + ' sales within budget.';
    for (const row of towns) {
      const tr = rows.insertRow();
      const link = document.createElement('a');
      link.href = '/hdb-prices/' + row.slug + '/#' + option.value;
      link.textContent = row.town;
      tr.insertCell().append(link);
      tr.insertCell().textContent = number(row.matched) + ' of ' + number(row.total);
      tr.insertCell().textContent = number(row.long);
      // Keep row and column semantics when large text puts the town on its own line.
      tr.setAttribute('role', 'row');
      [...tr.cells].forEach((cell, i) => cell.setAttribute('role', i ? 'cell' : 'rowheader'));
    }
    matches.hidden = !towns.length;
    next.hidden = false;
    status.textContent = facts + detail;
  }

  // Keep this comparison in its own history entry. No price in the URL,
  // request, analytics, local storage or session storage.
  function remember(value) {
    try {
      history.replaceState({ ...history.state, townBudget: value }, '');
    } catch { /* A restricted history still allows a fresh comparison. */ }
  }

  async function compare(restore = false) {
    clear();
    const limit = parseBudget(price.value);
    if (!limit) {
      price.setAttribute('aria-invalid', 'true');
      error.textContent = 'Enter a positive price, for example 550,000, 650k or 1.1m.';
      price.focus();
      return;
    }
    const option = type.selectedOptions[0];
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
      show(result, option, limit);
      if (!restore) {
        remember({ month, type: option.value, limit });
        if (status.getBoundingClientRect().bottom > window.innerHeight - 85) {
          status.scrollIntoView({ block: 'center' });
        }
      }
    } catch {
      if (pending !== request) return;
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
  const saved = history.state?.townBudget;
  if (saved?.month === month && [...type.options].some(option => option.value === saved.type) &&
    Number.isFinite(saved.limit) && saved.limit > 0) {
    type.value = saved.type;
    price.value = number(saved.limit);
    compare(true);
  }
}

if (typeof document !== 'undefined') {
  const finder = document.querySelector('.budget-finder');
  if (finder) setup(finder);
}
