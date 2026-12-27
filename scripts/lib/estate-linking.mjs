// Shared internal-linking data + renderers for the /hdb-prices/ estate pages.
//
// Used by both generate-estate-pages.mjs (fresh generation from data.gov.sg)
// and scripts/patch-estate-linking.mjs (a one-off pass that applies the same
// markup to already-generated files when a full regenerate isn't possible,
// e.g. no network access to data.gov.sg). Keeping the markup in one module
// means both paths render byte-identical blocks.
//
// JOE-289 cycle 2: the 26 town pages had exactly one inbound link each (from
// the hub) and zero outbound links to each other, to new-launch projects, or
// to any other tool/content page on the site — the site's highest-demand
// keyword cluster was carrying almost no internal PageRank.

// Adjacency is approximate real-world Singapore town geography (used only to
// pick genuinely nearby towns for internal links, not for any data claim).
export const NEARBY_TOWNS = {
  'ang-mo-kio': ['bishan', 'serangoon', 'yishun', 'hougang', 'toa-payoh'],
  'bedok': ['tampines', 'marine-parade', 'pasir-ris', 'geylang'],
  'bishan': ['ang-mo-kio', 'toa-payoh', 'serangoon', 'hougang'],
  'bukit-batok': ['choa-chu-kang', 'jurong-east', 'bukit-panjang', 'clementi'],
  'bukit-merah': ['queenstown', 'central-area', 'clementi', 'geylang'],
  'bukit-panjang': ['choa-chu-kang', 'bukit-batok', 'bukit-timah', 'woodlands'],
  'bukit-timah': ['bukit-panjang', 'clementi', 'queenstown', 'bishan'],
  'central-area': ['bukit-merah', 'kallang-whampoa', 'geylang', 'queenstown'],
  'choa-chu-kang': ['bukit-panjang', 'bukit-batok', 'jurong-west', 'woodlands'],
  'clementi': ['queenstown', 'jurong-east', 'bukit-timah', 'bukit-merah'],
  'geylang': ['kallang-whampoa', 'marine-parade', 'central-area', 'toa-payoh'],
  'hougang': ['serangoon', 'sengkang', 'punggol', 'ang-mo-kio'],
  'jurong-east': ['jurong-west', 'clementi', 'bukit-batok'],
  'jurong-west': ['jurong-east', 'choa-chu-kang', 'bukit-batok'],
  'kallang-whampoa': ['central-area', 'toa-payoh', 'geylang', 'serangoon'],
  'marine-parade': ['geylang', 'bedok', 'central-area'],
  'pasir-ris': ['tampines', 'punggol', 'sengkang', 'bedok'],
  'punggol': ['sengkang', 'hougang', 'pasir-ris', 'serangoon'],
  'queenstown': ['bukit-merah', 'clementi', 'central-area', 'bukit-timah'],
  'sembawang': ['yishun', 'woodlands', 'ang-mo-kio', 'sengkang'],
  'sengkang': ['punggol', 'hougang', 'serangoon', 'pasir-ris'],
  'serangoon': ['hougang', 'ang-mo-kio', 'bishan', 'sengkang'],
  'tampines': ['bedok', 'pasir-ris', 'sengkang', 'hougang'],
  'toa-payoh': ['bishan', 'ang-mo-kio', 'kallang-whampoa', 'central-area'],
  'woodlands': ['sembawang', 'choa-chu-kang', 'yishun', 'bukit-panjang'],
  'yishun': ['sembawang', 'ang-mo-kio', 'woodlands', 'hougang'],
};

// Town -> the URA postal district its HDB estate mostly sits in. Used only to
// surface plausibly-relevant new-launch projects, not as a legal boundary.
export const TOWN_DISTRICT = {
  'ang-mo-kio': 'D20',
  'bedok': 'D16',
  'bishan': 'D20',
  'bukit-batok': 'D23',
  'bukit-merah': 'D03',
  'bukit-panjang': 'D23',
  'bukit-timah': 'D21',
  'central-area': 'D01',
  'choa-chu-kang': 'D23',
  'clementi': 'D05',
  'geylang': 'D14',
  'hougang': 'D19',
  'jurong-east': 'D22',
  'jurong-west': 'D22',
  'kallang-whampoa': 'D12',
  'marine-parade': 'D15',
  'pasir-ris': 'D18',
  'punggol': 'D19',
  'queenstown': 'D03',
  'sembawang': 'D27',
  'sengkang': 'D19',
  'serangoon': 'D19',
  'tampines': 'D18',
  'toa-payoh': 'D12',
  'woodlands': 'D25',
  'yishun': 'D27',
};

