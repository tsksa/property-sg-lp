import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { leadCaptureHtml, LEAD_CAPTURE_CSS, sellerBlockHtml, TOWN_LINK_GUARD } from '../scripts/lib/estate-lead-capture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

// submit-lead.js silently discards anything under its time-on-form floor — it still
// returns HTTP 200 (deliberately, so bots can't tell), which js/estate-lead.js reads
// as success and shows "Got it." js/estate-lead.js shipped with no client-side gate
// at all, so any submit before the server floor — including a real visitor whose
// autofill fills name+phone in under a second — got told they succeeded while the
// lead was silently dropped on the floor (mirrors the bug fixed for
// new-launches/project-page-form.js). Assert the client never opens that window,
// whatever either threshold is set to.
test("estate-lead.js never lets a submit through before submit-lead.js's time-on-form floor", () => {
  const server = read('netlify/functions/submit-lead.js');
  const serverFloor = server.match(/tOnForm\s*<\s*(\d+)/);
  assert.ok(serverFloor, 'could not find the server time-on-form floor to compare against');

  const client = read('js/estate-lead.js');
  const clientGate = client.match(/Date\.now\(\)\s*-\s*loadedAt\s*<\s*(\d+)\)\s*\{/);
  assert.ok(clientGate, 'could not find a client time-on-form gate in js/estate-lead.js');
  const sharedGate = client.match(/jtWaitForSpamFloor\(form, loadedAt, (\d+)/);
  assert.ok(sharedGate && Number(sharedGate[1]) >= Number(serverFloor[1]), 'shared wait must respect the server floor');

  assert.ok(
    Number(clientGate[1]) >= Number(serverFloor[1]),
    `client allows submit at ${clientGate[1]}ms but the server floor is ${serverFloor[1]}ms — ` +
      'a real submission in that gap gets shown "Got it" while the lead is silently dropped',
  );
});

test('all town pages keep contact details disabled until the handler is attached', () => {
  const dir = path.join(ROOT, 'hdb-prices');
  let checked = 0;
  for (const town of fs.readdirSync(dir, {withFileTypes:true}).filter(entry => entry.isDirectory())) {
    const html = read(`hdb-prices/${town.name}/index.html`);
    const name = html.match(/id="estateLeadForm"[^>]*data-town="([^"]+)"/)?.[1];
    assert.ok(name, town.name);
    const contact = leadCaptureHtml(name, String);
    assert.ok(html.includes(contact) && html.includes(LEAD_CAPTURE_CSS), name + ' matches next refresh');
    assert.match(contact, /<form [^>]*method="post"[^>]*>\s*<fieldset disabled hidden>/);
    const [fields, direct] = contact.split('</fieldset>');
    assert.match(fields, /<label>Your name<input [^>]*name="name"[^>]*required><\/label>/);
    assert.match(fields, /<label>Phone number<input type="tel" name="phone" [^>]*required/);
    assert.match(fields, /<button type="submit">/);
    assert.match(fields, /href="\/privacy-policy.html"/);
    assert.doesNotMatch(direct, /<input|<button/);
    assert.match(direct, /href="tel:\+6581881488"/);
    assert.match(direct, /href="https:\/\/wa.me\/6581881488\?text=/);
    checked++;
  }
  assert.ok(checked >= 26);
});

test('with the shared helper blocked, a quick enquiry waits once and rechecks current values', async () => {
  for (const change of ['edited', 'invalid', 'trapped']) {
    let now = 10, timer, submit, trap = '';
    const calls = [];
    const button = {disabled:false, textContent:'Get my valuation'};
    const group = {disabled:true, hidden:true};
    const form = {
      elements: {name:{value:'Test'}, phone:{value:'88880000'}},
      getAttribute() { return 'Hougang'; },
      addEventListener(event, fn) {
        assert.equal(event, 'submit');
        assert.ok(group.disabled && group.hidden);
        submit = fn;
      },
      querySelector(selector) {
        if (selector === 'fieldset') return group;
        if (selector === 'button[type="submit"]') return button;
        if (selector === '[name="website_url"]') return {value:trap};
        return null;
      },
      checkValidity() { return !!this.elements.name.value; },
      reportValidity() { this.reported = true; },
      requestSubmit() {
        let prevented = false;
        submit({preventDefault() { prevented = true; }});
        assert.ok(prevented);
      },
    };
    const document = {
      addEventListener() {},
      querySelector() { return null; },
      getElementById() { return form; },
    };
    vm.runInNewContext(read('js/estate-lead.js'), {
      window:{location:{pathname:'/hdb-prices/hougang/'}}, document,
      Date: class extends Date { static now() { return now; } },
      setTimeout(callback, delay) {
        assert.equal(timer, undefined);
        timer = {callback, delay};
      },
      fetch(url, options) {
        assert.equal(url, '/.netlify/functions/submit-lead');
        assert.equal(options.method, 'POST');
        calls.push(JSON.parse(options.body));
        return new Promise(() => {});
      },
    });
    assert.ok(!group.hidden && !group.disabled);
    now += 150;
    form.requestSubmit();
    form.requestSubmit();
    assert.ok(button.disabled && !calls.length);
    assert.equal(timer.delay, 2850);
    now += timer.delay;
    form.elements.name.value = change === 'invalid' ? '   ' : 'Edited';
    if (change === 'trapped') trap = 'filled';
    timer.callback();
    await new Promise(resolve => setImmediate(resolve));
    if (change === 'edited') {
      assert.equal(calls.length, 1);
      assert.equal(calls[0].full_name, 'Edited');
      assert.equal(calls[0].time_on_form_ms, 3000);
    } else {
      assert.equal(calls.length, 0);
      assert.equal(button.disabled, false);
      if (change === 'invalid') assert.ok(form.reported);
    }
  }
});

// AUDIT.md S1/U6/C2: every town page carries the seller block directly under
// the price card, and its sold-price lookup is fetched on demand. Loading the
// widget with the page measured about 0.3s of LCP on a throttled phone.
test('every town page has the seller block under the price card, with a lazily loaded lookup', () => {
  const dir = path.join(ROOT, 'hdb-prices');
  const towns = fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'index.html')) && fs.statSync(path.join(dir, d)).isDirectory());
  assert.ok(towns.length >= 26, `expected 26 town pages, found ${towns.length}`);
  for (const town of towns) {
    const html = fs.readFileSync(path.join(dir, town, 'index.html'), 'utf8');
    const block = html.match(/<section class="est-sell"[\s\S]*?\n  <\/section>/)?.[0];
    assert.ok(block, `${town}: no seller block`);
    assert.ok(html.indexOf('class="est-sell"') < html.indexOf('<h2 id="town-ranks"'), `${town}: seller block is not above the flat-type table`);
    assert.match(block, /<h2 id="est-sell-h">Selling your HDB flat in [^<]+\?<\/h2>/, town);
    const salesLink = 'href="/neighbour-prices/#block-search"';
    assert.ok(block.split('<form')[0].includes(salesLink), town + ': block and street lookup before postal entry');
    const name = block.match(/Selling your HDB flat in ([^<]+)\?<\/h2>/)[1];
    assert.equal(block, sellerBlockHtml(name, String).trim(), town + ': match the monthly generator');
    const css = '<link rel="stylesheet" href="/assets/block-estimate.css">';
    assert.ok(html.split('</head>')[0].includes(css), town + ': button styling must be ready before the first tap');
    const head = html.split('</head>')[0];
    assert.equal(head.split(TOWN_LINK_GUARD).length, 2, town + ': capture input before the page can paint');
    assert.ok(head.indexOf(TOWN_LINK_GUARD) < head.indexOf('<script src="/js/estate-lead.js" defer>'), town);
    assert.match(block, /<form class="jte-form" action="\/neighbour-prices\/" method="get"/, `${town}: lookup form needs its no-JS fallback`);
    assert.match(block, /href="https:\/\/wa\.me\/6581881488\?text=/, `${town}: WhatsApp link`);
    assert.match(block, /href="#estateLeadForm"/, town);
    assert.doesNotMatch(block, /<script/, `${town}: the lookup must not load with the page`);
    assert.match(html, /id="estateLeadForm"/, town);
  }
  const client = fs.readFileSync(path.join(ROOT, 'js/estate-lead.js'), 'utf8');
  assert.match(client, /import\('\/assets\/block-estimate\.js'\)/);
  assert.match(client, /IntersectionObserver/);
  assert.match(client, /addEventListener\('jte:valuation'/);
});

