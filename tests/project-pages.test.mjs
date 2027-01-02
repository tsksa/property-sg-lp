import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { applyDesignPilot, projectFaqEntries, refreshExistingPage, takeSection, titleFor, twoBedroomComparison } from '../scripts/generate-project-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'new-launches', 'projects.json'), 'utf8'));
const CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'new-launches', 'project-page-content.json'), 'utf8'));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'new-launches', 'project-page-manifest.json'), 'utf8'));
const REFRESHED_SLUGS = [
  'newport-residences',
  'narra-residences',
  'river-modern',
  'vela-bay',
  'dunearn-house',
];
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const pageFor = (project) => read(new URL(project.canonicalUrl).pathname.slice(1));
const stripTags = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ').trim();

test('dated developer sales stay separate from asking prices and availability', () => {
  const rows = [
    ['vela-bay', 11, '2,868', /592 sq ft homes are quoted \$100 psf apart, their prices differ by \$59,200/],
    ['hudson-place-residences', 11, '2,614', /646 sq ft Premium and a 689 sq ft Premium \+ Study.*6\.7%/],
    ['lentor-gardens-residences', 17, '2,387', /936 sq ft Compact \+ Study differ by 64 sq ft/],
    ['thomson-reserve', 126, '2,845', /1,029 sales at a median of \$2,865 psf/],
    ['lucerne-grand', 36, '2,431', /393 homes sold at a median of \$2,496 psf.*\$65 psf lower/],
  ];
  for (const [slug, units, median, note] of rows) {
    const project = DATA.projects.find(row => row.slug === slug);
    const html = pageFor(project);
    const sales = html.split(`aria-labelledby="sales-${slug}">`)[1]?.split('</aside>')[0];
    const fact = `In November 2026, the median price across ${units} developer sales at ${project.name} was $${median} per sq ft.`;
    assert.ok(sales?.includes(fact), slug);
    assert.match(sales, note);
    assert.ok(sales.includes(DATA.sources['propnex-nov-2026-developer-sales'].url));
    assert.equal(sales.includes(DATA.sources['propnex-oct-2026-developer-sales'].url), ['lucerne-grand', 'thomson-reserve'].includes(slug));
    assert.match(sales, /pmiResidentialDeveloperSalesPrice.*Options to Purchase/);
    assert.doesNotMatch(sales, /data-live|units left|available from/);
    assert.match(html, /data-live-status>Current prices and remaining units are unconfirmed/);
    assert.doesNotMatch(html, /"@type": "Offer"|"priceCurrency"|Every answer above comes from/);
    for (const field of ['priceFrom', 'averagePsf', 'soldPercent']) assert.equal(project[field].value, null);
    if (slug === 'thomson-reserve') {
      assert.ok(html.includes(`That left ${project.unitCount - 1029 - units} of 1,268 homes outside the sales count at the end of November.`));
      assert.doesNotMatch(html, /about 125 units remained/);
    } else {
      const entry = projectFaqEntries(project).find(([question]) => question.startsWith('What is the price'));
      assert.ok(entry[1].startsWith(fact));
      assert.ok(html.includes(`href="#sales-${slug}"`));
    }
    for (const status of ['sold-out', 'upcoming']) {
      assert.ok(!JSON.stringify(projectFaqEntries({ ...project, status })).includes(fact));
    }
  }
  assert.match(read('new-launches/pinery-residences.html'), /For past sales, search for Pinery Residences/);
});

test('two-bedroom comparisons come from the displayed mix, including sold homes', () => {
  const { projects } = JSON.parse(read('new-launches/era-snapshot.json'));
  for (const [slug, size, larger, extra, total] of [
    ['vela-bay', 592, '678–689', '86–97', 197],
    ['hudson-place-residences', 646, '689', '43', 183],
  ]) {
    const project = DATA.projects.find(row => row.slug === slug);
    const rows = projects[slug].unitTypes;
    const html = pageFor(project);
    const comparison = twoBedroomComparison(project, [...rows].reverse());
    assert.ok(comparison.sizes.includes('extra ' + extra + ' sq ft'));
    assert.ok(comparison.answer.includes(total + ' two-bedroom homes'));
    assert.ok(comparison.answer.includes('include homes already sold'));
    assert.ok(comparison.meta.includes(size + ' sq ft') && comparison.meta.includes(larger + ' sq ft'));
    assert.ok(comparison.meta.length <= 155);
    assert.ok(html.includes('name="description" content="' + comparison.meta + '"'));
    assert.ok(html.includes('href="#two-bedroom-' + slug + '"'));
    assert.ok(html.includes('id="two-bedroom-' + slug + '" tabindex="-1"'));
    assert.ok(html.includes('<strong>' + comparison.sizes + '</strong>'));
    assert.ok(html.includes('<p>' + comparison.answer + '</p>'));
    const layoutDate = html.match(/Layouts as of ([^.]+)\./)[1];
    assert.ok(html.includes('Layouts come from ERA’s ' + layoutDate + ' list.'));
    assert.match(html, /Quick answers · sales status checked/);
    assert.doesNotMatch(html, /Every answer above comes from/);
    assert.ok(html.includes(encodeURIComponent(comparison.message)));
    assert.match(html, /data-cta-location="launch_layout_comparison" data-lead-type="project_enquiry"/);
    assert.equal(twoBedroomComparison({ ...project, status: 'sold-out' }), null);
    assert.equal(twoBedroomComparison({ ...project, unitCount: project.unitCount + 1 }), null);
    assert.equal(twoBedroomComparison(project, []), null);
    for (const patch of [{ minArea: null }, { minArea: 0 }, { maxArea: 12 }, { units: -1 }, { type: 'UNKNOWN' }]) {
      const invalid = rows.map(row => row.type === '2 BEDROOM PREMIUM' ? { ...row, ...patch } : row);
      assert.equal(twoBedroomComparison(project, invalid), null);
    }
  }
});

// Match the public Matterport titles, checked 23 Dec 2026. The order of
// embeds is different on each page and one tour per project shows no flat.
test('virtual tour cards and accessible names match their actual Matterport walkthroughs', () => {
  const expected = {
    'vela-bay': { CeLmHxF5JES: '5-bedroom with private lift', MCaoaTnkgRG: '3-bedroom Premium', PYbosM4aDMF: '2-bedroom Premium', oGg26wKxdaL: 'Sales gallery' },
    'river-modern': { DaMGCMZ5n1x: '4-bedroom', KFnqrMLiv2h: 'Scale model', sGrXhuvdtsr: '2-bedroom', zfvTQSCpJxU: '3-bedroom' },
  };
  for (const [slug, tours] of Object.entries(expected)) {
    const project = DATA.projects.find(row => row.slug === slug);
    const html = pageFor(project);
    const cards = html.split('<div class="project-tour-card" role="listitem">').slice(1);
    assert.equal(cards.length, 4);
    assert.doesNotMatch(html, /every unit type|all 4 show unit types|Show Unit Tour \d/);
    for (const [id, title] of Object.entries(tours)) {
      const url = 'https://my.matterport.com/show/?m=' + id;
      const card = cards.find(block => block.includes('src="' + url + '"'));
      assert.ok(card?.includes('title="' + project.name + ' — ' + title), id);
      assert.ok(card.includes('class="project-tour-card-title">' + title + '</div>'), id);
      assert.ok(card.includes('href="' + url + '"'), id);
      assert.ok(card.includes('aria-label="Fullscreen tour of ' + project.name + ' — ' + title), id);
    }
  }
});