// Districts with no HDB town page of their own — mostly the private-housing-heavy
// central districts, plus D24 (Tengah: too new for enough resale history to have
// earned a page yet) — still have active launches worth surfacing. Each maps to
// the one existing town page that's geographically closest or administratively
// overlapping, so a launch there isn't orphaned from the /hdb-prices/ cluster,
// the site's strongest internal-link-equity source. Same non-legal, non-market-
// data caveat as NEARBY_TOWNS above: this is a proximity heuristic, not a claim.
//
// JOE-289 cycle: found via an internal-link audit that 10 of 26 active
// (selling/upcoming) new-launch pages — D02, D04, D08, D09, D10, D11, D17, D26 —
// had zero inbound links from any of the 26 town pages, because their district
// simply has no town in TOWN_DISTRICT to match against.
export const UNMAPPED_DISTRICT_FALLBACK = {
  D02: 'bukit-merah', // Tanjong Pagar/Anson — borders Tiong Bahru/Alexandra
  D04: 'bukit-merah', // Telok Blangah/Keppel/Sentosa — HDB's own Bukit Merah town includes Telok Blangah
  D08: 'kallang-whampoa', // Little India/Farrer Park — borders Boon Keng/Whampoa
  D09: 'central-area', // Orchard/River Valley — closest existing "central" town page
  D10: 'bukit-timah', // Holland/Tanglin/Ardmore — closest namesake town page
  D11: 'toa-payoh', // Novena/Watten Estate — borders Toa Payoh
  D17: 'pasir-ris', // Changi/Loyang — adjoins Pasir Ris along the east coast
  D24: 'choa-chu-kang', // Lim Chu Kang/Tengah — Tengah new town was carved from Choa Chu Kang
  D26: 'ang-mo-kio', // Upper Thomson/Springleaf — borders Ang Mo Kio/Bishan
};

// Inverted: town slug -> extra district(s) to pull launches from, beyond its own
// TOWN_DISTRICT entry. Derived so the two maps can't drift out of sync.
const EXTRA_DISTRICTS_BY_TOWN = Object.entries(UNMAPPED_DISTRICT_FALLBACK).reduce((acc, [district, slug]) => {
  (acc[slug] ||= []).push(district);
  return acc;
}, {});

// The reverse lookup: town slugs whose estate sits in `district` ('D19'), plus
// its fallback town when the district has none of its own. JOE-448: launch
// pages are the cluster Google revisits most, yet linked no town price page;
// this is how a launch page finds the town pages near it.
export function townsForDistrict(district) {
  const towns = Object.keys(TOWN_DISTRICT).filter((slug) => TOWN_DISTRICT[slug] === district);
  const fallback = UNMAPPED_DISTRICT_FALLBACK[district];
  if (fallback && !towns.includes(fallback)) towns.push(fallback);
  return towns;
}

const ACTIVE_STATUSES = new Set(['selling', 'upcoming']);

export function projectsByDistrictFromFile(projectsJson) {
  const map = new Map();
  for (const p of projectsJson.projects || []) {
    if (!ACTIVE_STATUSES.has(p.status)) continue;
    if (!map.has(p.district)) map.set(p.district, []);
    map.get(p.district).push(p);
  }
  return map;
}

export function crumbsNav(breadcrumbName, esc, parent = null) {
  const middle = parent ? ` &rsaquo; <a href="${parent.path}">${esc(parent.name)}</a>` : '';
  const last = breadcrumbName ? ` &rsaquo; <span>${esc(breadcrumbName)}</span>` : '';
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/hdb-prices/">HDB Prices by Town</a>${middle}${last}</nav>`;
}

