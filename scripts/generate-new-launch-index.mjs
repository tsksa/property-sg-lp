#!/usr/bin/env node

import fs from 'node:fs';
import { formatDate, launchWindowLabel, launchMilestones } from './lib/launch-timing.mjs';
import { URA_SALES, DATA_LICENCE, salesBreakdown, salesPositionHref } from './lib/launch-sales.mjs';
import catalogSearch from '../new-launches/new-launches.js';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { consentBannerHtml } from './lib/consent-banner.mjs';
import { mobileHeaderAssetsHtml } from './lib/mobile-header.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { priceDistricts } from './lib/price-links.mjs';

const { searchTokens, matchesSearch } = catalogSearch;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'new-launches', 'projects.json');
const INDEX_PATH = path.join(ROOT, 'new-launches', 'index.html');
const SOLD_OUT_PATH = path.join(ROOT, 'new-launches', 'sold-out.html');

const PROPERTY_TYPE_LABELS = {
  condominium: 'Condominium',
  'executive-condominium': 'Executive condominium',
  landed: 'Landed',
};

const TENURE_LABELS = {
  freehold: 'Freehold',
  '99-year': '99-year leasehold',
  '999-year': '999-year leasehold',
};

const STATUS_LABELS = {
  selling: 'Sales opened',
  upcoming: 'Upcoming',
  'sold-out': 'Sold out',
};

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const jsonForHtml = (value) =>
  JSON.stringify(value, null, 2).replaceAll('<', '\\u003c');

export function dateKey(project) {
  if (project.previewDate) return project.previewDate;
  if (project.bookingDate) return project.bookingDate;
  if (!project.launchWindow) return null;
  // Sort by the start of the period without inventing a public opening day.
  const [year, period] = project.launchWindow.split('-');
  if (period.startsWith('H')) return year + (period === 'H1' ? '-01' : '-07');
  if (period.startsWith('Q')) return year + '-' + String((Number(period[1]) - 1) * 3 + 1).padStart(2, '0');
  return project.launchWindow;
}

export function defaultCatalogSort(left, right) {
  const rank = { upcoming: 0, selling: 1, 'sold-out': 2 };
  const statusDifference = rank[left.status] - rank[right.status];
  if (statusDifference) return statusDifference;

  const leftDate = dateKey(left);
  const rightDate = dateKey(right);
  if (left.status === 'upcoming') {
    if (leftDate && rightDate) return leftDate.localeCompare(rightDate);
    if (leftDate) return -1;
    if (rightDate) return 1;
  } else {
    if (leftDate && rightDate) return rightDate.localeCompare(leftDate);
    if (leftDate) return -1;
    if (rightDate) return 1;
  }
  return left.name.localeCompare(right.name);
}

export function newestCatalogSort(left, right) {
  const leftDate = dateKey(left);
  const rightDate = dateKey(right);
  if (leftDate && rightDate) {
    return rightDate.localeCompare(leftDate) || left.name.localeCompare(right.name);
  }
  if (leftDate) return -1;
  if (rightDate) return 1;
  return left.name.localeCompare(right.name);
}

export function priceCatalogSort(left, right) {
  const leftPrice = left.priceFrom?.value;
  const rightPrice = right.priceFrom?.value;
  if (leftPrice != null && rightPrice != null) {
    return leftPrice - rightPrice || defaultCatalogSort(left, right);
  }
  if (leftPrice != null) return -1;
  if (rightPrice != null) return 1;
  return defaultCatalogSort(left, right);
}

function launchTerms(date) {
  const [year, period] = date.split('-');
  // A quarter belongs to a half-year. A half-year alone cannot supply a quarter.
  const quarter = period.startsWith('H') ? '' : period.startsWith('Q') ? period : `Q${Math.ceil(Number(period) / 3)}`;
  const half = quarter ? `H${Math.ceil(Number(quarter[1]) / 2)}` : period;
  const terms = [year, half, year + half];
  if (quarter) terms.push(quarter, year + quarter);
  if (/^\d{2}$/.test(period)) {
    const month = launchWindowLabel(`${year}-${period}`).split(' ')[0];
    terms.push(month, year + month.slice(0, 3));
  }
  return terms.join(' ');
}