test('the postal lookup brings the name field into view on the tap, without a delayed focus', () => {
  for (const hasName of [true, false]) {
    const events = {};
    const calls = [];
    const name = {
      focus({ preventScroll }) { calls.push(['focus', preventScroll]); },
      scrollIntoView({ block, behavior }) { calls.push(['name', block, behavior]); },
    };
    const form = {
      getAttribute() { return 'Bedok'; },
      addEventListener() {},
      querySelector(s) { return hasName && s === 'input[name="name"]' ? name : null; },
      scrollIntoView({ block, behavior }) { calls.push(['form', block, behavior]); },
    };
    const document = {
      getElementById(id) { return id === 'estateLeadForm' ? form : null; },
      querySelector() { return null; },
      addEventListener(key, fn) { events[key] = fn; },
    };
    vm.runInNewContext(read('js/estate-lead.js'), { document, window: {} });
    assert.deepEqual(calls, []);
    events['jte:valuation']();
    assert.deepEqual(calls, hasName
      ? [['focus', true], ['name', 'center', 'instant']]
      : [['form', 'center', 'instant']]);
  }
});

test('town lookups warm up below the screen without expanding above the ranking link', () => {
  for (const town of [true, false]) {
    let observed;
    const root = { querySelector: () => ({ addEventListener() {} }), addEventListener() {} };
    const document = {
      querySelector: selector => selector.includes('data-jt-estimate') ? root : null,
      getElementById: id => town && id === 'town-ranks' ? {} : null,
    };
    class IntersectionObserver {
      constructor(callback, options) { this.margin = options.rootMargin; }
      observe(element) { observed = [element, this.margin]; }
    }
    vm.runInNewContext(read('js/estate-lead.js'), { document, window: { IntersectionObserver }, IntersectionObserver });
    assert.deepEqual(observed, [root, town ? '0px 0px 400px' : '400px 0px']);
  }
});

