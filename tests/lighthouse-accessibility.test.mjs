import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('Lighthouse keeps contrast and accessibility as hard failures', () => {
  const config = JSON.parse(read('.github/lighthouse-config.json'));
  const assertions = config.ci.assert.assertions;

  assert.deepEqual(assertions['categories:accessibility'], [
    'error',
    { minScore: 0.9 },
  ]);
  assert.deepEqual(assertions['color-contrast'], [
    'error',
    { minScore: 0.9 },
  ]);
});

test('external browser findings remain visible without keeping CI permanently red', () => {
  const config = JSON.parse(read('.github/lighthouse-config.json'));
  const assertions = config.ci.assert.assertions;

  for (const audit of [
    'inspector-issues',
    'legacy-javascript-insight',
    'third-party-cookies',
  ]) {
    assert.deepEqual(assertions[audit], ['warn', {}]);
  }
});

test('reduced motion keeps jump links aligned while enlarged text reflows', () => {
  // Even 0.01ms on every element can leave a browser measuring the old text size.
  const pages = [
    'sell/index.html',
    'rent-out/index.html',
    'stamp-duty-calculator/index.html',
    'index.html',
    'valuation.html',
    'insights/hdb-valuation-explained.html',
    'insights/index.html',
    'bto-calculator/index.html',
    'renovation-loan-calculator/index.html',
    'glossary/index.html',
    'new-launches/dunearn-house.html',
    'new-launches/narra-residences.html',
    'new-launches/newport-residences.html',
    'new-launches/river-modern.html',
    'new-launches/vela-bay.html',
    'insights/how-long-to-sell-hdb-singapore-2026.html',
    'insights/how-to-sell-hdb-flat-singapore.html',
    'insights/selling-hdb-after-mop-singapore.html',
    'insights/property-agent-commission-singapore.html',
    'zh/insights/hdb-valuation-explained.html',
  ];
  for (const file of pages) {
    const rule = read(file).match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{([^}]+)\}/,
    )?.[1];
    assert.ok(rule, file);
    assert.match(rule, /transition:\s*none\s*!important/, file);
    assert.match(rule, /scroll-behavior:\s*auto\s*!important/, file);
  }
});

test('honeypots stay out of the accessibility tree and keyboard order', () => {
  for (const file of ['index.html', 'valuation.html']) {
    const html = read(file);
    const honeypot = html.match(
      /<input[^>]+(?:honeypot|val-honey)[^>]*>/,
    )?.[0];

    assert.ok(honeypot, `${file}: missing honeypot`);
    assert.match(honeypot, /tabindex="-1"/);
    assert.match(honeypot, /aria-hidden="true"/);
  }
});

test('visible mobile and cookie labels are included in their accessible names', () => {
  const html = read('index.html');

  assert.match(
    html,
    /class="mb-call" aria-label="Call Joe \+65 8188 1488"/,
  );
  assert.match(
    html,
    /id="cookieDecline" aria-label="No thanks — decline non-essential cookies">No thanks</,
  );
});

test('homepage logo uses its visible text as the accessible name', () => {
  const html = read('index.html');
  const logo = html.match(/<a href="\/" class="jt-sh-logo"([^>]*)>([\s\S]*?)<\/a>/);

  assert.ok(logo, 'missing homepage logo');
  assert.doesNotMatch(logo[1], /aria-label=/);
  assert.match(logo[2], /<span class="jt-mh-logo-name">Joe Tay<\/span>/);
  assert.match(logo[2], /<span class="jt-mh-logo-brand">PropertySG<\/span>/);
});

for (const file of ['calculator/index.html', 'bto-calculator/index.html']) {
  test(`${file}: fonts avoid late swaps that shift content`, () => {
    const html = read(file);
    // Self-hosted since 7 Sep 2026: the calculators keep font-display:optional
    // so a slow font never swaps in after the numbers have painted.
    assert.match(html, /<style data-jt-fonts="optional">/);
    assert.equal((html.match(/font-display:optional/g) || []).length, 2);
    assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  });
}

