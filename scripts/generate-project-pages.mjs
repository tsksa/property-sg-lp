#!/usr/bin/env node

import fs from 'node:fs';
import { formatDate, launchWindowLabel, launchMilestones } from './lib/launch-timing.mjs';
import { URA_SALES, DATA_LICENCE, salesBreakdown, salesPositionHref } from './lib/launch-sales.mjs';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { consentBannerHtml } from './lib/consent-banner.mjs';
import { mobileHeaderAssetsHtml } from './lib/mobile-header.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { townsForDistrict } from './lib/estate-linking.mjs';
import { priceTowns, priceDistricts } from './lib/price-links.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'new-launches', 'projects.json');
const CONTENT_PATH = path.join(ROOT, 'new-launches', 'project-page-content.json');
const MANIFEST_PATH = path.join(ROOT, 'new-launches', 'project-page-manifest.json');
const SITEMAP_PATH = path.join(ROOT, 'sitemap.xml');
const ERA_SNAPSHOT_PATH = path.join(ROOT, 'new-launches', 'era-snapshot.json');
const GEO_PATH = path.join(ROOT, 'new-launches', 'project-geo.json');
const STATIONS_PATH = path.join(ROOT, 'new-launches', 'mrt-stations.json');
const MAP_DIR = path.join(ROOT, 'new-launches', 'img', 'maps');
const GALLERY_PATH = path.join(ROOT, 'new-launches', 'project-gallery.json');

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const content = JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
// ERA supplies the listing link, unit types and facility highlights; prices and
// availability are fetched live by project-live.js (see netlify/functions/era-prices.js).
const eraSnapshot = JSON.parse(fs.readFileSync(ERA_SNAPSHOT_PATH, 'utf8'));
const projectGeo = JSON.parse(fs.readFileSync(GEO_PATH, 'utf8'));
const mrtStations = JSON.parse(fs.readFileSync(STATIONS_PATH, 'utf8'));
// Developer marketing images chosen by hand from ERA's listings (see
// scripts/build-project-gallery.py). Joe confirmed usage rights on 2026-09-16.
const gallery = fs.existsSync(GALLERY_PATH) ? JSON.parse(fs.readFileSync(GALLERY_PATH, 'utf8')) : { projects: {} };
const sourceNames = new Map(
  Object.entries(data.sources).map(([id, source]) => [id, source.name]),
);
const sourcesById = new Map(Object.entries(data.sources));

const PROPERTY_TYPES = {
  condominium: 'Condominium',
  'executive-condominium': 'Executive condominium',
  landed: 'Landed',
};
const TENURES = {
  freehold: 'Freehold',
  '99-year': '99-year leasehold',
  '999-year': '999-year leasehold',
};
const STATUSES = {
  selling: 'Selling now',
  upcoming: 'Upcoming',
  'sold-out': 'Sold out',
};

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const jsonForHtml = (value) => JSON.stringify(value, null, 2).replaceAll('<', '\\u003c');

function formatMoney(value) {
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `$${millions.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}m`;
  }
  return `$${new Intl.NumberFormat('en-SG').format(value)}`;
}

function datesConfirmed(project) {
  return Boolean(project.previewDate || project.bookingDate);
}

function launchCopy(project) {
  const parts = launchMilestones(project);
  if (!parts.length && project.launchWindow) {
    const label = launchWindowLabel(project.launchWindow);
    // A project that is already selling has launched. "Provisional" and
    // "expected" describe a window that has not happened yet.
    if (project.status === 'selling' || project.status === 'sold-out') {
      parts.push(`Launched ${label}`);
    } else {
      parts.push(project.availabilityStatus?.state === 'pre-launch'
        ? `Expected launch ${project.launchWindow.includes('-H') ? 'in' : 'by'} ${label}`
        : `Provisional launch window: ${label}`);
    }
  }
  return parts.join(' · ') || 'Launch timing not yet confirmed';
}

function isFresh(field) {
  if (field.value == null || !field.asOf) return false;
  const inventory = new Date(`${data.inventoryAsOf}T00:00:00Z`);
  const asOf = new Date(`${field.asOf}T00:00:00Z`);
  return (inventory - asOf) / 86_400_000 <= data.dynamicFreshnessDays;
}

function marketCopy(project) {
  const facts = [];
  if (isFresh(project.priceFrom)) facts.push(`From ${formatMoney(project.priceFrom.value)}`);
  if (isFresh(project.averagePsf)) facts.push(`Average $${new Intl.NumberFormat('en-SG').format(project.averagePsf.value)} psf`);
  if (isFresh(project.soldPercent)) facts.push(`${project.soldPercent.value}% sold`);
  if (facts.length) {
    const asOf = project.priceFrom.asOf || project.averagePsf.asOf || project.soldPercent.asOf;
    return `${facts.join(' · ')} · as of ${formatDate(asOf)}`;
  }
  if (isPreLaunch(project)) {
    const layouts = launchLayouts(project);
    if (layouts) {
      const entry = layouts.rows.reduce((a, b) => a.from < b.from ? a : b);
      return `Announced ${formatDate(layouts.announced)} · ${entry.bedrooms} bedrooms from $${nf.format(entry.from)}`;
    }
    return `${launchCopy(project)} · balance count unconfirmed`;
  }
  if (project.layoutStatus?.state === 'not-confirmed') {
    return `${launchCopy(project)} · floor plans not released`;
  }
  // Upcoming launches with a confirmed date or window should say so up front;
  // "Ask for latest price" answered a question nobody could yet ask.
  if (project.status === 'upcoming' && (project.previewDate || project.bookingDate || project.launchWindow)) return launchCopy(project);
  if (project.status === 'selling') return 'Sales have opened. Check current availability.';
  if (project.status === 'sold-out') return 'Sold out—ask for current alternatives.';
  return 'Ask for latest price';
}

function isPreLaunch(project) {
  return project.availabilityStatus?.state === 'pre-launch' || project.searchIntent?.state === 'pre-launch';
}

function description(project) {
  const position = salesPosition(project);
  const comparison = twoBedroomComparison(project);
  if (position && !comparison) {
    const category = project.propertyType === 'executive-condominium' ? 'an EC' : 'a condo';
    return `${project.name} is ${category} at ${project.location}, ${project.district}. ${position.summary}${position.unreleased}`;
  }
  if (comparison) return `${project.name} has ${nf.format(project.unitCount)} homes at ${project.location} in ${project.district}. ${comparison.sizes}`;
  if (project.availabilityStatus?.state === 'pre-launch' && project.slug === 'chuan-grove') {
    const homes = new Intl.NumberFormat('en-SG').format(project.unitCount);
    return `Sing Holdings aims to launch ${project.name} by ${launchWindowLabel(project.launchWindow)}. The ${homes} planned homes in Lorong Chuan are the project total. The developer has yet to confirm preview dates, booking dates or the first release size.`;
  }
  if (project.status === 'upcoming' && isPreLaunch(project) && project.launchWindow && project.seoDescription) {
    return project.seoDescription;
  }
  return `${project.name} is a ${TENURES[project.tenure].toLowerCase()} ${PROPERTY_TYPES[project.propertyType].toLowerCase()} at ${project.location}, ${project.district}, with ${new Intl.NumberFormat('en-SG').format(project.unitCount)} homes by ${project.developer}. Verified project facts and current market status from PropertySG.`;
}

// Search results truncate around 155-160 chars. The full description() above still
// feeds the hero copy and JSON-LD; only the meta tag is shortened. It is assembled
// from whole clauses in descending value order rather than cut to length, because a
// developer name sliced mid-word ("... by Boulevard Midtown (IOI") reads as broken.
// District and tenure lead, since that is what buyers scan for in a result list.
const META_DESCRIPTION_MAX = 158;

function metaDescription(project) {
  if (project.seoDescription) return project.seoDescription;
  const comparison = twoBedroomComparison(project);
  if (comparison) return comparison.meta;
  const units = new Intl.NumberFormat('en-SG').format(project.unitCount);
  const lead = `${project.name}: ${TENURES[project.tenure].toLowerCase()} ${PROPERTY_TYPES[project.propertyType].toLowerCase()} in ${project.district}, ${project.location}.`;
  // Each candidate is tried in order; the first that fits the remaining budget wins.
  const optional = [
    [`${units} units by ${project.developer}.`, `${units} units.`],
    ['Verified facts from PropertySG.', null],
  ];

  let out = lead.slice(0, META_DESCRIPTION_MAX);
  for (const candidates of optional) {
    for (const candidate of candidates) {
      if (candidate && out.length + 1 + candidate.length <= META_DESCRIPTION_MAX) {
        out += ` ${candidate}`;
        break;
      }
    }
  }
  return out;
}

function projectJson(project) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Residence',
    name: project.name,
    description: description(project),
    url: project.canonicalUrl,
    address: {
      '@type': 'PostalAddress',
      streetAddress: project.factsReview?.address || project.location,
      addressRegion: project.district,
      addressCountry: 'SG',
    },
    numberOfAccommodationUnits: project.unitCount,
    ...(projectGeo[project.slug] ? { geo: { '@type': 'GeoCoordinates', latitude: projectGeo[project.slug].lat, longitude: projectGeo[project.slug].lng } } : {}),
    ...((galleryFor(project) || hasMap(project))
      ? { image: [
          ...(galleryFor(project) || []).filter((image) => image.kind !== 'site-plan').slice(0, 3).map((image) => `https://joetay.com${galleryPath(project, `${image.file}-lg.webp`)}`),
          ...(hasMap(project) ? [`https://joetay.com${mapPath(project, 'jpg')}`] : []),
        ] }
      : {}),
    ...(project.formerName ? { alternateName: project.formerName } : {}),
    additionalProperty: [
      { '@type': 'PropertyValue', name: 'Status', value: statusLabel(project) },
      { '@type': 'PropertyValue', name: 'Tenure', value: TENURES[project.tenure] },
      { '@type': 'PropertyValue', name: 'Region', value: project.region },
      { '@type': 'PropertyValue', name: project.salesPosition ? 'Sales status checked' : 'Verified', value: project.verifiedAt },
    ],
  };
}

// Says when the page's facts were last checked and who stands behind them.
function webPageJson(project) {
  const citation = (project.factsReview?.sources || []).map(({ sourceId }) => sourcesById.get(sourceId).url);
  const position = salesPosition(project);
  if (position) {
    citation.push(position.source.url, URA_SALES);
    if (position.ballot) citation.push(position.ballot.url);
  }
  if (project.completion) citation.push(sourcesById.get(project.completion.sourceId).url);
  for (const id of project.launchTimeline?.sourceIds || []) citation.push(sourcesById.get(id).url);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${project.canonicalUrl}#webpage`,
    url: project.canonicalUrl,
    name: project.name,
    inLanguage: 'en-SG',
    dateModified: [project.verifiedAt, project.factsReview?.checkedAt, project.completion?.asOf, project.launchTimeline?.asOf].filter(Boolean).sort().at(-1),
    ...(citation.length ? { citation: [...new Set(citation)] } : {}),
    author: { '@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', name: 'Joe Tay', url: 'https://joetay.com/about-joe/' },
    publisher: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
  };
}

function breadcrumbJson(project) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
      { '@type': 'ListItem', position: 2, name: 'New Launches', item: 'https://joetay.com/new-launches/' },
      { '@type': 'ListItem', position: 3, name: project.name, item: project.canonicalUrl },
    ],
  };
}

function availabilityFaqEntries(project) {
  const launch = launchWindowLabel(project.launchWindow);
  if (project.slug === 'chuan-grove') {
    const homes = nf.format(project.unitCount);
    return [
      [
        `When is the ${project.name} launch date?`,
        `Sing Holdings plans to launch ${project.name} by ${launch}. EdgeProp reported February 2027 as an estimate. The developer has yet to confirm a showflat preview date or a booking day.`,
      ],
      [
        `How many balance units are left at ${project.name}?`,
        `No official balance-unit count has been published as of ${formatDate(project.availabilityStatus.asOf)}. The ${homes} homes include all planned apartments. Ask for the first release list by bedroom type, stack and floor to see what you can book.`,
      ],
      [
        'What does URA’s March 2027 date mean for One Chuan Grove?',
        `March 2027 is URA’s estimate for a separate land sale to developers. That site could yield about 930 homes. One Chuan Grove’s booking date remains unconfirmed. Its ${homes} apartments are spread across ${project.massing}.`,
      ],
    ];
  }
  return [
    [
      `Are ${project.name} balance units available?`,
      `No official balance-unit count has been published because ${project.name} has not launched for sale. The developer is targeting ${launch}.`,
    ],
    [
      `When will ${project.name} launch?`,
      `The target for ${project.name} is ${launch}. Exact preview and booking dates have not been announced.`,
    ],
    [
      `How many homes are planned at ${project.name}?`,
      `The plan for ${project.name} includes about ${new Intl.NumberFormat('en-SG').format(project.unitCount)} homes${project.massing ? ` across ${project.massing}` : ''}. This total is separate from the number available for booking.`,
    ],
  ];
}

