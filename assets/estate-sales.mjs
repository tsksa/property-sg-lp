// Filter registered sales in place. The separate price check reads the same
// rows, including the ones currently hidden from the full list.
const words = text => text.toLowerCase().match(/[a-z]+|\d+[a-z]?/g) || [];

export function saleFilter(text) {
  const terms = words(text.trim()
    .replace(/^(?:block|blk)[.\s#]*(?=\d)/i, '')
    .replace(/^(\d{1,4})[\s-]+([a-z])\b/i, '$1$2'));
  const block = /^\d/.test(terms[0]) ? terms.shift() : '';
  return (number, raw, name) => {
    if (block && block !== number.toLowerCase() && block !== number.replace(/[a-z]$/i, '')) return false;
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

function setup(panel, list) {
  const query = panel.querySelector('#sale-query');
  const clear = panel.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  const help = status.textContent;
  const streets = [...document.querySelectorAll('[data-street-sales]')];
  const names = new Map(streets.map(span => [span.dataset.streetSales, span.textContent]));
  const rows = [...list.querySelectorAll('tr[data-b]')];
  if (!rows.length || rows.some(row => !names.has(row.dataset.s))) return;

  const groups = [...list.querySelectorAll('details.blk')].map(group => ({
    group, title: group.querySelector('summary'), rows: [...group.querySelectorAll('tr[data-b]')],
  }));
  let previous;
  function update() {
    const text = query.value.trim();
    clear.disabled = !query.value;
    if (text && !previous) previous = groups.map(({ group }) => group.open);
    const matches = saleFilter(text);
    let total = 0;
    for (const row of rows) {
      const { b, s } = row.dataset;
      row.hidden = !matches(b, s, names.get(s));
      if (!row.hidden) total++;
    }
    list.hidden = !total;
    groups.forEach(({ group, title, rows }, i) => {
      const count = rows.filter(row => !row.hidden).length;
      const name = names.get(rows[0].dataset.s);
      group.hidden = !count;
      title.textContent = name + ' (' + count + ')';
      if (text) group.open = count > 0 && (count === total || total <= 40);
      else if (previous) group.open = previous[i];
    });
    if (!text) previous = null;
    if (!text) status.textContent = help;
    else if (!total) status.textContent = 'No matching sales. Try just the block number or a shorter street name.';
    else {
      const collapsed = groups.some(({ group }) => !group.hidden && !group.open);
      status.textContent = total + ' of ' + rows.length + ' sales.' + (collapsed ? ' Open a street for details.' : '');
    }
  }

  function reset() {
    query.value = '';
    update();
    query.focus();
  }
  function showResults() {
    status.focus({ preventScroll: true });
    const heading = document.getElementById('all-sales');
    const space = heading && status.getBoundingClientRect().bottom - heading.getBoundingClientRect().top;
    const target = heading && space < window.innerHeight * 0.55 ? heading : panel;
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  query.addEventListener('input', update);
  query.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      update();
      showResults();
    } else if (event.key === 'Escape' && query.value) {
      event.preventDefault();
      reset();
    }
  });
  clear.addEventListener('click', reset);
  for (const span of streets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'show-street';
    button.textContent = span.textContent;
    button.setAttribute('aria-controls', list.id);
    button.addEventListener('click', () => {
      query.value = button.textContent;
      update();
      showResults();
    });
    span.replaceWith(button);
  }
  update();
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  const panel = document.getElementById('sales-filter');
  const list = document.getElementById('sale-records');
  if (panel && list) setup(panel, list);
}
