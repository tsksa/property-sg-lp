import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { mobileHeaderAssetsHtml, MOBILE_HEADER_MARKER } from '../scripts/lib/mobile-header.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(ROOT, 'assets/mobile-header.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'assets/mobile-header.css'), 'utf8');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('the shared mobile menu exposes every core destination', () => {
  for (const [href, label] of [
    ['/valuation.html', 'Valuation'],
    ['/neighbour-prices/', 'Sold Prices'],
    ['/new-launches/', 'New Launches'],
    ['/calculator/', 'Calculator'],
    ['/stamp-duty-calculator/', 'Stamp Duty'],
    ['/about-joe/', 'About Joe'],
    ['/insights/', 'Insights'],
  ]) {
    assert.ok(js.includes(`['${href}', '${label}']`), `shared menu is missing ${label}`);
  }
});

test('the hub families and the homepage load the shared assets', () => {
  for (const rel of [
    'index.html',
    'new-launches/index.html',
    'neighbour-prices/index.html',
    'insights/index.html',
    'calculator/index.html',
  ]) {
    const html = read(rel);
    assert.ok(html.includes(MOBILE_HEADER_MARKER), `${rel} is missing shared mobile-header assets`);
    assert.ok(html.includes(mobileHeaderAssetsHtml()), `${rel} has stale shared mobile-header assets`);
  }
});

