import { projectMatcher } from './condo-projects.mjs';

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

// The published list has no unit or owner details. Load it once per page on
// the first search or price selection. The terms never leave the browser.
const numberQuery = /^(?:district|d)?\s*(\d{1,2})$/i;
const pageSize = 8;

export function findProjects(projects, query, sort, filter = null) {
  const value = query.trim();
  const only = value.match(numberQuery);
  const prefix = value.match(/^(?:district|d)\s*(\d{1,2})\s+(.+)$/i);
  const district = (only || prefix)?.[1];
  const match = only ? null : projectMatcher(prefix ? prefix[2] : value);
  if (!district && !match && (!filter || value)) return [];
  return projects.filter(p =>
    (!filter || (p.price <= filter.limit && p.sales >= filter.minimum)) &&
    (!district || Number(p.district) === Number(district)) && (!match || match(p.project, p.street))
  ).sort((a, b) => {
    const diff = sort === 'price' ? a.price - b.price : sort === 'psf' ? a.psf - b.psf
      : sort === 'sales' ? b.sales - a.sales : Number(a.district) - Number(b.district);
    return diff || b.sales - a.sales || a.project.localeCompare(b.project);
  });
}

// A neighbourhood label can appear in more than one district. Never treat
// all the projects in a district as matches within that neighbourhood.
export function districtOptions(rows, projects, query, filter) {
  if (!filter || !projects) return [];
  const area = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!area) return [];
  return rows.filter(row => row.area.toLowerCase().split(',').some(name => name.trim() === area))
    .map(row => {
      const code = 'D' + String(row.number).padStart(2, '0');
      return { code, count: findProjects(projects, code, 'district', filter).length };
    });
}

export function validDirectory(data, period, expected, districts) {
  return data?.period === period && Array.isArray(data.projects) && data.projects.length === expected
    && data.projects.every(p => p && typeof p.district === 'string' && /^\d{2}$/.test(p.district)
      && districts.has(Number(p.district)) && typeof p.id === 'string' && /^p-[a-z0-9-]+$/.test(p.id)
      && typeof p.project === 'string' && p.project && typeof p.street === 'string'
      && [p.sales, p.price, p.psf].every(n => Number.isSafeInteger(n) && n > 0));
}

function projectCard(p) {
  const card = document.createElement('a');
  card.className = 'town-card';
  card.href = `/condo-prices/d${p.district}/#${p.id}`;
  const title = document.createElement('strong');
  title.textContent = p.project;
  const street = document.createElement('span');
  street.textContent = `D${p.district} · ${p.street}`;
  const metrics = document.createElement('span');
  metrics.className = 'm';
  const price = document.createElement('strong');
  price.textContent = `$${p.price.toLocaleString('en-SG')} median`;
  metrics.append(price, ` $${p.psf.toLocaleString('en-SG')} psf · ${p.sales.toLocaleString('en-SG')} sales`);
  card.append(title, street, metrics);
  return card;
}

