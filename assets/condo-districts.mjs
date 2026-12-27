// Keep all district links in the HTML. Filtering and sorting work locally on
// the same rounded prices, unit rates and counts a reader sees on each card.
export function findDistricts(rows, query, sort) {
  const value = query.trim().toLowerCase();
  const code = value.match(/^(?:district|d)?\s*([0-9]{1,2})$/);
  const terms = value.split(/\s+/);
  const matches = rows.filter(row => code
    ? row.number === Number(code[1])
    : terms.every(term => row.area.toLowerCase().includes(term)));
  return matches.sort((a, b) => {
    let diff = 0;
    if (sort === 'price') diff = a.price - b.price;
    if (sort === 'psf') diff = a.psf - b.psf;
    if (sort === 'sales') diff = b.sales - a.sales;
    return diff || a.number - b.number;
  });
}

function enableFinder(panel) {
  const input = panel.querySelector('input');
  const sort = panel.querySelector('select');
  const clear = panel.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  const grid = document.getElementById('district-list');
  if (!grid || !input || !sort || !clear || !status) return;
  const rows = [...grid.querySelectorAll('.town-card')].map(card => ({
    card,
    number: Number(card.dataset.district),
    area: card.querySelector('.area').textContent,
    price: Number(card.dataset.price),
    psf: Number(card.dataset.psf),
    sales: Number(card.dataset.sales),
  }));

  function update() {
    const matches = findDistricts(rows, input.value, sort.value);
    for (const row of rows) row.card.hidden = !matches.includes(row);
    for (const row of matches) grid.append(row.card);
    status.textContent = matches.length
      ? `${matches.length} district${matches.length === 1 ? '' : 's'}`
      : `No matches. Try an area or district number. Only districts with at least ${panel.dataset.minimum} sales are listed.`;
  }

  function reset() {
    input.value = '';
    sort.value = 'district';
    update();
    input.focus();
  }
  input.addEventListener('input', update);
  sort.addEventListener('change', update);
  clear.addEventListener('click', reset);
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      const first = grid.querySelector('a:not([hidden])');
      if (first) {
        event.preventDefault();
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: 'center' });
      }
    }
  });
  update();
  panel.hidden = false;
}

if (typeof document !== 'undefined') document.querySelectorAll('.district-find').forEach(enableFinder);