test('mobile jump links can scroll clear of the fixed enquiry bar and phone inset', () => {
  const css = read('new-launches/new-launches.css');
  const bar = css.indexOf('.nl-mobile-cta{display:flex;');
  assert.ok(bar >= 0);
  const rule = css.slice(bar, css.indexOf('\n}', bar));
  assert.match(rule, /--nl-contact-space:calc\(max\(72px,37px \+ 1\.82rem\) \+ env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(rule, /scroll-padding-bottom:var\(--nl-contact-space\)/);
  assert.match(rule, /body\{padding-bottom:var\(--nl-contact-space\)/);
});

test('phone layout keeps the gallery in two columns and the enquiry bar at 44px', () => {
  const css = read('new-launches/new-launches.css');
  // A one-column gallery stacked six full-width photos (~2,000px) above the unit mix.
  const narrow = css.indexOf('@media(max-width:420px)');
  assert.ok(narrow >= 0);
  const narrowRules = css.slice(narrow, css.indexOf('\n}', narrow));
  assert.doesNotMatch(narrowRules, /\.project-gallery-grid[^{]*\{grid-template-columns:1fr\}/);
  assert.match(css, /@media\(max-width:640px\)\{\.project-gallery-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  const bar = css.match(/\.nl-mobile-cta a\{[^}]*\}/);
  assert.ok(bar);
  assert.match(bar[0], /min-height:44px/);
  // Image sizes must follow the two-column phone grid, or phones fetch full-width files.
  const vela = read('new-launches/vela-bay.html');
  assert.match(vela, /sizes="\(max-width: 420px\) calc\(50vw - 23px\),/);
  assert.doesNotMatch(vela, /calc\(100vw - 32px\)/);
});

test('only Vela Bay and Pinery opt into the design pilot', () => {
  for (const project of DATA.projects) {
    const html = pageFor(project);
    const pilot = ['vela-bay', 'pinery-residences'].includes(project.slug);
    assert.equal(html.includes('data-launch-design="pilot"'), pilot, project.slug);
    assert.equal(html.includes('href="project-pilot.css"'), pilot, project.slug);
    if (!pilot) assert.equal(applyDesignPilot(html, project), html);
  }
});

test('pilot pages lead with project imagery and advice while retaining one working enquiry form', () => {
  for (const slug of ['vela-bay', 'pinery-residences']) {
    const project = DATA.projects.find((item) => item.slug === slug);
    const html = pageFor(project);
    const hero = html.match(/<section class="project-hero project-pilot-hero"[\s\S]*?<\/section>/)?.[0];
    assert.ok(hero, `${slug}: split hero missing`);
    assert.ok(hero.includes(`src="/new-launches/img/gallery/${slug}/01-lg.webp"`));
    assert.ok(hero.includes('fetchpriority="high"'));
    assert.ok(hero.includes('Artist’s impression'));
    assert.ok(!hero.includes('<form'), 'form must sit below the buyer content');
    const primary = hero.match(/<a class="project-pilot-primary" href="([^"]+)"/)[1];
    assert.ok(new URL(primary).searchParams.get('text').includes(project.name));
    const brief = html.match(/<section class="project-pilot-brief"[\s\S]*?<\/section>/)[0];
    for (const heading of ['Who it suits', 'The trade-off', 'Before you decide']) assert.ok(brief.includes(heading));
    assert.ok(!/class="[^"]*reveal/.test(hero + brief), 'primary content must be visible immediately');
    const form = html.match(/<form\b[^>]*id="projectForm"[\s\S]*?<\/form>/)[0];
    assert.equal((html.match(/id="projectForm"/g) || []).length, 1);
    for (const field of ['name', 'phone', 'email', 'interest', 'company_website']) assert.ok(form.includes(`name="${field}"`));
    assert.ok(html.indexOf('class="project-pilot-enquiry"') > html.indexOf(`id="alternatives-${slug}"`));
    assert.ok(html.includes(`id="verified-facts-${slug}"`));
    assert.equal(applyDesignPilot(html, project), html, `${slug}: pilot transform must be idempotent`);
  }
});

test('pilot enquiry labels stay visible and choices match the verified unit mix', () => {
  const snapshot = JSON.parse(read('new-launches/era-snapshot.json'));
  for (const slug of ['vela-bay', 'pinery-residences']) {
    const html = read(`new-launches/${slug}.html`);
    const form = html.match(/<form\b[^>]*id="projectForm"[\s\S]*?<\/form>/)[0];
    for (const label of ['Your name', 'Phone number', 'Email address', 'Bedroom preference']) {
      assert.ok(form.includes(`<label class="project-pilot-field"><span>${label}</span>`));
    }
    const options = [...form.matchAll(/<option>(.*?)<\/option>/g)].map((match) => match[1].toLowerCase());
    assert.deepEqual(options, [...new Set(snapshot.projects[slug].unitTypes.map(({ type }) => type.toLowerCase())), 'just exploring']);
    assert.equal((form.match(/class="project-pilot-field"/g) || []).length, 4);
    for (const name of ['name', 'phone', 'email', 'interest']) assert.match(form, new RegExp(`name="${name}"[^>]*required`));
  }
});

test('pilot copy and facts stay specific and distinguish fact checks from dated availability', () => {
  const vela = read('new-launches/vela-bay.html');
  const pinery = read('new-launches/pinery-residences.html');
  assert.match(stripTags(vela), /A coastal address\. A longer-term decision\./);
  assert.match(vela, /Core facts checked 5 Oct 2026<br>Sales status checked 27 Dec 2026/);
  assert.match(stripTags(pinery), /Tampines living\. Find the right fit\./);
  assert.match(pinery, /Core facts checked 27 Dec 2026<br>Sales status checked 27 Dec 2026/);
  const brief = pinery.match(/<section class="project-pilot-brief"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(brief, /\d+% sold|high sold percentage|limited units|coastal recreation/i);
});

test('Vela Bay links checked evidence and distinguishes the site from its developer address', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'vela-bay');
  const html = pageFor(project);
  const sources = html.match(/<div class="project-source-list"[\s\S]*?<\/section>/)?.[0];
  for (const url of [
    'https://www.singhaiyi.com/vela-bay.html',
    'https://www.99.co/singapore/insider/new-condo-launches-2026/',
    'https://propertyportal.era.com.sg/new-launches/detail/52114373',
  ]) assert.ok(sources.includes(`href="${url}"`), `missing source ${url}`);
  assert.match(html, /Facts and source links checked 5 Oct 2026/);
  assert.match(html, /116 of 515 released homes remained unsold/);
  assert.match(html, /Project address<\/div><div class="project-factsheet-val">1 &amp; 3 Bayshore Walk/);
  assert.match(html, /"streetAddress": "1 & 3 Bayshore Walk"/);
  assert.match(html, /Bayshore Road is the site location used in the launch guide/);
  assert.match(html, /Expected completion \(TOP\): Q4 2031/);
  assert.doesNotMatch(html, /30 Dec 2031|within 10 minutes|4 Matterport tour links/);
  assert.doesNotMatch(sources, /PropNex FY2025 Business Updates/);
});

test('Vela Bay comparisons explain geography and EC constraints with dated availability', () => {
  const html = read('new-launches/vela-bay.html');
  const section = html.match(/<section class="project-related[\s\S]*?<\/section>/)[0];
  const links = [...section.matchAll(/href="([^"]+)" class="project-related-card"/g)].map((m) => m[1]);
  assert.deepEqual(links, [
    '/new-launches/pinery-residences.html',
    '/new-launches/coastal-cabana.html',
    '/new-launches/lentor-gardens-residences.html',
  ]);
  assert.equal((section.match(/class="project-related-reason"/g) || []).length, 3);
  assert.match(section, /only if your household qualifies/);
  assert.match(section, /D26, away from Bayshore/);
  for (const href of links) {
    const project = DATA.projects.find(p => new URL(p.canonicalUrl).pathname === href);
    const date = new Date(project.verifiedAt).toLocaleDateString('en-SG', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
    const card = section.split(`href="${href}"`)[1].split('</a>')[0];
    assert.ok(card.includes(`as of ${date}`), href);
  }
});

test('Rivelle is searchable again after the reported sell-out at the April ballot', () => {
  const href = '/new-launches/rivelle-tampines.html';
  const page = read(href.slice(1));
  const directory = read('new-launches/index.html');
  const archive = read('new-launches/sold-out.html').split('id="catalog"')[1].split('</ul>')[0];
  assert.ok(directory.includes(`href="${href}" class="nl-card"`));
  assert.ok(!archive.includes(href));
  assert.match(page, /<title>Rivelle Tampines EC Balance Units &amp; Sales/);
  assert.match(page, /25 Apr 2026 ballot report/);
  assert.match(page, /16 of 572 released homes remained unsold/);
  assert.doesNotMatch(page, /Rivelle Tampines is sold out|Request alternatives|Selling now/);
  const message = page.match(/href="([^"]+)"[^>]+class="project-hero-cta primary"/)[1];
  assert.match(new URL(message).searchParams.get('text'), /which Rivelle Tampines units are available today/);
  assert.match(read('condo-prices/d18/index.html'), /Tampines Street 95 · EC · Sales opened \(as of 27 Dec 2026\)/);
  assert.doesNotMatch(read('new-launches/coastal-cabana.html'), /sold-out Rivelle/);
  assert.doesNotMatch(read('llms.txt'), /Rivelle Tampines Sold Out/);
  const calendar = read('insights/new-condo-launches-2026-2027-calendar.html');
  assert.doesNotMatch(calendar, /Two are sold out|Rivelle Tampines<\/a><br><small>Sold out/);
  assert.ok(calendar.includes(href + '#balance-rivelle-tampines'));
});

test('dated project reports show a historical balance separately from availability today', () => {
  for (const [slug, homes, launched, sold] of [
    ['rivelle-tampines', 572, 572, 556],
    ['coastal-cabana', 748, 748, 637],
    ['tengah-garden-residences', 863, 863, 863],
  ]) {
    const project = DATA.projects.find(p => p.slug === slug);
    const source = DATA.sources[project.salesPosition.sourceId];
    assert.equal(source.reportMonth, '2026-11');
    assert.equal(project.unitCount, homes);
    assert.equal(project.salesPosition.launched, launched);
    assert.equal(project.salesPosition.sold, sold);
    const html = pageFor(project);
    const section = html.match(/<section class="project-availability project-sales"[\s\S]*?<\/section>/)[0];
    assert.ok(html.includes(`href="/new-launches/${slug}.html#balance-${slug}"`) && section.includes(`id="balance-${slug}"`));
    assert.ok(section.includes(`That left <strong>${launched - sold}</strong> released but unsold.`));
    assert.ok(section.includes(`href="${source.url}"`));
    assert.match(section, /pmiResidentialDeveloperSalesPrice/);
    assert.match(section, /https:\/\/data\.gov\.sg\/open-data-licence/);
    assert.match(section, /Today’s availability can differ/);
    const web = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(([, json]) => JSON.parse(json)).find(s => s['@type'] === 'WebPage');
    assert.ok(web.citation.includes(source.url));
    assert.equal(web.dateModified, '2026-12-27');
  }
});

test('partly released projects never advertise unreleased homes as bookable', () => {
  for (const [slug, total, sold, released, pending] of [
    ['w-residences-marina-view', 683, 16, 84, 583],
    ['amberwood-at-holland', 212, 36, 34, 142],
    ['the-serra-residences', 133, 27, 63, 43],
  ]) {
    const project = DATA.projects.find(p => p.slug === slug);
    const html = pageFor(project);
    assert.equal(project.unitCount, total);
    assert.equal(project.salesPosition.sold, sold);
    assert.equal(project.salesPosition.launched, sold + released);
    const availability = projectFaqEntries(project).find(([question]) => question.startsWith('Is '))[1];
    assert.ok(availability.includes(`${released} of ${sold + released} released homes remained unsold`));
    assert.ok(availability.includes(`had yet to release ${pending} more`));
    assert.ok(html.includes(availability));
    assert.doesNotMatch(availability, /available now|can still book|are left for sale/);
  }
});

test('each launched project has a single month-end report on its page and a dated district link', () => {
  const handBuilt = [];
  for (const project of DATA.projects) {
    const { slug, status, district } = project;
    const html = pageFor(project);
    if (status === 'upcoming') {
      assert.doesNotMatch(html, /class="project-availability project-sales"/);
      continue;
    }
    const report = DATA.sources[project.salesPosition.sourceId];
    assert.equal((html.match(/class="project-availability project-sales"/g) || []).length, 1, slug);
    assert.ok(html.includes(`href="/new-launches/${slug}.html#balance-${slug}"`));
    assert.ok(html.includes(`id="balance-${slug}" tabindex="-1"`));
    assert.ok(html.includes('href="/new-launches/#sales"'));
    assert.ok(html.includes(`href="${report.url}"`));
    const page = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(([, json]) => JSON.parse(json)).find(s => s['@type'] === 'WebPage');
    assert.equal(page.dateModified, project.verifiedAt);
    assert.ok(page.citation.includes(report.url), slug);
    if (status !== 'selling') continue;
    const districtHtml = read(`condo-prices/${district.toLowerCase()}/index.html`);
    const link = districtHtml.split(`<li><a href="/new-launches/${slug}.html"`)[1]?.split('</li>')[0];
    assert.match(link, /Sales opened \(as of 27 Dec 2026\)/, slug);
    if (html.includes('data-generated-project-page="true"')) continue;
    handBuilt.push(slug);
    const rebuilt = refreshExistingPage(html, project);
    assert.equal((rebuilt.match(/class="project-availability project-sales"/g) || []).length, 1);
    assert.equal((rebuilt.match(/id="projectForm"/g) || []).length, 1);
    assert.equal(refreshExistingPage(rebuilt, project), rebuilt, slug);
  }
  assert.equal(handBuilt.length, 5);
});

test('Pinery distinguishes residential addresses and the expected TOP from notice of vacant possession', () => {
  const page = read('new-launches/pinery-residences.html');
  assert.match(page, /922, 924, 926, 928, 930 and 932 Bedok Reservoir Road/);
  assert.match(page, /91 Tampines Street 94/);
  assert.match(page, /9 Oct 2031 for notice of vacant possession.*\(TOP\) in Q2 2030/);
  assert.doesNotMatch(page, /29 Apr 2030/);
  assert.match(page, /https:\/\/www\.hoihup\.com\/Portfolio-Detail\/71\//);
  assert.match(page, /pinery-residences\.pdf#page=26/);
  assert.match(page, /32 of 588 released homes remained unsold/);
});

test('Vela Bay confirmation matches the visible response window and preserves focus and analytics', () => {
  const html = read('new-launches/vela-bay.html');
  const response = 'Typically within 1 hour during 9am–9pm.';
  assert.ok(html.includes(`<p class="pf-micro">Free · No obligation · ${response}</p>`));
  const script = html.match(/function showSuccess\(form\)\{[\s\S]*?(?=\nasync function handleSubmit)/)[0];
  let focused = false;
  const events = [];
  const form = { innerHTML: '', querySelector: () => ({ focus: () => { focused = true; } }) };
  vm.runInNewContext(`${script}\nshowSuccess(form);`, {
    form, PROJECT_NAME: 'Vela Bay', LANDING_PAGE: '/new-launches/vela-bay.html',
    gtag: (...args) => events.push(args), fbq: (...args) => events.push(args),
  });
  assert.ok(form.innerHTML.includes(response));
  assert.match(form.innerHTML, /Enquiry received\./);
  assert.equal(focused, true);
  assert.equal(events[0][1], 'generate_lead');
  assert.equal(events[1][1], 'Lead');
  const floating = html.match(/<a[^>]+class="nl-wa-float"[^>]*>/)[0];
  const url = new URL(floating.match(/href="([^"]+)"/)[1]);
  assert.equal(url.searchParams.get('text'), 'Hi Joe, I would like more information on Vela Bay in the Bayshore precinct.');
});

test('Vela Bay corrections survive page regeneration', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'vela-bay');
  const html = pageFor(project);
  assert.equal(refreshExistingPage(html, project), html);
});

test('manifest pages expose the verified dataset contract', () => {
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    assert.ok(project, `${slug}: missing dataset record`);
    const html = pageFor(project);
    for (const expected of [project.name, project.canonicalUrl, project.district, project.region, String(project.unitCount), project.developer]) {
      assert.ok(html.includes(expected), `${slug}: missing ${expected}`);
    }
    assert.match(html, new RegExp(`<link rel="canonical" href="${project.canonicalUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`));
    assert.match(html, /"@type"\s*:\s*"Residence"/);
    assert.match(html, /"@type"\s*:\s*"BreadcrumbList"/);
    const label = project.salesPosition ? 'Sales status checked' : 'Verified';
    const date = new Date(project.verifiedAt).toLocaleDateString('en-SG', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
    assert.ok(html.includes(`<strong>${label} ${date}</strong>`), slug);
    assert.match(html, /Verification source categories/);
  }
});

test("approved Joe's Takes remain unique and unapproved legacy pages use factual assessments", () => {
  const takes = new Set();
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    if (!CONTENT[slug]) {
      assert.match(html, /data-approval="not-required"/);
      assert.match(html, /Evidence-led assessment/);
      const section = takeSection(project);
      assert.doesNotMatch(section, /selling now/i);
      if (project.status === 'selling') {
        assert.match(section, /Sales have opened\. Confirm which homes remain/);
        const soldOut = takeSection({ ...project, status: 'sold-out' });
        assert.match(soldOut, /sold all homes/);
        assert.doesNotMatch(soldOut, /Sales have opened/);
      }
      assert.doesNotMatch(html, /Joe’s approved take|Approved by Joe Tay/);
      continue;
    }
    const section = html.match(/<section class="project-take[^>]+data-approval="approved" data-approved-at="2026-08-02">([\s\S]*?)<\/section>/)?.[1];
    assert.ok(section, `${slug}: approved take missing`);
    assert.match(section, /Approved by Joe Tay<\/strong> · 2 Aug 2026/);
    if (CONTENT[slug].takeUpdated) {
      assert.match(section, /Original commentary · <strong>Approved by Joe Tay/);
      assert.match(section, /Facts updated /);
      assert.match(html, /“Joe’s Take” was last updated on /);
      assert.doesNotMatch(section, /Joe’s approved take/);
    }
    assert.doesNotMatch(section, /Pte\. Ltd\.\./);
    const body = section.match(/<div class="project-take-body">([\s\S]*?)<\/div>/)?.[1];
    assert.ok(body, `${slug}: take body missing`);
    const copy = stripTags(body);
    const words = copy.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 150 && words <= 300, `${slug}: take is ${words} words`);
    assert.ok(!takes.has(copy), `${slug}: take is duplicated`);
    takes.add(copy);
  }
});

test('market figures obey freshness fallbacks and each page links three active alternatives', () => {
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    const hasFreshDynamic = [project.priceFrom, project.averagePsf, project.soldPercent].some((field) => field.value != null && field.asOf);
    if (!hasFreshDynamic && project.status === 'selling') assert.match(html, /Sales have opened\. Check current availability\./);
    if (
      !hasFreshDynamic &&
      project.status === 'upcoming' &&
      project.availabilityStatus?.state !== 'pre-launch' &&
      project.searchIntent?.state !== 'pre-launch' &&
      project.layoutStatus?.state !== 'not-confirmed'
    ) {
      // An upcoming launch with a verified preview, booking or launch window leads
      // with that timing; only one with none of them falls back to asking for a price.
      if (project.previewDate || project.bookingDate || project.launchWindow) {
        assert.match(html, /<div class="project-hero-price"><strong>(Preview|Booking|Provisional launch window|Expected launch)/, `${slug}: upcoming hero should state launch timing`);
      } else {
        assert.match(html, /Ask for latest price/);
      }
    }
    const related = [...html.matchAll(/<a href="([^"]+)" class="project-related-card">([\s\S]*?)<\/a>/g)];
    assert.equal(related.length, 3, `${slug}: expected three alternatives`);
    assert.equal(new Set(related.map(link => link[1])).size, 3, `${slug}: repeated alternative`);
    for (const [, href, body] of related) {
      const target = DATA.projects.find(row => new URL(row.canonicalUrl).pathname === href);
      assert.ok(target && target.slug !== slug, `${slug}: invalid alternative ${href}`);
      assert.ok(stripTags(body).includes(target.name), `${slug}: missing name for ${href}`);
      assert.match(body, /class="project-related-card-cta">Compare</);
    }
    if (project.status === 'sold-out') {
      assert.ok(html.indexOf('Compare active alternatives') < html.indexOf('View sold-out archive'), `${slug}: alternatives must be primary`);
    } else if (CONTENT[slug]?.designPilot) {
      const whatsapp = html.indexOf('WhatsApp for availability');
      assert.ok(whatsapp >= 0 && whatsapp < html.indexOf('Use the enquiry form'), `${slug}: WhatsApp must be primary`);
    } else {
      assert.ok(html.indexOf('WhatsApp for price list') < html.indexOf('Use the enquiry form'), `${slug}: WhatsApp must be primary`);
    }
  }
});

test('Hougang Central keeps the nearby One Chuan Grove comparison after the rename', () => {
  const html = read('new-launches/hougang-central-residences.html');
  const links = [...html.matchAll(/href="([^"]+)" class="project-related-card"/g)];
  const chuan = links.find(link => link[1] === '/new-launches/chuan-grove.html');
  assert.ok(chuan, 'Hougang Central should still link to the other D19 launch');
  assert.match(html.slice(chuan.index, html.indexOf('</a>', chuan.index)), /One Chuan Grove/);
});

test('launch pages cite the visible timeline sources and reflect the latest dated review', () => {
  for (const project of DATA.projects.filter(row => row.launchTimeline)) {
    const { slug, launchTimeline, verifiedAt, factsReview, completion } = project;
    const html = pageFor(project);
    const timeline = html.split(`id="timeline-${slug}"`)[1].split('</section>')[0];
    const page = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1])).find(schema => schema['@type'] === 'WebPage');
    assert.equal(page.dateModified, [verifiedAt, factsReview?.checkedAt, completion?.asOf, launchTimeline.asOf].filter(Boolean).sort().at(-1), slug);
    for (const id of launchTimeline.sourceIds) {
      const { url } = DATA.sources[id];
      assert.ok(timeline.includes(`href="${url.replaceAll('&', '&amp;')}"`), id);
      assert.equal(page.citation.filter(link => link === url).length, 1, id);
    }
  }
});

