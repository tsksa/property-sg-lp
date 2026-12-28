import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const helper = read('assets/conversion-tracking.js');
const key = 'jt_lead_attribution_v1';

function harness({ referrer = '', consent = 'accepted', session = new Map(), search = '', pathname = '/', blocked = false, now = 1000000 } = {}) {
  const local = new Map(consent ? [['pdpa_consent', consent]] : []);
  const events = [], pixels = [], clicks = [], messages = [];
  const storage = map => ({
    getItem(k) { if (blocked) throw Error('blocked'); return map.get(k) ?? null; },
    setItem(k, v) { if (blocked) throw Error('blocked'); map.set(k, v); },
    removeItem(k) { if (blocked) throw Error('blocked'); map.delete(k); },
  });
  const context = vm.createContext({
    URL, URLSearchParams, Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    localStorage: storage(local), sessionStorage: storage(session),
    location: { origin:'https://joetay.com', hostname:'joetay.com', pathname, search, href: `https://joetay.com${pathname}${search}` },
    document: { referrer, addEventListener(type, callback) { if (type === 'click') clicks.push(callback); } },
    gtag: (...args) => events.push(args), fbq: (...args) => pixels.push(args),
    addEventListener(type, callback) { if (type === 'message') messages.push(callback); },
  });
  context.window = context;
  vm.runInContext(helper, context);
  return {
    context, events, pixels, session, local,
    attribution: () => JSON.parse(JSON.stringify(context.jtGetLeadAttribution())),
    click(id) { clicks.forEach(fn => fn({ target: { closest: selector => selector.split(', ').includes(`#${id}`) ? {} : null } })); },
    contact(href, attributes = {}) {
      const a = {
        href,
        textContent: 'Contact Joe',
        getAttribute: name => name === 'href' ? href : (attributes[name] ?? null),
      };
      clicks.forEach(fn => fn({ target: { closest: selector => selector === 'a[href]' ? a : null } }));
    },
    booking(origin) { messages.forEach(fn => fn({ origin, data: { event: 'calendly.event_scheduled' } })); },
  };
}

test('one successful homepage form produces exactly one GA4 and one Meta lead', () => {
  const h = harness();
  const html = read('index.html');
  const success = html.slice(html.indexOf('function showFormSuccess('), html.indexOf('function showFormError('));
  vm.runInContext(success, h.context);
  h.context.showFormSuccess({ innerHTML: '', querySelector: () => ({ focus() {} }) }, 'Done', 'Thanks', { lead_type: 'consultation' });
  assert.equal(h.events.filter(e => e[1] === 'generate_lead').length, 1);
  assert.equal(h.pixels.filter(e => e[1] === 'Lead').length, 1);
});

test('every event names the kind of page it came from (AUDIT.md C6)', () => {
  for (const [pathname, type] of [
    ['/', 'home'], ['/index.html', 'home'],
    ['/hdb-prices/punggol/', 'hdb_prices'], ['/condo-prices/district-9/', 'condo_prices'],
    ['/insights/how-to-sell-hdb-flat-singapore.html', 'guide'], ['/sell/guide/', 'seller_guide_hub'],
    ['/sell-hdb/singapore/', 'lander'], ['/sell/', 'lander'], ['/rent-out/', 'lander'],
    ['/buy/', 'service_page'], ['/rent/', 'service_page'], ['/valuation.html', 'valuation'],
    ['/calculator/', 'tool'], ['/stamp-duty-calculator/', 'tool'], ['/neighbour-prices/', 'tool'],
    ['/faq/', 'reference'], ['/about-joe/', 'about'], ['/zh/sell-hdb/', 'chinese'],
    ['/new-launches/hougang-central-residences.html', 'new_launches'], ['/privacy-policy.html', 'other'],
    ['/hdb-prices', 'hdb_prices'], ['/condo-prices', 'condo_prices'], ['/new-launches', 'new_launches'],
    ['/insights', 'guide'], ['/sell/guide', 'seller_guide_hub'], ['/sell', 'lander'], ['/buy', 'service_page'],
    ['/zh', 'chinese'], ['/industrial', 'industrial'], ['/about-joe', 'about'],
    ['/faq', 'reference'], ['/calculator', 'tool'], ['/neighbour-prices', 'tool'],
    ['/hdb-prices-test', 'other'], ['/calculator.html', 'other'], ['/sell/guidebook', 'lander'],
  ]) {
    const h = harness({ pathname });
    h.contact('https://wa.me/6581881488', { 'data-cta-location': 'test' });
    assert.equal(h.events[0][2].page_type, type, pathname);
    assert.equal(h.events[0][2].page_path, pathname);
  }
});

test('contact intent stays separate from leads and only genuine Calendly-origin messages count', () => {
  const h = harness();
  h.contact('https://wa.me/6581881488');
  assert.equal(h.events[0][1], 'contact_click');
  assert.equal(h.events[0][2].contact_method, 'whatsapp');
  assert.equal(h.pixels[0][1], 'ContactClick');
  h.booking('https://example.com');
  assert.equal(h.events.length, 1);
  h.booking('https://calendly.com');
  assert.equal(h.events[1][1], 'generate_lead');
  assert.equal(h.events[1][2].lead_type, 'calendly_booking');
});

test('contact tracking strips prefilled message content from WhatsApp URLs', () => {
  const h = harness();
  h.contact('https://wa.me/6581881488?text=Loan%20amount%20S%24300%2C000');

  assert.equal(h.events[0][1], 'contact_click');
  assert.equal(h.events[0][2].link_url, 'https://wa.me/6581881488');
  assert.doesNotMatch(JSON.stringify(h.events[0][2]), /300|Loan%20amount/);
});

