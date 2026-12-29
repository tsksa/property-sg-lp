// Only fields already published in the district tables belong in the public index.
export function projectRecord(district, row) {
  return {
    district, id: row.id, project: row.project, street: row.street || '—',
    price: Math.round(row.med), psf: Math.round(row.psf), sales: row.n,
  };
}

export function projectIndex(period, records, districts = []) {
  const sorted = [...records].sort((a, b) => b.sales - a.sales || Number(a.district) - Number(b.district)
    || a.id.localeCompare(b.id));
  // Keep district-wide size groups separate from the all-size project rows.
  const sizes = Object.fromEntries(districts.map(({ d, sizes }) => [d, Object.fromEntries(
    sizes.map(({ label, med, psf, n }) => [label, { price: Math.round(med), psf: Math.round(psf), sales: n }])
  )]));
  return { period, projects: sorted, sizes };
}

// Rank project entries, not individual sales. Never split a tie at the cutoff.
function districtLeaders({ rows, label }, month, minimum) {
  const counts = new Map();
  for (const p of rows) counts.set(p.district, (counts.get(p.district) || 0) + 1);
  const sorted = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
  if (sorted.length < 2) return '';
  const leaders = sorted.filter(([, count]) => count >= sorted[1][1]);
  const names = leaders.map(([code, count]) => `District ${Number(code)} (${count})`);
  const list = new Intl.ListFormat('en-SG').format(names);
  const result = leaders.length > 4
    ? `The highest count in any district was ${sorted[0][1]}.`
    : `The largest district counts were ${list}.`;
  return `
    <p>In the 12 months to ${month}, ${rows.length} project entries had at least ${minimum} resales and a median price of ${label}. ${result}</p>`;
}

// Use the published (rounded) medians, including projects on the boundary.
// One development can have separate entries in two districts.
export function projectMedians(index, month, esc) {
  const minimum = 5;
  const groups = [1, 1.5, 2].map(millions => {
    const limit = millions * 1_000_000;
    const rows = index.projects.filter(p => p.sales >= minimum && p.price <= limit);
    return { limit, label: `$${millions}m or less`, rows };
  });
  const items = groups.map(({ label, rows }) => {
    const p = rows[0]; // projectIndex puts the most sales first.
    if (!p) return `      <li><strong>${label}</strong> · No qualifying projects.</li>`;
    const count = rows.length.toLocaleString('en-SG');
    const link = row => `<a href="/condo-prices/d${row.district}/#${row.id}">${esc(row.project)}</a> (D${row.district})`;
    const ties = rows.filter(row => row.sales === p.sales);
    const tie = ties.length === 2
      ? ` ${link(ties[1])} tied on sales, with a median of $${ties[1].price.toLocaleString('en-SG')}.`
      : ties.length > 2 ? ` ${ties.length} entries shared the highest sales count.` : '';
    return `      <li><strong>${label}</strong> · ${count} project ${rows.length === 1 ? 'entry' : 'entries'}. ${link(p)} had ${p.sales.toLocaleString('en-SG')} sales at a median of $${p.price.toLocaleString('en-SG')}.${tie}</li>`;
  });
  return {
    guide: `<details class="median-guide">
    <summary>Which condo projects had medians up to $1m, $1.5m or $2m?</summary>
    <p>We counted projects with at least ${minimum} resales in one district in the 12 months to ${esc(month)}. Each limit includes lower medians. Examples show the projects with the most sales.</p>
    <ul>
${items.join('\n')}
    </ul>
    <p>These are past sale prices. Individual units can sell above or below the project median.</p>${districtLeaders(groups[1], esc(month), minimum)}
  </details>`,
    field: `<label class="project-limit" hidden>Project median
      <select aria-controls="district-list project-list" data-sales="${minimum}" autocomplete="off">
        <option value="">Any price</option>
${groups.map(g => `        <option value="${g.limit}">${g.label}</option>`).join('\n')}
      </select>
    </label>`,
  };
}

