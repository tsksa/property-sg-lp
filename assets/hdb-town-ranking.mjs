// Rank the medians already in each table. Towns with too few sales keep their
// other figures, but receive no rank for the unavailable comparison.
export function rankTowns(entries, basis) {
  const ranked = entries.filter(item => Number.isFinite(item[basis]));
  ranked.sort((a, b) => a[basis] - b[basis]);
  let rank;
  const results = ranked.map((item, i) => {
    if (i === 0 || item[basis] !== ranked[i - 1][basis]) rank = i + 1;
    return { ...item, rank };
  });
  for (const item of entries) {
    if (!Number.isFinite(item[basis])) results.push({ ...item, rank: null });
  }
  return results;
}

function setup(container) {
  const panel = container.querySelector('.rank-options');
  const select = panel.querySelector('select');
  const status = panel.querySelector('[role="status"]');
  const table = container.querySelector('table');
  const body = table.tBodies[0];
  const headers = table.tHead.rows[0].cells;
  const entries = Array.from(body.rows, row => ({
    row, all: Number(row.dataset.all), long: Number(row.dataset.long),
  }));

  function update() {
    const basis = select.value;
    const sorted = rankTowns(entries, basis);
    container.dataset.basis = basis;
    for (const header of headers) header.removeAttribute('aria-sort');
    headers[basis === 'long' ? 3 : 2].setAttribute('aria-sort', 'ascending');
    const ranked = sorted.filter(item => item.rank !== null).length;
    for (const { row, rank } of sorted) {
      row.cells[0].textContent = rank ?? '—';
      body.append(row);
    }
    status.textContent = ranked === entries.length
      ? `All ${ranked} towns ranked by median price, lowest first.`
      : `${ranked} towns ranked. The last ${entries.length - ranked} have fewer than 10 qualifying sales.`;
  }

  select.addEventListener('change', update);
  update();
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.hdb-ranking').forEach(setup);
}