test('calculator entry links record fixed labels without financial values', () => {
  const h = harness();
  h.contact('/calculator/#resaleCashPanel', {
    'data-calculator': 'resale_cash_readiness',
    'data-entry-point': 'downpayment_guide',
  });

  assert.equal(h.events.length, 1);
  assert.equal(h.events[0][1], 'calculator_entry_click');
  assert.equal(h.events[0][2].calculator, 'resale_cash_readiness');
  assert.equal(h.events[0][2].action, 'open');
  assert.equal(h.events[0][2].entry_point, 'downpayment_guide');
  for (const key of ['price', 'valuation', 'loan', 'cpf', 'deposit', 'cash', 'reserve', 'shortfall']) {
    assert.equal(key in h.events[0][2], false);
  }
});

test('on-site CTA links record cta_click with fixed labels and a path without query or hash', () => {
  const h = harness();
  h.contact('/valuation.html?propType=HDB#form', {
    'data-cta-location': 'insights_sell_first_mid',
    'data-lead-type': 'valuation',
  });

  assert.equal(h.events.length, 1);
  assert.equal(h.events[0][1], 'cta_click');
  assert.equal(h.events[0][2].cta_location, 'insights_sell_first_mid');
  assert.equal(h.events[0][2].lead_type, 'valuation');
  assert.equal(h.events[0][2].link_path, '/valuation.html');
  assert.doesNotMatch(JSON.stringify(h.events[0][2]), /propType|#form/);
  assert.equal(h.pixels.length, 0);
});

test('a calculator CTA records both its entry click and its cta_click', () => {
  const h = harness();
  h.contact('/calculator/', {
    'data-calculator': 'repayment',
    'data-entry-point': 'hdb_vs_bank_guide',
    'data-cta-location': 'insights_hdb_vs_bank_mid',
    'data-lead-type': 'hdb_buyer',
  });

  assert.deepEqual(h.events.map(e => e[1]), ['calculator_entry_click', 'cta_click']);
  assert.equal(h.events[1][2].link_path, '/calculator/');
});

test('cta_click ignores external and unlabelled links, rejects odd labels and respects consent', () => {
  const h = harness();
  h.contact('/valuation.html');
  h.contact('https://example.com/offer', { 'data-cta-location': 'insights_sell_first_end' });
  h.contact('//example.com/offer', { 'data-cta-location': 'insights_sell_first_end' });
  assert.equal(h.events.length, 0);

  h.contact('/#book', { 'data-cta-location': 'mid cta <b>', 'data-lead-type': 'a@b.com' });
  assert.equal(h.events[0][2].cta_location, 'unclassified');
  assert.equal(h.events[0][2].lead_type, 'unclassified');
  assert.equal(h.events[0][2].link_path, '/');

  const declined = harness({ consent: 'declined' });
  declined.contact('/valuation.html', { 'data-cta-location': 'insights_sell_first_end' });
  const unanswered = harness({ consent: null });
  unanswered.contact('/valuation.html', { 'data-cta-location': 'insights_sell_first_end' });
  assert.equal(declined.events.length + unanswered.events.length, 0);
});

test('WhatsApp CTAs still record contact_click only, never a second cta_click', () => {
  const h = harness();
  h.contact('https://wa.me/6581881488?text=Hi', { 'data-cta-location': 'calculator_guide_end', 'data-lead-type': 'buyer_financing' });
  assert.deepEqual(h.events.map(e => e[1]), ['contact_click']);
});

test('calculator v2 tracks consented starts and results once per tool, never from link clicks', () => {
  const h = harness();
  h.context.jtTrackCalculator('affordability', 'start');
  h.context.jtTrackCalculator('affordability', 'start');
  h.context.jtTrackCalculator('affordability', 'result');
  h.context.jtTrackCalculator('affordability', 'result');
  assert.deepEqual(h.events.map(e => e[1]), ['calculator_started', 'calculator_result_generated']);
  assert.equal(h.events[1][2].funnel_version, '2');
  h.contact('https://wa.me/6581881488?text=private');
  assert.equal(h.events[2][2].calculator, 'affordability');
  assert.doesNotMatch(JSON.stringify(h.events), /private/);
  h.context.jtTrackCalculator('repayment', 'result');
  assert.deepEqual(h.events.slice(3).map(e => e[1]), ['calculator_started', 'calculator_result_generated']);
  const before = h.events.length;
  h.context.jtTrackCalculator('private financial data', 'result');
  h.context.jtTrackCalculator('repayment', 'unknown');
  assert.equal(h.events.length, before);
});

test('tool contact buttons keep their own calculator after cross-tool interaction', () => {
  const buttons = [
    ['calculator/index.html', 'calcWhatsapp', 'affordability'],
    ['calculator/index.html', 'repaymentWhatsapp', 'repayment'],
    ['calculator/index.html', 'resaleCashWhatsapp', 'resale_cash_readiness'],
    ['bto-calculator/index.html', 'calcWhatsapp', 'bto'],
    ['stamp-duty-calculator/index.html', 'calcWhatsapp', 'stamp-duty'],
    ['renovation-loan-calculator/index.html', 'calcWhatsapp', 'renovation-loan'],
  ];
  for (const [file, id, calculator] of buttons) {
    const tag = read(file).match(new RegExp(`<a\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
    assert.ok(tag, `${file}: ${id} exists`);
    const label = tag.match(/data-contact-calculator="([^"]+)"/)?.[1];
    assert.equal(label, calculator);
    const h = harness();
    h.context.jtTrackCalculator(calculator, 'result');
    h.context.jtTrackCalculator(calculator === 'repayment' ? 'affordability' : 'repayment', 'result');
    h.contact('https://wa.me/6581881488?text=private', { 'data-contact-calculator': label });
    const contacts = h.events.filter(e => e[1] === 'contact_click');
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0][2].calculator, calculator);
    assert.equal(contacts[0][2].funnel_version, '2');
    assert.equal(h.events.filter(e => e[1] === 'calculator_entry_click').length, 0);
    assert.doesNotMatch(JSON.stringify(contacts), /private/);
  }
});

test('explicit contact labels work before interaction, reject unknown labels and respect consent', () => {
  const h = harness();
  h.contact('tel:+6581881488', { 'data-contact-calculator': 'affordability' });
  assert.equal(h.events[0][2].calculator, 'affordability');
  assert.equal(h.events.length, 1); // Contact does not fabricate start or result stages.
  h.context.jtTrackCalculator('repayment', 'result');
  h.contact('tel:+6581881488', { 'data-contact-calculator': 'private-value' });
  assert.equal(h.events.at(-1)[2].calculator, undefined);
  assert.doesNotMatch(JSON.stringify(h.events), /private-value/);
  const declined = harness({ consent: 'declined' });
  declined.contact('tel:+6581881488', { 'data-contact-calculator': 'affordability' });
  assert.equal(declined.events.length, 0);
});

test('calculator v2 does not consume stages before consent and stops on withdrawal', () => {
  for (const consent of [null, 'declined']) {
    const h = harness({consent});
    h.context.jtTrackCalculator('bto', 'result');
    assert.equal(h.events.length, 0);
    h.local.set('pdpa_consent', 'accepted');
    // A full decline also sets the GA disable guard; require a fresh page for reacceptance.
    if (consent === null) {
      h.context.jtTrackCalculator('bto', 'result');
      assert.equal(h.events.length, 2);
      h.local.set('pdpa_consent', 'declined');
      h.context.jtTrackCalculator('repayment', 'result');
      assert.equal(h.events.length, 2);
    }
  }
});

test('lead form funnel records fixed stages without form values or duplicate starts', () => {
  const h = harness();
  const listeners = {};
  const attrs = {};
  const form = {
    id: 'heroForm',
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
  };
  h.context.jtObserveLeadForm(form, {leadType:'consultation'});
  listeners.input[0]({target:{value:'private name'}});
  listeners.input[0]({target:{value:'private phone'}});
  h.context.jtTrackLeadFormStage(form, 'start');
  h.context.jtTrackLeadFormStage(form, 'submit_attempt');
  h.context.jtTrackLeadFormStage(form, 'recovery', {failure_type:'submission_error'});
  h.context.jtTrackLeadFormStage(form, 'success');

  assert.deepEqual(h.events.map(event => event[1]), [
    'lead_form_start',
    'lead_form_submit_attempt',
    'lead_form_recovery',
    'lead_form_submit_success',
  ]);
  for(const event of h.events){
    assert.equal(event[2].form_id, 'heroForm');
    assert.equal(event[2].lead_type, 'consultation');
    assert.doesNotMatch(JSON.stringify(event[2]), /private name|private phone/);
  }
  assert.equal(h.pixels.length, 0);
});

test('lead form funnel collapses native invalid fields into one validation event', () => {
  const h = harness();
  const listeners = {};
  const attrs = {};
  let timer;
  h.context.setTimeout = callback => { timer = callback; return 1; };
  const form = {
    id: 'footerNewsletter',
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
  };
  h.context.jtObserveLeadForm(form, {leadType:'newsletter_signup'});
  listeners.invalid[0]({});
  listeners.invalid[0]({});
  timer();

  assert.deepEqual(h.events.map(event => event[1]), [
    'lead_form_start',
    'lead_form_validation_error',
  ]);
  assert.equal(h.events[1][2].error_count, 2);
});

test('homepage wires all lead forms to privacy-safe funnel stages', () => {
  const html = read('index.html');
  for(const [id, leadType] of [
    ['heroForm','consultation'],
    ['valPopupForm','valuation'],
    ['exitForm','newsletter_signup'],
    ['footerNewsletter','newsletter_signup'],
    ['finalForm','final_cta_consultation'],
  ]){
    assert.match(html, new RegExp(`\\['${id}','${leadType}'\\]`));
  }
  assert.match(html, /jtTrackLeadFormStage\(form,'submit_attempt'/);
  assert.match(html, /jtTrackLeadFormStage\(form,'success'/);
  assert.match(html, /jtTrackLeadFormStage\(form,'recovery'/);
  assert.doesNotMatch(html, /jtTrackLeadFormStage\([^)]*(?:full_name|mobile_number|email_address)/);
});

test('form recovery keeps fields in place and exposes a tracked WhatsApp fallback', () => {
  const h = harness();
  let banner = null;
  const makeNode = tagName => ({
    tagName: tagName.toUpperCase(),
    attrs: {}, children: [], style: {}, textContent: '', focused: false,
    setAttribute(name, value) { this.attrs[name] = value; },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
    focus() { this.focused = true; },
  });
  const container = {
    insertBefore(child) { banner = child; child.parentNode = this; },
  };
  const submit = { parentNode: container, nextSibling: null };
  const form = {
    querySelector(selector) {
      if(selector === 'button[type="submit"]') return submit;
      if(selector === '[data-jt-form-recovery]') return banner;
      return null;
    },
    appendChild(child) { banner = child; },
  };
  h.context.document.createElement = makeNode;
  h.context.document.createTextNode = text => ({ textContent: text });

  const result = h.context.jtShowFormRecovery(form, {
    leadType: 'valuation',
    ctaLocation: 'valuation_form_recovery',
    whatsappText: 'Hi Joe, valuation help please',
  });

  assert.equal(result, banner);
  assert.equal(banner.attrs.role, 'alert');
  assert.equal(banner.attrs.tabindex, '-1');
  assert.equal(banner.focused, true);
  const link = banner.children.find(child => child.tagName === 'A');
  assert.ok(link.href.includes('text=Hi%20Joe%2C%20valuation%20help%20please'));
  assert.equal(link.attrs['data-cta-location'], 'valuation_form_recovery');
  assert.equal(link.attrs['data-lead-type'], 'valuation');

  h.contact(link.href, link.attrs);
  assert.equal(h.events[0][2].cta_location, 'valuation_form_recovery');
  assert.equal(h.events[0][2].lead_type, 'valuation');

  h.context.document.documentElement = { getAttribute: () => 'zh-Hans-SG' };
  const previous = banner.children.length;
  h.context.jtShowFormRecovery(form, { whatsappText: '您好 Joe' });
  const chinese = banner.children.slice(previous).map(part => part.textContent).join('');
  assert.match(chinese, /无法发送.*请重试.*WhatsApp 直接联系 Joe/);
  assert.doesNotMatch(chinese, /Try again/);
});

test('shared lead validation persists field errors and moves focus to the first invalid field', () => {
  const h = harness();
  const nodes = [];
  const makeNode = tagName => ({
    tagName: tagName.toUpperCase(), attrs: {}, hidden: false, style: {}, textContent: '',
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    removeAttribute(name) { delete this.attrs[name]; },
  });
  const parent = {
    insertBefore(node) { nodes.push(node); node.parentNode = this; },
  };
  const field = {
    parentNode: parent, nextSibling: null, valid: false, focused: false, attrs: {},
    checkValidity() { return this.valid; },
    focus() { this.focused = true; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    removeAttribute(name) { delete this.attrs[name]; },
  };
  const submit = { parentNode: parent };
  const form = {
    id: 'testForm', elements: {name: field},
    querySelector(selector) {
      if(selector === 'button[type="submit"]') return submit;
      if(selector === '[data-jt-validation-summary]') return nodes.find(node => 'data-jt-validation-summary' in node.attrs) || null;
      const match = selector.match(/\[data-jt-field-error="(.+)"\]/);
      return match ? nodes.find(node => node.attrs['data-jt-field-error'] === match[1]) || null : null;
    },
    appendChild(node) { nodes.push(node); },
  };
  h.context.document.createElement = makeNode;

  assert.equal(h.context.jtValidateLeadForm(form, [{name:'name',message:'Please enter your name.'}]), false);
  const error = nodes.find(node => node.attrs['data-jt-field-error'] === 'name');
  const summary = nodes.find(node => 'data-jt-validation-summary' in node.attrs);
  assert.equal(field.attrs['aria-invalid'], 'true');
  assert.equal(field.attrs['aria-describedby'], 'testForm-name-error');
  assert.equal(error.textContent, 'Please enter your name.');
  assert.equal(error.hidden, false);
  assert.equal(summary.attrs.role, 'alert');
  assert.match(summary.textContent, /Please enter your name\./);
  assert.equal(field.focused, true);

  field.valid = true;
  assert.equal(h.context.jtValidateLeadForm(form, [{name:'name'}]), true);
  assert.equal(field.attrs['aria-invalid'], undefined);
  assert.equal(field.attrs['aria-describedby'], undefined);
  assert.equal(error.hidden, true);
  assert.equal(summary.hidden, true);
});

test('inline feedback follows the first invalid control and clears only its own description on correction', () => {
  const h = harness();
  const nodes = [];
  const attrs = { 'aria-describedby':'phone-hint' };
  const parentNode = { insertBefore(node) { nodes.push(node); } };
  let onInput, scrolled;
  const field = {
    parentNode, validity: { valid: false },
    addEventListener(type, fn) { assert.equal(type, 'input'); assert.equal(onInput, undefined); onInput = fn; },
    checkValidity() { return this.validity.valid; },
    getAttribute(key) { return attrs[key]; },
    setAttribute(key, value) { attrs[key] = value; },
    removeAttribute(key) { delete attrs[key]; },
    focus() {},
    scrollIntoView(options) { scrolled = options.block; },
  };
  const form = {
    id: 'sellHdbForm', elements: { phone:field },
    hasAttribute(key) { return key === 'data-inline-errors'; },
    querySelector(selector) {
      if(selector === 'button[type="submit"]') return { parentNode };
      if(selector === '[aria-invalid="true"]') return attrs['aria-invalid'] ? field : null;
      if(selector === '[data-jt-validation-summary]') return nodes[0];
      if(selector === '[data-jt-field-error="phone"]') return nodes[1];
    },
  };
  h.context.document.documentElement = { getAttribute: () => 'zh-Hans-SG' };
  h.context.document.createElement = () => ({ style: {}, setAttribute() {} });
  const fields = [{name:'phone', message:'请输入手机号码。'}];
  for(let attempt = 0; attempt < 2; attempt++){
    assert.equal(h.context.jtValidateLeadForm(form, fields), false);
    assert.equal(nodes.length, 2);
    assert.equal(attrs['aria-describedby'], 'phone-hint sellHdbForm-phone-error');
    assert.equal(nodes[1].textContent, fields[0].message);
    assert.doesNotMatch(nodes[1].style.cssText, /clip:|position:absolute/);
    assert.equal(nodes[0].textContent, '请更正标出的资料。');
    assert.equal(scrolled, 'nearest');
    onInput();
    assert.equal(nodes[1].hidden, false);
    field.validity.valid = true;
    onInput();
    assert.equal(attrs['aria-describedby'], 'phone-hint');
    assert.equal(attrs['aria-invalid'], undefined);
    assert.ok(nodes[0].hidden && nodes[1].hidden);
    field.validity.valid = false;
  }
});

test('shared spam-floor wait preserves a valid fast submission instead of dropping its click', () => {
  const h = harness({now: 1000000});
  let timer = null;
  h.context.setTimeout = callback => { timer = callback; return 1; };
  const nodes = [];
  const makeNode = tagName => ({
    tagName: tagName.toUpperCase(), attrs: {}, hidden: false, style: {}, textContent: '',
    setAttribute(name, value) { this.attrs[name] = String(value); },
  });
  const parent = { insertBefore(node) { nodes.push(node); node.parentNode = this; } };
  const submit = {parentNode: parent, innerHTML: 'Send', textContent: 'Send', disabled: false};
  const form = {
    querySelector(selector) {
      if(selector === 'button[type="submit"]') return submit;
      if(selector === '[data-jt-form-wait]') return nodes.find(node => 'data-jt-form-wait' in node.attrs) || null;
      return null;
    },
    appendChild(node) { nodes.push(node); },
  };
  h.context.document.createElement = makeNode;
  let retries = 0;

  assert.equal(h.context.jtWaitForSpamFloor(form, 999900, 3000, () => { retries += 1; }), false);
  assert.equal(submit.disabled, true);
  assert.equal(nodes[0].attrs.role, 'status');
  assert.equal(typeof timer, 'function');
  timer();
  assert.equal(retries, 1);
  assert.equal(submit.disabled, false);
  assert.equal(nodes[0].hidden, true);
  h.context.document.documentElement = { getAttribute: () => 'zh-Hans-SG' };
  assert.equal(h.context.jtWaitForSpamFloor(form, 999900, 3000, () => { retries += 1; }), false);
  assert.equal(nodes[0].textContent, '正在处理您的咨询…');
  assert.equal(submit.textContent, '请稍候…');
  timer();
  assert.equal(retries, 2);
});

test('high-intent form failures use the shared non-blocking recovery UI', () => {
  const directPaths = [
    'valuation.html',
    'sell/index.html',
    'sell-hdb/singapore/index.html',
    'rent-out/index.html',
    'new-launches/new-launches.js',
    'new-launches/project-page-form.js',
  ];
  for(const file of directPaths){
    const source = read(file);
    assert.match(source, /jtShowFormRecovery/, `${file}: shared recovery helper missing`);
    assert.doesNotMatch(source, /alert\(["']Sorry, something went wrong/, `${file}: blocking failure alert remains`);
  }

  const launchDir = new URL('../new-launches/', import.meta.url);
  for(const entry of fs.readdirSync(launchDir).filter(name => name.endsWith('.html'))){
    const source = read(`new-launches/${entry}`);
    if(!source.includes('id="projectForm"') || source.includes('project-page-form.js')) continue;
    assert.match(source, /jtShowFormRecovery/, `${entry}: inline project form lacks shared recovery`);
    assert.doesNotMatch(source, /alert\(["']Sorry, something went wrong/, `${entry}: blocking failure alert remains`);
  }
});

test('decline disables the actual measurement ID, clears attribution and stops events on this page', () => {
  for (const id of ['cookieDecline', 'jtConsentDecline']) {
    const h = harness({ consent: 'accepted', search: '?utm_source=facebook' });
    assert.ok(h.session.has(key));
    h.click(id);
    assert.equal(h.context['ga-disable-G-1YQE8JN66P'], true);
    assert.equal(h.session.has(key), false);
    h.context.gtag('event', 'inline_event', {});
    h.context.jtTrackConversion('generate_lead', {});
    h.contact('tel:+6581881488');
    h.booking('https://calendly.com');
    assert.equal(h.events.length, 0);
    assert.equal(h.pixels.length, 0);
    assert.deepEqual(h.attribution(), {});
  }
});

test('returning declined visitors never enqueue helper conversion events', () => {
  const h = harness({ consent: 'declined', search: '?utm_source=facebook' });
  assert.equal(h.context['ga-disable-G-1YQE8JN66P'], true);
  h.context.jtTrackConversion('generate_lead', {});
  assert.equal(h.events.length, 0);
  assert.equal(h.pixels.length, 0);
  assert.equal(h.session.size, 0);
});

test('visitors who have not answered the consent prompt do not enqueue conversion events', () => {
  const h = harness({ consent: null });
  h.context.jtTrackConversion('generate_lead', {});
  h.contact('https://wa.me/6581881488');
  h.booking('https://calendly.com');
  assert.equal(h.events.length, 0);
  assert.equal(h.pixels.length, 0);
});

test('no campaign persistence until acceptance; both banners capture the current entry', () => {
  for (const id of ['cookieAccept', 'jtConsentAccept']) {
    const h = harness({ consent: null, search: '?utm_source=facebook&utm_campaign=hdb_aug26', pathname: '/insights/hdb-income-ceiling-2026-ndr-changes.html' });
    assert.equal(h.session.size, 0);
    h.click(id);
    assert.ok(h.session.has(key));
    h.local.set('pdpa_consent', 'accepted');
    assert.equal(h.attribution().utm_campaign, 'hdb_aug26');
  }
});

test('accepted campaign survives article-to-homepage navigation without mixing later campaigns', () => {
  const article = harness({ consent: 'accepted', pathname: '/insights/hdb-income-ceiling-2026-ndr-changes.html', search: '?utm_source=facebook&utm_medium=social&utm_campaign=hdb_aug26' });
  const home = harness({ consent: 'accepted', session: article.session });
  assert.deepEqual(home.attribution(), {
    landing_page: '/insights/hdb-income-ceiling-2026-ndr-changes.html',
    utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'hdb_aug26',
  });
  const later = harness({ consent: 'accepted', session: article.session, pathname: '/calculator/', search: '?utm_source=newsletter' });
  assert.deepEqual(later.attribution(), { landing_page: '/calculator/', utm_source: 'newsletter' });
  assert.match(read('index.html'), /typeof window\.jtGetLeadAttribution==='function'\?window\.jtGetLeadAttribution\(\):_utm/);
});

test('homepage submission uses consented entry attribution in the actual request body', async () => {
  const article = harness({ consent: 'accepted', pathname: '/insights/hdb-income-ceiling-2026-ndr-changes.html', search: '?utm_source=facebook&utm_campaign=hdb_aug26' });
  const home = harness({ consent: 'accepted', session: article.session });
  const html = read('index.html');
  const submit = html.slice(html.indexOf("const FORM_ENDPOINT="), html.indexOf('function showFormSuccess('));
  let body;
  // In-memory stub only: never submits a production lead or sends an event.
  home.context.fetch = async (url, options) => {
    assert.equal(url, '/.netlify/functions/submit-lead');
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true }) };
  };
  vm.runInContext(submit, home.context);
  await home.context.submitLead({ lead_type: 'consultation' });
  assert.equal(body.utm_source, 'facebook');
  assert.equal(body.utm_campaign, 'hdb_aug26');
  assert.equal(body.landing_page, '/insights/hdb-income-ceiling-2026-ndr-changes.html');
  assert.equal(body.source_site, 'joetay.com');
  assert.equal(home.events.length, 0);
  home.click('cookieDecline');
  await home.context.submitLead({ lead_type: 'consultation' });
  assert.equal(body.utm_source, undefined);
  assert.equal(body.landing_page, undefined);
});

test('malformed, expired and future-dated records are not reused', () => {
  for (const raw of ['{', 'null', JSON.stringify({ expiresAt: 0, utm_source: 'stale' }), JSON.stringify({ expiresAt: 999999999, utm_source: 'future' })]) {
    const h = harness({ consent: 'accepted', session: new Map([[key, raw]]) });
    assert.deepEqual(h.attribution(), { landing_page: '/' });
  }
  const first = harness({ consent: 'accepted', search: '?utm_source=facebook' });
  const expired = harness({ consent: 'accepted', session: first.session, now: 2800001 });
  assert.deepEqual(expired.attribution(), { landing_page: '/' });
});

test('storage errors do not break forms, and unknown URL fields are never persisted', () => {
  const h = harness({ blocked: true, search: '?utm_source=facebook' });
  assert.equal(h.attribution().utm_source, 'facebook');
  h.context.jtTrackConversion('generate_lead', {});
  assert.equal(h.events.length, 0);
  const filtered = harness({ consent: 'accepted', search: '?utm_source=facebook&utm_campaign=joe%40example.com&email=private%40example.com&gclid=secret&mobile=12345' });
  assert.deepEqual(filtered.attribution(), { landing_page: '/', utm_source: 'facebook' });
  assert.doesNotMatch(filtered.session.get(key), /example|gclid|mobile|secret/);
});

test('placeholder Ads conversions remain suppressed while valid labels still pass', () => {
  const h = harness();
  h.context.gtag('event', 'conversion', { send_to: 'AW-123/PLACEHOLDER_WHATSAPP' });
  assert.equal(h.events.length, 0);
  h.context.gtag('event', 'conversion', { send_to: 'AW-123/real-label' });
  assert.equal(h.events.length, 1);
});

test('conversion helpers honor the shared in-memory choice when storage is unavailable', () => {
  const h = harness({ consent: null, blocked: true });
  let choice = null;
  h.context.jtGetAnalyticsConsent = () => choice;
  h.context.jtTrackConversion('generate_lead', {});
  assert.equal(h.events.length, 0);
  choice = 'accepted';
  h.context.jtTrackConversion('generate_lead', {});
  assert.equal(h.events.length, 1);
  assert.equal(h.pixels.length, 1);
  choice = 'declined';
  h.context.gtag('event', 'after_withdrawal', {});
  h.context.jtTrackConversion('generate_lead', {});
  h.contact('tel:+6581881488');
  assert.equal(h.events.length, 1);
  assert.equal(h.pixels.length, 1);
});

test('consented contacts keep the right entry category when both URLs omit the slash', () => {
  const session = new Map();
  harness({ session, pathname: '/sell/guide', search: '?utm_source=weekly' });
  const h = harness({ session, pathname: '/calculator' });
  h.contact('tel:+6581881488');
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0][2].entry_page_type, 'seller_guide_hub');
  assert.equal(h.events[0][2].page_type, 'tool');
  assert.equal(h.events[0][2].page_path, '/calculator');
});

test('conversion URLs exclude postal, contact and fragment values even on explicit override', () => {
  const h = harness({ pathname: '/valuation.html', search: '?postal=123456#contact' });
  h.context.document.referrer = 'https://joetay.com/?name=private';
  h.context.jtTrackConversion('contact_click', {page_location: h.context.location.href});
  const payload = h.events[0][2];
  assert.equal(payload.page_location, 'https://joetay.com/valuation.html');
  assert.equal(payload.page_referrer, 'https://joetay.com/');
});

test('contacts on arrival retain the source without external paths in analytics', () => {
  for (const [referrer, expected, source] of [
    ['https://chatgpt.com/c/private-thread?topic=flat', 'https://chatgpt.com/', 'ai_assistant'],
    ['https://www.perplexity.ai/search/private-query', 'https://www.perplexity.ai/', 'ai_assistant'],
    ['https://www.google.com.sg/search?q=flat', 'https://www.google.com.sg/', 'search'],
    ['https://joetay.com.other.example/private', 'https://joetay.com.other.example/', 'referral'],
    ['https://joetay.com/sell/guide/?id=extra#form', 'https://joetay.com/sell/guide/', 'unknown'],
  ]) {
    const h = harness({referrer});
    assert.equal(h.context.jtGetEnquiryContext().entry_source, source);
    h.context.jtTrackConversion('contact_click', {contact_method:'whatsapp', page_referrer:referrer});
    assert.equal(h.events[0][2].page_referrer, expected, referrer);
    assert.doesNotMatch(JSON.stringify([h.events,h.pixels]), /private-thread|private-query|topic=flat|id=extra/);
  }
});

test('seller events distinguish entry and conversion page types without address or campaign data', () => {
  const session = new Map();
  harness({session,pathname:'/hdb-prices/yishun/',search:'?utm_source=weekly&postal=012345'});
  const h = harness({session,pathname:'/valuation.html'});
  for(const event of ['cta_click','contact_click','generate_lead']){
    h.context.jtTrackConversion(event,{lead_type:'valuation'});
    const payload = h.events.at(-1)[2];
    assert.equal(payload.entry_page_type,'hdb_prices');
    assert.equal(payload.page_type,'valuation');
    assert.doesNotMatch(JSON.stringify(payload),/weekly|012345|yishun/);
  }
});

test('town enquiries preserve the consented entry, respect opt-out and only count confirmed deliveries', async () => {
  for (const [consent, status, ok] of [['accepted',200,true],['declined',200,true],['accepted',503,true],['accepted',200,false]]) {
    const session = new Map();
    harness({consent, session, pathname:'/sell/guide/', search:'?utm_source=article'});
    const h = harness({consent, session, pathname:'/hdb-prices/yishun/'});
    const handlers = {}, button = {textContent:'Get my valuation'};
    let body, delivered = false;
    const form = {
      id:'estateLeadForm', elements:{name:{value:'Example Name'},phone:{value:'81234567'}},
      addEventListener(name, fn){handlers[name] = fn;},
      getAttribute(name){return name === 'data-town' ? 'Yishun' : 'valuation';},
      setAttribute(){}, checkValidity(){return true;}, appendChild(){},
      querySelector(sel){return sel.startsWith('button') ? button : null;},
      replaceWith(){delivered = true;},
    };
    Object.assign(h.context.document,{
      querySelector(){return null;}, getElementById(){return form;},
      addEventListener(event,fn){if(event==='DOMContentLoaded') fn();},
      createElement(){return {setAttribute(){},focus(){},appendChild(){}};},createTextNode(t){return t;},
    });
    h.context.fetch = async (_, opts)=>{
      body = JSON.parse(opts.body);
      return {ok: status === 200,json:async()=>({ok})};
    };
    vm.runInContext(read('js/estate-lead.js'), h.context);
    h.context.Date.now = () => 1004000;
    handlers.input();
    handlers.submit({preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
    const success = status === 200 && ok;
    assert.equal(delivered, success);
    assert.equal(body.landing_page,consent==='accepted'?'/sell/guide/':'/hdb-prices/yishun/');
    assert.equal(body.utm_source,consent==='accepted'?'article':undefined);
    if (consent === 'declined') assert.equal(h.events.length,0);
    else {
      const names=h.events.map(e=>e[1]);
      assert.ok(names.includes('lead_form_start') && names.includes('lead_form_submit_attempt'));
      assert.ok(names.includes(success?'lead_form_submit_success':'lead_form_recovery'));
      assert.equal(names.filter(n=>n==='generate_lead').length,Number(success));
      assert.doesNotMatch(JSON.stringify(h.events),/Example Name|81234567|utm_source/);
    }
  }
});

test('standalone valuation uses the same filtered entry attribution when submitting', () => {
  const html=read('valuation.html');
  assert.match(html,/\.\.\.\(typeof window\.jtGetLeadAttribution === 'function' \? window\.jtGetLeadAttribution\(\) : \{\}\)/);
  assert.doesNotMatch(html,/\.\.\.utm\b/);
});

test('consented handoff carries only coarse source and entry group across a visit', async () => {
  const entry = harness({referrer:'https://www.google.com.sg/search?q=private', pathname:'/industrial/vertex/'});
  assert.doesNotMatch(entry.session.get(key), /google|private/);
  const {context, session} = harness({session:entry.session, pathname:'/valuation.html', referrer:'https://joetay.com/industrial/vertex/'});
  assert.deepEqual({...context.jtGetEnquiryContext()}, {entry_source:'search',entry_group:'vertex'});
  context.document.readyState = 'loading';
  context.fetch = async (_, init) => JSON.parse(init.body);
  vm.runInContext(read('js/recaptcha-helper.js'), context);
  context.getRecaptchaToken = async () => 'test-token';
  const post = (url, lead_type='valuation') => context.fetch(url,{method:'POST',body:JSON.stringify({lead_type})});
  for (const url of ['/api/submit-lead','/.netlify/functions/submit-lead']) {
    const body = await post(url);
    assert.equal(body.entry_source,'search');
    assert.equal(body.entry_group,'vertex');
    assert.equal(body.recaptcha_token,'test-token');
  }
  assert.equal((await post('/api/submit-lead','newsletter_signup')).entry_group,undefined);
  assert.equal((await post('https://example.test/api/submit-lead')).entry_group,undefined);
  const ads = harness({session, pathname:'/calculator/', search:'?gclid=private'});
  assert.deepEqual({...ads.context.jtGetEnquiryContext()}, {entry_source:'ads',entry_group:'mortgage'});
  assert.doesNotMatch(session.get(key), /gclid|private/);
  ads.click('cookieDecline');
  assert.deepEqual({...ads.context.jtGetEnquiryContext()},{});
});

test('assistant source survives an internal step only with consent and leaves no chat URL', () => {
  const path = '/insights/hdb-valuation-explained.html';
  for (const host of ['chatgpt.com','chat.openai.com','gemini.google.com','www.perplexity.ai',
    'perplexity.ai','copilot.microsoft.com','claude.ai','chat.deepseek.com','grok.com']) {
    const entry = harness({pathname:path,referrer:`https://${host}/c/private-thread?q=details`});
    assert.deepEqual(entry.attribution(),{landing_page:path});
    const saved = JSON.parse(entry.session.get(key));
    assert.deepEqual(saved,{source:'ai_assistant',landing_page:path,expiresAt:1000000 + 30 * 60 * 1000});
    const next = harness({session:entry.session,pathname:'/valuation.html',referrer:'https://joetay.com' + path});
    assert.deepEqual({...next.context.jtGetEnquiryContext()},{entry_source:'ai_assistant',entry_group:'guide'});
    next.contact('https://wa.me/6581881488');
    assert.doesNotMatch(JSON.stringify([next.events,next.pixels]),/ai_assistant|entry_source|private-thread/);
    next.click('jtConsentDecline');
    assert.equal(next.session.has(key),false);
    assert.deepEqual({...next.context.jtGetEnquiryContext()},{});
  }
  const search = '?utm_source=chatgpt.com';
  for (const options of [{consent:null},{consent:'declined'},{blocked:true}]) {
    const h = harness({...options,search});
    assert.equal(h.session.has(key),false);
    assert.deepEqual({...h.context.jtGetEnquiryContext()},{});
  }
  const h = harness({search});
  assert.equal(h.context.jtGetEnquiryContext().entry_source,'ai_assistant');
  const expired = harness({session:h.session,now:1000000 + 30 * 60 * 1000});
  assert.equal(expired.context.jtGetEnquiryContext().entry_source,'unknown');
});

test('assistant attribution distinguishes search, explicit campaigns, ad clicks and lookalike domains', () => {
  for (const [referrer,expected] of [
    ['https://www.google.com/','search'], ['https://www.bing.com/','search'],
    ['https://docs.google.com/','referral'], ['https://openai.com/','referral'],
    ['https://chatgpt.com.invalid/','referral'], ['https://mychatgpt.com/','referral'],
    ['https://perplexity.ai@invalid.test/','referral'], ['http://claude.ai/','referral']
  ]) {
    assert.equal(harness({referrer}).context.jtGetEnquiryContext().entry_source,expected,referrer);
  }
  for (const [extra,expected] of [
    ['&utm_medium=referral','ai_assistant'], ['&utm_medium=email','email'],
    ['&utm_medium=cpc','ads'], ['&utm_medium=social','social'], ['&utm_medium=organic','search'],
    ['&utm_campaign=custom','campaign'], ['&utm_medium=other','campaign'],
    ['&msclkid=private','ads'], ['&gclid=private','ads']
  ]) {
    const h = harness({search:'?utm_source=ChatGPT.com' + extra,referrer:'https://chatgpt.com/'});
    assert.equal(h.context.jtGetEnquiryContext().entry_source,expected,extra);
    assert.doesNotMatch(h.session.get(key), /private|msclkid|gclid/);
  }
});

test('unknown, blocked or declined consent cannot pass attribution to alerts', () => {
  for (const options of [{consent:null},{consent:'declined'},{blocked:true}]) {
    const h = harness({...options,search:'?utm_medium=cpc',referrer:'https://instagram.com/'});
    assert.deepEqual({...h.context.jtGetEnquiryContext()}, {});
  }
  const zh = harness({pathname:'/zh/sell-hdb/', referrer:'https://mail.google.com/mail/u/0/'});
  assert.deepEqual({...zh.context.jtGetEnquiryContext()}, {entry_source:'email',entry_group:'chinese'});
  for (const [referrer,source] of [
    ['https://google.com.invalid','referral'],['https://docs.google.com','referral'],
    ['https://m.facebook.com','social'],['','unknown']
  ]) {
    const h = harness({referrer,pathname:'/insights/selling-hdb-after-mop-singapore.html'});
    assert.deepEqual({...h.context.jtGetEnquiryContext()},{entry_source:source,entry_group:'mop'});
  }
});

test('COV contacts identify the calculator without sending amounts or counting taps as leads', () => {
  const page = read('insights/hdb-valuation-explained.html');
  const tag = page.match(/<a [^>]*data-cta-location="cov_price_check"[^>]*>/)[0];
  const attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
  const url = new URL(attrs.href);
  assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
  assert.doesNotMatch(url.searchParams.get('text'), /\d/);
  assert.equal(attrs['data-contact-calculator'], 'hdb_cov');
  assert.equal(attrs['data-lead-type'], 'hdb_buyer');
  for (const consent of ['accepted', 'declined']) {
    const h = harness({ consent, pathname: '/insights/hdb-valuation-explained.html' });
    for (const stage of ['start', 'start', 'result', 'result']) h.context.jtTrackCalculator('hdb_cov', stage);
    h.contact(attrs.href, attrs);
    assert.deepEqual(h.events.map(e => e[1]), consent === 'accepted'
      ? ['calculator_started', 'calculator_result_generated', 'contact_click'] : []);
    if (consent === 'accepted') {
      const payload = h.events.at(-1)[2];
      assert.equal(payload.calculator, 'hdb_cov');
      assert.equal(payload.cta_location, 'cov_price_check');
      assert.equal(payload.link_url, 'https://wa.me/6581881488');
      assert.equal(payload.contact_method, 'whatsapp');
    }
  }
});

test('email fields reject a missing domain ending that the browser would accept', () => {
  const h = harness();
  const field = (value) => {
    const f = { type: 'email', value, message: null, setCustomValidity(m) { this.message = m; } };
    h.context.jtCheckEmailFormat(f);
    return f.message;
  };

  for (const typo of ['tan@gmail', 'tan@gmail.', 'tan @gmail.com']) {
    assert.match(field(typo), /full email address/, typo);
  }
  for (const ok of ['tan@gmail.com', ' mary2003@yahoo.com.sg ', '']) {
    assert.equal(field(ok), '', ok);
  }

  const phone = { type: 'tel', value: '9123', setCustomValidity() { throw Error('should not touch non-email fields'); } };
  h.context.jtCheckEmailFormat(phone);
});