// Include the terms a buyer can read on the card and common Singapore
// abbreviations. Years come from the dates shown, not inventory imports.
function searchFields(project, searchable = true) {
  const normalise = values => values.join(' ').toLowerCase().replace(/[^\p{L}0-9]+/gu, ' ').trim();
  const d = Number(project.district.slice(1));
  const dates = [project.previewDate, project.bookingDate];
  if (!dates.some(Boolean)) dates.push(project.launchWindow);
  const beforeLaunch = project.availabilityStatus?.state === 'pre-launch';
  // An unpublished booking date has an answer on the timeline. It does
  // not supply a month or year to the search.
  const pending = project.launchTimeline?.steps?.filter(step => step.status === 'pending')
    .map(step => step.label).join(' ') || '';
  const topics = searchable && project.status !== 'sold-out' ? [
    dates.some(Boolean) ? 'launch dates' : '',
    project.bookingDate || /\bbooking\b/i.test(pending) ? 'booking' : '',
    project.previewDate || /\bpreview\b/i.test(pending) ? 'preview' : '',
    project.salesPosition || beforeLaunch ? 'balance units availability' : '',
    project.priceFrom?.value != null || beforeLaunch ? 'prices' : '',
  ] : [];
  const names = normalise([
    project.name, project.formerName, project.reportedName, project.developer, project.location, project.factsReview?.address,
    /City Developments Limited/i.test(project.developer) ? 'CDL' : '',
  ]);
  const filters = normalise([
    project.district, `D${d}`,
    project.region, PROPERTY_TYPE_LABELS[project.propertyType],
    project.propertyType === 'executive-condominium' ? 'EC ECs' : '',
    project.propertyType === 'condominium' ? 'private condo condos' : '',
    TENURE_LABELS[project.tenure], STATUS_LABELS[project.status],
    ...topics,
    ...dates.filter(Boolean).map(launchTerms),
  ]);
  return { names, filters };
}

export function filterProjects(projects, filters = {}) {
  const terms = searchTokens(filters.query);
  return projects.filter((project) => (
    matchesSearch(searchFields(project), terms) &&
    (!filters.status || project.status === filters.status) &&
    (!filters.region || project.region === filters.region) &&
    (!filters.propertyType || project.propertyType === filters.propertyType) &&
    (!filters.tenure || project.tenure === filters.tenure)
  ));
}

export function sortProjects(projects, mode = 'default') {
  if (mode === 'name') return [...projects].sort((left, right) => left.name.localeCompare(right.name));
  const comparator =
    mode === 'newest'
      ? newestCatalogSort
      : mode === 'price'
        ? priceCatalogSort
        : defaultCatalogSort;
  return [...projects].sort(comparator);
}

function launchTimingHtml(project) {
  const parts = launchMilestones(project);
  if (!parts.length && project.launchWindow) {
    const label = launchWindowLabel(project.launchWindow);
    parts.push(project.status === 'selling' || project.status === 'sold-out'
      ? `Launched ${label}`
      : `Expected ${label}`);
  }
  return parts.length ? parts.map(part => `<span>${esc(part)}</span>`).join(' ') : 'Launch timing to be confirmed';
}

function formatMoney(value) {
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `$${Number(millions.toFixed(3))}m`;
  }
  return `$${new Intl.NumberFormat('en-SG').format(value)}`;
}

function priceCopy(project) {
  if (project.status === 'sold-out') return 'Sold out';
  if (project.priceFrom.value != null) {
    return `From ${formatMoney(project.priceFrom.value)}`;
  }
  if (project.availabilityStatus?.state === 'pre-launch') return 'Price not released';
  if (project.status === 'selling') return 'Check current availability';
  return 'View launch details';
}

function dynamicCopy(project) {
  const facts = [];
  if (project.averagePsf.value != null) {
    facts.push(`Avg. $${new Intl.NumberFormat('en-SG').format(project.averagePsf.value)} psf`);
  }
  if (project.soldPercent.value != null) {
    facts.push(`${project.soldPercent.value}% sold`);
  }
  return facts.join(' · ');
}