test('a fast first search waits once for the lazy module and falls back on failure or timeout', async () => {
  for (const outcome of ['loaded', 'failed', 'timeout', 'edited-invalid']) {
    const load = Promise.withResolvers();
    const status = {}, button = {};
    let submit, timeout, inline = 0, fallback = 0;
    const form = {
      noValidate: outcome === 'timeout',
      reportValidity() { return outcome === 'failed'; },
      querySelector: selector => selector === '.jte-status' ? status : button,
      addEventListener: (name, listener) => { if (name === 'submit') submit = listener; },
      requestSubmit() {
        const event = { preventDefault() { this.prevented = true; } };
        submit(event);
        if (!event.prevented) inline++;
      },
      submit() { fallback++; },
    };
    const root = { dataset: {}, querySelector: () => form, addEventListener() {} };
    const document = {
      querySelector: selector => selector.includes('data-jt-estimate') ? root : null,
      getElementById: () => null,
    };
    vm.runInNewContext(read('js/estate-lead.js').replace("import('/assets/block-estimate.js')", 'moduleLoad'), {
      document, window: {}, moduleLoad: load.promise,
      setTimeout(fn) { timeout = fn; }, clearTimeout() {},
    });
    form.requestSubmit();
    form.requestSubmit();
    assert.equal(button.disabled, true);
    assert.match(status.textContent, /Loading/);
    assert.equal(inline + fallback, 0);
    if (outcome === 'timeout') timeout();
    if (outcome === 'failed' || outcome === 'edited-invalid') load.reject(new Error('offline'));
    else {
      root.dataset.jteReady = 'true';
      load.resolve();
    }
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual([inline, fallback], [
      Number(outcome === 'loaded'),
      Number(outcome === 'failed' || outcome === 'timeout'),
    ], outcome);
    assert.equal(button.disabled, false);
    assert.equal(status.textContent, '');
  }
});

