import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildCatalogPages, dateKey, filterProjects, sortProjects, alternativesFor } from '../scripts/generate-new-launch-index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'new-launches', 'projects.json'), 'utf8'));
const pages = buildCatalogPages(DATA);

test('catalogue cards are visible without waiting for a viewport-sized scroll reveal', () => {
  for (const [name, html] of [['active', pages.index], ['sold-out', pages.soldOut]]) {
    const catalog = html.match(/<ul\b[^>]*\bid="catalog"[^>]*>[\s\S]*?<\/ul>/)?.[0];
    assert.ok(catalog, `${name} catalogue is rendered in the initial HTML`);
    // A long catalogue may never reach the observer's intersection threshold.
    // Its content must remain visible before JavaScript or scrolling occurs.
    for (const [, classes] of catalog.matchAll(/\bclass="([^"]*)"/g)) {
      assert.ok(!classes.split(/\s+/).some((value) => value === 'reveal' || value === 'reveal-stagger'),
        `${name} catalogue must not depend on scroll-reveal classes`);
    }
  }
});

test('secondary filters use a keyboard-accessible disclosure without hiding search or reset', () => {
  for (const html of [pages.index]) {
    assert.match(html, /<details class="nl-secondary-filters">\s*<summary>Filters and sort/);
    const details = html.match(/<details class="nl-secondary-filters">[\s\S]*?<\/details>/)[0];
    assert.doesNotMatch(details, /nlCatalogSearch|type="reset"/);
    for (const id of ['nlStatusFilter','nlRegionFilter','nlTypeFilter','nlTenureFilter','nlSort']) {
      assert.ok(details.includes(`id="${id}"`));
    }
  }
  const js = fs.readFileSync(path.join(ROOT, 'new-launches/new-launches.js'), 'utf8');
  assert.match(js, /catalogForm\.addEventListener\('submit'/);
  assert.match(js, /activeFilters\.textContent = selectedCount/);
});

test('all active projects render statically and sold-out projects use the archive', () => {
  assert.equal(pages.active.length, 26);
  assert.equal(pages.soldOutProjects.length, 1);
  assert.equal((pages.index.match(/data-catalog-item/g) || []).length, 26);
  assert.equal((pages.soldOut.match(/data-catalog-item/g) || []).length, 1);
  for (const project of pages.active) {
    assert.match(pages.index, new RegExp(`href="${new URL(project.canonicalUrl).pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    assert.match(pages.index, new RegExp(`>${project.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));
  }
  assert.doesNotMatch(pages.index, /href="#register"/);
  assert.doesNotMatch(pages.index, /data-status="sold-out"/);
  assert.match(pages.soldOut, /data-status="sold-out"/);
});

test('a single archive entry uses singular wording and only promises a documented sales record', () => {
  assert.match(pages.soldOut, /<strong>1<\/strong> sold-out project<\/div>/);
  assert.match(pages.soldOut, /id="nlResultUnit">project<\/span>/);
  assert.match(pages.index, /id="nlResultUnit">projects<\/span>/);
  assert.match(pages.soldOut, /See the sales record and compare other projects/);
  const old = structuredClone(DATA);
  delete old.projects.find(project => project.status === 'sold-out').salesPosition;
  const archive = buildCatalogPages(old).soldOut;
  assert.doesNotMatch(archive, /See the sales record/);
  assert.match(archive, /Compare other projects\./);
});

test('the sold-out archive pairs every sold-out project with alternatives still selling', () => {
  const section = pages.soldOut.match(/<section class="nl-alternatives[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, 'sold-out page has no alternatives section');
  assert.doesNotMatch(section, /data-catalog-item/, 'alternatives must not join the archive count');
  assert.doesNotMatch(section, /data-status="sold-out"/, 'alternatives must be selling or upcoming');
  for (const project of pages.soldOutProjects) {
    assert.match(section, new RegExp(`<h3>Instead of ${project.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(`));
    const alternatives = alternativesFor(project, pages.active);
    assert.equal(alternatives.length, 3);
    assert.ok(alternatives.every((candidate) => candidate.slug !== project.slug));
    const sameRegion = pages.active.filter((candidate) => candidate.region === project.region);
    if (sameRegion.length >= 3) assert.ok(alternatives.every((candidate) => candidate.region === project.region), 'region matches must come before the rest of the catalog');
  }
  assert.doesNotMatch(pages.index, /nl-alternatives/);
});

test('search and each requested filter operate on the canonical data', () => {
  const active = pages.active;
  const example = active[0];
  for (const query of [example.name, example.developer, example.location]) {
    assert.ok(filterProjects(active, { query }).some(({ slug }) => slug === example.slug));
  }
  for (const [key, value] of [
    ['status', example.status],
    ['region', example.region],
    ['propertyType', example.propertyType],
    ['tenure', example.tenure],
  ]) {
    const matches = filterProjects(active, { [key]: value });
    assert.ok(matches.length > 0);
    assert.ok(matches.every((project) => project[key] === value));
  }
  const combined = filterProjects(active, {
    query: example.developer,
    status: example.status,
    region: example.region,
    propertyType: example.propertyType,
    tenure: example.tenure,
  });
  assert.ok(combined.some(({ slug }) => slug === example.slug));
  assert.deepEqual(filterProjects(active, { query: 'not-a-real-project-xyz' }), []);
});

test('default, newest and price sorts follow the catalog rules', () => {
  const defaultOrder = sortProjects(pages.active, 'default');
  const firstSelling = defaultOrder.findIndex(({ status }) => status === 'selling');
  assert.equal(firstSelling, defaultOrder.filter(({ status }) => status === 'upcoming').length);
  const upcomingDates = defaultOrder.filter(({ status }) => status === 'upcoming').map(dateKey).filter(Boolean);
  const sellingDates = defaultOrder.filter(({ status }) => status === 'selling').map(dateKey).filter(Boolean);
  assert.deepEqual(upcomingDates, [...upcomingDates].sort());
  assert.deepEqual(sellingDates, [...sellingDates].sort().reverse());

  const newest = sortProjects(pages.active, 'newest');
  const newestDates = newest.map(dateKey).filter(Boolean);
  assert.deepEqual(newestDates, [...newestDates].sort().reverse());
  assert.ok(newest.slice(newestDates.length).every((project) => dateKey(project) == null));

  const byPrice = sortProjects(pages.active, 'price');
  const prices = byPrice.map((project) => project.priceFrom.value);
  const verified = prices.filter((value) => value != null);
  assert.deepEqual(verified, [...verified].sort((a, b) => a - b));
  assert.ok(prices.slice(verified.length).every((value) => value == null));
});

test('metadata, canonical URLs and structured lists are data-derived', () => {
  assert.match(pages.index, /<link rel="canonical" href="https:\/\/joetay\.com\/new-launches\/">/);
  assert.match(pages.index, /"@type": "BreadcrumbList"/);
  assert.match(pages.index, /"@type": "ItemList"/);
  assert.match(pages.index, /"numberOfItems": 26/);
  assert.match(pages.soldOut, /"numberOfItems": 1/);
});

// JOE-448: /new-launches/ is indexed and recrawled often but linked no district
// price page. The active catalogue lists every condo-prices/dNN/ page outside
// the #catalog grid (so no scroll reveal hides it) and after the WhatsApp band
// (so on phones it does not push that band down); the sold-out archive does not.
test('the active catalogue links every condo district page, built from the pages on disk', () => {
  const districts = fs.readdirSync(path.join(ROOT, 'condo-prices')).filter((name) => /^d\d\d$/.test(name)).sort();
  assert.ok(districts.length >= 20);
  const html = pages.index.replace(/<script\b[\s\S]*?<\/script>/g, '');
  const section = html.match(/<section class="nl-prices" aria-labelledby="nl-prices-title">[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, 'district price section missing');
  assert.ok(html.indexOf(section) > html.indexOf('</ul>', html.indexOf('id="catalog"')), 'section must follow the catalogue grid');
  assert.ok(html.indexOf(section) > html.indexOf('id="register"'), 'section must follow the WhatsApp band');
  assert.ok(html.indexOf(section) < html.indexOf('<footer'));
  assert.doesNotMatch(section, /\breveal/);
  const linked = [...section.matchAll(/<a href="\/condo-prices\/(d\d\d)\/">D\d\d [^<]+ condo resale prices<\/a>/g)].map((m) => m[1]);
  assert.deepEqual(linked, districts);
  assert.match(section, /href="\/condo-prices\/"/);
  assert.match(section, /href="\/hdb-prices\/"/);
  assert.doesNotMatch(pages.soldOut, /nl-prices/);
  assert.equal(fs.readFileSync(path.join(ROOT, 'new-launches', 'index.html'), 'utf8'), pages.index);
});