test('Chuan Grove answers balance-unit intent without inventing pre-launch inventory', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'chuan-grove');
  const html = pageFor(project);

  assert.equal(project.developer, 'Sing Holdings / Sunway Developments');
  assert.equal(project.name, 'One Chuan Grove');
  assert.equal(project.unitCount, 1056);
  assert.match(project.seoDescription, /Sing Holdings targets Q1 2027 for One Chuan Grove/);
  assert.match(project.seoDescription, /Booking dates and balance units remain unconfirmed/);
  assert.doesNotMatch(project.seoDescription, /Check booking dates|February/);
  for (const tag of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
    assert.ok(html.includes(`<meta ${tag} content="${project.seoDescription}">`), tag);
  }
  assert.ok(project.seoDescription.includes(project.unitCount.toLocaleString('en-SG') + ' planned homes'));
  const availability = html.split('id="availability-chuan-grove"')[1].split('</section>')[0];
  const answers = [...availability.matchAll(/<article><h3>(.*?)<\/h3><p>(.*?)<\/p><p>(.*?)<\/p><\/article>/g)];
  assert.equal(answers.length, 3);
  assert.equal(answers[0][1], 'How many balance units are left at One Chuan Grove?');
  assert.match(answers[0][2], /^No balance-unit count appears on Sing Holdings’ project page as of /);
  assert.match(answers[0][2], /1,056 apartments are the total across five blocks\. The first release may be smaller\./);
  const sourceIds = ['sing-holdings-one-chuan-grove', 'sing-holdings-chuan-grove-launch-2027', 'ura-chuan-grove-confirmed-list'];
  assert.equal(project.availabilityStatus.sourceId, sourceIds[0]);
  assert.equal(DATA.sources[project.availabilityStatus.sourceId].checkedAt, project.availabilityStatus.asOf);
  for (const [i, id] of sourceIds.entries()) {
    const source = DATA.sources[id];
    assert.ok(answers[i][3].includes(`href="${source.url.replaceAll('&', '&amp;')}"`), id);
  }
  assert.match(answers[1][3], /launch plan \(PDF, page 2\)/);
  assert.match(answers[2][3], /Appendix 1, site 5/);
  assert.match(availability, /data-cta-location="launch_unit_release" data-lead-type="project_enquiry"/);
  assert.match(decodeURIComponent(availability), /first official One Chuan Grove unit list and floor plans/);
  assert.match(availability, /href="#projectForm" data-cta-location="launch_unit_form"/);
  assert.ok(html.includes('id="projectForm"'));
  const hero = html.split('id="page-hero-title"')[1].split('</section>')[0];
  assert.match(hero, /class="project-hero-desc">[^<]*by Q1 2027[^<]*1,056 planned homes[^<]*yet to confirm preview dates, booking dates or the first release size/);
  assert.match(hero, /href="#availability-chuan-grove"/);
  assert.match(hero, /href="#timeline-chuan-grove"/);
  assert.match(html, /tabindex="-1" id="availability-chuan-grove"/);
  assert.match(html, /tabindex="-1" id="timeline-chuan-grove"/);
  assert.match(html, /1,056 apartments from 474 to 1,561 sq ft/);
  assert.ok(html.includes('https://singholdings.com/projects/one-chuan-grove/'));
  assert.doesNotMatch(html, /1,055|One One Chuan/);
  assert.equal(project.launchWindow, '2027-Q1');
  assert.equal(project.availabilityStatus.state, 'pre-launch');
  assert.ok(project.seoTitle.length <= 60);
  assert.ok(project.seoDescription.length <= 155);
  assert.match(html, /<title>One Chuan Grove Balance Units &amp; Launch Date \| PropertySG<\/title>/);
  // Developer guidance, press estimates and the separate URA plot stay distinct.
  assert.equal(project.previewDate, null);
  assert.equal(project.bookingDate, null);
  assert.match(availability, /EdgeProp reported February 2027 as an estimate/);
  assert.match(availability, /March 2027 is URA’s estimate for a separate land sale.*930 homes.*booking date remains unconfirmed/);
  const timeline = html.split('id="timeline-chuan-grove"')[1].split('</section>')[0];
  assert.match(timeline, /datetime="2026-10-27".*Reserve List/);
  assert.match(timeline, /datetime="2026-12-02".*third plot to the Confirmed List.*March 2027.*930 homes/);
  assert.doesNotMatch(timeline, /datetime="2027-03/);
  assert.equal(DATA.sources['ura-chuan-grove-confirmed-list'].url, 'https://www.ura.gov.sg/news/media/pr26-86/');
  for (const id of ['edgeprop-one-chuan-grove-launch', 'ura-chuan-grove-reserve-site', 'ura-chuan-grove-confirmed-list', 'sing-holdings-chuan-grove-launch-2027']) {
    assert.ok(html.includes(DATA.sources[id].url.replaceAll('&', '&amp;')));
  }
  assert.match(html, /Chuan Grove launch date: what is confirmed, what is not\./);
  assert.match(html, /<time datetime="2025-07-17">17 Jul 2025<\/time>/);
  assert.match(html, /<time datetime="2025-09-10">10 Sept 2025<\/time>/);
  assert.match(html, /<span class="project-timeline-tbc">Q1 2027<\/span>/);
  assert.match(html, /class="project-timeline-step is-pending"/);
  assert.doesNotMatch(html, /is-expected"><time datetime="20\d\d-\d\d-\d\d"/, 'an expected step must not carry an exact date');
  assert.match(html, /Chuan Grove balance units and availability/);
  assert.match(availability, /bedroom type, stack and floor/);
  assert.match(availability, /plans to launch One Chuan Grove by Q1 2027/);
  assert.match(html, /Expected launch by Q1 2027 · balance count unconfirmed/);
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, raw]) => JSON.parse(raw)).find(item => item['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 3);
  for (const [i, entry] of faq.mainEntity.entries()) {
    assert.equal(entry.name, answers[i][1]);
    assert.equal(entry.acceptedAnswer.text, answers[i][2]);
  }
  assert.match(html, /WhatsApp for launch updates/);
  assert.doesNotMatch(html, /Sing Holdings \/ MCC Singapore|Expected Q3 2026/);
});