for (const file of ['bto-calculator/index.html', 'stamp-duty-calculator/index.html']) {
  test(`${file}: inline links remain distinguishable without colour`, () => {
    assert.match(read(file), /\.calc-hero p a,\.calc-disclaimer a\{text-decoration:underline;/);
  });
}

test('valuation footer legal links have a persistent non-colour cue', () => {
  const html = read('valuation.html');
  assert.match(html, /footer > span a\{text-decoration:underline;text-underline-offset:0\.18em\}/);
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  assert.match(footer, /<span>[\s\S]*?<a href="privacy-policy\.html">Privacy Policy<\/a>[\s\S]*?<\/span>/);
});

test('insight cards use semantic list markup without invalid link roles', () => {
  const html = read('insights/index.html');

  // Scope the count to the card list. Counting <li> across the whole document
  // made this fail the moment any other list was added to the page — the shared
  // site footer is a <ul> of section links — which says nothing about whether
  // the insight cards are marked up correctly. Mirrors the glossary test below.
  const list = html.match(
    /<ul class="blog-grid" aria-label="Insight articles">([\s\S]*?)<\/ul>/,
  )?.[1];
  const expectedCards = JSON.parse(read('insights/feed.json')).items.length;

  assert.ok(list, 'missing insight card list');
  assert.equal((list.match(/<li>/g) || []).length, expectedCards);
  assert.equal((list.match(/<\/li>/g) || []).length, expectedCards);
  assert.doesNotMatch(html, /<a[^>]+role="listitem"/);
});

test('glossary quick jumps use semantic list markup without invalid link roles', () => {
  const html = read('glossary/index.html');
  const list = html.match(
    /<ul class="g-toc-grid" aria-label="Glossary table of contents">([\s\S]*?)<\/ul>/,
  )?.[1];

  assert.ok(list, 'missing glossary table-of-contents list');
  // One quick jump per glossary entry, each pointing at a real entry.
  const termIds = [...html.matchAll(/<div class="g-term" id="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(termIds.length >= 18, `expected the glossary entries, found ${termIds.length}`);
  assert.equal((list.match(/<li>/g) || []).length, termIds.length);
  assert.equal((list.match(/<\/li>/g) || []).length, termIds.length);
  assert.deepEqual([...list.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), termIds, 'quick jumps must follow the entries in order');
  assert.doesNotMatch(list, /<a[^>]+role="listitem"/);
});

test('new-launch cards use semantic list markup without invalid link roles', () => {
  const html = read('new-launches/index.html');
  const data = JSON.parse(read('new-launches/projects.json'));
  const activeCount = data.projects.filter(({ status }) => status !== 'sold-out').length;
  const list = html.match(
    /<ul[^>]+id="catalog"[^>]+aria-label="Singapore new launch projects">([\s\S]*?)<\/ul>/,
  )?.[1];

  assert.ok(list, 'missing new-launch project list');
  assert.equal((list.match(/<li class="nl-card-item"/g) || []).length, activeCount);
  assert.equal((list.match(/<\/li>/g) || []).length, activeCount);
  assert.equal((list.match(/class="nl-card"/g) || []).length, activeCount);
  assert.doesNotMatch(list, /<a[^>]+role="listitem"/);
});

test('new-launch catalog controls have explicit labels and live feedback', () => {
  const html = read('new-launches/index.html');
  for (const id of ['nlCatalogSearch', 'nlStatusFilter', 'nlRegionFilter', 'nlTypeFilter', 'nlTenureFilter', 'nlSort']) {
    assert.match(html, new RegExp(`<label[^>]*>[\\s\\S]*?<[^>]+id="${id}"`));
  }
  assert.match(html, /id="nlFilterStatus"[^>]+role="status"[^>]+aria-live="polite"/);
  assert.match(html, /id="nlEmptyState"[^>]+hidden/);
});

test('a CTA nested in the article body keeps its own link and heading styles', () => {
  const css = read('insights/blog.css');
  assert.match(css, /\.article-body \.article-cta h3\{[^}]*margin:0 0 10px/);
  assert.match(css, /\.article-body \.article-cta a,\s*\.article-body \.article-cta a:hover\{[^}]*border-bottom:0/);
  const article = read('insights/singapore-mega-launches-2027.html');
  const bodyStart = article.indexOf('<section class="article-body"');
  const bodyEnd = article.indexOf('</section>', bodyStart);
  const cta = article.indexOf('<div class="article-cta">');
  assert.ok(bodyStart !== -1 && cta > bodyStart && cta < bodyEnd, 'mega-launches CTA should stay in the body, after the Hougang section');
});

test('insights footer links are distinguishable without relying on colour', () => {
  const css = read('insights/blog.css');

  assert.match(
    css,
    /\.blog-footer a\{[^}]*text-decoration:underline[^}]*\}/,
  );
});

test('calculator prose links are underlined without hover in hero, guidance, repayment and resale cash content', () => {
  const html = read('calculator/index.html');

  assert.match(
    html,
    /\.calc-hero p a,\.calc-guide p a,#repaymentPanel p a,#resaleCashPanel p a\{[^}]*text-decoration:underline[^}]*\}/,
  );
  assert.match(html, /a:focus-visible[^{}]*\{[^}]*outline:2px solid[^}]*\}/);
});