function marketVerificationCopy(project, hasDynamicFigures, reportMonth) {
  if (project.status === 'sold-out') {
    return project.salesPosition ? 'See the sales record and compare other projects.' : 'Compare other projects.';
  }
  const asOf =
    project.priceFrom.asOf ||
    project.averagePsf.asOf ||
    project.soldPercent.asOf;
  if (asOf) {
    return `${hasDynamicFigures ? '' : 'Market figure '}as of ${formatDate(asOf)}`;
  }
  if (project.availabilityStatus?.state === 'pre-launch') {
    return 'Balance units are unconfirmed. The total includes all planned homes.';
  }
  if (reportMonth && project.salesPosition) {
    const { remaining } = salesBreakdown(project);
    const homes = remaining === 1 ? 'home was' : 'homes were';
    return `At the end of ${launchWindowLabel(reportMonth)}, ${remaining.toLocaleString('en-SG')} released ${homes} unsold.`;
  }
  if (project.status === 'upcoming') return 'Ask Joe for launch and pricing updates.';
  return 'Ask Joe for the latest unit list and prices.';
}

function localCanonicalPath(project) {
  return new URL(project.canonicalUrl).pathname;
}

// Location map thumbnails rendered by scripts/render-project-maps.py (JOE-387). Cards
// without one keep the monogram, so a missing asset never shows a broken image.
const hasMapThumb = (project) =>
  fs.existsSync(path.join(path.dirname(DATA_PATH), 'img', 'maps', `${project.slug}-600.webp`));
// A developer render reads better than a map on a catalog card; fall back to the map.
const cardImage = (project) => {
  if (fs.existsSync(path.join(path.dirname(DATA_PATH), 'img', 'gallery', project.slug, 'card-600.webp'))) return `/new-launches/img/gallery/${project.slug}/card-600.webp`;
  return hasMapThumb(project) ? `/new-launches/img/maps/${project.slug}-600.webp` : null;
};

function cardHtml(project, index, alternative = false, sources = {}) {
  const search = searchFields(project, !alternative);
  const image = cardImage(project);
  const loading = !alternative && index === 0 ? 'fetchpriority="high"' : 'loading="lazy"';
  const launchDate = project.previewDate || project.bookingDate || project.launchWindow || '';
  const sortKey = project.previewDate || project.bookingDate || !project.launchWindow
    ? '' : ` data-launch-order="${esc(dateKey(project))}"`;
  const price = project.priceFrom.value ?? '';
  const dynamic = dynamicCopy(project);
  const reportMonth = sources[project.salesPosition?.sourceId]?.reportMonth;
  const links = [];
  if (!alternative && project.status !== 'sold-out') {
    if (project.salesPosition) links.push(`data-balance="balance-${esc(project.slug)}"`);
    else if (project.availabilityStatus?.state === 'pre-launch') links.push(`data-balance="availability-${esc(project.slug)}"`);
    if (project.launchTimeline?.steps?.length) links.push(`data-timeline="timeline-${esc(project.slug)}"`);
  }
  return `    <li class="nl-card-item"${alternative ? '' : ' data-catalog-item'} data-name="${esc(project.name.toLowerCase())}" data-search="${esc(search.names)}" data-search-filters="${esc(search.filters)}" data-status="${esc(project.status)}" data-region="${esc(project.region)}" data-property-type="${esc(project.propertyType)}" data-tenure="${esc(project.tenure)}" data-launch-date="${esc(launchDate)}"${sortKey} data-price="${esc(price)}" data-default-order="${index}"${links.length ? ' ' + links.join(' ') : ''}>
      <a href="${esc(localCanonicalPath(project))}" class="nl-card">
        <div class="nl-card-img${image ? '' : ' nl-card-img-data'}">
          ${image
            ? `<img src="${esc(image)}" width="600" height="315" alt="" ${loading} decoding="async">`
            : `<span class="nl-card-monogram" aria-hidden="true">${esc(project.name.slice(0, 2).toUpperCase())}</span>`}
          <span class="nl-card-badge${project.status === 'upcoming' ? ' new' : ''}">${esc(STATUS_LABELS[project.status])}</span>
        </div>
        <div class="nl-card-body">
          <h2>${esc(project.name)}</h2>
          <div class="nl-card-meta">
            <span class="district">${esc(project.district)} · ${esc(project.region)}</span>
            <span class="dot" aria-hidden="true">·</span>
            <span>${esc(PROPERTY_TYPE_LABELS[project.propertyType] || project.propertyType)}</span>
          </div>
          <p class="nl-card-location">${project.reportedName ? `Reported as ${esc(project.reportedName)}<br>` : ''}${esc(project.location)} · ${esc(project.developer)}</p>
          <dl class="nl-card-facts">
            <div><dt>Tenure</dt><dd>${esc(TENURE_LABELS[project.tenure] || project.tenure)}</dd></div>
            <div><dt>Units</dt><dd>${new Intl.NumberFormat('en-SG').format(project.unitCount)}</dd></div>
            <div class="wide"><dt>Launch</dt><dd>${launchTimingHtml(project)}</dd></div>
            <div class="wide"><dt>${project.salesPosition ? 'Sales status checked' : 'Verified'}</dt><dd><time datetime="${esc(project.verifiedAt)}">${esc(formatDate(project.verifiedAt))}</time></dd></div>
          </dl>
          <div class="nl-card-market">
            <strong>${esc(priceCopy(project))}</strong>
            <span>${dynamic ? `${esc(dynamic)} · ` : ''}${esc(marketVerificationCopy(project, Boolean(dynamic), reportMonth))}</span>
          </div>
          <span class="nl-card-link">View project details <span aria-hidden="true">→</span></span>
        </div>
      </a>
    </li>`;
}