// AUDIT.md G7: the condo district pages carry the same seller block under the
// price card. Condos have no block lookup, so it points at the project table.
test('every condo district page has the seller block under the price card', async () => {
  const { condoSellerBlockHtml, SELLER_BLOCK_CSS } = await import('../scripts/lib/estate-lead-capture.mjs');
  const { DISTRICTS } = await import('../scripts/lib/condo-districts.mjs');
  const dir = path.join(ROOT, 'condo-prices');
  const pages = fs.readdirSync(dir).filter((d) => /^d\d\d$/.test(d));
  assert.ok(pages.length >= 20, `expected the district pages, found ${pages.length}`);
  for (const name of pages) {
    const html = fs.readFileSync(path.join(dir, name, 'index.html'), 'utf8');
    const dn = Number(name.slice(1));
    const hasProjects = html.includes(`<h2 id="district-projects">District ${dn} condo prices by project</h2>`);
    const block = condoSellerBlockHtml({ dn, area: DISTRICTS[name.slice(1)].split(',')[0], hasProjects });
    assert.equal(html.split(block).length - 1, 1, `${name}: seller block missing or not as generated`);
    assert.equal(html.split('class="est-sell"').length - 1, 1, `${name}: one seller block only`);
    assert.ok(html.indexOf('class="vc') < html.indexOf(block), `${name}: seller block should follow the price card`);
    assert.ok(html.indexOf(block) < html.indexOf('<h2 id="district-sizes">'), `${name}: seller block should precede the size table`);
    assert.ok(html.includes(SELLER_BLOCK_CSS), `${name}: seller block styles missing`);
    assert.match(block, /href="https:\/\/wa\.me\/6581881488\?text=[^"]*District%20\d+/, `${name}: WhatsApp message names the district`);
    assert.match(block, /data-cta="whatsapp-condo-seller"/);
    assert.match(block, /href="\/valuation\.html"/);
    // Joe's standing rule: no fees, track record or testimonials without his say.
    assert.doesNotMatch(decodeURIComponent(block), /\d%|commission|\d+\+|sold \d|review/i,`${name}: block must not state fees, records or reviews`);
  }
  assert.doesNotMatch(read('condo-prices/index.html'), /class="est-sell"/, 'the district hub has no seller block');
  const generator = read('scripts/generate-condo-pages.mjs');
  assert.match(generator, /\$\{condoSellerBlockHtml\(\{ dn, area: areaName\.split\(','\)\[0\], hasProjects: projectList\.length > 0 \}\)\}\n\$\{districtBreakdown\(/, 'the monthly refresh must keep emitting the block');
});

// The seller checklist and web fonts can move an already linked price section
// before the window finishes loading. Use the same offsets as the town pages.
async function linkedTown({ top = -114, hash = '#rent', type = 'navigate', early, event, late, changed, target = true } = {}) {
  const window = new EventTarget();
  window.location = { hash };
  window.AbortController = AbortController;
  vm.runInNewContext(TOWN_LINK_GUARD.slice('<script>'.length, -'</script>'.length), {
    window, location: window.location, AbortController,
    addEventListener: window.addEventListener.bind(window),
  });
  if (early) window.dispatchEvent(new Event(early));
  const fonts = Promise.withResolvers();
  const frames = [];
  const calls = [];
  const section = {
    getBoundingClientRect: () => ({ top }),
    scrollIntoView: options => calls.push([options.block, options.behavior]),
  };
  const form = { addEventListener() {}, querySelector() { return null; }, getAttribute() { return 'Toa Payoh'; } };
  const document = {
    fonts: { ready: fonts.promise },
    addEventListener() {},
    getElementById: id => id === 'estateLeadForm' ? form : null,
    querySelector: selector => {
      const anchor = {
        '#rent': 'section[data-est]', '#3-room': 'section[data-est]', '#estateLeadForm': '#estateLeadForm',
        '#town-ranks': '#town-ranks', '#recent-ranks': '#recent-ranks',
        '#queenstown-mrt': 'section[data-est] > h3[id$="-mrt"]',
        '#pasir-ris-budget': 'section[data-est] > [data-ts-ceiling]', '#medians': '#medians',
      }[hash];
      return target && anchor && selector.split(', ').includes(anchor + ':target') ? section : null;
    },
  };
  vm.runInNewContext(read('js/estate-lead.js'), {
    window, document, AbortController,
    performance: { getEntriesByType: () => [{ type }] },
    getComputedStyle: () => ({ scrollMarginTop: '88px' }),
    requestAnimationFrame: fn => frames.push(fn),
  });
  if (event) window.dispatchEvent(new Event(event));
  window.dispatchEvent(new Event('load'));
  assert.equal(calls.length, 0);
  if (changed) window.location.hash = '#4-room';
  fonts.resolve();
  await new Promise(resolve => setImmediate(resolve));
  if (late) window.dispatchEvent(new Event(late));
  for (const frame of frames) frame();
  return calls;
}

test('a displaced price or valuation link settles once after the checklist and fonts load', async () => {
  for (const options of [{ top: -114 }, { hash: '#3-room', top: 607 }, { hash: '#estateLeadForm', top: 22 }]) {
    assert.deepEqual(await linkedTown(options), [['start', 'instant']]);
  }
  for (const top of [79, 88, 111]) assert.deepEqual(await linkedTown({ top }), []);
});

test('shared ranking, MRT and budget links settle after the seller checklist without overriding input', async () => {
  for (const hash of ['#town-ranks', '#recent-ranks', '#queenstown-mrt', '#pasir-ris-budget']) {
    assert.deepEqual(await linkedTown({ hash, top: 590 }), [['start', 'instant']], hash);
    assert.deepEqual(await linkedTown({ hash, top: 96 }), [], hash);
    assert.deepEqual(await linkedTown({ hash, top: 590, late: 'wheel' }), [], hash);
    assert.deepEqual(await linkedTown({ hash, top: 590, type: 'back_forward' }), [], hash);
  }
  assert.deepEqual(await linkedTown({ hash: '#medians', top: 590 }), []);
});

test('town links respect navigation, user input and other targets', async () => {
  for (const options of [{ type: 'back_forward' }, { type: 'reload' }, { hash: '' }, { target: false }, { changed: true }]) {
    assert.deepEqual(await linkedTown(options), []);
  }
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'hashchange', 'pagehide']) {
    assert.deepEqual(await linkedTown({ early: event }), [], 'before estate-lead.js ' + event);
    assert.deepEqual(await linkedTown({ event }), [], event);
    assert.deepEqual(await linkedTown({ late: event }), [], event);
  }
});