test('calculator and insights expose one skip link that appears on focus', () => {
  for (const file of ['calculator/index.html', 'insights/index.html']) {
    const html = read(file);
    const skipLinks =
      html.match(/<a\b(?=[^>]*\bhref="#main")[^>]*>/g) || [];

    assert.equal(skipLinks.length, 1, `${file}: expected one skip link`);
    assert.match(
      html,
      /\.skip-link\{[^}]*left:-9999px[^}]*\}/,
    );
    assert.match(
      html,
      /\.skip-link:focus\{[^}]*left:0[^}]*\}/,
    );
  }
});

test('calculator choice groups retain native keyboard access and visible label focus', () => {
  for (const page of ['bto-calculator', 'stamp-duty-calculator']) {
    const html = read(`${page}/index.html`);
    assert.match(html, /\.calc-count input\{position:absolute;width:1px;height:1px;opacity:0\}/);
    assert.match(html, /\.calc-count input:focus-visible\+label\{outline:3px solid var\(--emerald-aa\);outline-offset:3px\}/);
    assert.doesNotMatch(html, /\.calc-count input\{[^}]*display:none/);
    assert.match(html, /role="radiogroup" aria-labelledby="(?:loanTypeLabel|countLabel)"/);
    for (const [, id] of html.matchAll(/<input type="radio" id="([^"]+)"/g)) {
      assert.ok(html.includes(`for="${id}"`), `missing label for ${id}`);
    }
  }
});

