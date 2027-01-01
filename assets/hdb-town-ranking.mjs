// A suppressed median does not hide a small count. Only towns with matching
// sales receive a rank when comparing the number of sales within budget.
export function rankTowns(entries, basis, byCount = false) {
  const key = byCount ? basis + 'Count' : basis;
  const available = item => Number.isFinite(item[key]) && (!byCount || item[key] > 0);
  const ranked = entries.filter(available);
  ranked.sort((a, b) => byCount ? b[key] - a[key] : a[key] - b[key]);
  let rank;
  const results = ranked.map((item, i) => {
    if (i === 0 || item[key] !== ranked[i - 1][key]) rank = i + 1;
    return { ...item, rank };
  });
  for (const item of entries) {
    if (!available(item)) results.push({ ...item, rank: null });
  }
  return results;
}

// Back can restore both selects after setup without firing change events.
// Avoid moving rows (and losing focus) when the table is already in sync.
export function bindRankingControls(lease, metric, render, view = window) {
  let basis, sort;
  function sync() {
    // A previous selection can survive even when the current prices are incomplete.
    if (metric && (!metric.value || metric.selectedOptions[0]?.disabled)) metric.value = 'price';
    if (basis === lease.value && sort === metric?.value) return;
    basis = lease.value;
    sort = metric?.value;
    render(basis, sort);
  }
  // Keep the existing budget links and give every other view its own
  // fragment. Changing a filter should not scroll or add a Back step.
  const key = lease.id;
  const links = key && metric ? [
    ['count', 'budget'], ['price', 'median'], ['low', 'lowest'],
  ].flatMap(([sort, name]) => ['all', 'long'].map(basis => ({
    sort, basis, hash: '#' + key + '-' + name + (basis === 'long' ? '-70' : ''),
  }))) : [];
  function openLink() {
    const link = links.find(item => item.hash === view.location?.hash);
    if (!link) return;
    lease.value = link.basis;
    metric.value = link.sort;
  }
  function remember() {
    sync();
    if (!key || !metric) return;
    try {
      const link = links.find(item => item.basis === basis && item.sort === sort);
      // An older copy of the article may only have the budget anchors.
      const target = link && view.document?.getElementById?.(link.hash.slice(1));
      view.history.replaceState({ ...view.history.state, [key]: { basis, sort } }, '', target ? link.hash : null);
    } catch { /* The controls still work without access to history. */ }
  }
  function restore() {
    const saved = view.history?.state?.[key];
    if (metric && ['all', 'long'].includes(saved?.basis) && ['price', 'count', 'low'].includes(saved.sort)) {
      lease.value = saved.basis;
      metric.value = saved.sort;
    } else {
      openLink();
    }
    sync();
  }
  lease.addEventListener('change', remember);
  metric?.addEventListener('change', remember);
  view.addEventListener('pageshow', restore);
  view.addEventListener('hashchange', restore);
  // Following a link to the current fragment does not fire hashchange.
  for (const link of view.document?.querySelectorAll('.rank-leaders > a') || []) {
    if (!links.some(item => item.hash === link.hash)) continue;
    link.addEventListener('click', event => {
      if (link.hash !== view.location.hash || event.defaultPrevented || event.button ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      openLink();
      remember();
    });
  }
  restore();
}

// Only show evidence for the period and lease column the reader chose.
// A newer annual file may still cover the window, but revisions can change it.
export function rankingSales(rows, { from, to, long, total, limit, within, median, lowest }) {
  if (!Array.isArray(rows) || !Number.isInteger(total) || total < 1 ||
      !Number.isSafeInteger(limit) || limit <= 0 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to)) return null;
  const start = new Date(to + '-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth() - 5);
  if (start.toISOString().slice(0, 7) !== from) return null;
  const period = rows.filter(row => row.month >= from && row.month <= to);
  if (long && period.some(row => !Number.isInteger(row.years))) return null;
  const sales = period.filter(row => !long || row.years >= 70)
    .sort((a, b) => a.cents - b.cents);
  if (sales.length !== total || sales.filter(row => row.cents <= limit).length !== within) return null;
  if (total >= 10) {
    const middle = sales[Math.floor(total / 2)].cents + sales[Math.floor((total - 1) / 2)].cents;
    if (middle !== median * 200 || sales[0].cents !== lowest * 100) return null;
  } else if (Number.isFinite(median) || Number.isFinite(lowest)) return null;
  return sales;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function showSales(entry, windowInfo, long, budgetOnly) {
  const { type, from, to, budget, period } = windowInfo;
  const basis = long ? 'long' : 'all';
  const limit = Number(budget.replace(/[$,]/g, '')) * 100;
  const total = entry[basis + 'Total'];
  const within = entry[basis + 'Count'];
  const link = entry.row.cells[1].querySelector('a');
  const town = link.pathname.split('/')[2];
  const dialog = element('dialog');
  dialog.className = 'rank-records';
  const header = element('div');
  const title = element('strong', link.textContent + ' · ' + type + ' sales');
  title.id = 'rank-records-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const close = element('button', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());
  header.append(title, close);
  const description = element('p', period + (long ? ' · 70+ years left at sale' : ' · All leases'));
  description.id = 'rank-records-period';
  dialog.setAttribute('aria-describedby', description.id);
  const status = element('p', 'Loading registered sales…');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  dialog.append(header, description, status);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();

  const retry = element('button', 'Try again');
  retry.type = 'button';
  retry.addEventListener('click', load);
  async function load() {
    if (dialog.contains(retry)) close.focus();
    retry.remove();
    status.textContent = 'Loading registered sales…';
    try {
      const { loadTown, parseTownSales, townSaleItem } = await import('./town-sales.mjs');
      if (!dialog.open) return;
      const data = await loadTown(town);
      if (!dialog.open) return;
      const rows = parseTownSales(data, { town, type, count: data.sales?.[type]?.length, to: data.to });
      const sales = rows && data.from <= from && data.to >= to && rankingSales(rows, {
        from, to, long, total, limit, within, median: entry[basis], lowest: entry[basis + 'Low'],
      });
      if (!sales) {
        status.textContent = 'The available records do not match this six-month table. Use the town link for the latest year of sales.';
        return;
      }
      const control = element('label');
      const only = element('input');
      only.type = 'checkbox';
      only.checked = budgetOnly;
      control.append(only, 'Show only sales at ' + budget + ' or less (' + within + ' of ' + total + ')');
      const list = element('ul');
      const pages = element('div');
      const prev = element('button', 'Previous');
      const next = element('button', 'Next');
      prev.type = next.type = 'button';
      pages.append(prev, next);
      status.before(control);
      dialog.append(list, pages);
      const size = 5;
      function render(first) {
        const count = only.checked ? within : total;
        const end = Math.min(first + size, count);
        status.textContent = count ? 'Showing ' + (first + 1) + '–' + end + ' of ' + count +
          (count === 1 ? ' sale.' : ' sales, lowest price first.') : 'No sales at this price. Clear the checkbox to see all prices.';
        list.replaceChildren(...sales.slice(first, end).map(townSaleItem));
        list.hidden = !count;
        pages.hidden = count <= size;
        prev.disabled = !first;
        next.disabled = end === count;
        function turn(offset) {
          render(offset);
          if (dialog.scrollHeight > dialog.clientHeight) {
            status.focus({ preventScroll: true });
            dialog.scrollTop = status.offsetTop - 12;
          } else if (prev.disabled || next.disabled) {
            (prev.disabled ? next : prev).focus();
          }
        }
        prev.onclick = () => turn(first - size);
        next.onclick = () => turn(end);
      }
      only.addEventListener('change', () => render(0));
      render(0);
    } catch {
      if (!dialog.open) return;
      status.textContent = 'Could not load these sales. The ranking table is still available.';
      dialog.append(retry);
    }
  }
  load();
}

function setup(container) {
  const panel = container.querySelector('.rank-options');
  const select = panel.querySelector('select');
  const metric = panel.querySelector('select[data-budget]');
  const status = panel.querySelector('[role="status"]');
  const table = container.querySelector('table');
  const body = table.tBodies[0];
  const headers = table.tHead.rows[0].cells;
  const entries = Array.from(body.rows, row => ({
    row, all: Number(row.dataset.all), long: Number(row.dataset.long),
    allTotal: Number(row.cells[2].querySelector('[data-total]')?.dataset.total),
    longTotal: Number(row.cells[3].querySelector('[data-total]')?.dataset.total),
    allCount: Number(row.cells[2].querySelector('small b')?.textContent),
    longCount: Number(row.cells[3].querySelector('small b')?.textContent),
    allLow: Number(row.cells[2].querySelector('[data-low]')?.dataset.low),
    longLow: Number(row.cells[3].querySelector('[data-low]')?.dataset.low),
  }));
  // Keep the choice hidden with older scripts. Older HTML may have the prices
  // but no option, so keep the fallback for those copies too.
  if (metric && entries.length && entries.every(item =>
    item.allLow > 0 && (!Number.isFinite(item.long) || item.longLow > 0))) {
    const low = metric.querySelector('option[value="low"]');
    if (low) {
      low.hidden = false;
      low.disabled = false;
    } else {
      metric.add(new Option('Lowest sale', 'low'));
    }
  }

  // Older HTML keeps its year-long town links and all sorting controls.
  const { type, from, to } = panel.dataset;
  if (metric && from && to && typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
    const period = container.querySelector('.rank-period span').textContent.split(' · ')[1];
    const info = { type, from, to, period, budget: metric.dataset.budget };
    container.querySelector('.rank-period small').textContent =
      '“See sales” uses these six months and your lease filter. Town links show a full year across all leases.';
    for (const entry of entries) {
      const heading = entry.row.cells[1];
      const open = element('button', 'See sales');
      open.type = 'button';
      open.className = 'rank-open';
      open.setAttribute('aria-haspopup', 'dialog');
      open.setAttribute('aria-label', 'See sales for ' + heading.textContent + ' ' + type + ' flats, ' + period);
      open.addEventListener('click', () => showSales(entry, info, select.value === 'long', metric.value === 'count'));
      heading.append(open);
      entry.open = open;
    }
  }

  function update(basis, sort) {
    const byCount = sort === 'count';
    const byLow = sort === 'low';
    const sorted = rankTowns(entries, byLow ? basis + 'Low' : basis, byCount);
    container.dataset.basis = basis;
    if (byCount !== container.hasAttribute('data-by-count') || byLow !== container.hasAttribute('data-by-low')) {
      container.toggleAttribute('data-by-count', byCount);
      container.toggleAttribute('data-by-low', byLow);
      for (const { row } of entries) {
        for (const cell of [row.cells[2], row.cells[3]]) {
          const median = cell.querySelector('span');
          const count = cell.querySelector('small:not([data-low])');
          const low = cell.querySelector('[data-low]');
          cell.prepend(median, count);
          if (byCount) cell.prepend(count);
          if (byLow && low) cell.prepend(low);
        }
      }
    }
    for (const header of headers) header.removeAttribute('aria-sort');
    headers[basis === 'long' ? 3 : 2].setAttribute('aria-sort', byCount ? 'descending' : 'ascending');
    const ranked = sorted.filter(item => item.rank !== null).length;
    for (const { row, rank, open, allTotal, longTotal } of sorted) {
      if (open) open.hidden = !(basis === 'long' ? longTotal : allTotal);
      row.cells[0].textContent = rank ?? '—';
      body.append(row);
    }
    if (byCount) {
      const sales = entries.reduce((n, item) => n + item[basis + 'Count'], 0);
      const lease = basis === 'long' ? ' with at least 70 years left' : '';
      status.textContent = `${sales} sales at ${metric.dataset.budget} or less${lease} across ${ranked} towns.`;
      return;
    }
    const measure = byLow ? 'lowest sale' : 'median price';
    status.textContent = ranked === entries.length
      ? `All ${ranked} towns ranked by ${measure}${byLow ? '' : ', lowest first'}.`
      : `${ranked} towns ranked by ${measure}. The last ${entries.length - ranked} have fewer than 10 qualifying sales.`;
  }

  if (metric) metric.closest('label').hidden = false;
  bindRankingControls(select, metric, update);
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.hdb-ranking').forEach(setup);
}
