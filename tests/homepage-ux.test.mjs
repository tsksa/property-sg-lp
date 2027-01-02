import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('valuation stays linked without downloading the form on every homepage visit', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<link\b(?=[^>]*\brel="(?:prefetch|preload)")(?=[^>]*\bhref="\/valuation\.html")/i);
  for (const tag of ['header', 'footer']) {
    const section = html.split(`<${tag}`)[1].split(`</${tag}>`)[0];
    assert.match(section, /<a [^>]*href="\/valuation\.html"/, tag);
  }
  assert.match(html, /<link rel="preload" as="image" href="joetay-social-preview-640\.webp"[^>]*fetchpriority="high"/);
});

test('the homepage loads the hidden alert card without blocking the first render', () => {
  const html = read('index.html');
  const scriptEnabled = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  assert.match(scriptEnabled, /<link rel="stylesheet" href="\/assets\/block-alert\.css" media="print" onload="this\.media='all'">/);
  assert.match(html, /<noscript><link rel="stylesheet" href="\/assets\/block-alert\.css"><\/noscript>/);
  assert.match(html, /<script src="\/assets\/block-alert\.js" defer><\/script>/);
  assert.ok(html.indexOf('<script src="/assets/block-alert.js"') < html.indexOf('<script type="module" src="/assets/block-estimate.js"'));
});

test('the homepage loads the below-the-fold motion styles without blocking the first render (S9)', () => {
  const html = read('index.html');
  const scriptEnabled = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  assert.match(scriptEnabled, /<link rel="stylesheet" href="\/assets\/home-motion\.css" media="print" onload="this\.media='all'">/);
  assert.doesNotMatch(scriptEnabled, /<link rel="stylesheet" href="\/assets\/home-motion\.css">/);
  assert.match(html, /<noscript><link rel="stylesheet" href="\/assets\/home-motion\.css"><\/noscript>/);
  // The hero's walkthrough link renders before the deferred sheet arrives, so its rule lives inline.
  const inlineCss = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  assert.match(inlineCss, /\.jte \.hero-walkthrough-link\{[^}]*min-height:44px/);
  assert.doesNotMatch(read('assets/home-motion.css'), /hero-walkthrough-link/);
  assert.ok(html.indexOf('data-home-motion') > html.indexOf('id="main"'), 'motion section stays below the hero');
});