function itemListJson(projects, pageUrl, pageName) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: pageName,
    url: pageUrl,
    inLanguage: 'en-SG',
    dateModified: projects.map((project) => project.verifiedAt).sort().at(-1),
    author: { '@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', name: 'Joe Tay', url: 'https://joetay.com/about-joe/' },
    publisher: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: projects.length,
      itemListOrder: 'https://schema.org/ItemListOrderUnordered',
      itemListElement: projects.map((project, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: project.name,
        url: project.canonicalUrl,
      })),
    },
  };
}

function breadcrumbJson(soldOut) {
  const elements = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
    { '@type': 'ListItem', position: 2, name: 'New Launches', item: 'https://joetay.com/new-launches/' },
  ];
  if (soldOut) {
    elements.push({
      '@type': 'ListItem',
      position: 3,
      name: 'Sold-out projects',
      item: 'https://joetay.com/new-launches/sold-out.html',
    });
  }
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: elements };
}

function options(values, labels) {
  return values
    .map((value) => `<option value="${esc(value)}">${esc(labels[value] || value)}</option>`)
    .join('');
}

function controlsHtml(projects) {
  const statuses = [...new Set(projects.map((project) => project.status))].sort();
  const regions = [...new Set(projects.map((project) => project.region))].sort();
  const propertyTypes = [...new Set(projects.map((project) => project.propertyType))].sort();
  const tenures = [...new Set(projects.map((project) => project.tenure))].sort();
  const priced = projects.filter(project => project.priceFrom?.value != null);
  return `<section id="catalog-search" class="nl-catalog-controls" aria-label="Find a project" tabindex="-1">
  <div class="nl-catalog-controls-inner">
    <p id="nlSearchFallback">Browse all projects below or use Find on this page to look up a name, district or developer.</p>
    <form id="nlCatalogControls" class="nl-controls-form" role="search" hidden>
      <label class="nl-search-field"><span class="sr-only">Search by project, district, developer or location</span><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"></circle><path d="m15 15 6 6"></path></svg><input id="nlCatalogSearch" type="search" placeholder="Name, D19, EC" autocomplete="off" enterkeyhint="search"></label>
      <details class="nl-secondary-filters">
      <summary>Filters and sort <span id="nlActiveFilters"></span></summary>
      <div class="nl-filter-fields">
      <label><span>Status</span><select id="nlStatusFilter"><option value="">All statuses</option>${options(statuses, STATUS_LABELS)}</select></label>
      <label><span>Region</span><select id="nlRegionFilter"><option value="">All regions</option>${options(regions, {})}</select></label>
      <label><span>Property type</span><select id="nlTypeFilter"><option value="">All types</option>${options(propertyTypes, { condominium: 'Private condo', 'executive-condominium': 'Executive condo' })}</select></label>
      <label><span>Tenure</span><select id="nlTenureFilter"><option value="">All tenures</option>${options(tenures, { '99-year': '99-year lease', '999-year': '999-year lease', freehold: 'Freehold' })}</select></label>
      <label><span>Sort</span><select id="nlSort"><option value="default">Upcoming first</option><option value="newest">Latest first</option><option value="name">Name A–Z</option>${priced.length > 1 ? '<option value="price">Lowest verified price</option>' : ''}</select></label>
      </div>
      </details>
      <button type="reset" class="nl-reset">Reset</button>
    </form>
  </div>
</section>`;
}

