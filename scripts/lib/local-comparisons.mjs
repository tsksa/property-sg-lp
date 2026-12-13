// Inputs are in descending sales-volume order, just like the tables below them.
// Only compare published medians. Skip a thin sample rather than filling gaps.
const escapeText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const dollars = n => '$' + Math.round(n).toLocaleString('en-SG');

export function streetComparison(town, month, streets) {
  if (!['Woodlands', 'Yishun'].includes(town)) return '';
  const [a, b] = streets.filter(row => Number.isFinite(row.four) && row.four > 0);
  if (!b) return '';
  const gap = Math.abs(Math.round(a.four) - Math.round(b.four));
  return `
  <p id="street-comparison"><strong>How do 4-room prices compare in ${town}?</strong> In the 12 months to ${escapeText(month)}, the HDB median was ${dollars(a.four)} on ${escapeText(a.street)} and ${dollars(b.four)} on ${escapeText(b.street)}, a gap of ${dollars(gap)}. These are the two busiest streets by total sales with a published 4-room median. The sales column includes all flat types. Check floor area, storey and remaining lease against <a href="/neighbour-prices/">sales in your block</a> before using either figure. <a href="/sell/guide/">Plan your sale</a>.</p>`;
}

export function projectComparison(district, month, projects) {
  if (![15, 19].includes(district)) return '';
  const [a, b] = projects.filter(p => p.n >= 10 && Number.isFinite(p.psf) && p.psf > 0);
  if (!b) return '';
  const description = p => `${escapeText(p.project)} (${escapeText(p.tenure)}) recorded ${p.n} resales at a median of ${dollars(p.psf)} per sq ft`;
  return `
  <p id="project-comparison"><strong>How do District ${district}’s two busiest resale projects compare?</strong> In the 12 months to ${escapeText(month)}, ${description(a)}. ${description(b)}. The gap of ${dollars(Math.abs(Math.round(a.psf) - Math.round(b.psf)))} per sq ft reflects different mixes of units. Compare similar sizes and lease ages within your own project before setting an asking price. <a href="/sell/guide/">Plan your sale</a>.</p>`;
}