test('the four service links keep their rows while the mobile lookup and fonts load', () => {
  const home = read('index.html');
  const css = home.split('</head>')[0];
  const paths = home.match(/<nav class="hero-paths"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const urls = [...paths.matchAll(/href="([^"]+)"/g)].map(m => m[1].split('?')[0]);
  assert.deepEqual(urls, ['/sell/', '/new-launches/', '/rent-out/', 'https://wa.me/6581881488']);
  assert.match(css, /@media\(max-width:960px\)\{[^}]*\.hero\{align-items:flex-start\}/);
  assert.match(css, /@media\(max-width:960px\)\{\s*\.hero-paths\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.hero-paths a\{[^}]*min-height:44px/);
});

test('homepage contact links fit enlarged text and the newsletter fallback can wrap', () => {
  const css = read('index.html').split('</head>')[0];
  assert.match(css, /\.jt-sh \.jt-sh-logo\{flex-shrink:1;flex-wrap:wrap;row-gap:0\}/);
  assert.doesNotMatch(css, /\.advisor-cta\{[^}]*white-space:nowrap/);
  assert.match(css, /body\.dark-mode \.advisor-cta\{background:var\(--emerald\);color:#04231a\}/);
  assert.match(css, /@media\(scripting:none\)\{\s*\.footer-newsletter-form\{flex-shrink:1;flex-wrap:wrap\}/);
});

test('switching to the consultation form hides the sold-price widget despite its flex layout', () => {
  const html = read('index.html');
  assert.match(html, /#heroEstimate\[hidden\]\{display:none\}/);
  assert.match(html, /\.hero-consult\[hidden\]\{display:none\}/);
});

test('the HDB seller form visibly identifies invalid fields and hides its bot trap from assistive technology', () => {
  const html = read('sell-hdb/singapore/index.html');
  const css = read('sell-hdb/singapore/ads-landing.css');
  assert.match(css, /\.lp-form input\[aria-invalid="true"\],\.lp-form select\[aria-invalid="true"\]\{border-color:#b91c1c\}/);
  const traps = [...html.matchAll(/<div class="lp-hp"([^>]*)>/g)];
  assert.equal(traps.length, 2);
  assert.ok(traps.every(match => match[1].includes('aria-hidden="true"')));
});

// Drive the actual head script through the late stylesheet and font frames.
async function sectionVisit({ hash = '#book', type = 'navigate', top = 500, event, target = true } = {}) {
  const html = read('index.html').split('</head>')[0];
  const script = html.match(/<script data-home-section-link>([\s\S]+?)<\/script>/);
  assert.ok(script);
  const window = new EventTarget();
  window.location = { hash };
  const frames = [];
  const calls = [];
  const section = {
    getBoundingClientRect: () => ({ top }),
    scrollIntoView: ({ block, behavior }) => calls.push([block, behavior]),
  };
  const fonts = Promise.withResolvers();
  runInNewContext(script[1], {
    window, AbortController,
    performance: { getEntriesByType: () => [{ type }] },
    requestAnimationFrame: fn => frames.push(fn),
    document: {
      documentElement: {},
      fonts: { ready: fonts.promise },
      querySelector(selector) {
        assert.equal(selector, '#main > section:target, #next-move-transcript[open] #block-sales-example:target');
        return target ? section : null;
      },
    },
    getComputedStyle: node => node === section ? { scrollMarginTop: '12px' } : { scrollPaddingTop: '88px' },
  });
  window.dispatchEvent(new Event('load'));
  frames.shift()?.();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 0);
  if (event) window.dispatchEvent(new Event(event));
  fonts.resolve();
  await new Promise(resolve => setImmediate(resolve));
  if (hash === '#block-sales-example') {
    frames.shift()?.();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 0, 'give the expanded transcript time to reflow');
  }
  for (const frame of frames) frame();
  return calls;
}

test('fresh homepage links correct a missed section once, after styles and fonts settle', async () => {
  assert.deepEqual(await sectionVisit(), [['start', 'instant']]);
  assert.deepEqual(await sectionVisit({ hash: '#faq', top: -240 }), [['start', 'instant']]);
  assert.deepEqual(await sectionVisit({ hash: '#block-sales-example', top: 830 }), [['start', 'instant']]);
  assert.deepEqual(await sectionVisit({ hash: '#block-sales-example', event: 'wheel' }), []);
  assert.deepEqual(await sectionVisit({ hash: '#block-sales-example', target: false }), []);
  for (const top of [94, 100, 107]) assert.deepEqual(await sectionVisit({ top }), []);
});

test('homepage links respect visitor input, history, and targets outside the main sections', async () => {
  for (const event of ['wheel', 'pointerdown', 'touchstart', 'keydown', 'hashchange', 'pagehide']) {
    assert.deepEqual(await sectionVisit({ event }), [], event);
  }
  for (const opts of [{ type: 'reload' }, { type: 'back_forward' }, { hash: '' }, { target: false }]) {
    assert.deepEqual(await sectionVisit(opts), []);
  }
});

test('the mobile hero keeps the photo and skips the decorative noise filter', () => {
  const html = read('index.html');
  const mobile = [...html.matchAll(/@media\(max-width:768px\)\{([\s\S]*?)\n\}/g)].map(m => m[1]).join('\n');
  assert.match(mobile, /\.hero-grain\{display:none\}/);
  assert.doesNotMatch(mobile, /\.hero-bg\{[^}]*display:none/);
  assert.match(html, /class="hero-bg" role="img" aria-label="[^"]+"/);
});

test('the mobile portrait reserves its full height before loading so booking links stay in view', () => {
  const html = read('index.html');
  assert.match(html, /\.advisor-photo-wrap\{[^}]*aspect-ratio:4\/5/);
  const mobile = html.match(/@media\(max-width:860px\)\{\s*\.advisor\{[\s\S]*?\n\}/)?.[0];
  assert.ok(mobile, 'single-column advisor layout is missing');
  assert.match(mobile, /\.advisor\{[^}]*padding:80px 20px/);
  assert.match(mobile, /\.advisor-photo-wrap\{width:100%;max-width:360px;margin:0 auto;/);
});

test('advisor portrait offers a mobile density step with the original JPEG fallback', () => {
  const html = read('index.html');
  const picture = html.match(/<picture>\s*<source[^>]+joe-tay-propertysg-advisor[\s\S]*?<\/picture>/)?.[0];
  assert.ok(picture, 'advisor picture is missing');
  const source = picture.match(/<source type="image\/webp"[^>]*srcset="([^"]+)"/)[1];
  const candidates = source.split(', ').map(candidate => {
    const [url, descriptor] = candidate.replaceAll('&amp;', '&').split(' ');
    const parsed = new URL(url, 'https://joetay.com');
    assert.equal(parsed.pathname, '/.netlify/images');
    assert.equal(parsed.searchParams.get('url'), '/joe-tay-propertysg-advisor.jpg');
    assert.equal(parsed.searchParams.get('fm'), 'webp');
    assert.equal(parsed.searchParams.get('q'), '60');
    assert.equal(descriptor, `${parsed.searchParams.get('w')}w`);
    return Number(parsed.searchParams.get('w'));
  });
  assert.deepEqual(candidates, [400, 640, 800]);
  assert.match(picture, /<img src="joe-tay-propertysg-advisor.jpg" srcset="joe-tay-propertysg-advisor-400.jpg 400w, joe-tay-propertysg-advisor.jpg 800w"/);
  const sizes = [...picture.matchAll(/sizes="([^"]+)"/g)].map(match => match[1]);
  assert.equal(sizes.length, 2);
  assert.equal(sizes[0], sizes[1]);
  assert.match(sizes[0], /max-width:400px.*100vw - 40px.*max-width:860px.*360px.*425px/);
  assert.match(picture, /loading="lazy" decoding="async" width="800" height="1000"/);
});

test('the newest review leads the band and links to its source', () => {
  const html = read('index.html');

  // Review data used to be mirrored in JSON-LD; that markup was removed
  // (AUDIT.md A2), so the cards themselves are checked.
  const firstCard = html.match(/<div class="testi-card[^"]*" role="listitem" id="([^"]+)">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(firstCard, 'the leading review card needs an id so it can be linked and checked');
  const quote = firstCard[2].match(/<blockquote>"([\s\S]*?)"<\/blockquote>/)?.[1];
  assert.ok(quote && quote.length > 20, 'the leading review card must quote the review');
  assert.match(firstCard[2], /aria-label="5 out of 5 stars"/);
  assert.match(firstCard[2], /href="https:\/\/www\.propertyguru\.com\.sg\/agent\/joe-tay-80979"/);
  const author = firstCard[2].match(/class="testi-author">([^<]+)</)?.[1].trim();
  assert.equal(firstCard[1], `review-${author.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);

  // Newest first, by the dates the cards show.
  const dated = [...html.matchAll(/class="testi-role">[^<]*?(\d{1,2} [A-Z][a-z]{2} \d{4})/g)].map(m => Date.parse(m[1]));
  assert.ok(dated.length >= 2, 'expected dated review cards');
  assert.deepEqual(dated, [...dated].sort((x, y) => y - x), 'reviews must run newest first');

  // The leading card is the featured one, and it is the only one.
  assert.equal((html.match(/testi-card testi-featured/g) || []).length, 1);
  assert.match(firstCard[2], /class="testi-flag">Latest review</);
  assert.match(html, /Joe confirmed the display name Ms Lai/);
  assert.match(html, /\.testi-card\{transform:none!important\}/);
});

test('the homepage uses the shared sticky header and only the footer stays static', () => {
  const homepage = read('index.html');

  assert.match(homepage, /<header class="jt-sh" data-jt-site-header>/);
  assert.doesNotMatch(homepage, /\.site-nav\{|<nav class="site-nav"|id="navBurger"|mobile-nav-open|id="darkToggle"/);
  assert.doesNotMatch(homepage, /(?:^|\n)nav\{position:fixed;/);
  assert.match(homepage, /<nav class="jt-sf" data-jt-site-footer/);

  const footerRule = homepage.match(/\.jt-sf\{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(footerRule, /position\s*:\s*fixed/);
});

test('mobile navigation and the theme toggle come from the shared assets', () => {
  const homepage = read('index.html');

  assert.match(homepage, /<link rel="stylesheet" href="\/assets\/mobile-header\.css" data-jt-mobile-header-assets>/);
  assert.match(homepage, /<script src="\/assets\/mobile-header\.js" defer data-jt-mobile-header-assets><\/script>/);
  assert.match(homepage, /<script src="\/assets\/site-theme\.js"><\/script>/);
  // The hero no longer pads for a fixed nav; the shared header is in flow.
  assert.match(homepage, /\.hero\{[^}]*padding:72px 32px 88px/);
});

test('homepage lead form provides persistent accessible field errors', () => {
  const homepage = read('index.html');

  assert.match(homepage, /<form class="hero-consult" id="heroForm"[^>]*novalidate hidden>/);
  for (const id of ['hero-name-error', 'hero-phone-error', 'hero-proptype-error']) {
    assert.match(homepage, new RegExp(`id="${id}" hidden>`));
  }
  assert.match(homepage, /id="heroValidation" role="alert" aria-live="assertive"/);
  assert.match(homepage, /function renderHeroValidation\(focusFirst=false\)/);
  assert.match(homepage, /setAttribute\('aria-invalid',valid\?'false':'true'\)/);
  assert.match(homepage, /if\(!renderHeroValidation\(true\)\)\{/);
  assert.match(homepage, /jtTrackLeadFormStage\(heroForm,'validation_error'/);
});

test('the hero leads with the sold-prices lookup and keeps the consultation one click away', () => {
  const homepage = read('index.html');
  const card = homepage.match(/<div class="hero-form hero-card" id="heroCard">[\s\S]*?<\/form>\n    <\/div>/)?.[0] ?? '';
  assert.ok(card, 'hero card missing');

  // The postal GET and block link remain available until both modes work.
  assert.match(card, /data-jt-estimate data-context="home"/);
  assert.match(card, /<h2 class="jte-heading" id="heroEstimateTitle">What did flats in your block sell for\?<\/h2>/);
  assert.match(card, /<form class="jte-form" action="\/neighbour-prices\/" method="get"/);
  assert.match(card, /id="heroPostal" name="postal"[^>]*inputmode="numeric"[^>]*autocomplete="postal-code"/);
  assert.ok(card.indexOf('id="heroPostal"') < card.indexOf('id="hero-name"'), 'postal code must come before the name field');
  assert.match(card, /<a [^>]*href="https:\/\/data\.gov\.sg\/datasets\/d_8b84c4ee58e3cfc0ece0d773c8ca6abc\/view"[^>]*>HDB resale data<\/a>/);
  assert.match(card, /data-jte-methods hidden>[\s\S]*type="radio"[^>]+name="heroMethod"[^>]+value="block"[^>]+checked>[\s\S]*type="radio"[^>]+name="heroMethod"[^>]+value="postal"/);
  const lookup = card.match(/<form class="jte-form"[\s\S]*?<\/form>/)[0];
  assert.match(lookup, /id="heroBlockFields" data-jte-fields="block" disabled hidden>/);
  assert.match(lookup, /id="heroPostalFields" data-jte-fields="postal">/);
  for (const field of ['heroBlock', 'heroStreet', 'heroPostal']) {
    assert.ok(lookup.includes(`for="${field}"`));
    assert.ok(lookup.includes(`id="${field}"`));
  }
  assert.deepEqual([...lookup.matchAll(/<input [^>]*name="([^"]+)"/g)].map(m => m[1]), ['postal'], 'no block, street or contact fields in GET data');
  assert.match(lookup, /id="heroSearchError" class="jte-error" role="alert"/);
  const styles = read('assets/block-estimate.css');
  assert.match(styles, /\.jte \[data-jte-methods\] label\{[^}]*min-height:44px/);
  assert.match(styles, /\.jte \[data-jte-methods\] input:focus-visible\+label\{outline:/);
  assert.match(homepage, /@media\(scripting:enabled\)\{\s*#heroEstimate \[data-jte-pulse\]\[hidden\]\{display:block;visibility:hidden;/, 'reserve the incoming market update only when it can load');

  // Consultation: still the same tracked form, hidden until asked for.
  assert.match(card, /<form class="hero-consult" id="heroForm"[^>]*hidden>/);
  assert.match(card, /class="cta-submit">Get Free Consultation/);
  assert.match(card, /id="heroTalkLink">Rather talk to Joe first\?/);
  assert.match(card, /id="heroBackToEstimate">[\s\S]*Back to sold prices<\/button>/);
  assert.match(homepage, /heroEstimate\.addEventListener\('jte:valuation'/);
  assert.match(homepage, /<script type="module" src="\/assets\/block-estimate\.js"><\/script>/);
  assert.match(homepage, /<link rel="stylesheet" href="\/assets\/block-estimate\.css">/);
});

test('homepage navigation is the same header the Joe authority page uses', () => {
  const header = (rel) => read(rel).match(/<header class="jt-sh" data-jt-site-header>[\s\S]*?<\/style>\s*<\/header>/)?.[0].replace(/ aria-current="page"/g, '');
  const homepage = header('index.html');
  assert.ok(homepage);
  assert.equal(header('about-joe/index.html'), homepage);
  assert.match(homepage, /<span class="jt-mh-logo-name">Joe Tay<\/span><span class="jt-mh-logo-brand">PropertySG<\/span>/);
  for (const label of ['Valuation', 'Insights', 'About Joe', 'WhatsApp Joe']) {
    assert.ok(homepage.includes(`>${label}</a>`), `header is missing ${label}`);
  }
});

test('mobile contact bar stays out of the hero enquiry path', () => {
  const homepage = read('index.html');

  assert.match(homepage, /class="mobile-bar mobile-bar--hero"/);
  assert.match(homepage, /mobileContactBar\.classList\.toggle\('mobile-bar--hero',entry\.isIntersecting\)/);
  assert.match(homepage, /\.mobile-bar\.mobile-bar--hero\{[^}]*visibility:hidden;pointer-events:none/);
  assert.match(homepage, /\.mobile-bar \.mb-call \.mb-label\{font:inherit\}/);
  assert.match(homepage, /@container quick-contact [^@]*\.mobile-bar a svg\{display:none\}/);
  assert.match(homepage, /--home-contact-space:calc\(max\(66px,39px \+ 2\.3em\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(homepage, /scroll-padding-bottom:var\(--home-contact-space\)/);
  assert.match(homepage, /body\{padding-bottom:var\(--home-contact-space\)\}/);
  assert.match(homepage, /\.back-to-top\{font-size:1rem;bottom:calc\(var\(--home-contact-space\) \+ 12px\)/);
});

test('hero form uses concise, privacy-forward reassurance', () => {
  const homepage = read('index.html');

  assert.match(homepage, /Direct reply from Joe · No obligation/);
  assert.match(homepage, /Spam-protected\. Your details stay private\./);
  assert.doesNotMatch(homepage, /Typically replies in under 10 min/);
});

// ── JOE-393: the shorter homepage ────────────────────────────────────────────

const schemasOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((m) => JSON.parse(m[1]));
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ');

function checkSwipeList(selector, width) {
  const html = read('index.html');
  assert.ok(html.includes(selector + '[tabindex]{display:flex;overflow-x:auto;'), 'scroll only with keyboard support');
  const script = html.match(/function enableSwipeList\([\s\S]*?\n\}(?:\nenableSwipeList\(.*?\);)+/)?.[0];
  assert.ok(script);
  let keydown, focus, keyboard = true;
  const alignments = [];
  const moves = [];
  const list = {
    children: [{ offsetLeft: 4 }, { offsetLeft: 298 }],
    matches: value => value === ':focus-visible' && keyboard,
    scrollIntoView: ({ block, behavior }) => alignments.push([block, behavior]),
    removeAttribute(name) {
      assert.equal(name, 'tabindex');
      delete this.tabIndex;
    },
    addEventListener(name, listener) {
      if (name === 'focus') { focus = listener; return; }
      assert.equal(name, 'keydown');
      keydown = listener;
    },
    scrollBy: ({ left }) => moves.push(left),
  };
  let resize;
  const media = { matches: false, addEventListener(name, listener) {
    assert.equal(name, 'change');
    resize = listener;
  } };
  runInNewContext(script, {
    document: { querySelector: value => value === selector ? list : null },
    window: { matchMedia: query => {
      assert.equal(query, '(max-width:' + width + 'px)');
      return media;
    } },
  });
  assert.equal(list.tabIndex, undefined);
  focus();
  media.matches = true;
  resize();
  assert.equal(list.tabIndex, 0);
  keyboard = false;
  focus();
  keyboard = true;
  focus();
  assert.deepEqual(alignments, [['start', 'instant']]);
  const press = (key, options = {}) => {
    let prevented = false;
    keydown({ key, target: list, preventDefault() { prevented = true; }, ...options });
    return prevented;
  };
  assert.ok(press('ArrowRight'));
  assert.ok(press('ArrowLeft'));
  assert.ok(!press('ArrowLeft', { altKey: true }));
  assert.ok(!press('ArrowRight', { target: {} }));
  assert.ok(!press('ArrowLeft', { shiftKey: true }));
  assert.ok(!press('Tab'));
  media.matches = false;
  resize();
  assert.equal(list.tabIndex, undefined);
  assert.ok(!press('ArrowRight'));
  assert.deepEqual(moves, [294, -294]);
}

test('the four steps take keyboard focus on phones and leave the tab order in grid view', () => {
  checkSwipeList('.process-timeline', 640);
});

test('narrow reviews support arrow keys and keep the first review and all quotes in layout', () => {
  checkSwipeList('.testi-list', 720);
  const html = read('index.html');
  assert.ok(html.includes('.testimonials:has(.testi-list[tabindex]) .lead::after'));
  const mobile = html.split('@media screen and (max-width:720px) and (scripting:enabled){')[1]?.split('}')[0];
  assert.ok(mobile?.includes('.testi-featured:not(.visible) ~ .testi-card .testi-meta{content-visibility:auto'));
  assert.match(html, /class="testi-list" role="list" aria-label="Customer reviews"/);
});

test('the homepage keeps proof near the top and drops the sections that repeated it', () => {
  const homepage = read('index.html');
  const order = ['class="hero"', 'class="trust-strip"', 'id="testimonials"', 'id="process"', 'id="advisor"', 'id="book"', 'id="faq"', 'id="latest-guides"', 'id="cta-final"'];
  const positions = order.map((marker) => homepage.indexOf(marker));
  positions.forEach((pos, i) => assert.ok(pos > -1, `missing ${order[i]}`));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'homepage sections out of order');
  for (const gone of ['id="problem"', 'id="solution"', 'id="compare"', 'id="concerns"', 'class="recent-activity"', 'class="stats"', 'class="stat-number"']) {
    assert.ok(!homepage.includes(gone), `${gone} should no longer be on the homepage`);
  }
  const strip = homepage.match(/<section class="trust-strip"[\s\S]*?<\/section>/)[0];
  for (const figure of ['500+', '$200M+', '$8M+']) assert.ok(strip.includes(figure), `stat row missing ${figure}`);
  assert.match(strip, /href="#testimonials"><span class="trust-num rating-score">5\.0<span class="sr-only"> out of 5<\/span><\/span> from \d+ reviews/);
  for (const id of ['heroForm', 'finalForm', 'valPopupForm', 'exitForm', 'footerNewsletter']) assert.match(homepage, new RegExp(`id="${id}"`), `lead form ${id} missing`);
});

test('the homepage links the agent registration to the independent checks on Joe’s profile', () => {
  const html = read('index.html');
  const profile = read('about-joe/index.html');
  const agent = schemasOf(html).find(node => node['@id'] === 'https://joetay.com/#agent');
  const person = schemasOf(profile).find(node => node['@type'] === 'ProfilePage').mainEntity;
  const credential = agent.founder.hasCredential;
  assert.equal(credential.credentialCategory, 'registration');
  assert.equal(credential.identifier, person.hasCredential.identifier);
  assert.ok(agent.sameAs.includes(`https://www.era.com.sg/agent/${credential.identifier}-joe-tay`));
  const advisor = html.split('id="advisor"')[1].split('</section>')[0];
  assert.ok(advisor.includes(`href="/about-joe/#verify-agent">Verify CEA registration ${credential.identifier}</a>`));
  assert.ok(profile.includes('id="verify-agent"'));
});

test('homepage, seller and landlord FAQ data match the visible questions and answers', () => {
  for (const [rel, count] of [['index.html', 8], ['sell/index.html', 8], ['rent-out/index.html', 5]]) {
    const html = read(rel);
    const faq = schemasOf(html).find((s) => s['@type'] === 'FAQPage');
    assert.ok(faq, `${rel}: FAQPage missing`);
    assert.equal(faq.mainEntity.length, count, `${rel}: FAQ count`);
    const visible = textOf(html);
    for (const q of faq.mainEntity) {
      assert.ok(visible.includes(q.name), `${rel}: question not visible: ${q.name}`);
      assert.ok(visible.includes(q.acceptedAnswer.text), `${rel}: answer not visible: ${q.name}`);
    }
  }
  assert.match(read('index.html'), /href="\/sell\/#seller-questions"/);
  assert.match(read('sell/index.html'), /<section class="lp-section" id="seller-questions"/);
  assert.match(read('sell/index.html'), /<th scope="row">After OTP signed<\/th>/);
});

test('both HDB seller headers keep call and language links reachable at narrow widths', () => {
  const css = read('sell-hdb/singapore/ads-landing.css');
  assert.match(css, /\.lp-topbar-inner\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.lp-logo,\.lp-phone,\.lp-lang\{min-height:44px/);
  assert.match(css, /\.lp-topbar \.lp-lang\{[^}]*white-space:nowrap/);
  assert.match(css, /\.lp-phone:lang\(zh\)::after\{content:"致电"/);
  for (const [page, twin] of [['sell-hdb/singapore', 'zh/sell-hdb'], ['zh/sell-hdb', 'sell-hdb/singapore']]) {
    const body = read(`${page}/index.html`).split('<body')[1].split('<main')[0];
    assert.ok(body.includes('href="tel:+6581881488" class="lp-phone"'));
    assert.ok(body.includes(`href="/${twin}/"`));
  }
});

test('narrow owner headers let the Call link wrap clear of the logo at large text sizes', () => {
  for (const page of ['sell', 'rent-out']) {
    const css = read(`${page}/ads-landing.css`);
    const mobile = css.split('@media(max-width:640px){').find(block => block.includes('.lp-phone::after'));
    assert.match(mobile, /\.lp-topbar-inner\{[^}]*flex-wrap:wrap/, page);
    assert.match(mobile, /\.lp-phone\{[^}]*margin-inline-start:auto/, page);
    assert.match(read(`${page}/index.html`), /href="tel:\+6581881488" class="lp-phone"/, page);
  }
});

test('owner pages link to dated, sourced answers below the first form and before the last', () => {
  for (const [page, target] of [['sell', 'seller-questions'], ['rent-out', 'rental-questions']]) {
    const html = read(`${page}/index.html`);
    assert.match(read(`${page}/ads-landing.css`), /\.lp-logo,\.lp-phone\{min-height:44px\}/);
    const faq = schemasOf(html).filter((s) => s['@type'] === 'FAQPage');
    assert.equal(faq.length, 1, page);
    const link = html.indexOf(`href="#${target}"`);
    const start = html.indexOf(`id="${target}"`);
    assert.ok(html.indexOf('</form>') < link && link < html.indexOf('class="lp-trust-band"'), page);
    assert.ok(start > link && start < html.lastIndexOf('<form '), page);
    const section = html.slice(start, html.indexOf('</section>', start));
    const day = section.match(/<time datetime="(\d{4}-\d{2}-\d{2})">/)?.[1];
    assert.ok(day, page);
    assert.equal(faq[0].dateModified, day, page);
    const items = [...section.matchAll(/<details class="lp-faq-item">\s*<summary>(.*?)<\/summary>\s*<p>(.*?)<\/p>([\s\S]*?)<\/details>/g)];
    assert.equal(items.length, faq[0].mainEntity.length, page);
    for (const [i, [, question, answer, links]] of items.entries()) {
      const schema = faq[0].mainEntity[i];
      assert.equal(textOf(question).trim(), schema.name);
      assert.equal(textOf(answer).trim(), schema.acceptedAnswer.text, question);
      assert.match(links, /<a href="/, question);
    }
    assert.match(section, /href="https:\/\/www\.hdb\.gov\.sg\//);
    assert.match(html, /href="\/assets\/landing-questions\.css"/);
  }
});

test('condo sellers get district sales and the correct SSD window for each purchase date', () => {
  const section = read('sell/index.html').split('id="seller-questions"')[1].split('</section>')[0];
  assert.match(section, /href="\/condo-prices\/#districts"/);
  assert.match(section, /on or after 4 July 2025.*four years.*11 March 2017 to 3 July 2025.*three years/);
  assert.match(section, /higher of the sale price or market value.*18 months.*\$1.5 million.*12% SSD.*\$180,000/);
  assert.match(section, /href="https:\/\/www\.iras\.gov\.sg\/taxes\/stamp-duty\//);
});

test('seller dates keep the cooling period, exercise deadline, second filing and acceptance distinct', () => {
  const section = read('sell/index.html').split('id="seller-questions"')[1].split('</section>')[0];
  assert.match(section, /Intent to Sell personally.*at least 7 days after registration.*valid HDB Flat Eligibility/);
  assert.match(section, /agreed deadline in Clause 12.*7 calendar days of the first submission.*whichever comes first.*8 weeks after HDB accepts/);
  assert.match(section, /S\$1 to S\$1,000.*4pm on the 21st calendar day.*cannot exceed S\$5,000/);
  assert.match(section, /href="\/buy\/#hdb-option-calculator"/);
  assert.match(section, /#hdb-sale-proceeds-calculator"/);
  assert.match(section, /#commissionToolTitle"/);
});

test('landlords can distinguish whole flats, bedrooms and private rentals', () => {
  const section = read('rent-out/index.html').split('id="rental-questions"')[1].split('</section>')[0];
  assert.match(section, /Singapore Citizen owner.*Plus or Prime.*approval before tenants move in/);
  assert.match(section, /one bedroom in a 3-room flat.*two in a 4-room.*owners and authorised occupiers must keep living/);
  assert.match(section, /\$18 per whole-flat application or \$9 per bedroom.*renewing/);
  assert.match(section, /at least 6 months.*private condo.*at least 3 consecutive months/);
  assert.match(section, /six unrelated occupants.*31 December 2028.*eight.*90 square metres.*register.*\$20/);
  assert.match(section, /href="https:\/\/www\.ura\.gov\.sg\//);
  assert.match(section, /#hdb-rental-quota"/);
  assert.match(section, /#hdb-rental-limits"/);
});

test('homepage valuation and rental answers are readable in HTML and link to the relevant tools', () => {
  const html = read('index.html');
  assert.match(html, /\.faq-answer a\{[^}]*text-decoration:underline/);
  const hero = html.match(/<div class="hero-copy">([\s\S]*?)<nav/)[1];
  assert.match(textOf(hero), /Sell or rent out your property in Singapore/i);
  assert.match(textOf(hero), /Joe Tay.*ERA/);

  const faq = schemasOf(html).find((s) => s['@type'] === 'FAQPage');
  const profile = schemasOf(read('about-joe/index.html')).find((s) => s['@type'] === 'ProfilePage');
  assert.equal(faq.author['@id'], profile.mainEntity['@id']);
  const items = html.match(/<details class="faq-item reveal">[\s\S]*?<\/details>/g);
  assert.doesNotMatch(html, /\.faq-answer\s*\{[^}]*(?:max-height|overflow:hidden)/);
  assert.match(html, /\.faq-item\[open\] \.faq-icon\{/);
  for (const item of items) {
    assert.match(item, /<summary class="faq-question" id="faq-question-(\d+)" aria-controls="faq-answer-\1">[^<]+<span class="faq-icon" aria-hidden="true">\+<\/span><\/summary>\s*<div class="faq-answer" id="faq-answer-\1" role="region" aria-labelledby="faq-question-\1">/);
    assert.doesNotMatch(item, /aria-expanded=|onclick=/);
  }
  assert.equal(items.length, faq.mainEntity.length);
  for (const entry of faq.mainEntity) {
    const item = items.find((block) => textOf(block).includes(entry.name));
    assert.ok(item && textOf(item).includes(entry.acceptedAnswer.text), entry.name);
  }

  const transcript = html.match(/<details id="next-move-transcript">[\s\S]*?<\/details>/)[0];
  assert.ok(transcript.includes('<p id="block-sales-example">'));
  for (const [question, links] of [
    [/estimate my HDB flat/, ['#block-sales-example', '/neighbour-prices/#block-search', '/insights/hdb-valuation-explained.html#how-an-indicative-valuation-gets-built']],
    [/Request for Value/, ['/sell/guide/#valuation-request-details', '/insights/hdb-valuation-explained.html#cov-calculator']],
    [/asking rent/, ['/insights/renting-out-hdb-condo-singapore.html']],
    [/choose a Singapore property agent/, ['https://eservices.cea.gov.sg/aceas/public-register/', '/neighbour-prices/#block-search']],
  ]) {
    const item = items.find((block) => question.test(block));
    for (const href of links) assert.ok(item?.includes('href="' + href + '"'), href);
  }
});

test('the Calendly calendar loads only after the visitor asks for it', () => {
  const homepage = read('index.html');
  assert.match(homepage, /<button type="button" class="calendly-show" id="calendlyShow" aria-controls="calendlyInline" aria-expanded="false">/);
  assert.match(homepage, /<div class="calendly-inline-widget" id="calendlyInline" hidden /);
  // The button's own display rule would otherwise beat the hidden attribute.
  assert.match(homepage, /\.calendly-show\[hidden\],\.calendly-inline-widget\[hidden\]\{display:none!important\}/);
  assert.doesNotMatch(homepage, /calObs|IntersectionObserver\(entries=>\{\s*if\(entries\.some\(en=>en\.isIntersecting\)\)\{loadCalendlyScript/, 'no scroll-triggered Calendly load');
  assert.match(homepage, /getElementById\('calendlyShow'\)\?\.addEventListener\('click'[\s\S]{0,400}loadCalendlyScript\(\)/);
  assert.doesNotMatch(homepage, /<script[^>]+src="https:\/\/assets\.calendly\.com/, 'Calendly script must not be in the page source');
});

test('the homepage keeps personal details out of navigation and offers direct contact before scripts run', () => {
  const html = read('index.html');
  assert.match(html, /<a href="#cta-final" [^>]*id="heroTalkLink">/);
  assert.match(html, /<form class="jte-form" action="\/neighbour-prices\/" method="get"/);
  for (const id of ['heroForm','valPopupForm','exitForm','finalForm','footerNewsletter']) {
    const form = html.match(new RegExp(`<form[^>]*id="${id}"[\\s\\S]*?</form>`))[0];
    assert.match(form, /^<form[^>]*method="post"/, id);
    if (!['finalForm','footerNewsletter'].includes(id)) continue;
    const [fields,direct] = form.split('</fieldset>');
    assert.match(fields, /<fieldset disabled hidden>/);
    assert.match(fields, /<button type="submit">/);
    assert.match(direct, /class="home-direct"/);
    assert.doesNotMatch(direct, /<noscript|<button|<input|<select/);
    if (id === 'finalForm') {
      assert.match(direct, /href="tel:\+6581881488"/);
      assert.match(direct, /href="https:\/\/wa.me\/6581881488\?text=/);
    } else {
      assert.match(direct, /href="mailto:joe@joetay.com\?subject=/);
      assert.match(direct, /href="\/insights\/"/);
    }
    const onSubmit = html.indexOf(`document.getElementById('${id}').addEventListener('submit'`);
    assert.ok(onSubmit > 0 && html.indexOf('fields.disabled=false;') > onSubmit);
  }
  assert.match(html, /fields\.hidden=false;\s*form\.querySelector\('\.home-direct'\)\.hidden=true;/);
  assert.doesNotMatch(html, /^\.reveal\{opacity:0/m);
  assert.match(html, /\.jt-motion-stage img\{max-width:100%\}/);
});

test('homepage fields have persistent visible labels and a native validation fallback', () => {
  const html = read('index.html');
  for (const id of ['hero-name','hero-phone','hero-proptype','final-name','final-phone','final-proptype','footer-email','exit-name','exit-email']) {
    assert.ok(html.includes(`<label for="${id}" class="home-label">`), id);
  }
  assert.match(html, /return form\.reportValidity\(\)/);
  assert.equal((html.match(/if\(!validHomeFields\(f,\[/g)||[]).length,2);
});

test('the final consultation form asks for the same three fields as the hero form', () => {
  const homepage = read('index.html');
  const fields = (id) => {
    const form = homepage.match(new RegExp(`<form[^>]*id="${id}"[\\s\\S]*?</form>`))[0];
    return [...form.matchAll(/<(?:input|select)\b[^>]*\bname="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((name) => !['company_website', 'newsletter_opt_in'].includes(name));
  };
  assert.deepEqual(fields('heroForm'), ['name', 'phone', 'propType']);
  assert.deepEqual(fields('finalForm'), fields('heroForm'));
  // Overseas owners can still enquire: the phone field takes a +country code.
  const phone = homepage.match(/<input id="final-phone"[^>]*>/)[0];
  const pattern = new RegExp(`^(?:${phone.match(/pattern="([^"]+)"/)[1]})$`, 'v');
  for (const ok of ['91234567', '+65 9123 4567', '9123-4567', '+60 12 345 6789', '+44 7700 900123']) assert.ok(pattern.test(ok), `${ok} should pass`);
  for (const bad of ['1234567', '51234567', '+65 1234 5678', 'abc', '+1       2', '+1234567890123456']) assert.ok(!pattern.test(bad), `${bad} should fail`);
});

test('the footer newsletter button and site links stay readable and tappable', () => {
  const html = read('index.html');
  // White on the bright emerald measured 2.54:1 in dark mode; use the dark label the header CTA uses.
  assert.match(html, /body\.dark-mode \.footer-newsletter-form button\{background:var\(--emerald\);color:#04231a\}/);
  assert.match(html, /body\.dark-mode \.footer-newsletter-form button:hover\{background:#0ea371;color:#04231a\}/);
  // On touch, each standalone footer site link is padded to a 44px row.
  const mobile = html.slice(html.indexOf('@media(max-width:720px){\n  footer{'));
  assert.match(mobile, /\.footer-sitelinks a\{display:inline-block;padding:11px 0\}/);
});
