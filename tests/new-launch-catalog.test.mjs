import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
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

test('typing in the directory uses one search field and leaves bot protection for lead forms', () => {
  const controls = pages.index.match(/<form id="nlCatalogControls"[\s\S]*?<\/form>/)[0];
  assert.doesNotMatch(controls, /<input[^>]+name=|action=|method="post"/);
  assert.equal(controls.match(/<input /g).length, 1);
  const handlers = {}, injected = [], scripts = [];
  const form = id => ({ id, matches: () => false, querySelector: () => null, appendChild: () => injected.push(id) });
  const search = form('nlCatalogControls'), lead = form('projectForm');
  const document = {
    readyState: 'interactive',
    querySelectorAll: () => [search, lead],
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
    head: { appendChild: script => scripts.push(script.src) },
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/recaptcha-helper.js'), 'utf8'), { document, window: {} });
  assert.deepEqual(injected, ['projectForm']);
  for (const type of ['focusin', 'touchstart']) handlers[type]({target: {closest: () => search}});
  assert.equal(scripts.length, 0);
  for (const type of ['touchstart', 'focusin']) handlers[type]({target: {closest: () => lead}});
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /recaptcha\/api\.js/);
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
  assert.match(pages.soldOut, /<strong id="nlResultCount">1<\/strong> <span id="nlResultUnit">project<\/span>/);
  assert.match(pages.soldOut, /id="nlResultUnit">project<\/span>/);
  assert.match(pages.index, /id="nlResultUnit">projects<\/span>/);
  assert.match(pages.soldOut, /See the sales record and compare other projects/);
  const old = structuredClone(DATA);
  delete old.projects.find(project => project.status === 'sold-out').salesPosition;
  const archive = buildCatalogPages(old).soldOut;
  assert.doesNotMatch(archive, /See the sales record/);
  assert.match(archive, /Compare other projects\./);
});

