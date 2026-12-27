// Only fields already published in the district tables belong in the public index.
export function projectRecord(district, row) {
  return {
    district, id: row.id, project: row.project, street: row.street || '—',
    price: Math.round(row.med), psf: Math.round(row.psf), sales: row.n,
  };
}

export function projectIndex(period, records) {
  const sorted = [...records].sort((a, b) => b.sales - a.sales || Number(a.district) - Number(b.district)
    || a.id.localeCompare(b.id));
  return { period, projects: sorted };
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
