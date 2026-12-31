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
    if (metric?.selectedOptions[0]?.disabled) metric.value = 'price';
    if (basis === lease.value && sort === metric?.value) return;
    basis = lease.value;
    sort = metric?.value;
    render(basis, sort);
  }
  lease.addEventListener('change', sync);
  metric?.addEventListener('change', sync);
  view.addEventListener('pageshow', sync);
  sync();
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
    for (const { row, rank } of sorted) {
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