function headHtml({ title, description, canonical, itemList, soldOut }) {
  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<meta name="application-name" content="PropertySG">
<link rel="canonical" href="${esc(canonical)}">
<link rel="alternate" hreflang="en-SG" href="${esc(canonical)}">
<link rel="alternate" hreflang="x-default" href="${esc(canonical)}">
${soldOut ? '' : '<link rel="alternate" hreflang="zh-Hans" href="https://joetay.com/zh/new-launches/">\n'}<meta property="og:type" content="website">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta property="og:image:width" content="1920">
<meta property="og:image:height" content="1080">
<meta property="og:image:alt" content="Sunlit living room with keys on the coffee table and a dining table by the balcony.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta name="twitter:image:alt" content="Sunlit living room with keys on the coffee table and a dining table by the balcony.">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='50' fill='%230b1e3f'/%3E%3Ctext x='50' y='70' font-family='Georgia,serif' font-size='60' font-weight='700' text-anchor='middle' fill='%2310b981'%3EP%3C/svg%3E">
<link rel="manifest" href="/site.webmanifest">
<script type="application/ld+json">${jsonForHtml(itemList)}</script>
<script type="application/ld+json">${jsonForHtml(breadcrumbJson(soldOut))}</script>
${fontLinksHtml()}
<link rel="stylesheet" href="/new-launches/new-launches.css">
<!-- reCAPTCHA v3 helper — the registration modal in new-launches.js POSTs to
     submit-lead. Without this every lead arrives with no token, is flagged
     review-required, and is notified over the free-form WhatsApp path. -->
<script src="/js/recaptcha-helper.js" defer></script>
<script defer src="/new-launches/new-launches.min.js"></script>
<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
<noscript><style>.reveal,.reveal-stagger>*{opacity:1!important;transform:none!important}</style></noscript>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="PropertySG">
<meta name="format-detection" content="telephone=no">
${SITE_THEME_ASSETS_HTML}
${mobileHeaderAssetsHtml()}
</head>`;
}

// Match by district first, then region, then the rest of the catalog.
export function alternativesFor(project, active, limit = 3) {
  const picks = [];
  const pools = [
    active.filter((candidate) => candidate.district === project.district),
    active.filter((candidate) => candidate.region === project.region),
    active,
  ];
  for (const pool of pools) {
    for (const candidate of pool) {
      if (candidate.slug !== project.slug && !picks.includes(candidate)) picks.push(candidate);
      if (picks.length >= limit) return picks;
    }
  }
  return picks;
}

function soldOutAlternativesHtml(soldOutProjects, active) {
  if (!soldOutProjects.length || !active.length) return '';
  const groups = soldOutProjects.map((project) => {
    const cards = alternativesFor(project, active)
      .map((candidate, index) => cardHtml(candidate, index, true))
      .join('\n\n');
    return `    <div class="nl-alternatives-group">
      <h3>Instead of ${esc(project.name)} (${esc(project.district)}, ${esc(project.region)})</h3>
      <ul class="nl-grid" aria-label="Alternatives to ${esc(project.name)}">
${cards}
      </ul>
    </div>`;
  }).join('\n');
  return `  <section class="nl-alternatives" aria-labelledby="nl-alternatives-title">
    <p class="nl-controls-eyebrow">Other launches</p>
    <h2 id="nl-alternatives-title">Which projects could I compare instead?</h2>
    <p class="nl-alternatives-lede">Projects in the same district come first, followed by those in the same region and then elsewhere in Singapore. Check the launch dates before shortlisting.</p>
${groups}
  </section>
`;
}

// JOE-448: /new-launches/ is indexed and recrawled often but linked no
// district price page, and 7 districts (D07, D12-D15, D21, D28) have no launch
// page to link them either. Built from the condo-prices/ directories, so it can
// never link a district without a page. Kept outside the #catalog grid and its
// scroll-reveal classes, so it renders visibly without JavaScript.
function districtPricesHtml() {
  const items = priceDistricts(ROOT)
    .map((district) => `      <li><a href="${esc(district.href)}">${esc(district.label)}</a></li>`)
    .join('\n');
  return `  <section class="nl-prices" aria-labelledby="nl-prices-title">
    <p class="nl-controls-eyebrow">Official URA caveat data</p>
    <h2 id="nl-prices-title">Condo resale prices by district</h2>
    <p class="nl-prices-lede">Medians by size and the latest caveats lodged for each district, from official URA data.</p>
    <ul class="nl-prices-list">
${items}
    </ul>
    <p class="nl-prices-hubs"><a href="/condo-prices/">Condo resale prices, district by district</a> · <a href="/hdb-prices/">HDB resale prices, town by town</a></p>
  </section>
`;
}

// Show only recorded projects, including the archive. Keep different months
// in separate tables when a report is updated one development at a time.
function salesComparisonHtml(projects, sources) {
  const groups = new Map();
  for (const project of projects) {
    if (!project.salesPosition) continue;
    const month = sources[project.salesPosition.sourceId].reportMonth;
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month).push(project);
  }
  if (!groups.size) return '';
  const nf = new Intl.NumberFormat('en-SG');
  const labels = ['Sold', 'Released, unsold', 'Not yet released'];
  // Keep the same order and labels for the table and its large-text layout.
  const cells = ({ sold, remaining, pending }) => [sold, remaining, pending]
    .map((value, i) => `<td role="cell" data-label="${labels[i]}">${nf.format(value)}</td>`).join('');
  const headings = ['Project', ...labels].map(label => `<th role="columnheader" scope="col">${label}</th>`).join('');
  const tables = [...groups.keys()].sort().reverse().map(key => {
    const month = launchWindowLabel(key);
    const group = groups.get(key).sort((a, b) => a.name.localeCompare(b.name));
    const total = { sold: 0, remaining: 0, pending: 0 };
    let example;
    const rows = group.map(project => {
      const { sold, remaining, pending } = salesBreakdown(project);
      if (remaining > 0 && pending > (example?.pending ?? 0)) {
        example = { name: project.name, pending, remaining };
      }
      total.sold += sold;
      total.remaining += remaining;
      total.pending += pending;
      return `        <tr role="row">
          <th role="rowheader" scope="row"><a href="${esc(salesPositionHref(project))}">${esc(project.name)}</a></th>
          ${cells({ sold, remaining, pending })}
        </tr>`;
    }).join('\n');
    const homes = total.sold + total.remaining + total.pending;
    const count = group.length === 1 ? '1 project' : `${group.length} projects`;
    const scope = group.length === 1 ? 'at the project below' : `across the ${count} below`;
    const held = total.pending ? `Developers had yet to release ${nf.format(total.pending)} more.` : 'All homes had been released.';
    return `    <p>At the end of <strong>${esc(month)}</strong>, ${nf.format(total.remaining)} released ${total.remaining === 1 ? 'home was' : 'homes were'} still unsold ${scope}. ${held}</p>
${example ? `    <p>At ${esc(example.name)}, ${nf.format(example.pending + example.remaining)} homes were unsold. The developer had put ${nf.format(example.remaining)} of those on sale and had yet to release ${nf.format(example.pending)}.</p>
` : ''}    <table role="table">
      <caption>${esc(month)} · ${nf.format(homes)} homes in ${count}</caption>
      <thead role="rowgroup"><tr role="row">${headings}</tr></thead>
      <tbody role="rowgroup">
${rows}
      </tbody>
      <tfoot role="rowgroup"><tr role="row"><th role="rowheader" scope="row">Total</th>${cells(total)}</tr></tfoot>
    </table>`;
  });
  return `  <section class="nl-sources nl-sales" aria-labelledby="sales">
    <h2 id="sales" tabindex="-1">How many new launch units were released but unsold?</h2>
${tables.join('\n')}
    <p>This comparison includes sold-out projects in this directory. Select a project to see its source and ask for a current unit list before booking.</p>
    <p>A developer may release homes in stages. To count released homes that remained unsold, subtract the number sold from the number put on sale. Subtracting sales from the whole project also counts unreleased homes.</p>
    <p>Figures from <a href="${URA_SALES}">URA developer sales</a> via <a href="https://housing.platform.sg/new-launches">Housing’s monthly project records</a>, under the <a href="${DATA_LICENCE}">Singapore Open Data Licence v1.0</a>. Sales count options issued through the end of the month.</p>
    <p><a href="/new-launches/#catalog-search">Back to project search</a></p>
  </section>
`;
}

function bodyHtml(projects, { soldOut, alternativesPool = [], comparison = '', sources = {} }) {
  const title = soldOut ? 'Sold-out new launches in Singapore' : 'New launch condos and ECs in Singapore';
  const upcoming = projects.filter(project => project.status === 'upcoming').length;
  const launched = projects.length - upcoming;
  const intro = soldOut
    ? 'These projects were listed as sold out at the last check shown on each card.'
    : `<strong>${launched}</strong> ${launched === 1 ? 'project has' : 'projects have'} launched and <strong>${upcoming}</strong> ${upcoming === 1 ? 'is' : 'are'} upcoming.`;
  const breadcrumb = soldOut
    ? '<a href="/">Home</a><span class="sep">›</span><a href="/new-launches/">New Launches</a><span class="sep">›</span><span aria-current="page">Sold out</span>'
    : '<a href="/">Home</a><span class="sep">›</span><span aria-current="page">New Launches</span>';
  const projectNoun = projects.length === 1 ? 'project' : 'projects';
  const cards = projects.map((project, index) => cardHtml(project, index, false, sources)).join('\n\n');
  const upcomingLinks = projects.filter(p => p.availabilityStatus?.state === 'pre-launch').map(p =>
    `<a href="${esc(localCanonicalPath(p))}#availability-${esc(p.slug)}">${esc(p.name)}</a>`);
  return `<body data-catalog-page="${soldOut ? 'sold-out' : 'active'}">
<a class="skip-link" href="#main">Skip to content</a>
<div class="nl-progress" aria-hidden="true"></div>
${siteHeaderHtml({ pagePath: soldOut ? '/new-launches/sold-out.html' : '/new-launches/' })}
<main id="main" tabindex="-1">
  <header class="nl-hero">
    <div class="nl-hero-inner">
      <div class="nl-hero-top">
        <nav class="nl-breadcrumb" aria-label="Breadcrumb">${breadcrumb}</nav>
        <p>By <a href="/about-joe/">Joe Tay</a></p>
      </div>
      <h1 id="nl-hero-title">${esc(title)}</h1>
      <p class="nl-overview">${intro} See the <a href="/insights/new-condo-launches-2026-2027-calendar.html">launch calendar</a>${comparison ? ' or <a href="/new-launches/#sales">compare project sales</a>' : ''}.</p>
    </div>
  </header>
${soldOut ? '' : controlsHtml(projects)}
  <div class="nl-main">
  <div class="nl-results-head">
    <p id="nlResultSummary"><strong id="nlResultCount">${projects.length}</strong> <span id="nlResultUnit">${projectNoun}</span></p>
    ${soldOut ? '<a href="/new-launches/" class="nl-archive-link">Browse current projects →</a>' : '<a href="/new-launches/sold-out.html" class="nl-archive-link">Sold-out archive →</a>'}
  </div>
  <p id="nlFilterStatus" class="sr-only" role="status" aria-live="polite"></p>
  <div id="nlEmptyState" class="nl-empty" tabindex="-1" hidden>
    <h2>No matching projects</h2>
    <p>Try a district like D19 or a shorter name. You can also check the <a href="/new-launches/sold-out.html">sold-out archive</a>.</p>
    <button type="button" id="nlEmptyReset">Reset search and filters</button>
  </div>
  <ul id="catalog" class="nl-grid" aria-label="${soldOut ? 'Sold-out Singapore projects' : 'Singapore new launch projects'}">
${cards}
  </ul>
${soldOut ? soldOutAlternativesHtml(projects, alternativesPool) : comparison}${upcomingLinks.length ? `  <section class="nl-sources" aria-labelledby="nl-upcoming-title">
    <h2 id="nl-upcoming-title">Can I check balance units before launch?</h2>
    <p>The number of balance units is still unconfirmed for ${new Intl.ListFormat('en-SG').format(upcomingLinks)}. A developer can release homes in stages, so the project total alone cannot tell you how many you can book.</p>
  </section>
` : ''}  <section class="nl-sources" aria-labelledby="nl-sources-title">
    <h2 id="nl-sources-title">${soldOut ? 'Can I still buy from the developer?' : 'Does “sales opened” mean I can book a unit?'}</h2>
    <p>${soldOut
      ? 'A sold-out listing means the developer had no unsold units at the last check. Ask whether any units have returned to the developer before making plans.'
      : 'Sales have started, but the unit count is the size of the project. Ask for a dated list of available units and prices. For upcoming projects, a preview or an EC application can happen before booking opens.'}</p>
    <p>Each project shows when its details were checked. Compare <a href="https://eservice.ura.gov.sg/property-market-information/pmiResidentialDeveloperSalesPrice">URA’s monthly developer sales</a> and <a href="https://www.hdb.gov.sg/buying-a-flat/executive-condominiums/finding-an-ec">HDB’s executive condominium listings</a> with the latest developer update.</p>
  </section>
  </div>
</main>
<section class="nl-register-band" id="register" aria-label="Talk to Joe about new launches"><div class="nl-register-band-inner"><h3>${soldOut ? 'Looking for a current alternative?' : 'Need the latest price list and floor plans?'}</h3><p>Tell me your budget, preferred area and when you want to move. I’ll check prices and available units with the developer.</p><a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20please%20help%20me%20shortlist%20current%20new%20launch%20projects." target="_blank" rel="noopener">WhatsApp Joe →</a></div></section>
${soldOut ? '' : `<div class="nl-prices-wrap">
${districtPricesHtml()}</div>
`}<button type="button" class="nl-to-top" aria-label="Back to top"><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg></button>
<a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%27d%20like%20information%20on%20current%20new%20launch%20projects." target="_blank" rel="noopener" class="nl-wa-float" aria-label="WhatsApp Joe"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg></a>
<footer class="nl-footer">\n${siteFooterHtml()}<div class="nl-footer-inner"><p>&copy; 2026 PropertySG · Joe Tay, Division Director · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · <a href="/">Home</a> · <a href="/privacy-policy.html">Privacy Policy</a></p><p class="creds">CEA Reg. No. R009618D · joe@joetay.com · +65 8188 1488 · Project facts are source-backed and subject to developer confirmation.</p></div></footer>
<script src="/assets/conversion-tracking.js" defer></script>
${consentBannerHtml()}
</body>
</html>
`;
}

export function buildCatalogPages(data) {
  const active = sortProjects(
    data.projects.filter((project) => ['selling', 'upcoming'].includes(project.status)),
    'default',
  );
  const soldOut = sortProjects(
    data.projects.filter((project) => project.status === 'sold-out'),
    'newest',
  );
  const activeTitle = 'Singapore New Launch Condos & ECs 2026–2027 | PropertySG';
  const activeDescription = 'Find new launch condos and executive condominiums in Singapore by district, developer or tenure. Compare project sizes, preview dates and booking windows.';
  const soldTitle = 'Sold-out New Launch Condos & ECs in Singapore | PropertySG';
  const soldDescription = 'Check which Singapore projects sold out, when each was reviewed and which other new launches to compare by district and region.';
  return {
    index: `${headHtml({ title: activeTitle, description: activeDescription, canonical: 'https://joetay.com/new-launches/', itemList: itemListJson(active, 'https://joetay.com/new-launches/', activeTitle), soldOut: false })}\n${bodyHtml(active, { soldOut: false, sources: data.sources, comparison: salesComparisonHtml([...active, ...soldOut], data.sources) })}`,
    soldOut: `${headHtml({ title: soldTitle, description: soldDescription, canonical: 'https://joetay.com/new-launches/sold-out.html', itemList: itemListJson(soldOut, 'https://joetay.com/new-launches/sold-out.html', soldTitle), soldOut: true })}\n${bodyHtml(soldOut, { soldOut: true, alternativesPool: active })}`,
    active,
    soldOutProjects: soldOut,
  };
}

function run() {
  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const pages = buildCatalogPages(data);
  if (process.argv.includes('--check')) {
    const mismatches = [];
    if (!fs.existsSync(INDEX_PATH) || fs.readFileSync(INDEX_PATH, 'utf8') !== pages.index) mismatches.push(path.relative(ROOT, INDEX_PATH));
    if (!fs.existsSync(SOLD_OUT_PATH) || fs.readFileSync(SOLD_OUT_PATH, 'utf8') !== pages.soldOut) mismatches.push(path.relative(ROOT, SOLD_OUT_PATH));
    if (mismatches.length) {
      console.error(`Generated new-launch pages are stale: ${mismatches.join(', ')}`);
      console.error('Run: npm run generate:new-launches');
      process.exit(1);
    }
    console.log(`Generated catalog is current — ${pages.active.length} active/upcoming, ${pages.soldOutProjects.length} sold out`);
    return;
  }
  fs.writeFileSync(INDEX_PATH, pages.index);
  fs.writeFileSync(SOLD_OUT_PATH, pages.soldOut);
  console.log(`Generated ${pages.active.length} active/upcoming projects and ${pages.soldOutProjects.length} sold-out projects`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