test('upcoming EC pages distinguish reported timing, land awards, total homes and booking dates', () => {
  const zh = read('zh/new-launches/index.html');
  const catalogue = read('new-launches/index.html');
  for (const [slug, count, source, closed] of [
    ['sembawang-road-ec', 265, 'edgeprop-outlook-dec2026', '11 September 2025'],
    ['senja-close-ec', 300, 'cdl-3q2026-update', '5 August 2025'],
  ]) {
    const project = DATA.projects.find(p => p.slug === slug);
    const html = pageFor(project);
    const schema = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    assert.equal(project.unitCount, count);
    assert.equal(CONTENT[slug].takeUpdated, '2026-12-27');
    assert.ok(html.includes('Facts updated 27 Dec 2026'));
    assert.equal(project.previewDate, null);
    assert.equal(project.bookingDate, null);
    assert.equal(project.launchWindow, '2027-Q1');
    assert.equal(schema.find(s => s.numberOfAccommodationUnits).numberOfAccommodationUnits, count);
    const page = schema.find(s => s['@type'] === 'WebPage');
    for (const id of [source, 'hdb-ec-conditions', 'hdb-ec-sites-awarded']) {
      assert.ok(page.citation.includes(DATA.sources[id].url), id);
    }
    const answers = schema.filter(s => s['@type'] === 'FAQPage');
    assert.equal(answers.length, 1);
    const text = answers[0].mainEntity.map(a => a.acceptedAnswer.text).join(' ');
    assert.ok(text.includes(closed));
    assert.match(text, /8 May 2026/);
    assert.match(text, /Temporary Occupation Permit/);
    assert.match(text, /no confirmed e-application or booking date/);
    assert.ok(zh.split('/new-launches/' + slug + '.html">').at(-1).split('</tr>')[0].includes(count + '</td>'));
    assert.ok(catalogue.split('href="/new-launches/' + slug + '.html" class="nl-card"')[1].split('</a>')[0].includes(count + '</dd>'));
    assert.doesNotMatch(html, /Oriental Pacific Holdings|Q4 timing|295 homes|302 units|302 homes/);
  }
  assert.ok(catalogue.includes('Reported as Fablewoode Residences'));
  assert.ok(zh.includes('媒体称为 Fablewoode Residences'));
  assert.match(read('new-launches/sembawang-road-ec.html'), /Oriental Pacific Development Pte\. Ltd\./);
});

test('project pages distinguish quarters from exact dates and avoid unsupported pre-launch price promises', () => {
  for (const project of DATA.projects) {
    const html = pageFor(project);
    assert.doesNotMatch(html, /datetime="\d{4}-Q[1-4]"/, project.slug);
    if (project.status !== 'upcoming') continue;
    assert.doesNotMatch(html, /Prices appear here automatically|no balance units yet/i, project.slug);
    if (html.includes('Ask Joe for the developer’s unit list and prices')) {
      assert.ok(html.includes('id="projectForm"'), project.slug);
    }
  }
});

// JOE-482: launched 31 Oct 2026. The developers' launch release lists the
// full unit mix, so the dual-key question now has a sourced answer ("no")
// instead of "not confirmed", and the page leads with balance units.
test('Thomson Reserve answers dual-key intent from the official unit mix', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'thomson-reserve');
  const html = pageFor(project);

  assert.equal(project.status, 'selling');
  assert.equal(project.bookingDate, '2026-10-31');
  assert.equal(project.layoutStatus, undefined);
  assert.ok(project.searchIntent.sourceIds.includes('capitaland-thomson-reserve-launch-release'));
  assert.ok(project.seoTitle.length <= 60);
  assert.ok(project.seoDescription.length <= 155);
  assert.match(html, /<title>Thomson Reserve Balance Units &amp; Unit Mix \| PropertySG<\/title>/);
  assert.match(html, /Does Thomson Reserve have dual-key units\?/);
  assert.match(html, /none is a dual-key layout/);
  assert.match(html, /1,143 of the 1,268 units, or 90\.1%/);
  assert.equal((html.match(/"@type": "FAQPage"/g) || []).length, 1);
  assert.doesNotMatch(html, /Ask Joe to verify dual-key layouts|expected to preview in Q4 2026|Dual-key units are not officially confirmed/);
});

test('Lucerne Grand separates CDL indicative TOP from expected vacant possession', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'lucerne-grand');
  const { completion, launchTimeline } = project;
  const top = launchTimeline.steps.find(({ label }) => label === 'Indicative TOP (CDL)');
  const possession = launchTimeline.steps.find(({ label }) => label === 'Expected vacant possession (CDL)');
  const html = pageFor(project);
  const timeline = html.match(/<section class="project-availability project-timeline[\s\S]*?<\/section>/)?.[0];

  assert.equal(completion.indicativeTop, '2030-Q2');
  assert.equal(completion.expectedVacantPossession, '2031-12-07');
  assert.equal(top.date, completion.indicativeTop);
  assert.equal(possession.date, completion.expectedVacantPossession);
  for (const step of [top, possession]) assert.equal(step.status, 'expected');
  assert.match(top.detail, /as at 1 December 2026.*TOP in Q2 2030/);
  assert.match(possession.detail, /7 December 2031.*expected date of vacant possession/);
  assert.equal(launchTimeline.asOf, completion.asOf);
  const sourceUrls = {
    'cdl-construction-progress': 'https://www.cdlhomes.com.sg/construction/',
    'cdl-lucerne-grand-facts': 'https://www.cdlhomes.com.sg/lucernegrand/floorplans/amp/',
  };
  assert.equal(completion.sourceId, 'cdl-construction-progress');
  const page = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1])).find((schema) => schema['@type'] === 'WebPage');
  assert.equal(page.dateModified, project.verifiedAt);
  assert.equal(completion.asOf, '2026-12-24');
  assert.ok(page.dateModified >= completion.asOf);
  assert.ok(page.citation.includes(sourceUrls[completion.sourceId]));
  for (const [id, url] of Object.entries(sourceUrls)) {
    assert.ok(launchTimeline.sourceIds.includes(id));
    assert.equal(DATA.sources[id].url, url);
    assert.equal(DATA.sources[id].category, 'developer');
    assert.equal(DATA.sources[id].checkedAt, completion.asOf);
    assert.ok(timeline.includes(`href="${url}"`));
  }
  assert.match(timeline, /<span class="project-timeline-tbc">Q2 2030<\/span>/);
  assert.match(timeline, /<time datetime="2031-12-07">7 Dec 2031<\/time>/);
  assert.match(html, /<div class="project-stat-label">Indicative TOP<\/div><div class="project-stat-value">Q2 2030<\/div>/);
  assert.match(html, /Indicative TOP: Q2 2030\. Expected vacant possession: 7 Dec 2031\. Source: <a href="https:\/\/www\.cdlhomes\.com\.sg\/construction\/"/);
  assert.match(html, /Estimated dates are subject to change/);
  assert.doesNotMatch(html, /2031-12-06|6 Dec(?:ember)? 2031|Expected TOP \(ERA listing\)|Expected completion \(TOP\):/);
  assert.doesNotMatch(timeline, /Not announced|Completion and remaining unit details|are not published here/);
});

test('regeneration uses developer milestones ahead of the ERA snapshot', () => {
  const project = structuredClone(DATA.projects.find(({ slug }) => slug === 'lucerne-grand'));
  project.completion.indicativeTop = '2030-Q3';
  project.completion.expectedVacantPossession = '2031-12-08';
  const refreshed = refreshExistingPage(pageFor(project), project);
  assert.match(refreshed, /<div class="project-stat-label">Indicative TOP<\/div><div class="project-stat-value">Q3 2030<\/div>/);
  assert.match(refreshed, /Indicative TOP: Q3 2030\. Expected vacant possession: 8 Dec 2031/);
  assert.doesNotMatch(refreshed, /Expected completion \(TOP\):|6 Dec(?:ember)? 2031/);
});