export function nearbyTownsBlock(slug, townMeta) {
  const nearby = (NEARBY_TOWNS[slug] || []).filter((s) => s !== slug && townMeta.has(s)).slice(0, 6);
  if (!nearby.length) return '';
  const cards = nearby
    .map((s) => `    <a class="town-card" href="/hdb-prices/${s}/"><span class="t">${townMeta.get(s)} HDB resale prices</span></a>`)
    .join('\n');
  return `  <h2>Nearby towns</h2>\n  <div class="town-grid">\n${cards}\n  </div>`;
}

export function newLaunchesBlock(slug, townTitle, projectsByDistrict, esc) {
  const districts = [TOWN_DISTRICT[slug], ...(EXTRA_DISTRICTS_BY_TOWN[slug] || [])].filter(Boolean);
  const launches = districts.flatMap((d) => projectsByDistrict.get(d) || []);
  if (!launches.length) return '';
  const items = launches
    .map((p) => `    <li><a href="${p.canonicalUrl}">${esc(p.name)}</a> — ${esc(p.location)}, ${p.district}</li>`)
    .join('\n');
  return `  <h2>New launches near ${esc(townTitle)}</h2>\n  <ul class="link-list">\n${items}\n  </ul>`;
}

// The agency estimate and the official Request for Value serve different purposes.
export const REQUEST_FOR_VALUE = '<p style="margin-top:12px">HDB’s value can differ from the median. Buying with CPF or a loan? Submit your <a href="/sell/guide/#hdb-valuation-request">HDB valuation request</a> by the next working day after the Option Date.</p>';

// JOE-448: town pages answer "<town> HDB resale price" searches from sellers
// but linked only articles and tools, never the selling service itself.
//
// JOE-469: the calculator anchor names what it is ("HDB loan calculator"),
// the loan comparison guide is linked, and two links follow the town's lease
// profile (counted from its 12-month sales, see leaseProfile()): where more
// than 40% of sales had under 60 years left, the valuation guide leads the
// reading list; where more than 40% had 80 or more, the MOP timeline does.
export const OLD_LEASE_SHARE = 0.4;

export function readingBlock(townTitle, esc, profile = null) {
  const valuation = '<li><a href="/insights/hdb-valuation-explained.html">HDB valuation and COV calculator</a></li>';
  const howLong = '<li><a href="/insights/how-long-to-sell-hdb-singapore-2026.html">How long it takes to sell in 2026</a></li>';
  const mop = '<li><a href="/insights/selling-hdb-after-mop-singapore.html">Selling after MOP: the 5-step timeline</a></li>';
  let articles = [valuation, howLong, mop];
  if (profile?.under60 > OLD_LEASE_SHARE) {
    articles = ['<li><a href="/insights/hdb-valuation-explained.html">Older lease? How HDB valuation and pricing work</a></li>', howLong, mop];
  } else if (profile?.over80 > OLD_LEASE_SHARE) {
    articles = ['<li><a href="/insights/selling-hdb-after-mop-singapore.html">Just past MOP? The 5-step selling timeline</a></li>', valuation, howLong];
  }
  return `  <h2>Useful reading for ${esc(townTitle)} sellers</h2>
  <ul class="link-list">
    <li>Selling a flat in ${esc(townTitle)}? <a href="/sell-hdb/singapore/">HDB selling service</a></li>
    <li><a href="/valuation.html">Joe’s free price estimate</a></li>
    <li><a href="/insights/how-to-sell-hdb-flat-singapore.html">How to sell your HDB flat, step by step</a></li>
    ${articles.join('\n    ')}
    <li><a href="/insights/property-agent-commission-singapore.html">Compare commission quotes</a></li>
    <li><a href="/calculator/">HDB loan calculator</a></li>
    <li><a href="/insights/hdb-loan-vs-bank-loan-singapore.html">HDB loan vs bank loan: rates and downpayment</a></li>
    <li><a href="/glossary/">Property glossary — CPF, OTP, MOP &amp; more</a></li>
  </ul>`;
}

export const ESTATE_LINKING_CSS = `.crumbs{max-width:1000px;margin:14px auto 0;padding:0 24px;font-size:0.82rem;color:var(--muted)}.crumbs a{color:var(--muted)}.crumbs a:hover{color:var(--emerald-text)}.link-list{list-style:none}.link-list li{padding:10px 0;border-bottom:1px solid rgba(11,30,63,0.06)}.link-list li:last-child{border-bottom:none}`;
