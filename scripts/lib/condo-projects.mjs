import { monthLabel } from './condo-stats.mjs';

// Keep every price and project link readable before the optional filter runs.
export const projectAssets = `
<link rel="stylesheet" href="/assets/condo-projects.css">
<script type="module" src="/assets/condo-projects.mjs"></script>`;

export const projectLinks = count => count ? `
  <nav class="project-links" aria-label="District condo prices">
    <a href="#district-projects">See ${count} project${count === 1 ? '' : 's'}</a>
    <a href="/valuation.html?propType=Condo%20%2F%20Apartment">Value my condo</a>
  </nav>` : '';

const FIRST_PAGE = 20;
const columns = ['Project', 'Street', 'Tenure', 'Sales', 'Median per sq ft', 'Median price', 'Latest sale'];
const escapeText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function projectRow({ id, cells }) {
  if (!/^p-[a-z0-9-]+$/.test(id) || cells.length !== columns.length) throw new Error('Invalid project row');
  const values = cells.slice(1).map((cell, i) =>
    `<td role="cell" data-label="${columns[i + 1]}">${escapeText(cell)}</td>`);
  return `      <tr id="${id}" role="row"><th scope="row" role="rowheader">${escapeText(cells[0])}</th>${values.join('')}</tr>`;
}

function table(dn, rows, more = false) {
  return `<div class="tbl ptbl"><table role="table" aria-label="District ${dn} resale prices by project${more ? ' (continued)' : ''}">
    <thead role="rowgroup"><tr role="row">${columns.map(name => `<th scope="col" role="columnheader">${name}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">
${rows.map(projectRow).join('\n')}
    </tbody>
  </table></div>`;
}

export function projectSectionHtml({ dn, rows, minSales, generatedAt, comparison = '' }) {
  if (!rows.length) return '';
  const extra = rows.length - FIRST_PAGE;
  return `
  <section class="condo-projects" aria-labelledby="district-projects">
  <h2 id="district-projects">District ${dn} condo prices by project</h2>
  <p class="src" id="project-period">Projects with at least ${minSales} resale caveats in the 12 months to ${monthLabel(generatedAt)}, most sales first. Names follow URA records.</p>
  <div class="project-filter" role="search" aria-label="District ${dn} condo prices" hidden>
    <label>Project or street<input type="search" autocomplete="off" maxlength="100" spellcheck="false" aria-describedby="project-period"></label>
    <button type="button">Clear</button>
    <p role="status"></p>
  </div>
  <p class="project-empty" hidden>Try a shorter name or <a href="/condo-prices/#districts">check another district</a>. Projects with fewer than ${minSales} qualifying sales are excluded.</p>${comparison}
  ${table(dn, rows.slice(0, FIRST_PAGE))}${extra > 0 ? `
  <details class="more"><summary>Show ${extra} more project${extra === 1 ? '' : 's'}</summary>
  ${table(dn, rows.slice(FIRST_PAGE), true)}
  </details>` : ''}
  </section>`;
}