test('Lucerne Grand describes conditional live availability without freezing current inventory', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'lucerne-grand');
  const html = pageFor(project);
  const timeline = html.match(/<section class="project-availability project-timeline[\s\S]*?<\/section>/)?.[0];
  const unitmix = html.match(/<section class="project-unitmix[\s\S]*?<\/section>/)?.[0];

  assert.match(timeline, /Indicative prices and availability load in the unit-mix table when ERA's figures pass checks/);
  assert.match(timeline, /otherwise, ask Joe for the current unit list/);
  assert.match(unitmix, /data-project-live data-slug="lucerne-grand"/);
  assert.match(unitmix, /data-unit-type=/);
  assert.match(unitmix, /data-live-summary hidden><\/div>/);
  assert.doesNotMatch(unitmix, /data-live(?:-total)?="/, 'keep conditional figures out of the static table');
  for (const field of ['priceFrom', 'averagePsf', 'soldPercent']) assert.equal(project[field].value, null);
  assert.doesNotMatch(html, /Final pricing, layouts and launch timing must be confirmed/);
  assert.match(html, /Current unit prices, layouts and availability must be confirmed/);
});

test('Keppel Bay Plot 6 answers launch and project-status intent from current primary evidence', () => {
  const project = DATA.projects.find(({ slug }) => slug === 'keppel-bay-plot-6');
  const html = pageFor(project);
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const faq = schemas.find((schema) => schema['@type'] === 'FAQPage');

  assert.equal(project.unitCount, 84);
  assert.equal(project.launchWindow, null, 'Keppel has announced no date; 2H 2026 guidance has lapsed');
  assert.equal(project.searchIntent.state, 'pre-launch');
  assert.ok(project.seoTitle.length <= 60);
  assert.ok(project.seoDescription.length <= 155);
  assert.match(html, /<title>Keppel Bay Plot 6 Launch &amp; Project Status \| PropertySG<\/title>/);
  assert.match(html, /Keppel Bay Plot 6 launch, units and project status/);
  assert.match(html, /latest annual-report property schedule proposes 84 units/);
  assert.match(html, /older PropNex launch pipeline lists 86/);
  assert.match(html, /intended to launch in the second half of 2026/);
  assert.doesNotMatch(html, /Provisional launch window|Expected Q4 2026/);
  assert.match(html, /No verified developer price list, floor plan, showflat date or booking date/);
  assert.match(html, /The Island Residence and Oceania at Keppel Bay[\s\S]*unconfirmed marketing names/);
  assert.match(html, /WhatsApp for launch updates/);
  assert.ok(faq, 'missing Keppel Bay FAQPage schema');
  assert.equal(faq.mainEntity.length, 5);
  for (const { name, acceptedAnswer } of faq.mainEntity) {
    assert.ok(html.includes(name), `FAQ question is not visible: ${name}`);
    assert.ok(html.includes(acceptedAnswer.text), `FAQ answer is not visible: ${name}`);
  }
  assert.match(html, /keppel-ltd-2025-major-properties\.pdf/);
  assert.doesNotMatch(html, /<div class="project-stat-value">86<\/div>/);
});

test('refreshed pages retain lead forms, tracking and existing media', () => {
  for (const slug of REFRESHED_SLUGS) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    assert.match(html, /id="projectForm"/);
    assert.match(html, /\/assets\/conversion-tracking\.js/);
    assert.match(html, /class="project-tour-wrap/);
    assert.doesNotMatch(html, /before public launch|VIP preview|VVIP preview/i);
  }
});

// The submit-lead function rejects anything missing full_name / mobile_number with a
// 400, and the page then tells the visitor to start over on WhatsApp. That shipped
// once already: the handler sent name/phone, so every enquiry from a project page was
// dropped. Assert the wire contract, not just that a form element exists.
test('project enquiry handler sends the field names submit-lead requires', () => {
  const handler = read('new-launches/project-page-form.js');
  for (const field of ['lead_type', 'full_name', 'mobile_number', 'source_site']) {
    assert.match(handler, new RegExp(`\\b${field}:`), `payload is missing ${field}`);
  }
  // The server ignores these, so sending them means the real field is absent.
  assert.doesNotMatch(handler, /^\s*name:/m, 'payload sends name; submit-lead wants full_name');
  assert.doesNotMatch(handler, /^\s*phone:/m, 'payload sends phone; submit-lead wants mobile_number');
});

// submit-lead.js silently discards anything under its time-on-form floor — it still
// returns HTTP 200 (deliberately, so bots can't tell), which project-page-form.js reads
// as success and shows "Enquiry received." If the shared handler's own client-side gate
// ever allows a submit sooner than the server's floor, a real visitor who fills the form
// in that gap gets told they succeeded while the lead is dropped on the floor. Assert the
// client never opens that window, whatever either threshold is set to.
test("project-page-form.js never lets a submit through before submit-lead.js's time-on-form floor", () => {
  const server = read('netlify/functions/submit-lead.js');
  const serverFloor = server.match(/tOnForm\s*<\s*(\d+)/);
  assert.ok(serverFloor, 'could not find the server time-on-form floor to compare against');

  const client = read('new-launches/project-page-form.js');
  const clientGate = client.match(/jtWaitForSpamFloor\(form,\s*loadedAt,\s*(\d+)/);
  assert.ok(clientGate, 'could not find the queued client time-on-form gate');

  assert.ok(
    Number(clientGate[1]) >= Number(serverFloor[1]),
    `client allows submit at ${clientGate[1]}ms but the server floor is ${serverFloor[1]}ms — ` +
      'a real submission in that gap gets shown "Enquiry received" while the lead is silently dropped',
  );
});

test('shared project form exposes persistent validation and an announced, focused success state', () => {
  const client = read('new-launches/project-page-form.js');
  const validation = client.indexOf('jtValidateLeadForm(form');
  const wait = client.indexOf('jtWaitForSpamFloor(form,loadedAt,3000');
  assert.ok(validation !== -1, 'shared project form persistent validation helper missing');
  assert.ok(wait > validation, 'shared project form waits before validating');
  assert.match(client, /class="pf-success" role="status" aria-live="polite"/);
  assert.match(client, /<h3 tabindex="-1">Enquiry received\.<\/h3>/);
  assert.match(client, /successHeading\.focus\(\)/);
});

test('the project contact bar leaves the focused field in view on a phone', () => {
  const js = read('new-launches/new-launches.js');
  const start = js.indexOf('var contactBar = ');
  assert.ok(start >= 0);
  const block = js.slice(start, js.indexOf('// Scroll reveal', start));
  let focus, frame;
  const bar = { offsetHeight: 80, getBoundingClientRect: () => ({ top: 488 }) };
  const form = { addEventListener(event, fn) { assert.equal(event, 'focusin'); focus = fn; } };
  const document = {
    querySelector: selector => ({ '.nl-mobile-cta': bar, 'form#projectForm': form })[selector],
  };
  const calls = [];
  const window = { innerHeight: 568, scrollBy({top, behavior}) { calls.push([top, behavior]); } };
  vm.runInNewContext(block, { document, window, requestAnimationFrame: fn => { frame = fn; } });
  function visit(top, current = true) {
    const target = { getBoundingClientRect: () => ({ top, bottom: top + 48, height: 48 }) };
    document.activeElement = current ? target : null;
    focus({ target });
    frame();
  }
  visit(461.5);
  assert.deepEqual(calls, [[30, 'instant']]);
  visit(440); // Fully visible
  visit(542, false); // Focus moved before the frame ran
  visit(620); // Outside the viewport
  bar.offsetHeight = 0;
  visit(461); // Desktop
  assert.equal(calls.length, 1);
});

test('floating project buttons leave the gallery, alternatives and nearby resale links clear', () => {
  const js = read('new-launches/new-launches.js');
  const block = js.slice(js.indexOf('function keepLinksClear('), js.indexOf('var enquiryCard = '));
  const callbacks = new Map();
  const classes = new Set();
  const document = {
    querySelector(selector) { return selector; },
    body: { classList: { toggle(name, flag) { if (flag) classes.add(name); else classes.delete(name); } } },
  };
  class IntersectionObserver {
    constructor(fn) { this.callback = fn; }
    observe(element) { callbacks.set(element, this.callback); }
  }
  vm.runInNewContext(block, { document, toTop: null, IntersectionObserver });
  assert.equal(callbacks.size, 0);
  vm.runInNewContext(block, { document, toTop: {}, IntersectionObserver });
  callbacks.get('.project-related')([{isIntersecting:false}, {isIntersecting:true}]);
  callbacks.get('.project-gallery-wrap')([{isIntersecting:true}]);
  assert.deepEqual([...classes], ['nl-related-visible', 'nl-gallery-visible']);
  callbacks.get('.project-related')([{isIntersecting:false}]);
  assert.deepEqual([...classes], ['nl-gallery-visible']);
  callbacks.get('.project-gallery-wrap')([{isIntersecting:false}]);
  assert.equal(classes.size, 0);
  const css = read('new-launches/new-launches.css');
  assert.match(css, /:is\(\.nl-related-visible,\.nl-gallery-visible\) \.nl-to-top:not\(:focus-visible\)\{visibility:hidden;pointer-events:none\}/);
  assert.match(css, /@media\(min-width:641px\)\{\s*body:has\(\.nl-wa-float\) \.project-related\{padding-inline:96px\}/);
});

// Project pages submit through one of two handlers: the shared project-page-form.js,
// or an inline script on the hand-built pages. Both must satisfy the same contract,
// so resolve whichever a page uses and assert against that.
test('floating project controls leave the enquiry card clear while it is on screen', () => {
  const js = read('new-launches/new-launches.js');
  const block = js.slice(js.indexOf('var enquiryCard = '), js.indexOf('var io = new IntersectionObserver'));
  const card = {};
  let callback, hidden;
  const document = {
    querySelector(selector) { return selector === '.project-form-card' ? card : null; },
    body: { classList: { toggle(name, flag) { assert.equal(name, 'nl-enquiry-visible'); hidden = flag; } } },
  };
  class IntersectionObserver {
    constructor(fn) { callback = fn; }
    observe(element) { assert.equal(element, card); }
  }
  vm.runInNewContext(block, { document, toTop: {}, IntersectionObserver });
  callback([{isIntersecting:false}, {isIntersecting:true}]);
  assert.equal(hidden, true);
  callback([{isIntersecting:false}]);
  assert.equal(hidden, false);
  assert.match(read('new-launches/new-launches.css'), /\.nl-enquiry-visible \.nl-to-top,\.nl-enquiry-visible \.nl-wa-float\{visibility:hidden;pointer-events:none\}/);
});

test('each project offers direct contact before any personal fields become usable', () => {
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find(item => item.slug === slug);
    const html = pageFor(project);
    const form = html.match(/<form\b[^>]*id="projectForm"[\s\S]*?<\/form>/)?.[0];
    assert.ok(form, slug);
    assert.match(form, /^<form [^>]*method="post"[^>]*>\s*<fieldset disabled hidden>/, slug);
    const [fields, fallback] = form.split('</fieldset>');
    const labels = [...fields.matchAll(/<label class="(?:project-pilot|pf)-field"><span>([^<]+)<\/span><(?:input|select) [^>]*name="([^"]+)"[^>]*required[^>]*>/g)];
    assert.deepEqual(labels.map(m => [m[1], m[2]]), [
      ['Your name', 'name'], ['Phone number', 'phone'], ['Email address', 'email'], ['Bedroom preference', 'interest'],
    ], slug);
    assert.match(fields, /href="\/privacy-policy.html"/, slug);
    assert.match(fields, /<button type="submit">/, slug);
    assert.match(fields, /class="pf-hp" aria-hidden="true"/, slug);
    assert.doesNotMatch(fallback, /<input|<select|<button|<noscript/, slug);
    assert.match(fallback, /<div class="pf-direct">/, slug);
    assert.match(fallback, /href="tel:\+6581881488"/, slug);
    const link = fallback.match(/href="(https:\/\/wa\.me\/6581881488\?text=[^"]+)"/)?.[1];
    assert.ok(link, slug);
    assert.equal(new URL(link).searchParams.get('text'), `Hi Joe, I have a question about ${project.name}.`, slug);
  }
});

test('generated pages recognise local and international numbers before submission', () => {
  for (const slug of MANIFEST.slugs) {
    const html = pageFor(DATA.projects.find(item => item.slug === slug));
    if (!html.includes('project-page-form.js')) continue;
    const pattern = html.match(/<input type="tel" name="phone" [^>]*pattern="([^"]+)"/)?.[1];
    assert.ok(pattern, slug);
    const phone = new RegExp(`^(?:${pattern})$`, 'v');
    for (const number of ['9123 4567', '+65 6123-4567', ' 81234567 ', '+60 12-345-6789', '+44 7700 900123']) {
      assert.match(number, phone, slug);
    }
    for (const number of [' ', '123', '11234567', '+65 1234 5678', '+65 9123 45678', '+1 123', 'a91234567']) {
      assert.doesNotMatch(number, phone, slug);
    }
  }
});

test('every project page with an enquiry form satisfies the submit-lead contract', () => {
  const shared = read('new-launches/project-page-form.js');
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    if (!/id="projectForm"/.test(html)) continue;
    const handler = html.includes('project-page-form.js') ? shared : html;
    for (const field of ['full_name', 'mobile_number', 'lead_type']) {
      assert.ok(handler.includes(field), `${slug}: enquiry payload is missing ${field}`);
    }
    // Without the helper the page sends no reCAPTCHA token, so every lead is flagged
    // review-required and lands on the free-form WhatsApp path that fails outside a
    // 24-hour session window.
    assert.match(html, /recaptcha-helper\.js/, `${slug}: recaptcha helper not loaded`);
  }
});