export function projectHighlights(index, month, esc) {
  const { projects } = index;
  if (!projects.length) return '';
  const links = projects.slice(0, 3).map(p => {
    const price = '$' + p.price.toLocaleString('en-SG');
    return `      <li><a href="/condo-prices/d${p.district}/#${p.id}">${esc(p.project)}</a> in District ${Number(p.district)} recorded ${p.sales} resales at a median of ${price}.</li>`;
  });
  return `
  <section id="project-examples" aria-labelledby="project-examples-title">
    <h2 id="project-examples-title">Condo projects with the most resales</h2>
    <p>We list ${projects.length.toLocaleString('en-SG')} project entries across the districts for the 12 months to ${esc(month)}. Sales without a project name count towards district and national figures only.</p>
    <ul>
${links.join('\n')}
    </ul>
    <p>Each median covers different sizes and floors. <a href="/valuation.html#condo-valuation">Compare an asking price with project sales</a> or <a href="/valuation.html?propType=Condo%20%2F%20Apartment">request a condo valuation</a>.</p>
  </section>`;
}

// Read the groups behind the published district tables. Never average their medians.
export function districtSizes({ districts, national, month, minimum, perSize, esc }) {
  const count = n => n.toLocaleString('en-SG');
  const money = n => '$' + count(Math.round(n));
  const bands = national.sizes.map(({ label, n, med, psf }) => {
    const rows = districts.flatMap(({ d, areaName, sizes }) => {
      const group = sizes.find(size => size.label === label);
      return group ? [{ d, areaName, ...group }] : [];
    }).sort((a, b) => Math.round(a.med) - Math.round(b.med) || Number(a.d) - Number(b.d));
    return { label, n, med, psf, rows };
  }).filter(band => band.rows.length);
  if (!bands.length) return '';

  const busiest = [...bands].sort((a, b) => b.n - a.n)[0];
  const [a, b] = [...busiest.rows].sort((x, y) => y.n - x.n || Number(x.d) - Number(y.d));
  const example = row => `<strong>${money(row.med)}</strong> in District ${Number(row.d)} (${count(row.n)} sales)`;
  const intro = b ? `
    <p>For homes of ${esc(busiest.label.toLowerCase())}, the median resale price was ${example(a)} and ${example(b)}. These districts had the most sales in that size range.</p>` : '';
  const included = bands.reduce((sum, band) => sum + band.rows.reduce((n, row) => n + row.n, 0), 0);
  const lists = bands.map(({ label, n, med, psf, rows }) => {
    const items = rows.map(r => `        <li><a href="/condo-prices/d${r.d}/#district-sizes"><span>D${r.d} · ${esc(r.areaName)}</span><strong>${money(r.med)}</strong><small>${money(r.psf)} psf · ${count(r.n)} sales</small></a></li>`);
    return `    <details>
      <summary>${esc(label)} <span>${rows.length} district${rows.length === 1 ? '' : 's'}</span></summary>
      <p class="src">Across Singapore, the median resale price for this size was <strong>${money(med)}</strong>. The median price per sq ft was ${money(psf)} (${count(n)} sales, 12 months to ${esc(month)}).</p>
      <p class="size-gap" hidden></p>
      <ul role="list">
${items.join('\n')}
      </ul>
      <a class="sizes-back" href="#compare-sizes">Back to sizes</a>
    </details>`;
  });
  return `
  <section class="size-compare" aria-labelledby="compare-sizes">
    <h3 id="compare-sizes" tabindex="-1">Compare condo prices by size and district</h3>${intro}
    <p>Choose a size to see the lowest median prices first. Open a district to check its projects.</p>
    <div class="size-pick" hidden>
      <button type="button" aria-expanded="false" aria-controls="size-choice">Compare two districts</button>
      <div id="size-choice" hidden>
        <label>First district<select autocomplete="off"><option value="">Choose a district</option></select></label>
        <label>Second district<select autocomplete="off"><option value="">Choose a district</option></select></label>
        <span role="status"></span>
      </div>
    </div>
${lists.join('\n')}
    <p class="src">${count(included)} of ${count(national.n)} Singapore resales in the 12 months to ${esc(month)}. We include districts with at least ${minimum} sales and show sizes with at least ${perSize} sales there. Small samples can vary widely. Age, tenure and floor also affect prices.</p>
  </section>`;
}