function availabilityFaqJson(project) {
  if (project.availabilityStatus?.state !== 'pre-launch') return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: availabilityFaqEntries(project).map(([question, answer]) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

function layoutFaqEntries(project) {
  const launch = project.launchWindow ? launchWindowLabel(project.launchWindow) : 'a date to be confirmed';
  return [
    [
      `Does ${project.name} have dual-key units?`,
      `Dual-key units are not officially confirmed for ${project.name}. No official floor plan or developer release checked as of ${formatDate(project.layoutStatus.asOf)} identifies a dual-key layout.`,
    ],
    [
      `When will ${project.name} floor plans be available?`,
      `${project.name} is expected to preview in ${launch}. Exact floor-plan release, preview and booking dates have not been announced.`,
    ],
    [
      'What should buyers verify in a dual-key floor plan?',
      'Check the official plan for separate entrances, the internal connection, cooking facilities, bedroom and bathroom access, and how the space works for the intended household.',
    ],
  ];
}

// The visible section below renders the same entries verbatim: FAQPage markup
// is only valid when the Q&A is on the page, and before 7 Sep 2026 the two had
// drifted (different question wording, an emphasised answer).
function layoutFaqJson(project) {
  if (project.layoutStatus?.topic !== 'dual-key' || project.layoutStatus.state !== 'not-confirmed') return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: layoutFaqEntries(project).map(([question, answer]) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

function searchIntentFaqJson(project) {
  if (!project.searchIntent?.faqs?.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: project.searchIntent.faqs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

// Generic, data-only FAQ for the 23 launch pages that had no FAQPage at all
// (7 Sep 2026 audit: only Chuan Grove, Keppel Bay Plot 6 and Thomson Reserve
// carried one). Every answer is built from fields already verified in
// projects.json; nothing is estimated, and pages that already carry a
// hand-tuned FAQ (availability, dual-key, search intent) keep theirs so a page
// never ships two FAQPage blocks.
const REGION_LABELS = {
  CCR: 'the Core Central Region',
  RCR: 'the Rest of Central Region',
  OCR: 'the Outside Central Region',
};

function hasSpecialFaq(project) {
  return Boolean(availabilityFaqJson(project) || layoutFaqJson(project) || searchIntentFaqJson(project));
}

// Compare like-for-like two-bedroom types. The presence of a layout says
// nothing about availability. Drop the comparison if a later snapshot no
// longer supports the pair or its relationship to the full residential mix.
export function twoBedroomComparison(project, rows = eraFor(project)?.unitTypes) {
  const vela = project.slug === 'vela-bay';
  if ((!vela && project.slug !== 'hudson-place-residences') || project.status !== 'selling' || !rows?.length) return null;
  const [smallType, largeType] = vela
    ? ['2 BEDROOM', '2 BEDROOM PREMIUM']
    : ['2 BEDROOM PREMIUM', '2 BEDROOM PREMIUM + STUDY'];
  const pair = rows.filter(row => /^2 BEDROOM\b/i.test(row.type));
  const small = pair.find(row => row.type === smallType);
  const large = pair.find(row => row.type === largeType);
  if (pair.length !== 2 || !small || !large || small.minArea !== small.maxArea) return null;
  if (![small.minArea, large.minArea, large.maxArea, ...rows.map(row => row.units)]
    .every(n => Number.isInteger(n) && n > 0)) return null;
  if (large.minArea <= small.maxArea || large.maxArea < large.minArea
    || rows.reduce((sum, row) => sum + row.units, 0) !== project.unitCount) return null;

  const range = (min, max) => min === max ? nf.format(min) : `${nf.format(min)}–${nf.format(max)}`;
  const from = nf.format(small.minArea);
  const to = range(large.minArea, large.maxArea);
  const extra = range(large.minArea - small.minArea, large.maxArea - small.minArea);
  const total = nf.format(small.units + large.units);
  const sizes = vela
    ? `The two-bedroom is ${from} sq ft. The Premium is ${to} sq ft, an extra ${extra} sq ft.`
    : `The two-bedroom Premium is ${from} sq ft. Premium + Study is ${to} sq ft, an extra ${extra} sq ft across the whole home.`;
  return {
    sizes,
    meta: vela
      ? `Compare Vela Bay’s ${from} sq ft two-bedroom and ${to} sq ft Premium homes at Bayshore. Tour the Premium show flat and check current availability.`
      : `Compare Hudson Place Residences at Media Circle. See ${from} sq ft two-bedroom Premium and ${to} sq ft Premium + Study layouts and check availability.`,
    question: `How many two-bedroom homes are there at ${project.name}?`,
    answer: `ERA’s ${formatDate(eraSnapshot.fetchedAt)} layout list includes ${total} two-bedroom homes at ${project.name}. Of these, ${nf.format(small.units)} are ${from} sq ft and ${nf.format(large.units)} are ${to} sq ft. These totals include homes already sold.`,
    guide: vela
      ? 'In the Premium tour, look at the route from the second bedroom to the bathroom. Check it against the smaller floor plan before deciding what the extra space is worth to you.'
      : 'The difference in total area does not tell you the dimensions of the study. Compare the floor plans with your desk width and chair clearance in mind. Check whether you can close the study off during calls.',
    message: `Hi Joe, could you compare the ${from} and ${to} sq ft two-bedroom layouts at ${project.name}? Please send the floor plans and dated quotes for any available units on similar floors.`,
  };
}

function layoutComparisonHtml(project) {
  const comparison = twoBedroomComparison(project);
  if (!comparison) return '';
  const tour = project.slug === 'vela-bay' ? ' <a href="#virtual-tours">View the show flats</a>.' : '';
  return `\n    <aside class="project-layout-comparison" aria-labelledby="two-bedroom-${esc(project.slug)}">
      <h3 id="two-bedroom-${esc(project.slug)}" tabindex="-1">Comparing two-bedroom layouts</h3>
      <p class="project-unitmix-note"><strong>${esc(comparison.sizes)}</strong> ${esc(comparison.guide)}${tour}</p>
      <p class="project-unitmix-note"><a href="https://wa.me/6581881488?text=${encodeURIComponent(comparison.message)}" target="_blank" rel="noopener" data-cta-location="launch_layout_comparison" data-lead-type="project_enquiry">Ask Joe for both floor plans and dated quotes</a></p>
    </aside>`;
}

function statusLabel(project) {
  return project.salesPosition && project.status === 'selling' ? 'Sales opened' : STATUSES[project.status];
}

// A home the developer has not released cannot count as a balance unit on offer.
function salesPosition(project) {
  if (!project.salesPosition) return null;
  const { sourceId, ballotSourceId } = project.salesPosition;
  const { launched, sold, remaining, pending } = salesBreakdown(project);
  const source = sourcesById.get(sourceId);
  const month = launchWindowLabel(source.reportMonth);
  const summary = sold === project.unitCount
    ? `All ${nf.format(sold)} homes had sold by the end of ${month}.`
    : `At the end of ${month}, ${nf.format(remaining)} of ${nf.format(launched)} released homes remained unsold.`;
  const unreleased = pending ? ` The developer had yet to release ${nf.format(pending)} more.` : '';
  return { source, month, summary, unreleased, launched, sold, remaining, ballot: sourcesById.get(ballotSourceId) };
}

function salesPositionLink(project) {
  if (!project.salesPosition) return '';
  const label = project.salesPosition.ballotSourceId ? 'Compare the ballot and sales figures' : 'Check the sales figures and sources';
  return `<nav class="project-launch-links" aria-label="Sales records"><a href="${esc(salesPositionHref(project))}">${label}</a></nav>`;
}

function salesPositionSection(project) {
  const position = salesPosition(project);
  if (!position) return '';
  const { source, month, launched, sold, remaining, ballot, unreleased } = position;
  const heading = ballot ? `Is ${project.name} sold out?` : `How many homes had sold at ${project.name}?`;
  const prior = ballot ? `<p>The <a href="${esc(ballot.url)}">${esc(formatDate(ballot.publishedAt))} ballot report</a> described a sell-out. The monthly report counts sales using options to purchase issued by the developer.</p>` : '';
  const next = project.status === 'sold-out'
    ? 'For a resale or sub-sale, check the seller, unit number and asking price separately.'
    : 'Ask for a dated list with the unit number, floor and price before arranging a viewing.';
  return `<section class="project-availability project-sales" aria-labelledby="balance-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Developer sales · ${esc(month)}</div>
    <h2 id="balance-${esc(project.slug)}" tabindex="-1">${esc(heading)}</h2>
    ${prior}<p>By the end of ${esc(month)}, the developer had released <strong>${nf.format(launched)}</strong> of ${nf.format(project.unitCount)} homes and sold <strong>${nf.format(sold)}</strong>. That left <strong>${nf.format(remaining)}</strong> released but unsold.${esc(unreleased)}</p>
    <p>Today’s availability can differ. ${esc(next)}</p>
    <p class="project-availability-note">Source data from <a href="${URA_SALES}">URA developer sales</a> via <a href="${esc(source.url)}">Housing’s project records</a>, under the <a href="${DATA_LICENCE}">Singapore Open Data Licence v1.0</a>. The figures cover all sales up to the end of the stated month.</p>
    <p><a href="/new-launches/#sales">Compare sold, unsold and unreleased homes across projects</a></p>
  </div>
</section>`;
}

// URA groups sales by the month in which options were issued. Never use a
// historical median as an offer, a layout price or a live inventory count.
function developerSales(project) {
  const sales = project.developerSales;
  if (project.status !== 'selling' || !sales) return null;
  const source = sourcesById.get(sales.sourceId);
  const month = launchWindowLabel(source.reportMonth);
  const summary = `In ${month}, the median price across ${nf.format(sales.units)} developer sales at ${project.name} was ${formatMoney(sales.medianPsf)} per sq ft.`;
  return { source, month, summary, context: sourcesById.get(sales.contextSourceId), note: sales.note };
}

// A launch weekend average covers the homes sold at the opening, whereas
// the monthly series above reports a median. Prefer the monthly update when available.
function launchWeekend(project) {
  const sales = project.launchWeekend;
  if (!sales || project.status !== 'selling' || project.developerSales) return null;
  const source = sourcesById.get(sales.sourceId);
  const summary = `On ${formatDate(source.publishedAt)}, ${source.name} reported that ${nf.format(sales.units)} of ${nf.format(project.unitCount)} homes at ${project.name} sold over the launch weekend at an average of S${formatMoney(sales.averagePsf)} per sq ft.`;
  return { source, summary, note: sales.note };
}

function pastSalesHtml(project) {
  const sales = developerSales(project);
  const launch = launchWeekend(project);
  const ura = `<a href="${URA_SALES}" rel="noopener">URA’s monthly developer sales</a>`;
  if (launch) return `<aside class="project-layout-comparison" aria-labelledby="sales-${esc(project.slug)}">
      <h3 id="sales-${esc(project.slug)}" tabindex="-1">What was the launch price at ${esc(project.name)}?</h3>
      <p class="project-unitmix-note"><strong>${esc(launch.summary)}</strong></p>
      <p class="project-unitmix-note">${esc(launch.note)}</p>
      <p class="project-unitmix-note">See the <a href="${esc(launch.source.url)}" rel="noopener">developer’s launch report</a> and ${ura}. <a href="#projectForm" data-lead="interest">Ask Joe for a dated quote and floor plan</a>.</p>
    </aside>`;
  if (!sales) return `<p class="project-unitmix-note">For past sales, search for ${esc(project.name)} in ${ura}. Check the reporting month before comparing those figures with an offer today.</p>`;
  const reportLink = (source) => `<a href="${esc(source.url)}" rel="noopener">${esc(launchWindowLabel(source.reportMonth))}</a>`;
  const reports = [sales.context, sales.source].filter(Boolean).map(reportLink).join(' and ');
  return `<aside class="project-layout-comparison" aria-labelledby="sales-${esc(project.slug)}">
      <h3 id="sales-${esc(project.slug)}" tabindex="-1">What did buyers pay at ${esc(project.name)} in ${esc(sales.month)}?</h3>
      <p class="project-unitmix-note"><strong>${esc(sales.summary)}</strong> ${esc(sales.note)}</p>
      <p class="project-unitmix-note">PropNex reported these figures for ${reports}. ${ura} figures are based on the Options to Purchase issued each month. Ask for a current quote for the exact unit.</p>
    </aside>`;
}

export function projectFaqEntries(project) {
  const comparison = twoBedroomComparison(project);
  const launch = launchWeekend(project);
  const review = project.factsReview;
  const handover = review?.noticeOfVacantPossession
    ? `The developer’s brochure lists ${formatDate(review.noticeOfVacantPossession)} for notice of vacant possession.`
    : review?.expectedVacantPossession
      ? `The developer expects vacant possession on ${formatDate(review.expectedVacantPossession)}.`
      : '';
  const name = project.name;
  const checked = formatDate(project.verifiedAt);
  const units = new Intl.NumberFormat('en-SG').format(project.unitCount);
  const region = REGION_LABELS[project.region] || project.region;
  const hasLiveTable = Boolean(eraFor(project)?.unitTypes?.length);
  const position = salesPosition(project);
  let status;
  if (position && project.status === 'selling') {
    const fallback = hasLiveTable ? ' A missing availability figure means the count is unconfirmed.' : '';
    status = `${position.summary}${position.unreleased} Ask for the current ${name} unit list before choosing a floor or stack. The monthly count cannot confirm availability today.${fallback}`;
  } else if (project.status === 'sold-out') {
    status = `As of ${checked}, ${name} is recorded as sold out. Joe can suggest current alternatives in the same district.`;
  } else if (project.status === 'upcoming') {
    const timing = launchCopy(project);
    status = datesConfirmed(project)
      ? `As of ${checked}, ${name} has not launched for sale. ${timing}.`
      : `As of ${checked}, ${name} has not launched for sale. ${timing}. Preview and booking dates appear here only once the developer confirms them.`;
  } else {
    status = hasLiveTable
      ? `Sales at ${name} had opened by ${checked}. The project has ${units} homes in total. To check what is left, ask Joe for the latest list by unit number, floor and asking price. A missing availability figure means the count is unconfirmed.`
      : `As of ${checked}, ${name} is selling. Balance-unit counts change week to week and are not published here unless verified, so ask Joe for the current unit list.`;
  }
  let price;
  if (project.status === 'sold-out') {
    price = `${name} is sold out, so there is no current developer pricing to show. Joe can compare alternatives that are selling nearby.`;
  } else if (launch) {
    price = `${launch.summary} For today’s price, ask Joe for a dated quote with the unit number, floor, size and total asking price.`;
  } else if (hasLiveTable) {
    const sales = developerSales(project);
    const intro = sales ? `${sales.summary} Check the unit-mix table for sizes.`
      : `Check ${/^the /i.test(name) ? '' : 'the '}${name} unit-mix table for sizes.`;
    price = `${intro} When verified prices are available, the starting price covers only unit types with confirmed availability. Ask for a dated quote for the specific floor and stack before comparing prices.`;
  } else if (isFresh(project.priceFrom)) {
    price = `The verified entry price for ${name} is from ${formatMoney(project.priceFrom.value)} as of ${formatDate(project.priceFrom.asOf)}. Prices change with each developer release, so ask Joe for current pricing before comparing.`;
  } else {
    price = `No verified price is published on this page for ${name}. Prices change with each developer release, so Joe confirms current pricing on request rather than showing an estimate.`;
  }
  return [
    [`Where is ${name}?`, project.factsReview
      ? `${name} is in ${project.district}, ${region} of Singapore. ${project.factsReview.locationNote}`
      : `${name} is at ${project.location} in ${project.district}, ${region} of Singapore.`],
    [`Who is the developer of ${name}?`, `${name} is developed by ${project.developer}.`],
    [`How many units does ${name} have?`, `${name} has ${units} units. It is ${/^[aeiou]/i.test(PROPERTY_TYPES[project.propertyType]) ? 'an' : 'a'} ${PROPERTY_TYPES[project.propertyType].toLowerCase()} development on a ${TENURES[project.tenure].toLowerCase()} title.`],
    [`Is ${name} still available?`, status],
    [`What is the price of ${name}?`, price],
    ...(handover ? [[
      `When is the expected handover at ${name}?`,
      `${handover} ERA lists the expected Temporary Occupation Permit (TOP) in ${review.expectedTop}. Confirm the key collection date with the developer before arranging a move.`,
    ]] : []),
    ...(comparison ? [[comparison.question, comparison.answer]] : []),
  ];
}

function projectFaqJson(project) {
  if (hasSpecialFaq(project)) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: projectFaqEntries(project).map(([question, answer]) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

function projectFaqSection(project) {
  if (hasSpecialFaq(project)) return '';
  const checked = formatDate(project.verifiedAt);
  const comparison = twoBedroomComparison(project);
  const sales = developerSales(project);
  const report = eraFor(project)?.unitTypes?.length && (sales || launchWeekend(project));
  const layouts = comparison ? ` Layouts come from ERA’s ${esc(formatDate(eraSnapshot.fetchedAt))} list.` : '';
  const note = project.salesPosition
    ? `<a href="${esc(salesPositionHref(project))}">Check the reported sales and sources</a>. The count covers earlier releases.${layouts} Confirm today’s options separately.`
    : comparison || sales
      ? `Sales status was checked ${esc(checked)}.${layouts} Confirm current availability and prices with Joe.`
      : project.factsReview
        ? `Core facts and source links were checked ${esc(formatDate(project.factsReview.checkedAt))}. Sales status was checked ${esc(checked)}. Confirm current pricing and availability with Joe.`
        : `Every answer above comes from the dataset-backed facts on this page, verified ${esc(checked)}. Nothing is estimated.`;
  return `<section class="project-availability project-faq reveal" aria-labelledby="faq-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Quick answers · ${project.factsReview || comparison || sales || project.salesPosition ? 'sales status ' : ''}checked ${esc(checked)}</div>
    <h2 id="faq-${esc(project.slug)}">${esc(project.name)}: the questions buyers ask first.</h2>
    <div class="project-availability-grid">
${projectFaqEntries(project).map(([question, answer]) => `      <article><h3>${esc(question)}</h3><p>${esc(answer)}</p></article>`).join('\n')}
    </div>
    <p class="project-availability-note">${note}${report ? ` <a href="#sales-${esc(project.slug)}">See the ${sales ? esc(sales.month) : 'launch weekend'} sales report</a>.` : ''}</p>
  </div>
</section>`;
}

function upsertFaqJsonLd(html, faq) {
  if (!faq) return html;
  const script = `<script type="application/ld+json">${jsonForHtml(faq)}</script>`;
  let replaced = false;
  html = html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (block, rawJson) => {
    if (replaced) return block;
    try {
      if (JSON.parse(rawJson)['@type'] === 'FAQPage') {
        replaced = true;
        return script;
      }
    } catch {}
    return block;
  });
  return replaced ? html : html.replace('</head>', `${script}\n</head>`);
}

function alternativesFor(project) {
  const selected = content[project.slug]?.comparisons?.items || [];
  if (selected.length) {
    if (selected.length !== 3 || new Set(selected.map(({ slug }) => slug)).size !== 3) {
      throw new Error(`${project.slug}: expected three distinct curated comparisons`);
    }
    return selected.map(({ slug }) => {
      const alternative = data.projects.find((candidate) => candidate.slug === slug);
      if (!alternative || alternative.slug === project.slug || alternative.status === 'sold-out') {
        throw new Error(`${project.slug}: review curated comparison ${slug} before generating`);
      }
      return alternative;
    });
  }
  return data.projects
    .filter((candidate) => candidate.slug !== project.slug && candidate.status !== 'sold-out')
    .sort((left, right) => {
      const leftScore = Number(left.region === project.region) * 2 + Number(left.propertyType === project.propertyType);
      const rightScore = Number(right.region === project.region) * 2 + Number(right.propertyType === project.propertyType);
      // Project names change at launch. Keep equally scored links stable across renames.
      return rightScore - leftScore || left.slug.localeCompare(right.slug);
    })
    .slice(0, 3);
}

const eraFor = (project) => eraSnapshot.projects[project.slug] || null;
const galleryFor = (project) => gallery.projects[project.slug]?.images?.length ? gallery.projects[project.slug].images : null;
const galleryPath = (project, file) => `/new-launches/img/gallery/${project.slug}/${file}`;

// A 2x2 featured tile plus five more fills a three-column grid exactly (and, with the featured tile at normal size, a two-column one on phones).
const GALLERY_VISIBLE = 6;
// Rendered tile widths from new-launches.css: two columns on phones (16px page
// padding and a 14px gap up to 420px, 20px padding up to 640px), then three in a 1180px container (the featured tile spans two).
// The visible photos also have 360px and 540px copies, so a phone downloads a file
// close to the size it shows (JOE-472, Lighthouse uses-responsive-images).
const GALLERY_SIZES = '(max-width: 420px) calc(50vw - 23px), (max-width: 640px) calc(50vw - 31px), (max-width: 1228px) calc(33.3vw - 25px), 384px';
const FEATURED_SIZES = '(max-width: 420px) calc(50vw - 23px), (max-width: 640px) calc(50vw - 31px), (max-width: 1228px) calc(66.7vw - 36px), 782px';
function gallerySrcset(project, image, index) {
  if (!image.mediumWidth) return '';
  const phone = [360, 540].map((width) => `${galleryPath(project, `${image.file}-${width}.webp`)} ${width}w, `).join('');
  // The featured photo offers lg, which a desktop already has as its hero, instead of
  // sm: Chrome would reuse a phone's cached sm hero for a tile a quarter of its size.
  const largest = index === 0 ? `${galleryPath(project, `${image.file}-lg.webp`)} ${image.width}w` : `${galleryPath(project, `${image.file}-sm.webp`)} ${image.smallWidth}w`;
  const srcset = `${phone}${galleryPath(project, `${image.file}-md.webp`)} ${image.mediumWidth}w, ${largest}`;
  return ` srcset="${esc(srcset)}" sizes="${index === 0 ? FEATURED_SIZES : GALLERY_SIZES}"`;
}

// Hidden <img> elements can still download when scripts are off. Keep the rest
// of the gallery in order as named links, including the last slide's site plan.
function galleryLinks(project, images) {
  const plan = images.find(image => image.kind === 'site-plan');
  const extra = images.slice(GALLERY_VISIBLE);
  const planLast = plan && extra.at(-1) === plan;
  if (planLast) extra.pop();
  const links = extra.map(image => {
    const prefix = project.name + ' ';
    const label = image.alt.startsWith(prefix) ? image.alt.slice(prefix.length) : image.alt;
    return `          <li><a href="${esc(galleryPath(project, `${image.file}-lg.webp`))}" data-gallery-item data-gallery-caption="${esc(image.alt)}">${esc(label.charAt(0).toUpperCase() + label.slice(1))}</a></li>`;
  });
  const more = links.length ? `
      <details class="project-gallery-more">
        <summary>${links.length} more image${links.length === 1 ? '' : 's'}</summary>
        <ol start="${GALLERY_VISIBLE + 1}">
${links.join('\n')}
        </ol>
      </details>` : '';
  const slide = planLast ? ` data-gallery-item data-gallery-caption="${esc(plan.alt)}"` : '';
  const shortcut = plan ? `
      <a class="project-gallery-plan" href="${esc(galleryPath(project, `${plan.file}-lg.webp`))}"${slide} target="_blank" rel="noopener">View site plan <span aria-hidden="true">↗</span><span class="sr-only"> (opens full size in a new tab)</span></a>` : '';
  return more || shortcut ? `
    <div class="project-gallery-actions">${more}${shortcut}
    </div>` : '';
}

function gallerySection(project) {
  const images = galleryFor(project);
  if (!images) return '';
  const era = eraFor(project);
  const items = images.slice(0, GALLERY_VISIBLE).map((image, index) => {
    const featured = index === 0 ? ' project-gallery-item-featured' : '';
    return `      <a href="${esc(galleryPath(project, `${image.file}-lg.webp`))}" class="project-gallery-item${featured}" data-gallery-item><img src="${esc(galleryPath(project, `${image.file}-sm.webp`))}"${gallerySrcset(project, image, index)} width="${image.smallWidth}" height="${image.smallHeight}" alt="${esc(image.alt)}" loading="${index === 0 ? 'eager' : 'lazy'}" decoding="async"${index === 0 ? ' fetchpriority="high"' : ''}></a>`;
  }).join('\n');
  const hasSitePlan = images.some((image) => image.kind === 'site-plan');
  const kinds = [
    images.some((image) => image.kind === 'render') && "artist's impressions",
    images.some((image) => image.kind === 'showflat') && 'showflat photos',
    images.some((image) => image.kind === 'photo') && 'site photos',
  ].filter(Boolean);
  const kindCopy = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : (kinds[0] || 'images');
  return `<section class="project-gallery-wrap reveal" aria-labelledby="gallery-${esc(project.slug)}" data-gallery-source="era">
  <div class="project-gallery-inner">
    <div class="project-gallery-head">
      <div class="project-gallery-head-left">
        <div class="project-eyebrow">Gallery</div>
        <h2 id="gallery-${esc(project.slug)}" class="project-section-title">${esc(project.name)} in pictures.</h2>
      </div>
    </div>
    <div class="project-gallery-grid">
${items}
    </div>${galleryLinks(project, images)}
    <p class="project-gallery-note">${images.length} image${images.length === 1 ? '' : 's'}${hasSitePlan ? ', including the site plan' : ''}. ${kindCopy.charAt(0).toUpperCase()}${kindCopy.slice(1)} from the developer's marketing materials, via ERA${era ? ` (<a href="${esc(era.detailUrl)}" target="_blank" rel="noopener">project listing</a>)` : ''}. The completed development may differ; the developer's sales brochure and plans are decisive.</p>
  </div>
</section>`;
}
const hasMap = (project) => fs.existsSync(path.join(MAP_DIR, `${project.slug}.webp`));
const mapPath = (project, ext) => `/new-launches/img/maps/${project.slug}.${ext}`;
// The map sits below the gallery, so it loads lazily and at normal priority. It
// renders the full container width up to 860px and 1.65fr of a 1180px grid above
// that; render-project-maps.py's 600px card variant serves phones (JOE-472).
const MAP_SIZES = '(max-width: 860px) calc(100vw - 48px), (max-width: 1228px) calc(62.3vw - 50px), 715px';
function mapSrcset(project) {
  const small = fs.existsSync(path.join(MAP_DIR, `${project.slug}-600.webp`)) ? `/new-launches/img/maps/${project.slug}-600.webp 600w, ` : '';
  const phone = [640, 750].filter((width) => fs.existsSync(path.join(MAP_DIR, `${project.slug}-${width}.webp`)))
    .map((width) => `/new-launches/img/maps/${project.slug}-${width}.webp ${width}w, `).join('');
  return `${small}${phone}${mapPath(project, 'webp')} 1200w`;
}
const nf = new Intl.NumberFormat('en-SG');

function metresBetween(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export function nearestStations(project, count = 3) {
  const point = projectGeo[project.slug];
  if (!point) return [];
  return mrtStations.stations
    .map((station) => ({ ...station, metres: metresBetween(point, station) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, count);
}

function distanceLabel(metres) {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}

function expectedTop(project) {
  // A checked developer milestone takes precedence over ERA's completion field,
  // which can describe vacant possession rather than indicative TOP.
  if (project.completion) {
    const value = formatTimelineDate(project.completion.indicativeTop);
    return { label: 'Indicative TOP', value, shortValue: value };
  }
  const era = eraFor(project);
  const value = project.factsReview?.expectedTop || (era?.launched && era.expectedTop ? formatDate(era.expectedTop) : null);
  return value ? { label: 'Expected TOP', value, shortValue: project.factsReview?.expectedTop || value.replace(/^\d+\s/, '') } : null;
}

function visualSection(project) {
  if (!hasMap(project)) return '';
  const point = projectGeo[project.slug];
  const era = eraFor(project);
  const nearest = nearestStations(project, 1)[0];
  const approx = point?.approximate
    ? ' The pin marks the approximate site; the developer has not published an exact plot outline.'
    : '';
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lng}`;
  const media = era
    ? `<a class="project-visual-card" href="${esc(era.detailUrl)}" target="_blank" rel="noopener" data-cta="era-gallery"><span class="project-visual-card-eyebrow">Official media</span><strong>See the renders, video and virtual tour</strong><span>Developer materials for ${esc(project.name)} on ERA's project listing →</span></a>`
    : `<a class="project-visual-card" href="https://wa.me/6581881488?text=${encodeURIComponent(`Hi Joe, please send me the official brochure and renders for ${project.name}.`)}" target="_blank" rel="noopener" data-cta="brochure-request"><span class="project-visual-card-eyebrow">Official media</span><strong>Ask for the brochure and renders</strong><span>Joe will send the developer's current materials for ${esc(project.name)} →</span></a>`;
  return `<section class="project-visual reveal" aria-labelledby="visual-${esc(project.slug)}">
  <div class="project-visual-inner">
    <figure class="project-map">
      <picture><source type="image/webp" srcset="${mapSrcset(project)}" sizes="${MAP_SIZES}"><img src="${mapPath(project, 'jpg')}" width="1200" height="630" alt="Map of ${esc(project.name)} at ${esc(project.location)}, ${esc(project.district)}${nearest ? `, ${esc(distanceLabel(nearest.metres))} from ${esc(nearest.name)} ${esc(nearest.kind)}` : ''}" loading="lazy" decoding="async"></picture>
      <figcaption>Location of ${esc(project.name)}, ${esc(project.location)}.${approx} Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>; station positions from LTA via data.gov.sg.</figcaption>
    </figure>
    <div class="project-visual-side">
      <h2 id="visual-${esc(project.slug)}" class="project-section-title">Where ${esc(project.name)} is.</h2>
      ${nearest ? `<p class="project-visual-lede">${esc(distanceLabel(nearest.metres))} in a straight line from <strong>${esc(nearest.name)} ${esc(nearest.kind)}</strong>, in ${esc(project.district)} (${esc(REGION_LABELS[project.region] || project.region)}).</p>` : ''}
      ${media}
      <a class="project-visual-link" href="${esc(mapsUrl)}" target="_blank" rel="noopener">Open in Google Maps →</a>
    </div>
  </div>
</section>`;
}

// A developer's launch announcement can describe layouts before there is any
// inventory to count. Keep these prices out of the live availability table.
function launchLayouts(project) {
  return project.status === 'upcoming' && isPreLaunch(project) && project.launchLayouts?.rows?.length
    ? project.launchLayouts : null;
}

function launchLayoutsSection(project, layouts) {
  const plans = sourcesById.get(layouts.planSource);
  const prices = sourcesById.get(layouts.priceSource);
  const cards = layouts.rows.map(row =>
    `      <article><h3>${nf.format(row.bedrooms)} bedrooms</h3><p><strong>From $${nf.format(row.from)}</strong> for the ${esc(row.layout)}. ${esc(row.alternatives)}</p></article>`
  ).join('\n');
  return `<section class="project-unitmix project-availability reveal" aria-labelledby="unitmix-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Launch prices · ${esc(formatDate(layouts.announced))}</div>
    <h2 tabindex="-1" id="unitmix-${esc(project.slug)}">${esc(project.name)} floor plans and starting prices</h2>
    <div class="project-availability-grid">
${cards}
    </div>
    <p class="project-availability-note">Compare the <a href="${esc(plans.url)}">developer’s floor plans</a> with the <a href="${esc(prices.url)}">announced starting prices</a>. Prices can vary by floor and stack. <a href="#projectForm" data-cta-location="launch_unit_mix" data-lead-type="project_enquiry">Check the price and availability of a specific unit</a>.</p>
  </div>
</section>`;
}

function unitMixSection(project) {
  const era = eraFor(project);
  if (project.status === 'sold-out') return '';
  if (!era?.unitTypes?.length) {
    const layouts = launchLayouts(project);
    if (layouts) return launchLayoutsSection(project, layouts);
    if (!era) return '';
    const summary = project.slug === 'chuan-grove' && isPreLaunch(project)
      ? `<a href="${esc(sourcesById.get('sing-holdings-one-chuan-grove').url)}" rel="noopener">Sing Holdings</a> lists apartments from 474 to 1,561 sq ft. The size range alone does not tell you which layouts will go on sale first.`
      : datesConfirmed(project)
        ? 'Any announced starting prices appear in the launch timeline below. A starting price may apply to only one layout or floor.'
        : 'The unit mix and price list are unconfirmed here.';
    return `<section class="project-unitmix reveal" aria-labelledby="unitmix-${esc(project.slug)}">
  <div class="project-unitmix-inner">
    <div class="project-eyebrow">Unit mix and prices</div>
    <h2 id="unitmix-${esc(project.slug)}" class="project-section-title">${esc(project.name)} unit types and prices.</h2>
    <p class="project-unitmix-note">${summary} <a href="#projectForm">Ask Joe for the developer’s unit list and prices</a> when available.</p>
  </div>
</section>`;
  }
  // Residential supply and remaining inventory are different measures.
  // A shop can appear in ERA's list, and a layout breakdown can disagree
  // with the developer. Keep the sizes but omit unreconciled counts.
  const homes = era.unitTypes.filter(row => !/^shops?$/i.test(row.type));
  const total = homes.reduce((sum, row) => sum + row.units, 0);
  const countsMatch = homes.every(row => Number.isInteger(row.units) && row.units > 0) && total === project.unitCount;
  const sourceLink = (key, label) => `<a href="${esc(sourcesById.get(key).url)}" rel="noopener">${label}</a>`;
  let note = '';
  if (!countsMatch) {
    const publisher = project.slug === 'w-residences-marina-view'
      ? ' published by ' + sourceLink('ioi-marina-view-homes', 'IOI Properties') : '';
    note = ` The layout counts in this snapshot differ from the project total of ${nf.format(project.unitCount)} homes${publisher}, so the counts are omitted.`;
  } else if (project.slug === 'narra-residences') {
    note = ' ' + sourceLink('heeton-narra-residences', 'Heeton’s annual report (PDF)') + ' lists four shops separately from these homes.';
  } else if (project.slug === 'lentor-gardens-residences') {
    note = ' ' + sourceLink('business-times-lentor-gardens', 'Kingsford’s launch figures') + ' list three commercial units separately from these homes.';
  }
  const rows = homes.map((row) => {
    const size = row.minArea && row.maxArea && row.minArea !== row.maxArea
      ? `${nf.format(row.minArea)}–${nf.format(row.maxArea)}`
      : row.minArea ? nf.format(row.minArea) : '—';
    return `        <tr data-unit-type="${esc(row.type)}"><th scope="row">${esc(row.type)}</th><td>${esc(size)}</td>${countsMatch ? `<td>${nf.format(row.units)}</td>` : ''}<td data-live="price">—</td><td data-live="psf">—</td><td data-live="available">—</td></tr>`;
  }).join('\n');
  return `<section class="project-unitmix reveal" aria-labelledby="unitmix-${esc(project.slug)}" data-project-live data-slug="${esc(project.slug)}" data-home-count="${project.unitCount}">
  <div class="project-unitmix-inner">
    <div class="project-eyebrow">Unit mix and prices</div>
    <h2 id="unitmix-${esc(project.slug)}" class="project-section-title">${esc(project.name)} unit types, sizes and prices.</h2>
    <p class="project-unitmix-note">Layouts as of ${esc(formatDate(eraSnapshot.fetchedAt))}.${countsMatch ? ' The counts include homes already sold.' : ''}${note}</p>${layoutComparisonHtml(project)}
    <div class="project-live-summary" data-live-summary hidden>
      <div class="project-live-stat"><span data-live-total="soldPercent">—</span><small>sold</small></div>
      <div class="project-live-stat"><span data-live-total="available">—</span><small>units left</small></div>
      <div class="project-live-stat"><span data-live-total="from">—</span><small>available units from</small></div>
      <div class="project-live-stat"><span data-live-total="psf">—</span><small>available units psf</small></div>
      <div class="project-live-bar" aria-hidden="true"><span data-live-bar></span></div>
    </div>
    <div class="project-unitmix-table-wrap" tabindex="0" role="region" aria-label="${esc(project.name)} unit mix table">
      <table class="project-unitmix-table">
        <thead><tr><th scope="col">Unit type</th><th scope="col">Size (sq ft)</th>${countsMatch ? '<th scope="col">Homes</th>' : ''}<th scope="col" data-live>From</th><th scope="col" data-live>PSF</th><th scope="col" data-live>Available</th></tr></thead>
        <tbody>
${rows}
        </tbody>
${countsMatch ? `        <tfoot><tr><th scope="row">Total homes</th><td></td><td>${nf.format(total)}</td><td colspan="3"></td></tr></tfoot>` : ''}
      </table>
    </div>
    <p class="project-unitmix-note" data-live-status>Current prices and remaining units are unconfirmed here. Check <a href="${esc(era.detailUrl)}" target="_blank" rel="noopener">ERA’s ${esc(project.name)} listing</a> or <a href="https://wa.me/6581881488?text=${encodeURIComponent(`Hi Joe, please send me the latest ${project.name} price list and available units.`)}" target="_blank" rel="noopener" data-cta-location="launch_unit_mix" data-lead-type="project_enquiry">ask Joe for today’s price list</a>.</p>
    ${pastSalesHtml(project)}
    <p class="project-unitmix-disclaimer">Indicative starting prices per unit type, not an offer. Prices, availability and the unit list change daily and are confirmed only by the developer's official price list and booking.</p>
  </div>
</section>`;
}

function facilitiesSection(project) {
  const facilities = eraFor(project)?.facilities || [];
  if (facilities.length < 3) return '';
  return `<section class="project-facilities reveal" aria-labelledby="facilities-${esc(project.slug)}">
  <div class="project-facilities-inner">
    <div class="project-eyebrow">Facilities</div>
    <h2 id="facilities-${esc(project.slug)}" class="project-section-title">What residents get at ${esc(project.name)}.</h2>
    <ul class="project-facilities-list">
${facilities.map((item) => `      <li>${esc(item)}</li>`).join('\n')}
    </ul>
    <p class="project-unitmix-note">Highlights from the developer's facilities schedule as listed on ERA. The final schedule is in the official brochure.</p>
  </div>
</section>`;
}

function connectivitySection(project) {
  const stations = nearestStations(project, 3);
  if (!stations.length) return '';
  const top = expectedTop(project);
  const completion = project.completion;
  const source = completion && sourcesById.get(completion.sourceId);
  const completionCopy = completion
    ? ` Indicative TOP: ${esc(top.value)}. Expected vacant possession: ${esc(formatDate(completion.expectedVacantPossession))}. Source: <a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.name)}</a> (checked ${esc(formatDate(completion.asOf))}). Estimated dates are subject to change.`
    : top ? ` Expected completion (TOP): ${esc(top.value)}, as listed on ERA.` : '';
  return `<section class="project-connect reveal" aria-labelledby="connect-${esc(project.slug)}">
  <div class="project-connect-inner">
    <div class="project-eyebrow">Getting around</div>
    <h2 id="connect-${esc(project.slug)}" class="project-section-title">Nearest MRT and LRT stations to ${esc(project.name)}.</h2>
    <ol class="project-connect-list">
${stations.map((station) => `      <li><strong>${esc(station.name)} ${esc(station.kind)}</strong><span>${esc(distanceLabel(station.metres))}</span></li>`).join('\n')}
    </ol>
    <p class="project-unitmix-note">Straight-line distances from the site to each station's nearest cluster of exits, calculated from LTA's station exit data. Walking routes are longer.${completionCopy}</p>
  </div>
</section>`;
}

function sourceSection(project) {
  if (project.factsReview) {
    const review = project.factsReview;
    return `<p class="project-factsheet-note"><strong>Facts and source links checked ${esc(formatDate(review.checkedAt))}.</strong> Sales status was last checked ${esc(formatDate(project.verifiedAt))}. Confirm today’s pricing and availability with Joe.</p>
<div class="project-source-list" aria-label="Verification source categories">
${review.sources.map(({ sourceId, note }) => {
  const source = sourcesById.get(sourceId);
  return `  <div><strong><a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.name)}</a></strong><span>${esc(note)}</span></div>`;
}).join('\n')}
</div>`;
  }
  const categories = [
    ['Project facts', project.provenance.facts],
    ['Launch timing', project.provenance.timing],
    ['Sales status', project.provenance.status],
    ['Market figures', project.provenance.dynamics],
  ];
  return `<div class="project-source-list" aria-label="Verification source categories">
${categories.map(([label, ids]) => `  <div><strong>${esc(label)}</strong><span>${esc(ids.map((id) => sourceNames.get(id) || id).join(' · ') || 'No dynamic source used')}</span></div>`).join('\n')}
</div>`;
}

function statsHtml(project) {
  const top = expectedTop(project);
  return `<div class="project-stats" role="list" aria-label="Project key facts">
  <div class="project-stat" role="listitem"><div class="project-stat-label">Status</div><div class="project-stat-value">${esc(statusLabel(project))}</div></div>
  <div class="project-stat" role="listitem"><div class="project-stat-label">District</div><div class="project-stat-value">${esc(project.district)} · ${esc(project.region)}</div></div>
  <div class="project-stat" role="listitem"><div class="project-stat-label">Tenure</div><div class="project-stat-value">${esc(TENURES[project.tenure])}</div></div>
  <div class="project-stat" role="listitem"><div class="project-stat-label">Units</div><div class="project-stat-value">${new Intl.NumberFormat('en-SG').format(project.unitCount)}</div></div>
${top ? `  <div class="project-stat" role="listitem"><div class="project-stat-label">${esc(top.label)}</div><div class="project-stat-value">${esc(top.shortValue)}</div></div>
` : ''}</div>`;
}

function launchEnquiry(project) {
  return launchLayouts(project)
    ? `Hi Joe, please keep me updated on ${project.name}. Could you help me compare floor plans and check the price of a specific unit?`
    : `Hi Joe, please keep me updated on the ${project.name} launch, floor plans and first official unit release.`;
}

function heroCtas(project) {
  if (project.status === 'sold-out') {
    const message = encodeURIComponent(`Hi Joe, please help me compare active alternatives to ${project.name}.`);
    return `<div class="project-hero-ctas">
  <a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" class="project-hero-cta primary">Compare active alternatives</a>
  <a href="/new-launches/sold-out.html" class="project-hero-cta ghost">View sold-out archive</a>
</div>`;
  }
  if (isPreLaunch(project)) {
    const message = encodeURIComponent(launchEnquiry(project));
    const section = project.availabilityStatus?.state === 'pre-launch' ? 'availability' : 'search-intent';
    const label = section === 'availability' ? 'Balance units' : project.searchIntent?.ballotSource ? 'Ballot and booking' : 'Buyer questions';
    const plans = launchLayouts(project) ? `<a href="#unitmix-${esc(project.slug)}">Prices and floor plans</a>` : '';
    const jumpLinks = project.launchTimeline?.steps?.length && (section === 'availability' || project.searchIntent?.faqs?.length)
      ? `<nav class="project-launch-links" aria-label="Launch details"><a href="#${section}-${esc(project.slug)}">${label}</a>${plans}<a href="#timeline-${esc(project.slug)}">Launch timeline and sources</a></nav>` : '';
    return `${jumpLinks}<div class="project-hero-ctas">
  <a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" class="project-hero-cta primary" data-cta-location="launch_hero" data-lead-type="project_enquiry">WhatsApp for launch updates</a>
  <a href="#projectForm" class="project-hero-cta ghost">Use the enquiry form</a>
</div>`;
  }
  if (project.layoutStatus?.topic === 'dual-key' && project.layoutStatus.state === 'not-confirmed') {
    const message = encodeURIComponent(`Hi Joe, please verify whether the official ${project.name} floor plans include dual-key layouts when they are released.`);
    return `<div class="project-hero-ctas">
  <a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" class="project-hero-cta primary">Ask Joe to verify dual-key layouts</a>
  <a href="#projectForm" class="project-hero-cta ghost">Use the enquiry form</a>
</div>`;
  }
  const message = encodeURIComponent(project.salesPosition
    ? `Hi Joe, could you confirm which ${project.name} units are available today, with prices and floor plans?`
    : `Hi Joe, please send me the latest price list and floor plans for ${project.name}.`);
  return `<div class="project-hero-ctas">
  <a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" class="project-hero-cta primary">WhatsApp for price list &amp; floor plans</a>${twoBedroomComparison(project) ? `
  <a href="#two-bedroom-${esc(project.slug)}" class="project-hero-cta ghost">Compare two-bedroom layouts</a>` : ''}
  <a href="#projectForm" class="project-hero-cta ghost">Use the enquiry form</a>
</div>`;
}

function contactSection(project) {
  const preLaunch = isPreLaunch(project);
  const layoutPending = project.layoutStatus?.state === 'not-confirmed';
  const message = encodeURIComponent(layoutPending
    ? `Hi Joe, please verify whether the official ${project.name} floor plans include dual-key layouts when they are released.`
    : preLaunch
    ? launchEnquiry(project)
    : `Hi Joe, please help me compare ${project.name} with active alternatives.`);
  const heading = project.status === 'sold-out'
    ? 'Compare the current alternatives.'
    : layoutPending
      ? 'Verify the official dual-key layout status.'
    : preLaunch
      ? 'Get the verified launch update.'
    : 'Check the live unit list before deciding.';
  const body = project.status === 'sold-out'
    ? 'This project is sold out. Ask Joe for the closest active alternatives and their current availability.'
    : layoutPending
      ? 'Official floor plans are not released yet. Ask Joe to check the layout labels and plan details when the developer publishes them.'
    : launchLayouts(project)
      ? 'Ask Joe to compare layouts and check which units fit your budget.'
    : preLaunch
      ? 'No balance-unit count is available before launch. Ask Joe for confirmed preview dates, floor plans and the first official unit release.'
    : 'Ask for current availability, floor plans and a direct comparison with the three active alternatives.';
  return `<section class="nl-register-band reveal" id="register" aria-label="Contact Joe"><div class="nl-register-band-inner"><h3>${heading}</h3><p>${body}</p><a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener">WhatsApp Joe →</a></div></section>`;
}

function verificationStrip(project) {
  return `<section class="project-dev-strip reveal" aria-label="Verified project summary">
  <div class="project-dev-strip-inner">
    <div class="project-verification-head"><span class="project-status-pill">${esc(statusLabel(project))}</span><strong>${project.salesPosition ? 'Sales status checked' : 'Verified'} ${esc(formatDate(project.verifiedAt))}</strong></div>
    <div class="project-dev-meta">
      <div class="project-dev-item"><span class="project-dev-item-label">Developer</span><span class="project-dev-item-value">${esc(project.developer)}</span></div>
      <div class="project-dev-item"><span class="project-dev-item-label">Location</span><span class="project-dev-item-value">${esc(project.location)}</span></div>
      <div class="project-dev-item"><span class="project-dev-item-label">Property type</span><span class="project-dev-item-value">${esc(PROPERTY_TYPES[project.propertyType])}</span></div>
      <div class="project-dev-item"><span class="project-dev-item-label">Launch timing</span><span class="project-dev-item-value">${esc(launchCopy(project))}</span></div>
${project.formerName ? `      <div class="project-dev-item"><span class="project-dev-item-label">Previously listed as</span><span class="project-dev-item-value">${esc(project.formerName)}</span></div>
` : ''}    </div>
  </div>
</section>`;
}

function factsheetSection(project) {
  const verificationNote = project.status === 'sold-out'
    ? 'This project is sold out. Check any later resale or subsale listing independently.'
    : project.salesPosition
      ? 'Sales figures cover the published reporting month. Check the latest price and release for the individual unit.'
      : isPreLaunch(project)
        ? datesConfirmed(project)
          ? 'The launch dates come from the developer’s announcement. Check the full price list and unit list before booking.'
          : 'The project has not launched for sale, so no official balance-unit count exists yet. Preview dates, booking dates, prices and layouts remain subject to developer release.'
        : 'Status and core facts are verified as dated above. Developer confirmation and the latest available unit list remain decisive before purchase.';
  const marketNote = project.salesPosition
    ? 'Monthly reports cover past sales. Confirm the current position for the specific unit.'
    : launchLayouts(project)
      ? 'The starting price applies to one layout. The remaining unit count is unconfirmed.'
    : isPreLaunch(project)
      ? datesConfirmed(project)
        ? `${project.bookingDate ? `Booking starts on ${formatDate(project.bookingDate)}.` : `The preview starts on ${formatDate(project.previewDate)}. No booking date has been announced.`} Announced details are in the launch timeline below.`
        : 'No price or sales inventory is shown before a verified developer release.'
      : project.status === 'selling' && eraFor(project)?.unitTypes?.length
        ? 'Ask for the latest developer price list and confirm the unit number before booking.'
        : `Dynamic figures are shown only when verified within ${data.dynamicFreshnessDays} days of the ${formatDate(data.inventoryAsOf)} inventory.`;
  return `<section class="project-factsheet reveal" aria-labelledby="verified-facts-${esc(project.slug)}">
  <div class="project-factsheet-inner">
    <div class="project-factsheet-head"><div class="project-factsheet-head-left"><div class="project-eyebrow">Dataset-backed facts</div><h2 id="verified-facts-${esc(project.slug)}" class="project-section-title">${esc(project.name)} at a glance.</h2></div></div>
    <div class="project-factsheet-panel">
      <div class="project-factsheet-grid">
        <div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Project</div><div class="project-factsheet-val">${esc(project.name)}</div></div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Location</div><div class="project-factsheet-val">${esc(project.location)}</div></div>
${project.factsReview ? `          <div class="project-factsheet-row"><div class="project-factsheet-key">Project address</div><div class="project-factsheet-val">${esc(project.factsReview.address)}</div></div>\n` : ''}          <div class="project-factsheet-row"><div class="project-factsheet-key">Developer</div><div class="project-factsheet-val">${esc(project.developer)}</div></div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Type</div><div class="project-factsheet-val">${esc(PROPERTY_TYPES[project.propertyType])}</div></div>
        </div>
        <div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">District</div><div class="project-factsheet-val">${esc(project.district)} · ${esc(project.region)}</div></div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Tenure</div><div class="project-factsheet-val">${esc(TENURES[project.tenure])}</div></div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Total units</div><div class="project-factsheet-val">${new Intl.NumberFormat('en-SG').format(project.unitCount)}</div></div>
          <div class="project-factsheet-row"><div class="project-factsheet-key">Launch</div><div class="project-factsheet-val">${esc(launchCopy(project))}</div></div>
        </div>
      </div>
      <div class="project-market-callout"><strong>${esc(marketCopy(project))}</strong><span>${esc(marketNote)}</span></div>
      <p class="project-factsheet-cta">Budgeting for ${esc(project.name)}? Work out the <a href="/stamp-duty-calculator/">BSD and ABSD stamp duty</a> on top of your purchase price before you commit.${isPreLaunch(project) ? ' Use your planned loan amount to <a href="/calculator/" data-calculator="repayment" data-entry-point="prelaunch" data-cta-location="launch_budget" data-lead-type="buyer_financing">estimate monthly home loan payments</a> while you wait for prices.' : ''}</p>
${project.slug === 'river-modern' ? '      <p class="project-factsheet-cta"><strong>Which River Modern layout fits?</strong> Two-bedroom homes range from 538 to 689 sq ft. That 151 sq ft difference can change where you put a dining table or work desk. Match the tour to the exact floor plan, then compare your shortlist with <a href="/condo-prices/d09/#district-projects">resale projects in District 9</a> by total price, layout and move-in date.</p>\n' : ''}      <p class="project-factsheet-note">${esc(verificationNote)}</p>
${project.factsReview ? `      <p class="project-factsheet-note">${esc(project.factsReview.locationNote)}</p>\n` : ''}      ${sourceSection(project)}
    </div>
  </div>
</section>`;
}

function searchIntentSection(project) {
  if (!project.searchIntent?.faqs?.length) return '';
  const ballot = project.searchIntent.ballotSource;
  const guide = ballot ? ` <a href="${esc(sourcesById.get(ballot).url)}">Read the developer’s ballot guide (PDF, page 3)</a>.` : '';
  const sourceLinks = project.searchIntent.sourceIds
    .map((id) => sourcesById.get(id))
    .filter(Boolean)
    .map((source) => `<a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.name)}</a>`)
    .join(' · ');
  return `<section class="project-availability project-search-intent reveal" aria-labelledby="search-intent-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">${project.reportedName ? 'Project sources checked' : 'Official project check'} · ${esc(formatDate(project.searchIntent.asOf))}</div>
    <h2${isPreLaunch(project) && project.launchTimeline?.steps?.length ? ' tabindex="-1"' : ''} id="search-intent-${esc(project.slug)}">${esc(project.searchIntent.heading)}</h2>
    <p class="project-availability-note">${esc(project.searchIntent.intro)}${guide}</p>
    <div class="project-availability-grid">
${project.searchIntent.faqs.map(({ question, answer }) => `      <article><h3>${esc(question)}</h3><p>${esc(answer)}</p></article>`).join('\n')}
    </div>
    <p class="project-availability-note"><strong>Sources checked:</strong> ${sourceLinks}</p>
  </div>
</section>`;
}

function availabilitySection(project) {
  if (project.availabilityStatus?.state !== 'pre-launch') return '';
  return `<section class="project-availability reveal" aria-labelledby="availability-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Launch and unit status · checked ${esc(formatDate(project.availabilityStatus.asOf))}</div>
    <h2 tabindex="-1" id="availability-${esc(project.slug)}">${esc(project.name)} balance units and availability.</h2>
    <div class="project-availability-grid">
${availabilityFaqEntries(project).map(([question, answer]) => `      <article><h3>${esc(question)}</h3><p>${esc(answer)}</p></article>`).join('\n')}
    </div>
    <p class="project-availability-note">${project.slug === 'chuan-grove'
      ? `The ${project.unitCount.toLocaleString('en-SG')} homes are the project total. The first release may be smaller. <a style="color:inherit;text-decoration:underline" href="https://wa.me/6581881488?text=${encodeURIComponent('Hi Joe, could you let me know when the first official One Chuan Grove unit list and floor plans are available?')}" target="_blank" rel="noopener" data-cta-location="launch_unit_release" data-lead-type="project_enquiry">Ask Joe on WhatsApp for the first official unit list</a> or <a style="color:inherit;text-decoration:underline" href="#projectForm" data-cta-location="launch_unit_form" data-lead-type="project_enquiry">leave your bedroom preference</a>.`
      : 'A balance-unit count becomes meaningful only after booking begins. Ask Joe to verify the first official unit release, price list and floor plans when the developer publishes them.'}</p>
  </div>
</section>`;
}

// "chuan grove launch date" is the second-largest query on this page (23
// impressions, position 24 in the 7 Sep 2026 audit) and the page answered it
// with a single sentence. This renders a dated timeline from projects.json so
// the answer survives every refresh and never carries a date the data lacks.
function formatTimelineDate(value) {
  if (!value) return 'Not announced';
  return value.length === 7 ? launchWindowLabel(value) : formatDate(value);
}

function launchTimelineSection(project) {
  const timeline = project.launchTimeline;
  if (!timeline?.steps?.length) return '';
  const sourceLinks = (timeline.sourceIds || [])
    .map((id) => sourcesById.get(id))
    .filter(Boolean)
    .map((source) => `<a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.name)}</a>`)
    .join(' · ');
  const steps = timeline.steps.map((step) => {
    // HTML time supports months and exact dates, but no quarters or half-years.
    const when = step.date && !/^\d{4}-[QH]/.test(step.date)
      ? `<time datetime="${esc(step.date)}">${esc(formatTimelineDate(step.date))}</time>`
      : `<span class="project-timeline-tbc">${esc(formatTimelineDate(step.date))}</span>`;
    return `      <li class="project-timeline-step is-${esc(step.status)}">${when}<div><h3>${esc(step.label)}</h3><p>${esc(step.detail)}</p></div></li>`;
  }).join('\n');
  return `\n<section class="project-availability project-timeline reveal" aria-labelledby="timeline-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Launch date and timeline · checked ${esc(formatDate(timeline.asOf))}</div>
    <h2${isPreLaunch(project) ? ' tabindex="-1"' : ''} id="timeline-${esc(project.slug)}">${esc(project.name)} launch date: what is confirmed, what is not.</h2>
    <ol class="project-timeline-list">
${steps}
    </ol>
    <p class="project-availability-note"><strong>Confirmed</strong> steps have happened or been announced, as reported in the sources below. <strong>Expected</strong> steps are planned but have not happened yet; where only a quarter is known, no date is given. Nothing here is estimated by this site.${sourceLinks ? ` <strong>Sources checked:</strong> ${sourceLinks}` : ''}</p>
  </div>
</section>`;
}

function layoutStatusSection(project) {
  if (project.layoutStatus?.topic !== 'dual-key' || project.layoutStatus.state !== 'not-confirmed') return '';
  return `<section class="project-availability project-layout-status reveal" aria-labelledby="layout-status-${esc(project.slug)}">
  <div class="project-availability-inner">
    <div class="project-eyebrow">Floor-plan status · checked ${esc(formatDate(project.layoutStatus.asOf))}</div>
    <h2 id="layout-status-${esc(project.slug)}">${esc(project.name)} dual-key units: what is confirmed.</h2>
    <div class="project-availability-grid">
${layoutFaqEntries(project).map(([question, answer]) => `      <article><h3>${esc(question)}</h3><p>${esc(answer)}</p></article>`).join('\n')}
    </div>
    <p class="project-availability-note">Want a factual answer when plans are released? Ask Joe to verify the official layout labels and plan details before relying on a marketing claim.</p>
  </div>
</section>`;
}

export function takeSection(project) {
  const copy = content[project.slug];
  const developer = esc(project.developer.replace(/\.$/, ''));
  if (!copy) {
    const statusCopy = project.status === 'sold-out'
      ? 'The developer has sold all homes. Check any resale or subsale listing separately.'
      : project.status === 'selling'
        ? 'Sales have opened. Confirm which homes remain with the developer before relying on a price or choosing a stack.'
        : datesConfirmed(project)
          ? `The developer has confirmed the launch timing: ${launchCopy(project)}. Treat any price, layout or availability claim outside the verified sources as provisional.`
          : 'The developer has confirmed the project, while launch timing and sale materials remain subject to release. Treat any price, layout or availability claim outside the verified sources as provisional.';
    return `<section class="project-take reveal" aria-labelledby="project-assessment-${esc(project.slug)}" data-approval="not-required">
  <div class="project-take-inner">
    <div class="project-eyebrow">Evidence-led assessment</div>
    <h2 id="project-assessment-${esc(project.slug)}">What to verify about ${esc(project.name)}.</h2>
    <div class="project-take-body">
      <p>${esc(project.name)} is a ${esc(TENURES[project.tenure].toLowerCase())} ${esc(PROPERTY_TYPES[project.propertyType].toLowerCase())} at ${esc(project.location)} with ${new Intl.NumberFormat('en-SG').format(project.unitCount)} homes by ${developer}.</p>
      <p>${esc(statusCopy)}</p>
      <p>Use the source list and verification date on this page as the baseline, then compare tenure, total entry price, layout and location with the three active alternatives below.</p>
    </div>
  </div>
</section>`;
  }
  const preLaunch = isPreLaunch(project) || project.layoutStatus?.state === 'not-confirmed';
  const market = marketCopy(project);
  const finalChecks = project.status === 'sold-out'
    ? 'Before choosing a substitute, compare three things: the total entry quantum, the location trade-offs and the most credible active alternatives. I would only shortlist an alternative when those checks support the buyer’s own timeline and exit plan—not because a launch headline creates urgency.'
    : launchLayouts(project)
      ? 'Compare the official floor plans, the full purchase price and the alternatives nearby. I would only shortlist the project when those checks support the buyer’s own timeline and exit plan.'
    : preLaunch
      ? 'Before choosing, compare three things once they are released: the official floor plans, the total entry quantum and the most credible active alternatives. I would only shortlist the project when those checks support the buyer’s own timeline and exit plan—not because an early launch headline creates urgency.'
    : 'Before choosing, compare three things: the live unit list, the total entry quantum and the most credible active alternatives. I would only shortlist the project when those checks support the buyer’s own timeline and exit plan—not because a launch headline creates urgency.';
  const marketContext = launchLayouts(project)
    ? 'The developer has published floor plans and starting prices. The price of a particular unit can vary with the floor, facing and layout. Check which units are still available at your booking appointment.'
    : preLaunch
    ? `The current verified launch line is: ${market}. This is a timing statement, not a price or availability claim; final stacks, floors and layouts have not been released.`
    : project.status === 'selling' && ![project.priceFrom, project.averagePsf, project.soldPercent].some(isFresh)
      ? `Sales had opened by ${formatDate(project.verifiedAt)}. Ask for a dated price list and check the specific stack, floor and layout. The original home count includes units that may already have sold.`
      : `The current verified market line is: ${market} Those figures are a dated snapshot, not a promise of today’s unit availability, and the exact stack, floor and layout still determine whether the price is sensible.`;
  return `<section class="project-take reveal" aria-labelledby="joe-take-${esc(project.slug)}" data-approval="approved" data-approved-at="2026-08-02">
  <div class="project-take-inner">
    <div class="project-take-quote" aria-hidden="true">&ldquo;</div>
    <div class="project-eyebrow">${copy.takeUpdated ? 'Updated project facts' : 'Joe’s approved take'}</div>
    <h2 id="joe-take-${esc(project.slug)}">Joe’s Take: ${esc(project.name)}</h2>
    <div class="project-take-body">
      <p>This project is best suited to ${esc(copy.fit)}. The verified record places ${esc(project.name)} at ${esc(project.location)} in ${esc(project.district)}, with ${new Intl.NumberFormat('en-SG').format(project.unitCount)} homes on a ${esc(TENURES[project.tenure].toLowerCase())} tenure by ${developer}. That makes buyer fit more important than a generic “best launch” label.</p>
      <p>${esc(copy.advantage)} ${esc(marketContext)}</p>
      <p>${esc(copy.risk)} ${esc(finalChecks)}</p>
    </div>
    <div class="project-take-sig"><span class="project-take-sig-line">${copy.takeUpdated ? 'Original commentary · ' : ''}<strong>Approved by Joe Tay</strong> · 2 Aug 2026${copy.takeUpdated ? `<br>Facts updated ${esc(formatDate(copy.takeUpdated))}` : ''}</span></div>
  </div>
</section>`;
}

// Read once from disk so a launch page only ever links a price page that exists
// (D24 has no condo district page, for one).
const townPages = new Map(priceTowns(ROOT).map((town) => [town.slug, town]));
const districtPages = new Map(priceDistricts(ROOT).map((district) => [district.id, district]));

// JOE-448: launch pages are the cluster Google revisits most, but they linked
// no town or district price page, so those stayed uncrawled. Plain links only:
// no prices, and the curated comparisons above are untouched.
function nearbyPricesHtml(project) {
  const links = [districtPages.get(project.district), ...townsForDistrict(project.district).map((slug) => townPages.get(slug))]
    .filter(Boolean)
    .map((page) => `<a href="${esc(page.href)}">${esc(page.label)}</a>`);
  return links.length ? `\n    <p class="project-related-prices">Resale prices nearby: ${links.join(' · ')}</p>` : '';
}

// Buyer questions are separate from the three active alternatives. A sold-out
// development can illustrate a layout or location without implying availability.
const comparisonPairs = [
  ['rivelle-tampines', 'coastal-cabana', 'How do the two eastern EC locations compare?', 'Try the same school or work trip from Tampines Street 95 and Jalan Loyang Besar at your usual departure time. Include the walk and any bus transfer. Check each developer’s current unit list before comparing layouts.'],
  ['vela-bay', 'pinery-residences', 'Would Bayshore Road or Tampines Street 94 suit your weekday routine?', 'Map the trip from each entrance to your usual grocery shop and onward to work. Check the return trip with shopping bags as well.'],
  ['zyon-grand', 'river-modern', 'Which walk works better for you near the river?', 'Trace the actual crossings from Kim Seng Road and River Valley Green to the places you visit. A straight line on a map can hide a detour to a bridge.'],
  ['newport-residences', 'w-residences-marina-view', 'How do you compare homes on Anson Road and Marina View?', 'Ask for the same bedroom count and floor band at both. Compare usable living space and monthly maintenance estimates alongside the purchase price.'],
  ['narra-residences', 'faber-residence', 'Which west-side location fits your commute?', 'Time the first leg from Dairy Farm Walk and Faber Walk separately. Include the wait for a feeder bus if your route depends on one.'],
  ['amberwood-at-holland', 'hudson-place-residences', 'What if you work around Media Circle?', 'Compare the door-to-door trip from Holland Link with a home on Media Circle. Check evening and weekend transport separately from the morning commute.'],
  ['dunearn-house', 'lucerne-grand', 'What does the same budget buy at Lakeside Drive and Dunearn Road?', 'Set one total price limit, then check which layouts fit your beds and dining table. A lower price per square foot can still mean a larger total bill.'],
  ['senja-close-ec', 'woodlands-drive-17-ec', 'Should you shortlist an EC at Senja Close or Woodlands Drive 17?', 'Check the journey to family support from both sites. For each project, ask for the expected key collection window before planning a sale.'],
  ['chencharu-close', 'sembawang-road-ec', 'Are both District 27 projects the same type of home?', 'Sembawang Road is an executive condominium and Chencharu Central Residences is a private condo. Check your EC eligibility before comparing floor plans.'],
  ['thomson-reserve', 'tengah-garden-residences', 'How do you compare two large developments?', 'Use the site plans for Bright Hill Drive and Tengah Garden Avenue to trace the route from a specific block to the exit. Treat the sold-out Tengah layout as a reference only.'],
];

function comparisonHtml(project) {
  const pair = comparisonPairs.find(([a, b]) => a === project.slug || b === project.slug);
  if (!pair) return '';
  const [a, b, question, answer] = pair;
  const other = data.projects.find(({ slug }) => slug === (project.slug === a ? b : a));
  if (!other) throw new Error(`Missing comparison for ${project.slug}`);
  const link = `<a href="${esc(new URL(other.canonicalUrl).pathname)}">${esc(other.name)}</a>`;
  return `\n    <p class="project-related-prices" data-project-comparison><strong>${esc(question)}</strong> ${esc(answer)} Compare ${esc(project.name)} (${project.unitCount.toLocaleString('en-SG')} homes) with ${link} (${other.unitCount.toLocaleString('en-SG')} homes).</p>`;
}

function relatedSection(project) {
  const alternatives = alternativesFor(project);
  const comparisons = content[project.slug]?.comparisons;
  return `<section class="project-related reveal" aria-labelledby="alternatives-${esc(project.slug)}"${comparisons ? ' data-curated-comparisons' : ''}>
  <div class="project-related-inner">
    <div class="project-related-head"><div><div class="project-eyebrow">Compare before deciding</div><h2 id="alternatives-${esc(project.slug)}">${esc(comparisons?.heading || 'Three active alternatives.')}</h2>${comparisons ? `<p>${esc(comparisons.intro)}</p>` : ''}</div></div>
    <div class="project-related-grid">
${alternatives.map((alternative) => `      <a href="${esc(new URL(alternative.canonicalUrl).pathname)}" class="project-related-card"><div class="project-related-card-body"><div class="project-related-card-meta">${esc(alternative.district)} · ${esc(alternative.region)} · ${esc(statusLabel(alternative))}${comparisons ? ` as of ${esc(formatDate(alternative.verifiedAt))}` : ''}</div><div class="project-related-card-title">${esc(alternative.name)}</div>${comparisons ? `<p class="project-related-reason">${esc(comparisons.items.find(({ slug }) => slug === alternative.slug).reason)}</p>` : ''}<div class="project-related-card-cta">Compare</div></div></a>`).join('\n')}
    </div>${comparisonHtml(project)}${nearbyPricesHtml(project)}
  </div>
</section>`;
}

function formCard(project) {
  const soldOut = project.status === 'sold-out';
  const preLaunch = isPreLaunch(project);
  const layoutPending = project.layoutStatus?.state === 'not-confirmed';
  const heading = soldOut ? `Ask about ${esc(project.name)}` : layoutPending ? `Verify ${esc(project.name)} layouts` : preLaunch ? `Get ${esc(project.name)} launch updates` : `Ask about ${esc(project.name)}`;
  const sub = soldOut
    ? `${esc(project.name)} is sold out. Joe can help you check the original launch details or compare similar homes.`
    : layoutPending
      ? 'Official floor plans are not released yet. Ask Joe to verify dual-key layouts when the developer publishes them.'
    : launchLayouts(project)
      ? 'Ask Joe to compare floor plans and check unit prices. Keep your ballot registration number private.'
    : preLaunch
      ? 'No balance-unit count is available yet. Ask for confirmed launch dates, floor plans and the first official unit release.'
    : 'The latest unit list and floor plans will be confirmed by WhatsApp. This form is the secondary contact option.';
  const message = encodeURIComponent(`Hi Joe, I have a question about ${project.name}.`);
  return `<div class="project-form-card">
  <h2>${heading}</h2>
  <p class="sub">${sub}</p>
  <form id="projectForm" class="pf" method="post" novalidate data-inline-errors data-project="${esc(project.name)}" data-landing-page="${esc(new URL(project.canonicalUrl).pathname)}">
    <fieldset disabled hidden>
      <p class="pf-required">All fields required. <a href="/privacy-policy.html">Privacy Policy</a></p>
      <div class="pf-row">
        <label class="pf-field"><span>Your name</span><input type="text" name="name" autocomplete="name" required pattern=".*\\S.*" aria-label="Your name"></label>
        <label class="pf-field"><span>Phone number</span><input type="tel" name="phone" placeholder="e.g. 9123 4567" autocomplete="tel" required pattern="\\s*(?:(?:\\+65[\\s\\-]*)?[689](?:[\\s\\-]*\\d){7}|\\+(?!65)(?:[\\s\\-]*\\d){8,15})\\s*" title="Singapore number or overseas number with country code" aria-label="Phone number"></label>
      </div>
      <div class="pf-row">
        <label class="pf-field"><span>Email address</span><input type="email" name="email" placeholder="you@example.com" autocomplete="email" required aria-label="Email address"></label>
      </div>
      <div class="pf-row">
        <label class="pf-field"><span>Bedroom preference</span><select name="interest" required aria-label="Bedroom preference"><option value="" disabled selected>Select an option</option><option>1 BR</option><option>2 BR</option><option>3 BR</option><option>4 BR +</option><option>Just exploring</option></select></label>
      </div>
      <div class="pf-hp" aria-hidden="true"><label>Leave blank<input type="text" name="company_website" tabindex="-1" autocomplete="off" aria-hidden="true"></label></div>
      <button type="submit">Send enquiry →</button>
      <p class="pf-micro">CEA R009618D · ERA Division Director · No obligation</p>
    </fieldset>
    <div class="pf-direct">
      <a href="https://wa.me/6581881488?text=${message}">WhatsApp Joe Tay</a>
      <a href="tel:+6581881488">Call +65 8188 1488</a>
    </div>
  </form>
</div>`;
}

// Titles are budgeted at 60 characters. The old "| Verified D01 New Launch |" form
// pushed four project pages past that, and the marketing name of W Residences
// carries a " - Singapore" suffix that only wastes title width.
//
// A project without its own seoTitle used to get "<name> New Launch — D17". In the
// weekly search report of 21 Dec 2026 none of the 11 selling pages with that title
// earned an impression, while every launch page that did had a title naming what
// the page answers. The default now follows the page: a selling page leads with its
// unit table, a sold-out page with its alternatives. Longer forms are tried first
// and the first that fits the budget wins. No prices or unit counts go in a title.
const TITLE_BUDGET = 60;
const TITLE_SUFFIX = ' | PropertySG';
const DEFAULT_TITLE_FORMS = {
  selling: ['Unit Types, Sizes & Availability', 'Unit Types & Availability', 'Units & Availability'],
  'sold-out': ['Sold Out: Active Alternatives', 'Sold Out & Alternatives', 'Sold Out'],
};

export function titleFor(project) {
  if (project.seoTitle) return project.seoTitle;
  const name = project.name.replace(/\s+[-–—]\s+Singapore$/, '');
  const forms = DEFAULT_TITLE_FORMS[project.status] ?? [];
  // When even the shortest form overflows, keep it: it is still shorter than the
  // "New Launch" form and never calls a sold-out project a new launch. The
  // title-budget test then flags the page so it gets its own seoTitle.
  const form = forms.find((candidate) => `${name} ${candidate}${TITLE_SUFFIX}`.length <= TITLE_BUDGET) ?? forms.at(-1);
  if (form) return `${name} ${form}${TITLE_SUFFIX}`;
  return `${name} New Launch — ${project.district}${TITLE_SUFFIX}`;
}

function heroImage(project) {
  const images = galleryFor(project)?.filter((image) => image.kind !== 'site-plan');
  if (!images?.length) return null;
  return { lg: galleryPath(project, `${images[0].file}-lg.webp`), sm: galleryPath(project, `${images[0].file}-sm.webp`) };
}

function heroAttrs(project) {
  const hero = heroImage(project);
  return hero
    ? { className: 'project-hero project-hero-image', style: ` style="--bg-image:url('${hero.lg}');--bg-image-sm:url('${hero.sm}')"` }
    : { className: 'project-hero', style: '' };
}

// The hero photo is the largest paint on the page, so fetch the right size early.
function heroPreloadHtml(project) {
  const hero = heroImage(project);
  if (!hero) return '';
  return `<link rel="preload" as="image" href="${hero.lg}" media="(min-width: 901px)" fetchpriority="high"><link rel="preload" as="image" href="${hero.sm}" media="(max-width: 900px)" fetchpriority="high">`;
}

function ogImage(project) {
  if (galleryFor(project)) return `https://joetay.com${galleryPath(project, 'og.jpg')}`;
  return hasMap(project) ? `https://joetay.com${mapPath(project, 'jpg')}` : 'https://joetay.com/joetay-social-preview.jpg';
}

function head(project) {
  const title = titleFor(project);
  const meta = metaDescription(project);
  const availabilityFaq = availabilityFaqJson(project);
  const layoutFaq = layoutFaqJson(project);
  const searchIntentFaq = searchIntentFaqJson(project);
  const projectFaq = projectFaqJson(project);
  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(meta)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="canonical" href="${esc(project.canonicalUrl)}">
<link rel="alternate" hreflang="en-SG" href="${esc(project.canonicalUrl)}">
<link rel="alternate" hreflang="x-default" href="${esc(project.canonicalUrl)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(meta)}"><meta property="og:url" content="${esc(project.canonicalUrl)}"><meta property="og:locale" content="en_SG"><meta property="og:image" content="${esc(ogImage(project))}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(meta)}"><meta name="twitter:image" content="${esc(ogImage(project))}">
<link rel="manifest" href="/site.webmanifest">
<script type="application/ld+json">${jsonForHtml(projectJson(project))}</script>
<script type="application/ld+json">${jsonForHtml(breadcrumbJson(project))}</script>
<script type="application/ld+json">${jsonForHtml(webPageJson(project))}</script>
${availabilityFaq ? `<script type="application/ld+json">${jsonForHtml(availabilityFaq)}</script>` : ''}
${layoutFaq ? `<script type="application/ld+json">${jsonForHtml(layoutFaq)}</script>` : ''}
${searchIntentFaq ? `<script type="application/ld+json">${jsonForHtml(searchIntentFaq)}</script>` : ''}
${projectFaq ? `<script type="application/ld+json">${jsonForHtml(projectFaq)}</script>` : ''}
${[fontLinksHtml(), heroPreloadHtml(project)].filter(Boolean).join('\n')}
<link rel="stylesheet" href="new-launches.css"><script defer src="new-launches.min.js"></script><script defer src="project-page-form.js"></script><script defer src="project-live.js"></script><script defer src="project-gallery.js"></script><script src="/js/recaptcha-helper.js" defer></script>
<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
<noscript><style>.reveal,.reveal-stagger>*{opacity:1!important;transform:none!important}</style></noscript>
${SITE_THEME_ASSETS_HTML}
${mobileHeaderAssetsHtml()}
</head>`;
}

function renderNewPage(project) {
  const html = `${head(project)}
<body data-generated-project-page="true" data-project-slug="${esc(project.slug)}">
<a class="skip-link" href="#main">Skip to content</a><div class="nl-progress" aria-hidden="true"></div>
${siteHeaderHtml({ pagePath: `/new-launches/${project.slug}.html` })}
<nav class="nl-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><a href="/new-launches/">New Launches</a><span class="sep">›</span><span aria-current="page">${esc(project.name)}</span></nav>
<main id="main" tabindex="-1">
<section class="${heroAttrs(project).className}"${heroAttrs(project).style} aria-labelledby="page-hero-title"><div class="project-hero-inner"><div><div class="district-tag">${esc(project.district)} · ${esc(project.region)} · ${esc(PROPERTY_TYPES[project.propertyType])}</div><h1 id="page-hero-title">${esc(project.name)}</h1><p class="project-hero-desc">${esc(description(project))}</p><div class="project-hero-price"><strong>${esc(marketCopy(project))}</strong></div>${salesPositionLink(project)}${heroCtas(project)}${statsHtml(project)}</div>${formCard(project)}</div></section>
${salesPositionSection(project)}${gallerySection(project)}
${visualSection(project)}
${verificationStrip(project)}
${unitMixSection(project)}
${facilitiesSection(project)}
${connectivitySection(project)}
${factsheetSection(project)}
${availabilitySection(project)}${launchTimelineSection(project)}
${layoutStatusSection(project)}
${searchIntentSection(project)}
${projectFaqSection(project)}
${takeSection(project)}
${relatedSection(project)}
${contactSection(project)}
<section class="project-disclaimer"><div class="project-disclaimer-inner"><p>Project information is source-backed and verified as dated above, but remains subject to developer and authority confirmation.${content[project.slug] ? ` “Joe’s Take” was ${content[project.slug].takeUpdated ? `last updated on ${formatDate(content[project.slug].takeUpdated)}` : 'approved by Joe Tay on 2 Aug 2026'} and is general commentary, not financial or legal advice.` : ''}</p></div></section>
</main>
<footer class="nl-footer">\n${siteFooterHtml()}<div class="nl-footer-inner"><p>&copy; 2026 PropertySG · Joe Tay · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · <a href="/privacy-policy.html">Privacy Policy</a></p><p class="creds">CEA Reg. No. R009618D · joe@joetay.com · +65 8188 1488</p></div></footer>
<script src="/assets/conversion-tracking.js" defer></script>
${consentBannerHtml()}
</body>
</html>
`;
  return applyDesignPilot(html, project);
}

// Opt-in pilot shared by generated pages and the preserved hand-built Vela page.
// Keep the existing form contract while improving labels and layout choices.
function pilotForm(form, project) {
  const types = eraFor(project)?.unitTypes || [];
  if (types.length) {
    const options = [...new Set(types.map(({ type }) => type.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase())))];
    form = form.replace(/(<select\b[^>]*name="interest"[^>]*>)[\s\S]*?<\/select>/, (_, open) => `${open}<option value="" disabled selected>Select an option</option>${options.map((type) => `<option>${esc(type)}</option>`).join('')}<option>Just exploring</option></select>`);
  }
  if (!form.includes('data-pilot-labels')) {
    form = form.replaceAll('class="pf-field"', 'class="project-pilot-field"')
      .replace('<form ', '<form data-pilot-labels ');
  }
  return form;
}

export function applyDesignPilot(html, project) {
  const pilot = content[project.slug]?.designPilot;
  if (!pilot) return html;
  const hero = heroImage(project);
  const image = galleryFor(project)?.find((item) => item.kind !== 'site-plan');
  let form = html.match(/<div class="project-form-card">[\s\S]*?<\/form>\s*<\/div>/)?.[0];
  if (!hero || !image || !form) throw new Error(`${project.slug}: design pilot requires an image and enquiry form`);
  form = pilotForm(form, project);
  const mainAttrs = /<section class="project-hero[^>]*\bid="main"/.test(html) ? ' id="main" tabindex="-1"' : '';
  const message = encodeURIComponent(`Hi Joe, please confirm current availability, prices and floor plans for ${project.name}.`);
  const top = expectedTop(project);
  const checked = project.factsReview?.checkedAt || project.verifiedAt;
  const comparison = twoBedroomComparison(project);
  const heroHtml = `<section class="project-hero project-pilot-hero"${mainAttrs} aria-labelledby="page-hero-title">
  <div class="project-pilot-heading">
    <p class="project-pilot-eyebrow">New launch · ${esc(PROPERTY_TYPES[project.propertyType])}</p>
    <h1 id="page-hero-title">${esc(project.name)}${pilot.nameSuffix ? ` <span class="project-pilot-name-suffix" lang="zh">${esc(pilot.nameSuffix)}</span>` : ''}</h1>
    <p class="project-pilot-location">${esc(project.factsReview?.address || project.location)} · ${esc(project.district)}</p>
  </div>
  <figure class="project-pilot-image">
    <picture><source media="(max-width: 900px)" srcset="${hero.sm}"><img src="${hero.lg}" width="${image.width}" height="${image.height}" alt="${esc(image.alt)}" fetchpriority="high" decoding="async"></picture>
    <figcaption>Artist’s impression · Developer marketing materials via ERA</figcaption>
  </figure>
  <div class="project-pilot-intro">
    <p class="project-pilot-headline">${esc(pilot.headline).replace('. ', '.<br>')}</p>
    <p class="project-pilot-summary">${esc(comparison?.sizes || pilot.summary)}</p>
  </div>
  <div class="project-pilot-actions">
    <a class="project-pilot-primary" href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener" data-cta="project-pilot-availability">WhatsApp for availability</a>
    ${project.salesPosition ? `<a class="project-pilot-facts-link" href="${esc(salesPositionHref(project))}">Check sales figures and sources</a>
    ` : ''}<a class="project-pilot-facts-link" href="#verified-facts-${esc(project.slug)}">View project facts</a>${comparison ? `
    <a class="project-pilot-facts-link" href="#two-bedroom-${esc(project.slug)}">Compare two-bedroom layouts</a>` : ''}
  </div>
</section>
<section class="project-pilot-facts" aria-label="Project key facts">
  <dl><div><dt>Homes</dt><dd>${new Intl.NumberFormat('en-SG').format(project.unitCount)}</dd></div><div><dt>Tenure</dt><dd>${esc(TENURES[project.tenure])}</dd></div><div><dt>${esc(top?.label || 'Expected TOP')}</dt><dd>${esc(top?.shortValue || 'To be confirmed')}</dd></div></dl>
  <div class="project-pilot-status"><strong>${esc(marketCopy(project))}</strong><p>Core facts checked ${esc(formatDate(checked))}<br>Sales status checked ${esc(formatDate(project.verifiedAt))}</p></div>
</section>
<section class="project-pilot-brief" aria-labelledby="buyer-brief-${esc(project.slug)}">
  <div class="project-pilot-brief-inner">
    <p class="project-pilot-eyebrow">Joe’s buyer brief</p>
    <h2 id="buyer-brief-${esc(project.slug)}">Is ${esc(project.name)} right for you?</h2>
    <p class="project-pilot-byline">Joe Tay · ERA Division Director · CEA R009618D</p>
    <div class="project-pilot-brief-grid"><div><h3>Who it suits</h3><p>${esc(pilot.fit)}</p></div><div><h3>The trade-off</h3><p>${esc(pilot.tradeoff)}</p></div><div><h3>Before you decide</h3><p>${esc(pilot.beforeDeciding)}</p></div></div>
    <nav class="project-pilot-links" aria-label="Continue exploring ${esc(project.name)}"><a href="#joe-take-${esc(project.slug)}">Read Joe’s full take</a><a href="#alternatives-${esc(project.slug)}">Compare alternatives</a><a href="#projectForm">Use the enquiry form</a></nav>
  </div>
</section>`;
  for (const className of ['project-pilot-facts', 'project-pilot-brief', 'project-pilot-enquiry']) html = replaceSection(html, className);
  html = replaceSection(html, 'project-hero', heroHtml);
  const enquiry = `<section class="project-pilot-enquiry" aria-label="Enquire about ${esc(project.name)}"><div class="project-pilot-enquiry-inner"><div><p class="project-pilot-eyebrow">Your next step</p><h2>Check the home that fits your plans.</h2><p>Share your preferred layout and Joe will help you check the current unit list. Prefer a direct conversation? <a href="https://wa.me/6581881488?text=${message}" target="_blank" rel="noopener">WhatsApp Joe</a>.</p></div>${form}</div></section>\n`;
  html = html.replace(/(<section class="project-related[\s\S]*?<\/section>\s*)/, (_, related) => related + enquiry);
  if (!html.includes('data-launch-design="pilot"')) html = html.replace(/<body\b/, '<body data-launch-design="pilot"');
  html = html.replace(/<link rel="stylesheet" href="project-pilot.css">\s*/g, '');
  html = html.replace('<link rel="stylesheet" href="/assets/site-theme.css">', '<link rel="stylesheet" href="project-pilot.css">\n<link rel="stylesheet" href="/assets/site-theme.css">');
  return html;
}

function replaceSection(html, className, replacement = '') {
  const pattern = new RegExp(`<section class="${className}[^\\"]*"[\\s\\S]*?<\\/section>\\s*`, 'g');
  return html.replace(pattern, replacement ? `${replacement}\n` : '');
}

function replaceProjectJsonLd(source, project) {
  let replaced = false;
  const html = source.replace(/<script type="application\/ld\+json">[^<]*"@type":\s*"WebPage"[^<]*<\/script>\n/g, '');
  return html.replace(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    (script, rawJson) => {
      if (replaced) return script;
      try {
        const parsed = JSON.parse(rawJson);
        if (parsed['@type'] === 'Residence') {
          replaced = true;
          return `<script type="application/ld+json">${jsonForHtml(webPageJson(project))}</script>\n<script type="application/ld+json">${jsonForHtml(projectJson(project))}</script>`;
        }
      } catch {}
      return script;
    },
  );
}

function refreshFormCard(html, project) {
  return html.replace(
    /<div class="project-form-card">([\s\S]*?<\/form>\s*)<\/div>/,
    (card) => card
      .replace(/<h2>[\s\S]*?<\/h2>/, `<h2>Ask about ${esc(project.name)}</h2>`)
      .replace(/<p class="sub">[\s\S]*?<\/p>/, '<p class="sub">The latest unit list and floor plans will be confirmed by WhatsApp. This form is the secondary contact option.</p>')
      .replace(/<button type="submit">[\s\S]*?<\/button>/, '<button type="submit">Send enquiry →</button>'),
  );
}

// The hand-built pages put the skip-link target (id="main") on the hero and had
// no <main> landmark, so screen readers could not jump to the content and the
// shared theme's main-scoped dark-mode rules missed them (JOE-461). Wrap hero
// to disclaimer in <main>, as generated pages do. Idempotent.
function wrapInMain(html) {
  if (/<main[\s>]/.test(html)) return html;
  const hero = /<section class="(project-hero[^"]*)" id="main" tabindex="-1"/;
  const disclaimer = /(<section class="project-disclaimer">[\s\S]*?<\/section>)/;
  if (!hero.test(html) || !disclaimer.test(html)) return html;
  return html
    .replace(hero, '<main id="main" tabindex="-1">\n<section class="$1"')
    .replace(disclaimer, '$1\n</main>');
}

export function refreshExistingPage(html, project) {
  const title = titleFor(project);
  const meta = metaDescription(project);
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(meta)}">`);
  html = html.replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
  html = html.replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(meta)}">`);
  html = html.replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(title)}">`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(meta)}">`);
  html = replaceProjectJsonLd(html, project);
  html = html.replace(/<body(?: data-project-slug="[^"]+")?>/, `<body data-project-slug="${esc(project.slug)}">`);
  html = html.replace(/<div class="district-tag">[\s\S]*?<\/div>/, `<div class="district-tag">${esc(project.district)} · ${esc(project.region)} · ${esc(PROPERTY_TYPES[project.propertyType])}</div>`);
  html = html.replace(/<p class="project-hero-desc">[\s\S]*?<\/p>/, `<p class="project-hero-desc">${esc(meta)}</p>`);
  html = html.replace(/<div class="project-hero-price">[\s\S]*?<\/div>(?:<nav class="project-launch-links" aria-label="Sales records">[\s\S]*?<\/nav>)?/, `<div class="project-hero-price"><strong>${esc(marketCopy(project))}</strong></div>${salesPositionLink(project)}`);
  html = html.replace(/<div class="project-hero-ctas">[\s\S]*?<\/div>/, heroCtas(project));
  html = html.replace(/<div class="project-stats"[\s\S]*?<\/div>\s*<\/div>\s*<div class="project-form-card">/, `${statsHtml(project)}\n    </div>\n\n    <div class="project-form-card">`);
  html = refreshFormCard(html, project);
  // The hand-built galleries hotlinked img.singmap.com; the self-hosted gallery replaces them.
  // project-siteplan held a hotlinked location screenshot; the gallery now carries the
  // official site plan and the map section covers location.
  for (const className of ['project-gallery-wrap', 'project-siteplan', 'project-visual', 'project-unitmix', 'project-facilities', 'project-connect']) html = replaceSection(html, className);
  html = replaceSection(html, 'project-availability project-sales');
  const addedSections = [salesPositionSection(project), gallerySection(project), visualSection(project), unitMixSection(project), facilitiesSection(project), connectivitySection(project)].filter(Boolean).join('\n');
  html = replaceSection(html, 'project-dev-strip', `${verificationStrip(project)}\n${addedSections}`);
  html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(ogImage(project))}">`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(ogImage(project))}">`);
  if (!html.includes('src="project-live.js"')) html = html.replace('</head>', '<script defer src="project-live.js"></script>\n</head>');
  if (!html.includes('src="project-gallery.js"')) html = html.replace('</head>', '<script defer src="project-gallery.js"></script>\n</head>');
  // Hand-built heroes used a photo hotlinked from img.singmap.com; swap in the self-hosted one.
  const hero = heroImage(project);
  html = html.replace(/<link rel="preconnect" href="https:\/\/img\.singmap\.com"[^>]*>\s*/g, '');
  html = html.replace(/<link rel="preload" as="image" href="https:\/\/img\.singmap\.com[^>]*>\s*/g, hero ? `${heroPreloadHtml(project)}\n` : '');
  if (hero) {
    html = html.replace(/style="--bg-image:url\('[^']*'\)(?:;--bg-image-sm:url\('[^']*'\))?"/, `style="--bg-image:url('${hero.lg}');--bg-image-sm:url('${hero.sm}')"`);
  } else {
    html = html.replace(/ class="project-hero project-hero-image"(\s*id="main"[^>]*?)?\s*style="--bg-image:url\('https:\/\/img\.singmap\.com[^']*'\)"/, (match, rest = '') => ` class="project-hero"${rest}`);
  }
  html = replaceSection(html, 'project-location');
  html = replaceSection(html, 'project-section');
  html = replaceSection(html, 'project-factsheet', factsheetSection(project));
  html = upsertFaqJsonLd(html, projectFaqJson(project));
  const faqSection = projectFaqSection(project);
  if (/<section class="project-availability project-faq/.test(html)) {
    html = html.replace(/<section class="project-availability project-faq[\s\S]*?<\/section>\s*/, faqSection ? `${faqSection}\n` : '');
  } else if (faqSection) {
    html = html.replace(/<section class="project-take/, `${faqSection}\n<section class="project-take`);
  }
  html = replaceSection(html, 'project-take', takeSection(project));
  html = replaceSection(html, 'project-related', relatedSection(project));
  html = replaceSection(html, 'nl-register-band', contactSection(project));
  html = wrapInMain(html);
  // The hand-built tour grids are role="list" but their cards had no listitem
  // role, which Lighthouse fails as aria-required-children (JOE-472).
  html = html.replaceAll('<div class="project-tour-card">', '<div class="project-tour-card" role="listitem">');
  // Pages load the built copy of new-launches.js (scripts/build-new-launches-js.mjs).
  html = html.replace('<script defer src="new-launches.js"></script>', '<script defer src="new-launches.min.js"></script>');
  html = html
    .replaceAll('then register below to lock in your preferred stack before public launch.', 'then ask Joe to confirm the current unit list and suitable stacks.')
    .replaceAll('then register below to secure your preferred stack at VVIP preview.', 'then ask Joe to confirm the current unit list and suitable stacks.')
    .replaceAll('Developer-produced virtual tour materials for Dunearn House are released to registered VIP preview guests. Register below — I\'ll share the walkthrough link, full e-brochure, and unit availability in the same WhatsApp reply.', 'Ask Joe which developer-produced virtual tour materials are currently available for Dunearn House, together with the latest floor plans and unit availability.')
    .replace(/(class="nl-mobile-cta"[\s\S]*?<a class="primary" href="#projectForm">[\s\S]*?<\/svg>)\s*VVIP Preview/, '$1\n    Enquire')
    .replace(/(class="nl-mobile-cta"[\s\S]*?<a class="secondary"[\s\S]*?<\/svg>)\s*E-Brochure/, '$1\n    WhatsApp');
  if (project.slug === 'vela-bay') {
    html = html
      .replace(/<p class="pf-micro">[\s\S]*?<\/p>/, '<p class="pf-micro">Free · No obligation · Typically within 1 hour during 9am–9pm.</p>')
      .replace(/(<h3 tabindex="-1">)(?:You're registered\.|Enquiry received\.)(<\/h3><p>)[\s\S]*?(<\/p><\/div>`;)/, '$1Enquiry received.$2Joe will WhatsApp you about Vela Bay pricing, availability and available tour links. Typically within 1 hour during 9am–9pm.$3')
      .replace(/Hi%20Joe%2C%20I%27d%20like%20more%20information%20on%20Vela%20Bay%20at%20Bayshore%20Walk\./g, encodeURIComponent('Hi Joe, I would like more information on Vela Bay in the Bayshore precinct.'));
  }
  return applyDesignPilot(html, project);
}

function reconcileSitemap(projects) {
  let sitemap = fs.readFileSync(SITEMAP_PATH, 'utf8');
  const retainedUrls = new Set(data.projects.map((project) => project.canonicalUrl));
  sitemap = sitemap.replace(/\s*<url>\s*<loc>(https:\/\/joetay\.com\/new-launches\/[^<]+\.html)<\/loc>[\s\S]*?<\/url>/g, (entry, url) => {
    if (url.endsWith('/sold-out.html') || retainedUrls.has(url)) return entry;
    return '';
  });
  for (const project of projects) {
    if (sitemap.includes(`<loc>${project.canonicalUrl}</loc>`)) continue;
    const entry = `  <url>\n    <loc>${project.canonicalUrl}</loc>\n    <lastmod>${project.verifiedAt}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    sitemap = sitemap.replace('</urlset>', `${entry}</urlset>`);
  }
  fs.writeFileSync(SITEMAP_PATH, sitemap);
}

export function validateProjectPage(html, project) {
  const errors = [];
  for (const expected of [project.name, project.canonicalUrl, project.district, project.region, TENURES[project.tenure], String(project.unitCount), formatDate(project.verifiedAt)]) {
    if (!html.includes(expected)) errors.push(`${project.slug}: missing ${expected}`);
  }
  if (content[project.slug]) {
    if (!html.includes('data-approval="approved" data-approved-at="2026-08-02"')) errors.push(`${project.slug}: Joe's Take approval evidence missing`);
  } else if (!html.includes('data-approval="not-required"')) {
    errors.push(`${project.slug}: evidence-led assessment marker missing`);
  }
  try { alternativesFor(project); } catch (error) { errors.push(error.message); }
  if ((html.match(/class="project-related-card"/g) || []).length !== 3) errors.push(`${project.slug}: expected three alternatives`);
  if (hasMap(project) && !html.includes(`src="${mapPath(project, 'jpg')}"`)) errors.push(`${project.slug}: location map missing`);
  if (galleryFor(project) && (html.match(/data-gallery-item/g) || []).length !== galleryFor(project).length) errors.push(`${project.slug}: gallery does not list every image`);
  if (/img\.singmap\.com/.test(html)) errors.push(`${project.slug}: still hotlinks img.singmap.com`);
  if (eraFor(project)?.unitTypes?.length && project.status !== 'sold-out' && !html.includes('data-project-live')) errors.push(`${project.slug}: live unit-mix table missing`);
  if (projectGeo[project.slug] && !html.includes('class="project-connect')) errors.push(`${project.slug}: nearest-station section missing`);
  return errors;
}

function run() {
  const requested = process.argv.find((arg) => arg.startsWith('--slugs='))?.slice(8).split(',').filter(Boolean);
  const slugs = requested || manifest.slugs;
  const projects = slugs.map((slug) => {
    const project = data.projects.find((candidate) => candidate.slug === slug);
    if (!project) throw new Error(`Unknown project slug: ${slug}`);
    return project;
  });

  if (process.argv.includes('--check')) {
    const errors = [];
    for (const project of projects) {
      const pagePath = path.join(ROOT, new URL(project.canonicalUrl).pathname);
      if (!fs.existsSync(pagePath)) {
        errors.push(`${project.slug}: page missing`);
        continue;
      }
      errors.push(...validateProjectPage(fs.readFileSync(pagePath, 'utf8'), project));
    }
    const sitemap = fs.readFileSync(SITEMAP_PATH, 'utf8');
    for (const project of projects) if (!sitemap.includes(`<loc>${project.canonicalUrl}</loc>`)) errors.push(`${project.slug}: sitemap entry missing`);
    if (errors.length) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    console.log(`Validated ${projects.length} dataset-backed project pages`);
    return;
  }

  for (const project of projects) {
    const pagePath = path.join(ROOT, new URL(project.canonicalUrl).pathname);
    const existing = fs.existsSync(pagePath) ? fs.readFileSync(pagePath, 'utf8') : '';
    const page = existing &&
      !existing.includes('data-generated-project-page="true"') &&
      content[project.slug] &&
      project.status !== 'sold-out'
      ? refreshExistingPage(existing, project)
      : renderNewPage(project);
    fs.writeFileSync(pagePath, page);
  }
  reconcileSitemap(projects);
  console.log(`Generated or refreshed ${projects.length} project pages`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