test('Dunearn House regeneration preserves Joe’s approved risk and each project’s own district', () => {
  const project = DATA.projects.find(row => row.slug === 'dunearn-house');
  const html = pageFor(project);
  const risk = CONTENT[project.slug].risk;
  const take = html.match(/<section class="project-take[\s\S]*?<\/section>/)[0];
  assert.match(take, /data-approval="approved"/);
  assert.ok(take.includes(risk));
  assert.doesNotMatch(html.replace(risk, ''), /\bfreehold\b/i);
  assert.doesNotMatch(html, /without a 99-year leasehold/);
  assert.doesNotMatch(html.split('<section class="project-related')[0], /\bD10\b/i);
  assert.match(html, /"addressRegion": "D11"/);
  assert.match(html, /"value": "99-year leasehold"/);
  assert.match(html, /amberwood-at-holland\.html" class="project-related-card">.*D10 · CCR.*Amberwood at Holland/);
  assert.equal(refreshExistingPage(html, project), html);
});

test('project citations match the visible fact review sources', () => {
  for (const project of DATA.projects.filter(row => row.factsReview)) {
    const html = pageFor(project);
    const sources = html.match(/<div class="project-source-list"[\s\S]*?<\/section>/)[0];
    const page = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1])).find(schema => schema['@type'] === 'WebPage');
    const facts = project.factsReview.sources.map(({ sourceId }) => DATA.sources[sourceId].url);
    const sales = [
      DATA.sources[project.salesPosition.sourceId].url,
      'https://eservice.ura.gov.sg/property-market-information/pmiResidentialDeveloperSalesPrice',
    ];
    assert.deepEqual(page.citation, [...facts, ...sales]);
    const report = html.match(/<section class="project-availability project-sales"[\s\S]*?<\/section>/)[0];
    for (const url of facts) assert.ok(sources.includes(`href="${url}"`), url);
    for (const url of sales) assert.ok(report.includes(`href="${url}"`), url);
  }
});

test('Dunearn House tour enquiries stay outside the clipped video frame after regeneration', () => {
  const project = DATA.projects.find(row => row.slug === 'dunearn-house');
  const html = pageFor(project);
  const tour = page => page.match(/<section class="project-tour-wrap[\s\S]*?<\/section>/)[0];
  const section = tour(html);
  assert.equal(tour(refreshExistingPage(html, project)), section);
  assert.doesNotMatch(section, /project-tour-frame|project-tour-placeholder|<iframe/);
  assert.doesNotMatch(html, /ready on request|within 10 minutes/);
  assert.match(section, /href="#projectForm"/);
  assert.match(html, /<form id="projectForm"/);
  const whatsapp = new URL(section.match(/href="(https:\/\/wa\.me\/[^"]+)"/)[1]);
  assert.equal(whatsapp.pathname, '/6581881488');
  assert.match(whatsapp.searchParams.get('text'), /virtual tour of Dunearn House/i);

  const css = read('new-launches/new-launches.css');
  for (const selector of ['.project-tour-request', '.project-tour-actions']) {
    assert.ok(section.includes(`class="${selector.slice(1)}"`));
    const rule = css.split(`\n${selector}{`)[1].split('}')[0];
    assert.match(rule, /flex-wrap:wrap/);
    assert.doesNotMatch(rule, /position:absolute|aspect-ratio|(?:^|;)height:|overflow:hidden/);
  }
});

test('Dunearn House separates launch averages, current prices, TOP and handover', () => {
  const project = DATA.projects.find(row => row.slug === 'dunearn-house');
  const html = pageFor(project);
  const aside = html.split('aria-labelledby="sales-dunearn-house">')[1].split('</aside>')[0];
  const fact = 'On 26 Jul 2026, Frasers Property reported that 212 of 380 homes at Dunearn House sold over the launch weekend at an average of S$3,140 per sq ft.';
  assert.ok(aside.includes(fact));
  assert.ok(aside.includes(DATA.sources[project.launchWeekend.sourceId].url));
  assert.match(aside, /614 sq ft Premium adds 87 sq ft.*527 sq ft.*657–678 sq ft.*43–64 sq ft/);
  assert.match(aside, /href="#projectForm" data-lead="interest"/);
  assert.doesNotMatch(aside, /median|data-live|units left/);
  assert.match(html, /href="#sales-dunearn-house"/);
  assert.match(html, /"streetAddress": "760, 762, 766, 768 and 770 Dunearn Road"/);
  assert.match(html, /99-year lease began on 30 September 2025/);
  assert.match(html, /vacant possession on 31 Dec 2030.*\(TOP\) in Q4 2030/);
  assert.match(html, /data-live-status>Current prices and remaining units are unconfirmed/);
  assert.doesNotMatch(html, /30 Dec 2030|"@type": "Offer"|168 (?:units|homes) (?:left|available)/);
  for (const field of ['priceFrom', 'averagePsf', 'soldPercent']) assert.equal(project[field].value, null);
  assert.ok(projectFaqEntries(project).find(([q]) => q.startsWith('What is the price'))[1].startsWith(fact));
  for (const status of ['sold-out', 'upcoming']) {
    assert.ok(!JSON.stringify(projectFaqEntries({ ...project, status })).includes(fact));
  }
});

test('manifest project URLs are discoverable in the sitemap', () => {
  const sitemap = read('sitemap.xml');
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    assert.ok(sitemap.includes(`<loc>${project.canonicalUrl}</loc>`), `${slug}: sitemap URL missing`);
  }
});

test('the verified Former Thomson View alias redirects to Thomson Reserve', () => {
  if (!MANIFEST.slugs.includes('thomson-reserve')) return;
  const redirects = read('_redirects');
  assert.match(
    redirects,
    /^\/new-launches\/former-thomson-view\.html \/new-launches\/thomson-reserve\.html 301!$/m,
  );
});

test('the Former Pastoral View alias redirects permanently to The Serra Residences', () => {
  const redirects = read('_redirects');
  assert.match(
    redirects,
    /^\/new-launches\/former-pastoral-view\.html \/new-launches\/the-serra-residences\.html 301!$/m,
  );
  const sitemap = read('sitemap.xml');
  assert.doesNotMatch(sitemap, /<loc>https:\/\/joetay\.com\/new-launches\/former-pastoral-view\.html<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/joetay\.com\/new-launches\/the-serra-residences\.html<\/loc>/);
});

test('superseded and excluded legacy URLs are absent from the sitemap', () => {
  const sitemap = read('sitemap.xml');
  for (const review of DATA.legacyReview.filter(({ disposition }) => disposition !== 'retained')) {
    assert.doesNotMatch(
      sitemap,
      new RegExp(`<loc>https://joetay\\.com/new-launches/${review.slug}\\.html</loc>`),
      `${review.slug}: stale sitemap URL`,
    );
  }
});

test('sold-out pages contain no active-sale language and link three active alternatives', () => {
  for (const project of DATA.projects.filter(({ status }) => status === 'sold-out')) {
    const html = pageFor(project);
    assert.match(html, />Sold out</);
    assert.match(html, /check the original launch details or compare similar homes/);
    assert.match(html, /<button type="submit">Send enquiry →<\/button>/);
    assert.doesNotMatch(html, /Registration open|VVIP|VIP preview|price list|latest (?:available )?unit list|current unit availability/i);
    const links = [...html.matchAll(/class="project-related-card"[^>]*href="([^"]+)"|href="([^"]+)" class="project-related-card"/g)]
      .map((match) => match[1] || match[2]);
    assert.equal(links.length, 3);
    for (const href of links) {
      const related = DATA.projects.find(({ canonicalUrl }) => new URL(canonicalUrl).pathname === href);
      assert.ok(related, `${project.slug}: unknown related link ${href}`);
      assert.notEqual(related.status, 'sold-out', `${project.slug}: sold-out related project`);
    }
  }
});

test('every 2026 inventory record has a canonical project page', () => {
  const inventory = DATA.projects.filter((project) => project.inventoryYear === 2026);
  for (const project of inventory) {
    assert.ok(MANIFEST.slugs.includes(project.slug), `${project.slug}: missing from manifest`);
    assert.ok(fs.existsSync(path.join(ROOT, new URL(project.canonicalUrl).pathname)), `${project.slug}: canonical page missing`);
  }
});

test('every retained legacy record has a canonical project page', () => {
  for (const review of DATA.legacyReview.filter(({ disposition }) => disposition === 'retained')) {
    const project = DATA.projects.find(({ slug }) => slug === review.slug);
    assert.ok(project, `${review.slug}: retained record missing`);
    assert.ok(MANIFEST.slugs.includes(project.slug), `${review.slug}: missing from manifest`);
    assert.ok(fs.existsSync(path.join(ROOT, new URL(project.canonicalUrl).pathname)), `${review.slug}: canonical page missing`);
  }
});

// 7 Sep 2026 audit: 23 of 26 launch pages carried no FAQPage at all. Every
// launch page now ships exactly one, built only from verified projects.json
// fields, and every question and answer must be visible on the page.
// JOE-461: five hand-built pages (dunearn-house, narra-residences,
// newport-residences, river-modern, vela-bay) put id="main" on the hero and had
// no <main>, so screen readers had no main landmark and the shared dark theme's
// main-scoped text colours missed them. Every page now wraps hero to disclaimer.
test('every launch page has one main landmark around its content', () => {
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    assert.equal((html.match(/<main[\s>]/g) || []).length, 1, `${slug}: expected exactly one <main>`);
    assert.equal((html.match(/id="main"/g) || []).length, 1, `${slug}: the skip-link target must be unique`);
    const open = html.indexOf('<main id="main" tabindex="-1">');
    const close = html.indexOf('</main>');
    assert.ok(open !== -1 && close > open, `${slug}: <main id="main"> is missing or unclosed`);
    for (const marker of ['<section class="project-hero', '<section class="project-disclaimer">']) {
      const at = html.indexOf(marker);
      assert.ok(at > open && at < close, `${slug}: ${marker} sits outside <main>`);
    }
    assert.ok(html.indexOf('<footer class="nl-footer">') > close, `${slug}: footer should follow </main>`);
  }
});