test('HDB inline stamp-duty link is not styled as a white CTA button', () => {
  const html = read('calculator/index.html');
  assert.match(html, /\.calc-cta>a\{[^}]*background:#fff/);
  assert.doesNotMatch(html, /\.calc-cta a(?::hover)?\{/);
  assert.match(html, /\.calc-cta p a\{color:#fff;text-decoration:underline/);
  assert.match(html, /Try the <a href="\/stamp-duty-calculator\/">stamp duty calculator/);
});

test('every insights page exposes exactly one skip link', () => {
  const insightPages = fs
    .readdirSync(path.join(ROOT, 'insights'))
    .filter((file) => file.endsWith('.html'));

  for (const file of insightPages) {
    const html = read(path.join('insights', file));
    const skipLinks =
      html.match(/<a\b(?=[^>]*\bhref="#main")[^>]*>/g) || [];

    assert.equal(skipLinks.length, 1, `${file}: expected one skip link`);
  }
});

// JOE-472: the new-launch Lighthouse audit (newport-residences.html) failed on
// a tour grid without list items, an eagerly loaded full-size map below the
// fold, gallery images a fifth larger than a phone shows, and unminified JS.
test('project pages keep tour lists valid, the map lazy and responsive, and load the built script', () => {
  const dir = path.join(ROOT, 'new-launches');
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.html'))) {
    const html = read(`new-launches/${name}`);
    assert.doesNotMatch(html, /<div class="project-tour-card">/, `${name}: tour card outside a listitem`);
    assert.doesNotMatch(html, /src="new-launches\.js"/, `${name}: load new-launches.min.js`);
    const map = html.match(/<figure class="project-map">\s*<picture>[\s\S]*?<\/picture>/)?.[0];
    if (map) {
      assert.match(map, /srcset="[^"]+-600\.webp 600w, [^"]+\.webp 1200w" sizes="/, `${name}: map srcset`);
      assert.match(map, /loading="lazy"/, `${name}: map must lazy-load`);
      assert.doesNotMatch(map, /fetchpriority/, `${name}: map is below the fold`);
    }
    // The featured tile shares its sm download with the phone hero, so only the rest carry md.
    for (const img of html.matchAll(/class="project-gallery-item" data-gallery-item(?: hidden)?><img [^>]+>/g)) {
      assert.match(img[0], /srcset="[^"]+-md\.webp 720w, [^"]+-sm\.webp 800w" sizes="/, `${name}: gallery srcset`);
    }
  }
});

test('long BTO and CEA headings can wrap on a narrow screen at larger text sizes', () => {
  const about = read('about-joe/index.html');
  const bto = read('bto-calculator/index.html');
  assert.match(about, /\.section h2\{[^}]*overflow-wrap:anywhere/);
  assert.match(about, /@container \(max-width:42rem\)\{\s*\.section :is\(\.cards,\.verify-grid,\.articles\)\{grid-template-columns:1fr/);
  assert.match(bto, /\.calc-faq h2\{[^}]*overflow-wrap:anywhere/);
  assert.match(about, /<h2 id="verify-agent"[^>]*>[^<]*registration/);
  assert.match(bto, /<h2 id="bto-staggered-title">[^<]*downpayment/);
});

test('long district names have flexible space and can move under the district code', () => {
  const html = read('neighbour-prices/index.html');
  assert.match(html, /\.jt-pl-list\{[^}]*minmax\(min\(100%,10\.625rem\),1fr\)/);
  assert.match(html, /\.jt-pl-districts li\{container-type:inline-size/);
  assert.match(html, /\.jt-pl-districts a\{[^}]*grid-template-columns:2\.4em minmax\(0,1fr\)/);
  assert.match(html, /@container \(max-width:10rem\)\{\s*\.jt-pl \.jt-pl-districts a\{grid-template-columns:1fr/);
});

test('the launch search keeps its accessible name and the reset action can take a full row', () => {
  const html = read('new-launches/index.html');
  const control = html.match(/<label class="nl-search-field">([\s\S]*?)<\/label>/)[1];
  assert.match(control, /Search by project, district, developer or location/);
  assert.match(control, /<svg aria-hidden="true"/);
  assert.match(control, /<input id="nlCatalogSearch" type="search" placeholder="Name, D19, EC"/);
  const css = read('new-launches/new-launches.css');
  assert.match(css, /\.nl-catalog-controls-inner\{container-type:inline-size/);
  assert.match(css, /\.nl-filter-fields\{display:flex;flex-wrap:wrap/);
  assert.match(css, /\.nl-filter-fields label\{flex-basis:max\(12rem,30%\)/);
  assert.match(css, /\.nl-reset\{grid-area:3\/1/);
});
