// Match words across the two visible name fields. Never send the search
// to a service or add it to the page URL. A street number must match in full.
const words = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
const streetTypes = { rd: 'road', ave: 'avenue', st: 'street', dr: 'drive', ln: 'lane', cres: 'crescent' };

// Use the same conversion and unrounded boundaries for the URA tables and the
// owner's floor area. A missing size group must never fall into the next one.
export const SQM_TO_SQFT = 10.7639;
export const SIZE_BANDS = [
  { label: 'Up to 700 sqft', upToSqft: 700 },
  { label: '701–1,000 sqft', upToSqft: 1000 },
  { label: '1,001–1,400 sqft', upToSqft: 1400 },
  { label: 'Above 1,400 sqft', upToSqft: Infinity },
];

export function sizeBand(area, unit) {
  const sqft = unit === 'sqm' ? area * SQM_TO_SQFT : area;
  return SIZE_BANDS.find(b => sqft <= b.upToSqft);
}

// This label appears on different streets and does not identify a development.
export function hasProjectName(name) {
  return typeof name === 'string' && !!name.trim() && !/^residential\s+apartments$/i.test(name.trim());
}

export function projectMatcher(query) {
  const terms = words(query);
  if (!terms.length) return null;
  return (project, street) => {
    const parts = words(`${project} ${street}`);
    return terms.every(term => /^\d+$/.test(term)
      ? parts.includes(term)
      : parts.some(part => part.includes(term) || part === streetTypes[term]));
  };
}

function setupProjects(section) {
  const panel = section.querySelector('.project-filter');
  const input = panel.querySelector('input');
  const status = panel.querySelector('[role="status"]');
  const more = section.querySelector('details.more');
  const summary = more?.querySelector('summary');
  const comparison = section.querySelector('#project-comparison');
  const empty = section.querySelector('.project-empty');
  const tables = [...section.querySelectorAll('.ptbl')].map(table => ({
    table,
    rows: [...table.querySelectorAll('tbody tr')].map(row => ({
      row, project: row.cells[0].textContent, street: row.cells[1].textContent,
    })),
  }));
  const total = tables.reduce((n, group) => n + group.rows.length, 0);
  let filtering = false;
  let wasOpen = false;

  function apply() {
    const matches = projectMatcher(input.value);
    const active = Boolean(matches);
    let count = 0;
    if (more && active && !filtering) wasOpen = more.open;
    for (const { table, rows } of tables) {
      const before = count;
      for (const { row, project, street } of rows) {
        row.hidden = active && !matches(project, street);
        if (!row.hidden) count++;
      }
      table.hidden = count === before;
    }
    if (more) {
      more.hidden = more.querySelector('.ptbl').hidden;
      summary.hidden = active;
      if (active) more.open = !more.hidden;
      else if (filtering) more.open = wasOpen;
    }
    if (comparison) comparison.hidden = active;
    filtering = active;
    empty.hidden = count > 0;
    status.textContent = count === 0 ? 'No matching projects.'
      : active ? `Matching projects — ${count} of ${total}.` : `Search all ${total} project${total === 1 ? '' : 's'}.`;
  }

  function reset() {
    input.value = '';
    apply();
  }

  function revealLinkedProject() {
    if (!location.hash.startsWith('#p-') || !filtering) return;
    const row = document.getElementById(location.hash.slice(1));
    if (!row || !section.contains(row)) return;
    reset();
    if (more?.contains(row)) more.open = true;
    // Finish fragment navigation after restoring the rows. Otherwise browser
    // scroll anchoring can return to the previously focused search field.
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (location.hash === '#' + row.id && !filtering) row.scrollIntoView({ block: 'start' });
    });
  }

  input.addEventListener('input', apply);
  panel.querySelector('button').addEventListener('click', () => {
    reset();
    input.focus();
  });
  window.addEventListener('hashchange', revealLinkedProject);
  // Following the same project a second time does not fire hashchange.
  document.querySelector('.district-sales')?.addEventListener('click', event => {
    if (!filtering || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target.closest('a[href^="#p-"]');
    if (link && link.hash === location.hash) revealLinkedProject();
  });
  panel.hidden = false;
  apply();
  revealLinkedProject();
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.condo-projects').forEach(setupProjects);
}
