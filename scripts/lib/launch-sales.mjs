// Month-end project records cover every unit, including those a developer
// has yet to put on sale. Keep the two unsold counts separate everywhere.
export const URA_SALES = 'https://eservice.ura.gov.sg/property-market-information/pmiResidentialDeveloperSalesPrice';
export const DATA_LICENCE = 'https://data.gov.sg/open-data-licence';

export function salesBreakdown(project) {
  if (!project.salesPosition) return null;
  const { launched, sold } = project.salesPosition;
  const remaining = launched - sold;
  const pending = project.unitCount - launched;
  return { launched, sold, remaining, pending };
}

export function salesPositionHref(project) {
  return `${new URL(project.canonicalUrl).pathname}#balance-${project.slug}`;
}

// A planning estimate describes the development, never the first release.
export function unitCountLabel(project) {
  const count = project.unitCount.toLocaleString('en-SG');
  return project.unitCountIsEstimate ? 'about ' + count : count;
}