test('town contacts distinguish buyers from sellers and reject blank names before a POST', () => {
  const listeners = {};
  const contacts = new Map();
  const link = () => ({
    attributes: {},
    setAttribute(k,v) { this.attributes[k] = v; },
    hasAttribute(k) { return k in this.attributes; },
  });
  const form = {
    elements: {name: {value: '   '}, phone: {value: ' 91234567 '}},
    addEventListener(event, handler) { listeners[event] = handler; },
    getAttribute() { return 'Woodlands'; },
    querySelector(s) { return s === 'button[type="submit"]' ? {disabled: false} : null; },
    checkValidity() { return !!this.elements.name.value; },
    reportValidity() { this.reported = true; },
  };
  const document = {
    getElementById(id) { return id === 'estateLeadForm' ? form : null; },
    addEventListener() {},
    querySelector(selector) {
      if (!selector.includes('whatsapp-estate')) return null;
      const node = link();
      contacts.set(selector, node);
      return node;
    },
  };
  vm.runInNewContext(read('js/estate-lead.js'), {document, window: {}});
  assert.deepEqual([...contacts.values()].map(({attributes: a}) => [a['data-cta-location'],a['data-lead-type']]).sort(), [
    ['estate_buyer_price','hdb_buyer'], ['estate_seller','valuation'], ['estate_valuation','valuation'],
  ]);
  listeners.submit({preventDefault() {}});
  assert.equal(form.reported, true);
  assert.equal(form.elements.phone.value, '91234567');
});