test('the sold-out archive pairs every sold-out project with launched or upcoming alternatives', () => {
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

test('buyers can combine district, location, developer, date and home type in either order', () => {
  const found = query => filterProjects(pages.active, { query }).map(p => p.slug).sort();
  assert.equal(found('EC').length, 5);
  assert.deepEqual(found('EC'), found('executive condo'));
  assert.deepEqual(found('EC'), found('ECs'));
  assert.deepEqual(found('EC'), found('executive condominium'));
  assert.deepEqual(found('D19'), ['chuan-grove', 'hougang-central-residences']);
  assert.deepEqual(found('District 19'), found('D19'));
  assert.deepEqual(found('D19 2027'), found('D19'));
  assert.deepEqual(found('D19  2027 Grove'), ['chuan-grove']);
  assert.deepEqual(found('D5'), ['faber-residence', 'hudson-place-residences']);
  assert.deepEqual(found('D05'), found('D5'));
  assert.deepEqual(found('district   05'), found('D5'));
  assert.deepEqual(found('d1'), ['w-residences-marina-view']);
  assert.deepEqual(found('d18 - EC'), ['rivelle-tampines']);
  assert.deepEqual(found('Sim Lian Tampines'), ['rivelle-tampines']);
  assert.deepEqual(found('D20 condo'), ['thomson-reserve']);
  assert.deepEqual(found('D29'), []);
  assert.deepEqual(found('新公寓'), []);
  assert.deepEqual(found('condominium'), found('condo'));
  assert.equal(found('condo').length, pages.active.filter(p => p.propertyType === 'condominium').length);
  assert.deepEqual(found('Q1 2027 EC'), ['sembawang-road-ec', 'senja-close-ec', 'woodlands-drive-17-ec']);
  assert.deepEqual(found('Q1 2027'), found('2027 Q1'));
  assert.deepEqual(found('CDL 2027 Q1'), ['senja-close-ec', 'woodlands-drive-17-ec']);
  assert.deepEqual(found('Q4 2027'), ['hougang-central-residences']);
  assert.deepEqual(found('Woodlands 2027 EC'), ['woodlands-drive-17-ec']);
  assert.deepEqual(found('D25 EC 2026'), ['woodlands-drive-17-ec']);
  assert.deepEqual(found('freehold D2'), ['newport-residences']);
  assert.deepEqual(found('D19 EC'), []);
  for (let district = 1; district <= 28; district++) {
    const code = 'D' + String(district).padStart(2, '0');
    const expected = pages.active.filter(p => p.district === code).map(p => p.slug).sort();
    for (const term of [district, code.slice(1), code, 'District ' + district]) {
      assert.deepEqual(found(term), expected, String(term));
    }
  }
  assert.deepEqual(found('10 condo'), ['amberwood-at-holland']);
  assert.deepEqual(found('EC 17'), ['coastal-cabana']);
  for (const query of ['exec 17', '17 exec', '17 exec condo', '17 executive', 'EXEC CONDOMINIUM 17', '17 ECs']) {
    assert.deepEqual(found(query), found('EC 17'), query);
  }
  for (const term of ['executive', 'exec condo', 'executive condominium']) {
    for (let end = 1; end <= term.length; end++) {
      const query = '17 ' + term.slice(0, end);
      assert.deepEqual(found(query), found('EC 17'), query);
    }
  }
  assert.deepEqual(found('5 private condo'), found('D05'));
  assert.deepEqual(found('Drive 17 EC'), ['woodlands-drive-17-ec']);
  assert.deepEqual(found('Plot 6'), ['keppel-bay-plot-6']);
  assert.deepEqual(found('land 6'), ['keppel-bay-plot-6']);
  assert.deepEqual(found('6 land'), ['keppel-bay-plot-6']);
  assert.deepEqual(found('6'), []);
  assert.deepEqual(found('D25 17'), ['woodlands-drive-17-ec']);
  const landed = [{ ...pages.active.find(p => p.slug === 'keppel-bay-plot-6'), propertyType: 'landed' }];
  assert.equal(filterProjects(landed, { query: 'land 6' }).length, 1);
  assert.equal(filterProjects(landed, { query: 'landed 6' }).length, 0);
  assert.equal(filterProjects(landed, { query: 'landed 4' }).length, 1);
  assert.deepEqual(found('7 Bassein Road'), ['the-serra-residences']);
  assert.deepEqual(found('Hougang Avenue 10'), ['hougang-central-residences']);
  assert.deepEqual(found('2027'), pages.active.filter(p => [p.previewDate, p.bookingDate, p.launchWindow].some(d => d?.startsWith('2027'))).map(p => p.slug).sort());
  assert.equal(found('   ').length, pages.active.length);
  for (const project of pages.active) {
    for (const query of [project.name, project.location, project.developer, project.district]) {
      assert.ok(found(query).includes(project.slug), query);
    }
  }
});

test('ties have a consistent order and sorting by price requires two prices', () => {
  const [first, second] = pages.active;
  const projects = ['Zulu', 'Alpha'].map((name, i) => ({
    ...[first, second][i], name, previewDate: '2026-12-10', priceFrom: { value: 10000000 },
  }));
  for (const mode of ['newest', 'name']) {
    for (const input of [projects, [...projects].reverse()]) {
      assert.deepEqual(sortProjects(input, mode).map(p => p.name), ['Alpha', 'Zulu']);
    }
  }
  const withPrices = { ...DATA, projects };
  const sample = buildCatalogPages(withPrices).index;
  assert.match(sample, /<option value="price">/);
  assert.match(sample, /From \$10m/);
  assert.deepEqual(sortProjects(projects, 'price'), sortProjects(projects, 'default'));
  projects[0].priceFrom.value = null;
  assert.doesNotMatch(buildCatalogPages(withPrices).index, /<option value="price">/);
  assert.doesNotMatch(pages.index, /<option value="price">/);
  assert.match(pages.index, /<option value="name">/);
});

test('the directory exposes dated stages, linked sources and usable static results', () => {
  const { index, soldOut } = pages;
  assert.match(index, /<strong>17<\/strong> projects have launched and <strong>9<\/strong> are upcoming/);
  assert.match(index, /E-applications 11 Dec 2026<\/span> <span>Booking 16 Jan 2027/);
  assert.match(index, /id="nlCatalogControls"[^>]+hidden/);
  assert.match(index, /id="nlSearchFallback">Browse all projects/);
  for (const html of [index, soldOut]) {
    const collection = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(collection.author['@id'], 'https://joetay.com/about-joe/#joe-tay');
    assert.equal(collection.mainEntity.numberOfItems, (html.match(/data-catalog-item/g) || []).length);
    const priority = html.match(/<img[^>]+fetchpriority="high"[^>]*>/g);
    assert.equal(priority.length, 1);
    assert.doesNotMatch(priority[0], /loading="lazy"/);
    const main = html.match(/<main\b[\s\S]+?<\/main>/)[0];
    assert.ok(main.includes('<a href="/about-joe/">Joe Tay</a>'));
    for (const link of ['eservice.ura.gov.sg', 'www.hdb.gov.sg', '/insights/new-condo-launches-2026-2027-calendar.html']) assert.ok(main.includes(link));
    assert.doesNotMatch(main, /Catalog reviewed|Selling now|still selling|nl-card-img[^>]+aria-hidden|class="[^"]*reveal/);
    assert.match(main, /class="nl-card-badge[^"]*">Sales opened|class="nl-card-badge[^"]*">Sold out/);
  }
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