function enableFinder(panel) {
  const input = panel.querySelector('input');
  const sort = panel.querySelector('select');
  const median = panel.querySelector('.project-limit select');
  const prompt = panel.querySelector('.search-prompt');
  const clear = panel.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  const grid = document.getElementById('district-list');
  const results = document.getElementById('project-results');
  const list = document.getElementById('project-list');
  const offline = document.querySelector('.project-offline');
  const more = results?.querySelector('button');
  const retry = offline?.querySelector('button');
  const examples = document.getElementById('project-examples');
  const options = document.querySelector('.area-options');
  if (!grid || !input || !sort || !clear || !status || !list || !more || !retry) return;
  const rows = [...grid.querySelectorAll('.town-card')].map(card => ({
    card,
    number: Number(card.dataset.district),
    area: card.querySelector('.area').textContent,
    price: Number(card.dataset.price),
    psf: Number(card.dataset.psf),
    sales: Number(card.dataset.sales),
  }));
  const districts = new Set(rows.map(row => row.number));
  const expected = Number(panel.dataset.projects);
  let projects;
  let loading = false;
  let failed = false;
  let matches = [];

  async function load() {
    loading = true;
    try {
      const response = await fetch('/condo-prices/projects.json', { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Project search is unavailable');
      const data = await response.json();
      if (!validDirectory(data, panel.dataset.period, expected, districts)) throw new Error('Project index mismatch');
      projects = data.projects;
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
    // Read the current terms again. A slow response must not undo a reset.
    update();
  }

  function showMore() {
    const start = list.childElementCount;
    for (const p of matches.slice(start, start + pageSize)) list.append(projectCard(p));
    more.hidden = list.childElementCount >= matches.length;
  }

  function suggestDistricts(choices) {
    if (!options) return;
    options.replaceChildren();
    options.hidden = !choices.length;
    if (!choices.length) return;
    const intro = document.createElement('p');
    intro.textContent = 'Search the whole district, including other areas.';
    options.append(intro);
    for (const { code, count } of choices) {
      if (!count) {
        const all = document.createElement('a');
        all.href = '/condo-prices/' + code.toLowerCase() + '/#district-projects';
        all.textContent = code + ' projects at all prices';
        options.append(all);
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-controls', 'project-list');
      button.textContent = `Show ${code} · ${count} ${count === 1 ? 'project' : 'projects'}`;
      button.addEventListener('click', () => {
        input.value = code;
        update();
        const first = list.querySelector('a');
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: 'center' });
      });
      options.append(button);
    }
  }

  function update() {
    const query = /[\p{L}\p{N}]/u.test(input.value) ? input.value.trim() : '';
    const filter = median?.value ? { limit: Number(median.value), minimum: Number(median.dataset.sales) } : null;
    const searching = !!query || !!filter;
    if (prompt) prompt.textContent = filter && !options ? 'Project, street or district number' : 'Project, street, area or district';
    // A district median can exceed the limit even when a project qualifies.
    const areas = filter ? [] : findDistricts(rows, query, sort.value);
    for (const row of rows) row.card.hidden = !areas.includes(row);
    for (const row of areas) grid.append(row.card);
    matches = projects && searching ? findProjects(projects, query, sort.value, filter) : [];
    const choices = options ? districtOptions(rows, projects, query, filter) : [];
    suggestDistricts(choices);
    list.replaceChildren();
    results.hidden = !matches.length;
    offline.hidden = !searching || !failed;
    if (examples) examples.hidden = searching;
    if (matches.length) showMore();
    const count = (n, label) => `${n.toLocaleString('en-SG')} ${label}${n === 1 ? '' : 's'}`;
    const areaCount = filter ? 'Project medians' : count(areas.length, 'district');
    if (!searching) {
      status.textContent = `${areaCount} · ${expected.toLocaleString('en-SG')} project entries`;
      return;
    }
    if (!projects && !failed && !loading) load();
    if (loading) status.textContent = `${areaCount} · Searching projects…`;
    else if (failed) status.textContent = `${areaCount} · Project search unavailable`;
    else if (filter) {
      const sample = `at least ${filter.minimum} sales`;
      if (choices.length) {
        const names = matches.length ? count(matches.length, 'result') : 'No results';
        status.textContent = `${names} by name or street within this limit · ${sample} per project. District options below.`;
      } else status.textContent = matches.length
        ? `${count(matches.length, 'result')} · ${sample} per project`
        : `No projects match this price with ${sample}. Try a district number or choose Any price.`;
    } else if (matches.length || areas.length) {
      status.textContent = [areas.length && areaCount, matches.length && count(matches.length, 'project')]
        .filter(Boolean).join(' · ');
    } else if (numberQuery.test(query)) {
      status.textContent = `No matching district. Try D01 to D28. Only districts with at least ${panel.dataset.minimum} resales are listed.`;
    } else status.textContent = 'No matches. Try a shorter name or a district. Projects need at least two or three sales to appear, depending on the district.';
  }

  input.addEventListener('input', update);
  sort.addEventListener('change', update);
  if (median) {
    median.parentElement.hidden = false;
    median.addEventListener('change', update);
  }
  clear.addEventListener('click', () => {
    input.value = '';
    sort.value = 'district';
    if (median) median.value = '';
    update();
    input.focus();
  });
  retry.addEventListener('click', () => {
    failed = false;
    update();
    input.focus();
  });
  more.addEventListener('click', () => {
    const before = list.childElementCount;
    showMore();
    list.children[before]?.focus();
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      const first = grid.querySelector('a:not([hidden])') || list.querySelector('a') || options?.querySelector('button,a');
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

// Keep the price order of each size list. Some districts have too few sales
// to publish every size, so a missing figure must never look like zero sales.
export function sizeSelection(codes, selected) {
  const visible = selected.length ? codes.filter(code => selected.includes(code)) : codes;
  const missing = selected.filter(code => !codes.includes(code));
  const label = selected.length ? visible.join(' · ') || 'No figures'
    : `${codes.length} district${codes.length === 1 ? '' : 's'}`;
  return { visible, missing, label };
}

function enableSizeComparison(section) {
  const panel = section.querySelector('.size-pick');
  if (!panel) return;
  const toggle = panel.querySelector('button');
  const fields = panel.querySelector('#size-choice');
  const selects = [...fields.querySelectorAll('select')];
  const status = fields.querySelector('[role="status"]');
  const names = new Map();
  const bands = [...section.querySelectorAll('details')].map(list => {
    const rows = [...list.querySelectorAll('li')].map(item => {
      const name = item.querySelector('span').textContent;
      const code = name.split(' · ')[0];
      names.set(code, name);
      return { item, code };
    });
    return { rows, count: list.querySelector('summary span'), gap: list.querySelector('.size-gap') };
  });
  if (names.size < 2) return;
  for (const code of [...names.keys()].sort()) {
    for (const select of selects) select.add(new Option(names.get(code), code));
  }

  function update() {
    const selected = selects.map(select => select.value).filter(Boolean);
    for (const select of selects) {
      for (const option of select.options) {
        option.disabled = selected.includes(option.value) && option.value !== select.value;
      }
    }
    for (const { rows, count, gap } of bands) {
      const { visible, missing, label } = sizeSelection(rows.map(row => row.code), selected);
      for (const { item, code } of rows) item.hidden = !visible.includes(code);
      count.textContent = label;
      gap.hidden = !missing.length;
      gap.textContent = missing.length ? `Too few sales to show this size for ${missing.join(' and ')}.` : '';
    }
    status.textContent = selected.length
      ? `${selected.join(' and ')} selected. Choose a size below.`
      : 'Choose one or two districts to narrow the lists below.';
  }

  for (const select of selects) select.addEventListener('change', update);
  toggle.addEventListener('click', () => {
    fields.hidden = !fields.hidden;
    toggle.setAttribute('aria-expanded', String(!fields.hidden));
    toggle.textContent = fields.hidden ? 'Compare two districts' : 'Show all districts';
    if (fields.hidden) for (const select of selects) select.value = '';
    update();
  });
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.district-find').forEach(enableFinder);
  document.querySelectorAll('.size-compare').forEach(enableSizeComparison);
}