test('the menu preserves keyboard, focus, breakpoint and consent behavior', () => {
  assert.match(js, /menu\.querySelector\('a\[href\]'\)\?\.focus\(\)/);
  assert.match(js, /event\.key === 'Escape'/);
  assert.match(js, /event\.key !== 'Tab'/);
  assert.match(js, /MOBILE_QUERY\.addEventListener\('change'/);
  assert.match(js, /document\.body\.classList\.toggle\('jt-mobile-nav-open', open\)/);
  assert.match(css, /body\.jt-mobile-nav-open\{overflow:hidden\}/);
  assert.match(css, /body\.jt-mobile-nav-open \.jt-cb\.show/);
});

test('a fixed notice leaves space for focused controls and both choices on short screens', () => {
  assert.match(css, /html:has\(body > :is\(\.jt-cb,\.cookie-banner\)\.show\)\{\s*scroll-padding-bottom:calc\(var\(--jt-notice-height/);
  assert.match(css, /body:has\(> :is\(\.jt-cb,\.cookie-banner\)\.show\)::after\{[^}]*height:calc\(var\(--jt-notice-height/);
  assert.match(css, /body > :is\(\.jt-cb,\.cookie-banner\)\.show p\{[^}]*overflow:auto/);
  assert.match(css, /@media\(min-width:480px\) and \(max-height:480px\)\{\s*body > :is\(\.jt-cb,\.cookie-banner\)\.show\{display:grid/);
  assert.match(css, /\.show button\{padding:6px;min-height:44px/);
});

test('a delayed notice clears the current field without moving focus or choosing cookies', () => {
  let resize;
  let fixed = true;
  let inNotice = false;
  let open = false;
  const changes = [];
  const copy = {
    scrollHeight: 195, clientHeight: 110,
    removeAttribute(name) { if (name === 'tabindex') delete this.tabIndex; },
  };
  const notice = {
    offsetHeight: 128,
    classList: { contains: name => name === 'show' && open },
    matches: selector => selector === 'body > .show' && fixed && open,
    contains: () => inNotice,
    querySelector: selector => selector === 'p' ? copy : null,
    getBoundingClientRect: () => ({ left: 12, right: 556, top: 140, bottom: 268 }),
  };
  const field = {
    matches: () => true,
    getBoundingClientRect: () => ({ left: 20, right: 182, top: 153, bottom: 201, height: 48 }),
  };
  const heights = new Map();
  const document = Object.assign(new EventTarget(), {
    activeElement: field,
    body: { classList: { contains: () => false } },
    documentElement: { style: {
      setProperty: (name, value) => heights.set(name, value),
      removeProperty: name => heights.delete(name),
    } },
    querySelector: selector => selector === '#jtConsentBanner, #cookieBanner' ? notice : null,
    querySelectorAll: () => [],
  });
  const observed = [];
  const window = {
    location: { pathname: '/calculator/', hash: '' },
    matchMedia: () => ({ matches: true }),
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe(item) { observed.push(item); }
    },
    scrollBy: opts => changes.push([opts.top, opts.behavior]),
  };
  vm.runInNewContext(js, { window, document, requestAnimationFrame: callback => callback() });
  assert.deepEqual(observed, [notice, copy]);
  open = true;
  resize();
  assert.equal(copy.tabIndex, 0, 'a long disclosure can be scrolled by keyboard');
  assert.equal(heights.get('--jt-notice-height'), '128px');
  assert.deepEqual(changes, [[69, 'instant']]);
  document.dispatchEvent(new Event('focusin'));
  assert.equal(changes.length, 2);
  inNotice = true;
  document.dispatchEvent(new Event('focusin'));
  inNotice = false;
  fixed = false;
  copy.scrollHeight = copy.clientHeight;
  resize();
  assert.equal(copy.tabIndex, undefined, 'short copy needs no additional tab stop');
  fixed = true;
  open = false;
  notice.offsetHeight = 0;
  resize();
  document.dispatchEvent(new Event('focusin'));
  assert.equal(heights.size, 0);
  assert.equal(changes.length, 2, 'leave inline, hidden and focused notices alone');
  assert.equal(document.activeElement, field);
});

test('without scripting the inline links scroll inside the nav on small screens', () => {
  assert.match(css, /@media\(max-width:1024px\) and \(scripting:none\)\{\s*\.jt-sh \.jt-sh-nav\{overflow-x:auto/);
});

test('direct answer links clear the sticky header without overriding local offsets', () => {
  // Zero specificity lets the existing calculator, guide and form offsets win.
  const fallback = css.match(/:where\(\.jt-sh ~ main\[id\],\.jt-sh ~ main :is\(section,h2,h3,form\)\[id\]\)\{scroll-margin-top:(\d+)px\}/);
  assert.ok(fallback && Number(fallback[1]) >= 72, 'leave space above the linked answer');
  assert.match(css, /html:has\(\.jt-sh ~ main \.ptbl tr:target\)\{scroll-padding-top:max\(96px,6rem\)/);
  assert.match(css, /\.ptbl tr:target\{outline:2px solid/);
});

test('returning through history keeps a ranking open or closed without extra Back steps', () => {
  const target = {};
  let toggle;
  const panel = {
    open: false,
    contains: el => el === target,
    addEventListener(name, fn) { assert.equal(name, 'toggle'); toggle = fn; },
  };
  const document = {
    querySelectorAll: () => [],
    querySelector: selector => selector === 'details.town-comparison, details.recent-prices' ? panel : null,
    getElementById: id => id === 'recent-bedok' ? target : null,
  };
  const history = { state: { extra: 'keep' }, replaceState(next) { this.state = next; } };
  const visit = (hash, pathname = '/hdb-prices/3-room-flat-prices.html') => {
    panel.open = false;
    const window = { location: { hash, pathname }, history, matchMedia: () => ({}) };
    vm.runInNewContext(js, { window, document });
    return panel.open;
  };
  assert.equal(visit('#recent-bedok', '/insights/'), false);
  assert.equal(toggle, undefined);
  assert.equal(visit('#recent-towns'), false);
  assert.equal(visit('#recent-bedok'), true);
  toggle();
  assert.deepEqual({ ...history.state }, { extra: 'keep', townRanksOpen: true });
  assert.equal(visit(''), true);
  panel.open = false;
  toggle();
  assert.equal(visit('#recent-bedok'), false);
  history.replaceState = () => { throw new Error('restricted'); };
  assert.doesNotThrow(toggle);
  Object.defineProperty(history, 'state', { get() { throw new Error('restricted'); } });
  assert.equal(visit('#recent-bedok'), true);
});

async function visitHeading({ top = 42, height = 60, labelTop, barHeight = 0, landing = false, type = 'navigate', active, managed, hidden, cancel, changed, target = 'h2' } = {}) {
  const window = new EventTarget();
  window.location = landing ? { pathname: '/sell/', hash: '#seller-questions' }
    : { pathname: '/hdb-prices/jurong-west/5-room/', hash: '#all-sales' };
  window.innerHeight = 780;
  window.matchMedia = () => ({ matches: true });
  window.navigator = { userActivation: { hasBeenActive: active } };
  window.performance = { getEntriesByType: () => [{ type }] };
  const fonts = Promise.withResolvers();
  const calls = [];
  const frames = [];
  const document = {
    fonts: { ready: fonts.promise },
    querySelectorAll: () => [],
    querySelector(selector) {
      if (selector === 'header[data-jt-site-header]') return landing ? null : { getBoundingClientRect: () => ({ bottom: 83 }) };
      if (selector.includes('script[data-jt-answer-link]')) return managed ? {} : null;
      if (selector === '.jt-bb:not([hidden])') return barHeight ? { offsetHeight: barHeight } : null;
      if (!selector.split(', ').includes(`${target}:target`)) return null;
      return {
        labels: labelTop == null ? undefined : [{ getBoundingClientRect: () => ({ top: labelTop }) }],
        closest: selector => selector === '.rank-period' && target.startsWith('.rank-period'),
        getClientRects: () => hidden ? [] : [{}],
        getBoundingClientRect: () => ({ top, height }),
        scrollIntoView: opts => calls.push([opts.block, opts.behavior]),
      };
    },
  };
  vm.runInNewContext(js, { window, document, AbortController, requestAnimationFrame: fn => frames.push(fn) });
  window.dispatchEvent(new Event('load'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(frames.length, 0, 'wait for the web fonts');
  if (cancel) window.dispatchEvent(new Event(cancel));
  if (changed) window.location.hash = '#by-street';
  fonts.resolve();
  await new Promise(resolve => setImmediate(resolve));
  for (const frame of frames) frame();
  return calls;
}

test('a guide section can move below the screen before the search and calculator finish loading', async () => {
  for (const target of ['#hdb-financing', '#hdb-towns', '#condo-districts', '#bto-assumptions', '#town-ranges', '.town-range']) {
    assert.deepEqual(await visitHeading({ target, top: 1240 }), [['start', 'instant']], target);
    assert.deepEqual(await visitHeading({ target, top: 96 }), [], target);
    assert.deepEqual(await visitHeading({ target, top: 1240, cancel: 'wheel' }), [], target);
  }
  assert.deepEqual(await visitHeading({ target: '#unrelated', top: 1240 }), []);
});

test('HDB station links can move below the screen when the buyer uses larger text', async () => {
  for (const target of ['#mrt-prices', '#lrt-prices', '#mrt-budget']) {
    const link = { target, top: 1013 };
    assert.deepEqual(await visitHeading(link), [['start', 'instant']], target);
    for (const state of [{ top: 96 }, { cancel: 'wheel' }, { cancel: 'touchstart' }, { type: 'back_forward' }]) {
      assert.deepEqual(await visitHeading({ ...link, ...state }), [], target);
    }
  }
});

test('a direct project enquiry link can recover after the text grows without interrupting the reader', async () => {
  const link = { target: 'form#projectForm', top: 1800 };
  assert.deepEqual(await visitHeading(link), [['start', 'instant']]);
  for (const state of [{ top: 160 }, { cancel: 'pointerdown' }, { cancel: 'keydown' },
    { cancel: 'touchstart' }, { type: 'back_forward' }, { active: true }, { hidden: true }]) {
    assert.deepEqual(await visitHeading({ ...link, ...state }), []);
  }
  assert.deepEqual(await visitHeading({ ...link, target: 'form' }), []);
});

test('shared HDB links recover the selected result after the text grows', async () => {
  for (const target of ['main a[id^="town-"]', '#by-street a[id^="street-"]', '#lowest-prices',
    '#valuation-deadlines', '#client-stories']) {
    const link = { target, top: 2360 };
    assert.deepEqual(await visitHeading(link), [['start', 'instant']], target);
    for (const state of [{ top: 128 }, { cancel: 'wheel' }, { cancel: 'touchstart' },
      { cancel: 'keydown' }, { type: 'back_forward' }, { changed: true }, { managed: true }]) {
      assert.deepEqual(await visitHeading({ ...link, ...state }), [], target);
    }
  }
  assert.deepEqual(await visitHeading({ target: 'a' }), []);
});

test('a shared ranking link shows the selected period, town or price comparison', async () => {
  for (const target of ['.rank-period', '.rank-period span', '.quarterly-figures a', '#medians',
    '#check-price', '#mrt-sources', '#lrt-sources', 'section#by-street', 'section#by-block', '#by-block summary']) {
    const link = { target, top: 3612 };
    assert.deepEqual(await visitHeading(link), [['start', 'instant']], target);
    for (const state of [{ top: 116 }, { hidden: true }, { type: 'back_forward' },
      { cancel: 'keydown' }, { cancel: 'wheel' }, { changed: true }]) {
      assert.deepEqual(await visitHeading({ ...link, ...state }), [], target);
    }
  }
  assert.deepEqual(await visitHeading({ target: 'summary' }), []);
});

test('a ranking link leaves room for the filters and first result when a font shifts the table down', async () => {
  for (const target of ['.rank-period', '.rank-period span']) {
    const link = { target, top: 410 };
    assert.deepEqual(await visitHeading(link), [['start', 'instant']]);
    assert.deepEqual(await visitHeading({ ...link, top: 104 }), []);
    assert.deepEqual(await visitHeading({ ...link, cancel: 'touchstart' }), []);
  }
  assert.deepEqual(await visitHeading({ target: '#medians', top: 410 }), []);
});

test('calculator and valuation shortcuts land in view when the page reflows', async () => {
  for (const target of ['#btoInputs', '#btoResults', '#bookingCash', '#dutyInputs', '#dutyResults',
    '#dutyInputs #price', '#dutyInputs #marketValue', '#renoFields', '#foreign-buyer',
    '#valuation-checklist', '.lp-section']) {
    const link = { target, top: 1310, landing: target === '.lp-section' };
    assert.deepEqual(await visitHeading(link), [['start', 'instant']], target);
    for (const state of [{ top: 112 }, { cancel: 'wheel' }, { cancel: 'keydown' },
      { cancel: 'touchstart' }, { type: 'back_forward' }, { hidden: true }, { managed: true }]) {
      assert.deepEqual(await visitHeading({ ...link, ...state }), [], target);
    }
  }
  const field = { target: '#dutyInputs #marketValue', top: 145 };
  assert.deepEqual(await visitHeading({ ...field, labelTop: 42 }), [['start', 'instant']], 'show the field label too');
  assert.deepEqual(await visitHeading({ ...field, labelTop: 90 }), []);
  assert.deepEqual(await visitHeading({ landing: true, target: '.lp-section', top: 0 }), []);
  assert.deepEqual(await visitHeading({ target: 'input', top: 870 }), []);
});

test('a heading behind the mobile contact bar is outside the visible area', async () => {
  const link = { target: '#hdb-financing', top: 728 };
  assert.deepEqual(await visitHeading({ ...link, barHeight: 89 }), [['start', 'instant']]);
  assert.deepEqual(await visitHeading({ ...link, barHeight: 89, top: 490 }), []);
  assert.deepEqual(await visitHeading({ target: '#btoInputs', top: 684, height: 2200, barHeight: 89 }),
    [['start', 'instant']], 'seven pixels above the bar do not show the heading');
  assert.deepEqual(await visitHeading({ target: 'h3', top: 655, height: 28, barHeight: 89 }), []);
  assert.deepEqual(await visitHeading({ ...link, barHeight: 89, cancel: 'pointerdown' }), []);
  assert.deepEqual(await visitHeading(link), []);
});

test('a fresh link reveals a target hidden behind the header or off screen after font loading', async () => {
  for (const target of ['h2', 'h3', '.ptbl tr', '.price-rank', '.article-body .callout', '#for-sale:not([data-est])']) {
    assert.deepEqual(await visitHeading({ target }), [['start', 'instant']], target);
  }
  assert.deepEqual(await visitHeading({ top: -230 }), [['start', 'instant']]);
  assert.deepEqual(await visitHeading({ top: 1064 }), [['start', 'instant']]);
  for (const opts of [{ top: 83 }, { top: 144 }, { hidden: true }, { managed: true }, { active: true },
    { type: 'reload' }, { type: 'back_forward' }, { changed: true }]) {
    assert.deepEqual(await visitHeading(opts), []);
  }
  for (const cancel of ['wheel', 'pointerdown', 'touchstart', 'keydown', 'hashchange', 'pagehide']) {
    assert.deepEqual(await visitHeading({ cancel }), [], cancel);
  }
});

test('a linked condo row opens the extra projects if the browser left them collapsed', () => {
  const more = { open: false };
  let visits = 0;
  const table = { closest: selector => selector === 'details.more' ? more : null };
  const row = {
    closest: selector => selector === '.ptbl' ? table : null,
    scrollIntoView({ block }) {
      assert.equal(block, 'start');
      assert.ok(more.open);
      visits += 1;
    },
  };
  const events = {};
  const window = {
    location: { pathname: '/condo-prices/d19/', hash: '#p-the-scala' },
    addEventListener: (name, fn) => { events[name] = fn; },
    matchMedia: () => ({ matches: false }),
  };
  const document = {
    querySelectorAll: () => [],
    querySelector: selector => selector === 'details.more .ptbl' ? table : null,
    getElementById: id => ['p-the-scala', 'p-the-springbloom'].includes(id) ? row : null,
  };
  vm.runInNewContext(js, { window, document });
  assert.equal(visits, 1);
  events.hashchange();
  assert.equal(visits, 1, 'let native navigation handle an already visible table');
  more.open = false;
  for (const hash of ['', '#district-projects', '#p-missing']) {
    window.location.hash = hash;
    events.hashchange();
    assert.equal(more.open, false);
  }
  window.location.hash = '#p-the-springbloom';
  events.hashchange();
  assert.equal(visits, 2);
});

test('the shared header and contact actions reflow with enlarged text', () => {
  assert.match(css, /\.jt-sh-inner\{container:site-header \/ inline-size/);
  assert.match(css, /@container site-header \(width < 60rem\)\{\s*\.jt-sh \.jt-sh-nav\{display:grid;grid-template-columns:repeat\(4,max-content\)/);
  assert.match(css, /@container site-header \(width < 22rem\)[^@]*\.jt-sh-nav>a\.jt-sh-cta\{white-space:normal!important/);
  assert.match(css, /\.jt-sh \.jt-sh-inner\{min-height:calc\(var\(--jt-header-height\) - 1px\)/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[^@]*html,body,\.jt-sh,\.jt-sh \*[^}]*transition:none!important/);
  const launches = read('new-launches/new-launches.css');
  assert.match(launches, /\.nl-sales thead\{position:sticky;top:var\(--jt-header-height,65px\)/);
  assert.match(launches, /@container project-contacts [^@]*\.nl-mobile-cta a\.secondary\{flex-grow:1\.3\}/);
});

test('mobile controls and destinations retain comfortable touch targets', () => {
  assert.match(css, /\.jt-mh-toggle\{[^}]*width:44px;height:44px/);
  assert.match(css, /\.jt-mh-context-cta\{[^}]*min-height:44px!important/);
  assert.match(css, /\.jt-mh-panel a\{[^}]*min-height:44px/);
});

test('the internal header carries the Joe Tay and PropertySG authority lockup', () => {
  assert.match(js, /jt-mh-logo-name\">Joe Tay/);
  assert.match(js, /jt-mh-logo-brand\">PropertySG/);
});

test('phones get a bottom WhatsApp and Call bar on guides, price pages and tools', () => {
  for (const prefix of ['/hdb-prices/', '/condo-prices/', '/insights/', '/calculator/', '/about-joe/']) {
    assert.ok(js.includes(`'${prefix}'`), `contact bar does not cover ${prefix}`);
  }
  // Pages with their own bottom bar are left alone.
  assert.match(js, /document\.querySelector\('\.mobile-bar,\.nl-mobile-cta,\.lp-wa-float'\)\) return/);
  // The call number is the one the shared footer already shows; the WhatsApp
  // link is the header's, so the two can never disagree.
  const footer = read('scripts/lib/site-footer.mjs');
  const tel = js.match(/CONTACT_BAR_TEL = '(tel:\+\d+)'/)?.[1];
  assert.ok(tel && footer.includes(`href="${tel}"`), 'contact bar number differs from the footer number');
  assert.match(js, /whatsapp\.href = headerCta\.href/);
  // Shown after the first scroll, hidden while typing and while the menu is open.
  assert.match(js, /window\.scrollY < 80/);
  assert.match(js, /fieldFocused = Boolean\(event\.target\.matches && event\.target\.matches\(TEXT_FIELD\)\)/);
  assert.match(css, /body\.jt-mobile-nav-open \.jt-bb:not\(\[hidden\]\)\{display:none\}/);
});

test('the bottom bar is phone-only, tappable, and lifts the consent banner clear', () => {
  assert.match(css, /\.jt-bb\{display:none\}/);
  assert.match(css, /@media\(max-width:768px\)\{\s*\.jt-bb:not\(\[hidden\]\)\{display:flex;position:fixed/);
  assert.match(css, /\.jt-bb a\{[^}]*min-height:48px/);
  assert.match(css, /body\.jt-bb-on \.jt-cb,body\.jt-bb-on \.back-to-top\{bottom:calc\(var\(--jt-bar-height\) \+ 12px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(css, /body\.jt-bb-on\{--jt-bar-height:max\(65px,17px \+ 2\.25rem\);padding-bottom:calc\(var\(--jt-bar-height\) \+ env\(safe-area-inset-bottom\)\)\}/);
});

test('quick contact works on both directory links and keeps lookalikes and ad pages out', () => {
  function hasBar(pathname) {
    let bar;
    const window = {
      location: { pathname }, scrollY: 200,
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      addEventListener() {}, removeEventListener() {},
    };
    const document = {
      querySelectorAll: () => [],
      querySelector: selector => selector.includes('a.jt-sh-cta') ? { href: 'https://wa.me/' } : null,
      createElement: () => ({ setAttribute() {}, append() {} }),
      body: { append(el) { bar = el; }, classList: { toggle() {} } },
      addEventListener() {},
    };
    vm.runInNewContext(js, { window, document });
    return bar?.hidden === false;
  }
  for (const path of ['/hdb-prices', '/condo-prices', '/neighbour-prices', '/insights', '/faq', '/sell/guide',
    '/glossary', '/calculator', '/stamp-duty-calculator', '/bto-calculator', '/renovation-loan-calculator', '/about-joe']) {
    assert.ok(hasBar(path) && hasBar(path + '/'), path);
    assert.ok(!hasBar(path + '-other'), path);
  }
  assert.ok(hasBar('/hdb-prices/queenstown'));
  for (const path of ['/', '/sell', '/rent-out', '/new-launches', '/sell-hdb/singapore/']) {
    assert.ok(!hasBar(path), path);
  }
});

test('the contact bar cannot intercept a loan choice when the previous field blurs mid-tap', () => {
  const handlers = {};
  const listen = (type, handler) => { handlers[type] = handler; };
  const frames = [];
  const timers = new Set();
  let bar;
  const window = {
    location: {pathname: '/calculator/'}, scrollY: 320,
    matchMedia: () => ({matches: true, addEventListener() {}}),
    addEventListener: listen, removeEventListener() {},
    requestAnimationFrame: fn => frames.push(fn),
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout: fn => timers.delete(fn),
  };
  const document = {
    querySelectorAll: () => [],
    querySelector: selector => selector.includes('a.jt-sh-cta') ? {href: 'https://wa.me/'} : null,
    createElement: () => ({setAttribute() {}, append() {}}),
    body: {append(el) { bar = el; }, classList: {toggle() {}}},
    addEventListener: listen,
  };
  vm.runInNewContext(js, {window, document});
  assert.equal(bar.hidden, false);
  const primary = {isPrimary: true, pointerId: 1, button: 0};
  for (const type of ['click', 'pointercancel', 'dragend', 'blur', 'timeout']) {
    handlers.focusin({target: {matches: () => true}});
    assert.equal(bar.hidden, true);
    handlers.pointerdown(primary);
    if (type === 'click') handlers.pointerup(primary); // touch can blur after pointerup
    handlers.focusout();
    handlers.pointerdown({isPrimary: false, pointerId: 2, button: 0});
    handlers.pointercancel({pointerId: 2});
    handlers.focusin({target: {matches: () => false}});
    assert.equal(bar.hidden, true);
    assert.equal(frames.length, 0);
    if (type === 'timeout') {
      handlers.pointerup(primary);
      assert.equal(timers.size, 1);
      [...timers][0]();
    } else {
      handlers[type](primary);
    }
    assert.equal(timers.size, 0);
    assert.equal(bar.hidden, true);
    frames.shift()();
    assert.equal(bar.hidden, false);
  }
  handlers.focusin({target: {matches: () => true}});
  handlers.focusout(); // keyboard navigation has no pointer to wait for
  assert.equal(bar.hidden, false);
});

test('calculator actions stay clear of the quick contact bar until the last one scrolls away', () => {
  const actions = [{}, {}, {}];
  const observed = [];
  const states = new Map();
  let callback;
  class IntersectionObserver {
    constructor(fn) { callback = fn; }
    observe(item) { observed.push(item); }
  }
  const window = {
    location: {pathname: '/calculator/'}, scrollY: 720, IntersectionObserver,
    matchMedia: () => ({matches: true, addEventListener() {}}),
    addEventListener() {}, removeEventListener() {},
  };
  const document = {
    querySelectorAll(selector) {
      return selector === '.calc-cta, .repayment-action-grid, .calc-copy, .cov-ask, [data-jt-result-actions]' ? actions : [];
    },
    querySelector: selector => selector.includes('a.jt-sh-cta') ? {href: 'https://wa.me/'} : null,
    createElement: () => ({setAttribute() {}, append() {}}),
    body: {append() {}, classList: {toggle(key, value) { states.set(key, value); }}},
    addEventListener() {},
  };
  vm.runInNewContext(js, { window, document, IntersectionObserver });
  assert.deepEqual(observed, actions);
  const visible = () => states.get('jt-result-actions-visible');
  callback([{ target: actions[0], isIntersecting: true }, { target: actions[1], isIntersecting: true }]);
  assert.equal(visible(), true);
  callback([{ target: actions[0], isIntersecting: false }]);
  assert.equal(visible(), true);
  callback([{ target: actions[1], isIntersecting: false }, { target: actions[2], isIntersecting: true }]);
  assert.equal(visible(), true);
  assert.equal(states.get('jt-bb-on'), true, 'retain the footer space while covering the bar');
  callback([{ target: actions[2], isIntersecting: false }]);
  assert.equal(visible(), false);
  assert.match(css, /\.jt-result-actions-visible \.jt-bb:not\(:focus-within\)/);
  assert.match(css, /\.jt-result-actions-visible \.back-to-top:not\(:focus-visible\)\{visibility:hidden;pointer-events:none/);
  delete window.IntersectionObserver;
  assert.doesNotThrow(() => vm.runInNewContext(js, { window, document }));
});