test('every launch page ships exactly one FAQPage whose Q&A is visible', () => {
  const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((m) => JSON.parse(m[1]));
    const faqs = schemas.filter((schema) => schema['@type'] === 'FAQPage');
    assert.equal(faqs.length, 1, `${slug}: expected exactly one FAQPage, found ${faqs.length}`);
    assert.ok(faqs[0].mainEntity.length >= 3, `${slug}: FAQ too thin`);
    const visible = decode(html);
    for (const entry of faqs[0].mainEntity) {
      assert.ok(visible.includes(`<h3>${entry.name}</h3>`), `${slug}: question not visible: ${entry.name}`);
      assert.ok(visible.includes(`<p>${entry.acceptedAnswer.text}</p>`), `${slug}: answer not visible: ${entry.name}`);
      assert.doesNotMatch(entry.acceptedAnswer.text, /\bestimated at\b|\bapproximately \$/i, `${slug}: answers must not estimate figures`);
    }
  }
});

test('selling projects do not describe the launch as provisional or expected', () => {
  const index = read('new-launches/index.html');
  for (const project of DATA.projects) {
    if (project.status !== 'selling') continue;
    const html = pageFor(project);
    assert.doesNotMatch(html, /Provisional launch window|Expected launch/, `${project.slug}: selling page still hedges the launch`);
    const card = index.split(`href="/new-launches/${project.slug}.html" class="nl-card"`)[1]?.split('</a>')[0];
    assert.ok(card, `${project.slug}: missing directory card`);
    const launch = card.match(/<dt>Launch<\/dt><dd>([\s\S]*?)<\/dd>/)?.[1].replace(/<[^>]+>/g, '');
    assert.ok(launch, `${project.slug}: missing launch details`);
    assert.doesNotMatch(launch, /^(Expected|Provisional)/, `${project.slug}: catalog says "${launch}"`);
    if (!project.previewDate && !project.bookingDate && project.launchWindow) {
      assert.match(launch, /^Launched /, `${project.slug}: catalog should record the launch as happened`);
      assert.match(html, /Launched /, `${project.slug}: page should record the launch as happened`);
    }
  }
});

test('confirmed launch dates are not described as still unconfirmed', () => {
  // No live project is upcoming with confirmed dates once The Serra launched
  // (16 Oct 2026), so render The Serra as it stood before launch: upcoming,
  // preview and booking dates set, and no hand-written assessment copy.
  const serra = DATA.projects.find(({ slug }) => slug === 'the-serra-residences');
  const dated = { ...serra, slug: 'fixture-dated-upcoming', status: 'upcoming' };
  const availability = projectFaqEntries(dated).find(([question]) => question.startsWith('Is '))[1];
  assert.match(availability, /Preview 2 Oct 2026 · Booking 16 Oct 2026/);
  assert.doesNotMatch(availability, /once the developer confirms them/);
  const take = takeSection(dated);
  assert.match(take, /confirmed the launch timing: Preview 2 Oct 2026 · Booking 16 Oct 2026/);
  assert.doesNotMatch(take, /launch timing and sale materials remain subject to release/);

  const hougang = pageFor(DATA.projects.find(({ slug }) => slug === 'hougang-central-residences'));
  assert.match(hougang, /launch timing and sale materials remain subject to release/);
  const chencharu = pageFor(DATA.projects.find(({ slug }) => slug === 'chencharu-close'));
  assert.match(chencharu, /The developer has yet to confirm individual preview and booking dates/);
});

test('Dorset Gardens separates the provisional preview and competing estimates from bookable units', () => {
  const project = DATA.projects.find(p => p.slug === 'dorset-road');
  assert.equal(project.launchWindow, '2027-H1');
  assert.equal(project.previewDate, null);
  assert.equal(project.bookingDate, null);
  const html = pageFor(project);
  const card = read('new-launches/index.html').split('href="/new-launches/dorset-road.html" class="nl-card"')[1].split('</li>')[0];
  assert.ok(card.includes('<dt>Units</dt><dd>about 428</dd>'));
  assert.ok(html.includes('class="project-stat-value">about 428<'));
  assert.ok(html.includes('class="project-factsheet-val">about 428<'));
  const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.equal(nodes.find(n => n['@type'] === 'Residence').numberOfAccommodationUnits, undefined);
  const faq = nodes.find(n => n['@type'] === 'FAQPage').mainEntity;
  const visible = html.split('id="search-intent-dorset-road"')[1].split('</section>')[0];
  for (const entry of faq) assert.ok(visible.includes(entry.acceptedAnswer.text));
  const answers = faq.map(entry => entry.acceptedAnswer.text).join(' ');
  assert.match(answers, /March 2027.*target.*preview.*booking day is still unconfirmed/);
  assert.match(answers, /Singapore Land Group.*about 428.*ERA.*425.*whole development/);
  for (const id of ['era-dorset-gardens', 'singland-dorset-2025']) {
    const url = DATA.sources[id].url;
    assert.ok(visible.includes(url));
    assert.ok(nodes.find(n => n['@type'] === 'WebPage').citation.includes(url));
  }
});

test('upcoming projects keep the precision of the cited launch guidance in timelines and buyer answers', () => {
  for (const [slug, label, section] of [
    ['dorset-road', '1H 2027', 'search-intent'],
    ['upper-thomson-road', '1H 2027', 'search-intent'],
    ['hougang-central-residences', '2H 2027', 'availability'],
    ['chencharu-close', 'March 2027', 'search-intent'],
    ['woodlands-drive-17-ec', 'E-applications 11–27 Dec 2026', 'search-intent'],
  ]) {
    const project = DATA.projects.find(p => p.slug === slug);
    const html = pageFor(project);
    assert.ok(html.includes(label), slug);
    assert.doesNotMatch(html, /Q[24] 2027|datetime="\d{4}-[HQ]/);
    assert.ok(html.includes(`href="#${section}-${slug}"`), slug);
    assert.ok(html.includes(`tabindex="-1" id="${section}-${slug}"`), slug);
    assert.ok(html.includes(`href="#timeline-${slug}"`), slug);
    assert.match(html, /WhatsApp for launch updates/);
    if (slug === 'chencharu-close') assert.match(html, /<time datetime="2027-03">March 2027<\/time>/);
    for (const { question, answer } of project.searchIntent?.faqs ?? []) {
      assert.ok(html.includes(JSON.stringify(question)) && html.includes(JSON.stringify(answer)), question);
    }
  }
  const chinese = read('zh/new-launches/index.html');
  const updated = chinese.match(/<time datetime="([^"]+)">/)[1];
  assert.ok(chinese.includes(`"dateModified": "${updated}"`));
  assert.match(chinese, /chencharu-close\.html.*Gamuda_Financial_Results_Q1FY27\.pdf#page=9">发展商目标为 2027 年 3 月/);
  const hougang = read('new-launches/hougang-central-residences.html');
  assert.match(hougang, /2030 or 2031 as the completion target for the commercial space/);
  assert.match(hougang, /Joint%20Tender\.pdf#page=3/);
  assert.doesNotMatch(hougang, /Not announced<\/span><div><h3>[^<]*completion/);
  assert.match(read('new-launches/new-launches.css'), /,\.project-availability-note a\{text-decoration:underline/);
});

// JOE-448: launch pages are the cluster Google revisits most, but linked no
// town or district price page, so those went uncrawled. Each page now links its
// district's condo page (when one exists) and the town pages mapped to it.
test('every launch page links its district and nearby town resale-price pages', async () => {
  const { townsForDistrict } = await import('../scripts/lib/estate-linking.mjs');
  for (const slug of MANIFEST.slugs) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const html = pageFor(project);
    const related = html.match(/<section class="project-related[\s\S]*?<\/section>/)?.[0] ?? '';
    const line = related.match(/<p class="project-related-prices">Resale prices nearby: ([\s\S]*?)<\/p>/)?.[1];
    assert.ok(line, `${slug}: no nearby resale-price line in the related section`);
    const code = project.district.slice(1).toLowerCase();
    const districtPage = fs.existsSync(path.join(ROOT, 'condo-prices', `d${code}`, 'index.html'));
    if (districtPage) assert.match(line, new RegExp(`<a href="/condo-prices/d${code}/">${project.district} [^<]+ condo resale prices</a>`), `${slug}: district link missing`);
    else assert.doesNotMatch(line, /condo-prices/, `${slug}: links a district page that does not exist`);
    const towns = townsForDistrict(project.district);
    assert.ok(towns.length, `${slug}: ${project.district} maps to no town`);
    for (const town of towns) assert.match(line, new RegExp(`<a href="/hdb-prices/${town}/">[^<]+ HDB resale prices</a>`), `${slug}: ${town} link missing`);
    assert.doesNotMatch(line, /\$|psf/, `${slug}: the line is links only, no prices`);
  }
});

test('residential tables exclude shops and withhold layout counts that disagree with the developer', () => {
  const { projects } = JSON.parse(read('new-launches/era-snapshot.json'));
  for (const project of DATA.projects.filter(p => p.status === 'selling' && projects[p.slug]?.unitTypes.length)) {
    const section = pageFor(project).match(/<section class="project-unitmix[\s\S]*?<\/section>/)[0];
    assert.ok(section.includes('data-home-count="' + project.unitCount + '"'), project.slug);
    assert.doesNotMatch(section, /data-unit-type="Shop[s]?"/i);
    assert.doesNotMatch(pageFor(project), /\bthe the\b/i);
    assert.match(section, /Current prices and remaining units are unconfirmed here/);
    assert.ok(section.indexOf('data-live-status') < section.indexOf('<table'), project.slug);
    assert.match(section, /data-live-summary hidden><\/div>/, project.slug);
    assert.doesNotMatch(section, /data-live-total|\bdata-live[ =>]|units left|available units from|colspan="3"/i, project.slug);
    const columns = section.match(/<thead>.*?<\/thead>/)[0].match(/scope="col"/g).length;
    assert.ok([2, 3].includes(columns));
    for (const [row] of section.matchAll(/<tr[ >].*?<\/tr>/g)) {
      assert.equal(row.match(/<t[hd][ >]/g).length, columns, project.slug);
    }
    assert.match(section, /data-cta-location="launch_unit_mix" data-lead-type="project_enquiry"/);
    assert.match(section, /eservice\.ura\.gov\.sg\/property-market-information\/pmiResidentialDeveloperSalesPrice/);
    const counts = [...section.matchAll(/<tr data-unit-type="[^"]+"><th[^>]*>[^<]+<\/th><td>[^<]+<\/td><td>([\d,]+)<\/td>/g)]
      .map(m => Number(m[1].replaceAll(',', '')));
    const homes = projects[project.slug].unitTypes.filter(r => !/^shops?$/i.test(r.type));
    if (homes.every(r => r.units > 0) && homes.reduce((sum, r) => sum + r.units, 0) === project.unitCount) {
      assert.deepEqual(counts, homes.map(r => r.units), project.slug);
      assert.match(section, /Total homes/);
    } else {
      assert.equal(counts.length, 0);
      assert.doesNotMatch(section, /Total homes/);
      assert.match(section, /layout counts in this snapshot differ/);
    }
  }
});

test('project totals and both catalogues separate residential and commercial units', () => {
  for (const [slug, homes, note] of [
    ['narra-residences', 540, /four shops separately/],
    ['lentor-gardens-residences', 499, /three commercial units separately/],
    ['w-residences-marina-view', 683, /IOI Properties/],
  ]) {
    const project = DATA.projects.find(p => p.slug === slug);
    assert.equal(project.unitCount, homes);
    assert.match(pageFor(project), note);
    for (const file of ['zh/new-launches/index.html', 'insights/new-condo-launches-2026-2027-calendar.html']) {
      const row = read(file).split('href="/new-launches/' + slug + '.html">').find(s => s.startsWith(project.name.split(' - ')[0]));
      const label = file.startsWith('zh/') ? '单位数' : 'Homes';
      assert.ok(row && row.split('</tr>')[0].includes(`data-label="${label}">${homes}</td>`), file + ' ' + slug);
    }
    const card = read('new-launches/index.html').split('data-catalog-item').find(s => s.includes('href="/new-launches/' + slug + '.html"'));
    assert.ok(card?.includes('<dt>Units</dt><dd>' + homes + '</dd>'), slug);
  }
});

test('live-price FAQs describe the table and its fallback without claiming no prices are published', () => {
  for (const slug of ['pinery-residences', 'vela-bay']) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    const faqs = projectFaqEntries(project);
    const price = faqs.find(([question]) => question.startsWith('What is the price'))[1];
    const availability = faqs.find(([question]) => question.startsWith('Is '))[1];
    assert.match(price, /unit-mix table/);
    assert.match(price, /only unit types with confirmed availability/);
    assert.match(price, /Ask for a dated quote/);
    assert.match(availability, /A missing availability figure means the count is unconfirmed/);
    assert.doesNotMatch(price, /No verified price is published/);
    const html = pageFor(project);
    assert.match(html, /data-live-status>Current prices and remaining units are unconfirmed/);
    assert.doesNotMatch(html, /<small>available units (?:from|psf)<\/small>/);
    assert.ok(html.includes(price));
  }
  const unmapped = { ...DATA.projects.find(({ slug }) => slug === 'pinery-residences'), slug: 'no-live-listing' };
  assert.match(projectFaqEntries(unmapped).find(([question]) => question.startsWith('What is the price'))[1], /No verified price is published/);
});

test('buyer comparisons link both ways and distinguish project size from available units', () => {
  const pairs = new Set();
  for (const project of DATA.projects) {
    const note = pageFor(project).match(/data-project-comparison>(.*?)<\/p>/)?.[1];
    if (!note) continue;
    const href = note.match(/href="([^"]+)"/)?.[1];
    const other = DATA.projects.find(p => new URL(p.canonicalUrl).pathname === href);
    assert.ok(other && other.slug !== project.slug, project.slug);
    const reverse = pageFor(other).match(/data-project-comparison>(.*?)<\/p>/)?.[1];
    assert.ok(reverse?.includes('href="' + new URL(project.canonicalUrl).pathname + '"'), other.slug);
    for (const entry of [project, other]) {
      assert.ok(note.includes('(' + entry.unitCount.toLocaleString('en-SG') + ' homes)'), entry.slug);
      if (entry.status === 'sold-out') assert.match(note, /sold-out/);
    }
    pairs.add([project.slug, other.slug].sort().join('/'));
  }
  assert.equal(pairs.size, 10);
});

// Default titles (no seoTitle) name what the page answers, not just "New Launch".
// See titleFor in the generator: the weekly search report of 21 Dec 2026 showed no
// impressions for the selling pages that carried the old "<name> New Launch — D17".
test('default launch titles follow the page status and stay inside the title budget', () => {
  const defaults = DATA.projects.filter((project) => !project.seoTitle);
  assert.ok(defaults.some((project) => project.status === 'selling'));
  assert.ok(defaults.some((project) => project.status === 'sold-out'));
  for (const project of defaults) {
    const title = titleFor(project);
    assert.ok(title.length <= 60, `${project.slug}: ${title.length} chars: "${title}"`);
    assert.ok(title.endsWith(' | PropertySG'), `${project.slug}: "${title}"`);
    if (project.status === 'selling') {
      assert.match(title, /(Unit Types|Units).* & Availability \| PropertySG$/, project.slug);
      // The title promises the unit table and the availability answer, so both must be on the page.
      const html = pageFor(project);
      assert.match(html, /unit types and sizes\./, project.slug);
      assert.match(html, new RegExp(`Is ${project.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} still available\\?`), project.slug);
    }
    if (project.status === 'sold-out') {
      assert.match(title, /Sold Out/, project.slug);
      assert.match(pageFor(project), /Three active alternatives\./, project.slug);
    }
    if (project.status === 'selling' || project.status === 'sold-out') {
      assert.doesNotMatch(title, /New Launch —/, project.slug);
      assert.doesNotMatch(title, /\$|\d{3,}/, `${project.slug}: no prices or counts in a title`);
    }
    const html = pageFor(project);
    assert.ok(html.includes(`<title>${title.replaceAll('&', '&amp;')}</title>`), `${project.slug}: page title is stale`);
  }
});

test('default launch titles fall back to shorter forms, and seoTitle always wins', () => {
  const base = { district: 'D01', status: 'selling' };
  assert.equal(titleFor({ ...base, name: 'Vela Bay' }), 'Vela Bay Unit Types, Sizes & Availability | PropertySG');
  assert.equal(titleFor({ ...base, name: 'W Residences Marina View - Singapore' }), 'W Residences Marina View Units & Availability | PropertySG');
  // A name too long for any form keeps the shortest status form, never "New Launch".
  assert.equal(titleFor({ ...base, name: 'A Very Long Development Name Residences' }), 'A Very Long Development Name Residences Units & Availability | PropertySG');
  assert.equal(titleFor({ ...base, status: 'sold-out', name: 'A Very Long Development Name Residences Two' }), 'A Very Long Development Name Residences Two Sold Out | PropertySG');
  assert.equal(titleFor({ ...base, status: 'sold-out', name: 'Tengah Garden Residences' }), 'Tengah Garden Residences Sold Out | PropertySG');
  assert.equal(titleFor({ ...base, status: 'upcoming', name: 'Somewhere' }), 'Somewhere New Launch — D01 | PropertySG');
  assert.equal(titleFor({ ...base, name: 'Vela Bay', seoTitle: 'Custom | PropertySG' }), 'Custom | PropertySG');
});

test('Wynwood Grand distinguishes ballot results, booking and applications without a queue number', () => {
  const project = DATA.projects.find(p => p.slug === 'woodlands-drive-17-ec');
  const html = pageFor(project);
  const hero = html.split('id="page-hero-title"')[1].split('</section>')[0];
  assert.match(hero, /ended on 27 Dec 2026.*14 Jan 2027.*16 Jan 2027/);
  assert.match(hero, /Announced 9 Dec 2026 · 3 bedrooms from \$1,478,000/);
  assert.match(hero, /href="#search-intent-woodlands-drive-17-ec">Ballot and booking/);
  assert.match(html, /<time datetime="2027-01-14">14 Jan 2027<\/time>.*Ballot results/);
  const faq = html.split('id="search-intent-woodlands-drive-17-ec"')[1].split('</section>')[0];
  assert.match(faq, /14 January 2027.*Letter of Acknowledgement.*queue number and booking time/);
  assert.match(faq, /Applications for the ballot closed on 27 December 2026/);
  assert.match(faq, /after all ballot queues have cleared.*if units remain/);
  assert.match(faq, /www\.cdlhomes\.com\.sg\/wynwoodgrand\/downloads\/eligibility\.pdf#page=3/);
  assert.match(faq.split('<article>')[0], /developer’s ballot guide \(PDF, page 3\)/);
  // At 200% text size, “Acknowledgement” used to widen every card in the grid.
  assert.match(read('new-launches/new-launches.css'), /\.project-availability-inner\{[^}]*overflow-wrap:anywhere/);
  assert.doesNotMatch(html, /can apply online from|E-applications run from|e-applications close on|layouts have not been released|Ask for confirmed launch dates/);
  assert.doesNotMatch(html, /href="https:\/\/www\.cdlhomes\.com\.sg\/wynwoodgrand\/results/);
  assert.ok(project.seoTitle.length <= 60 && project.seoDescription.length <= 155);
});

test('Wynwood Grand links the eight published floor plans to dated starting prices without claiming availability', () => {
  const project = DATA.projects.find(p => p.slug === 'woodlands-drive-17-ec');
  const html = pageFor(project);
  const unit = html.split('aria-labelledby="unitmix-woodlands-drive-17-ec"')[1].split('</section>')[0];
  for (const id of [project.launchLayouts.priceSource, project.launchLayouts.planSource, project.searchIntent.ballotSource]) {
    assert.equal(DATA.sources[id].category, 'developer');
    assert.ok(project.launchTimeline.sourceIds.includes(id), id);
  }
  assert.equal(project.launchLayouts.announced, '2026-12-09');
  assert.deepEqual(project.launchLayouts.rows.map(row => row.bedrooms), [3, 4, 5]);
  assert.match(html, /href="#unitmix-woodlands-drive-17-ec">Prices and floor plans/);
  assert.match(unit, /www\.cdlhomes\.com\.sg\/wynwoodgrand\/floorplans\//);
  assert.match(unit, /9 Dec 2026/);
  assert.match(unit, /href="#projectForm"/);
  const cards = [...unit.matchAll(/<article>(.*?)<\/article>/g)].map(m => stripTags(m[1]));
  assert.equal(cards.length, 3);
  assert.match(cards[0], /3 bedrooms.*\$1,478,000.*829 sq ft.*883.*915/);
  assert.match(cards[1], /4 bedrooms.*\$1,908,000.*1,066 sq ft.*1,076.*1,163.*1,173/);
  assert.match(cards[2], /5 bedrooms.*\$2,348,000.*1,313 sq ft/);
  assert.match(unit, /Check the price and availability of a specific unit/);
  assert.doesNotMatch(html, /data-live="price"|"@type": "Offer"|"priceCurrency"|available units from/i);
  for (const field of ['priceFrom', 'averagePsf', 'soldPercent']) assert.equal(project[field].value, null);
});

test('launch pages carry the December 2026 developer guidance', () => {
  const bySlug = (slug) => DATA.projects.find((p) => p.slug === slug);
  const wynwood = bySlug('woodlands-drive-17-ec');
  assert.deepEqual([wynwood.previewDate, wynwood.bookingDate], ['2026-12-11', '2027-01-16']);
  const html = pageFor(wynwood);
  assert.match(html, /\$1\.478 million/);
  assert.match(html, /cdl\.com\.sg\/newsroom\/cdl-to-launch-wynwood-grand/);
  assert.doesNotMatch(html, /No verified price is published|no preview or booking date has been announced/);
  assert.equal(bySlug('chencharu-close').name, 'Chencharu Central Residences');
  assert.equal(bySlug('upper-thomson-road').unitCount, 596);
  // No upcoming project may still point at a quarter that has ended.
  for (const p of DATA.projects.filter((x) => x.status === 'upcoming')) {
    assert.ok(!p.launchWindow || p.launchWindow >= '2027', `${p.slug}: ${p.launchWindow}`);
  }
});
