import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const script = read('assets/valuation-postal.js');
const origin = 'https://joetay.com';
const destination = '/valuation.html#valForm';
const initialTime = 1_800_000_000_000;

// Separate browser contexts per navigation; only the tab's storage is shared.
function visit(path, store = new Map(), options = {}) {
  const location = new URL(path, origin), document = new EventTarget();
  const onLookup = location.pathname === '/neighbour-prices/';
  const input = Object.assign(new EventTarget(), {value: '', readOnly: false, disabled: false});
  const form = new EventTarget(), events = [], analytics = [];
  input.addEventListener('input', () => events.push('input'));
  form.addEventListener('submit', e => {e.preventDefault(); events.push('lookup');});
  form.requestSubmit = () => form.dispatchEvent(new Event('submit', {cancelable: true}));
  document.readyState = 'interactive';
  document.getElementById = id => onLookup
    ? ({npForm:form, npPostal:input}[id] || null) : (id === 'postalCode' ? input : null);
  const history = {state: null, replaceState(state, _title, url) {
    this.state = state;
    location.href = new URL(url, location).href;
  }};
  const sessionStorage = {
    setItem: (k,v) => store.set(k,String(v)), getItem: k => store.get(k) ?? null,
    removeItem: k => store.delete(k),
  };
  class Clock extends Date { static now() { return options.now ?? initialTime; } }
  const context = {
    document, location, history, Event, URL, URLSearchParams, Date: Clock,
    gtag: (...args) => analytics.push(args), fbq: (...args) => analytics.push(args),
    dataLayer: [], jtTrackConversion: (...args) => analytics.push(args),
    get sessionStorage() { if (options.blocked) throw new Error('Storage blocked'); return sessionStorage; },
  };
  context.window = context;
  vm.runInNewContext(script, context);
  const beforeReady = location.href;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  return {context, location, beforeReady, input, events, analytics, store};
}

function linkOnPage(source, code) {
  const link = Object.assign(new EventTarget(), {href: origin + destination, target:'', dataset:{}});
  source.context.jtBindWrittenValuation(link, code);
  function click(fields = {}) {
    const event = Object.assign(new Event('click', {cancelable: true}), {button:0, ...fields});
    link.dispatchEvent(event);
    link.onclick?.(event); // Node's EventTarget lacks the HTMLAnchorElement event property.
    return event;
  }
  return {link, click};
}

test('both entry pages scrub legacy postal parameters before their analytics loader', () => {
  for (const path of ['neighbour-prices/index.html', 'valuation.html']) {
    const html = read(path);
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
    const handoff = scripts.indexOf('/assets/valuation-postal.js');
    assert.ok(handoff >= 0 && handoff < scripts.indexOf('/assets/analytics-loader.js'), path);
  }
  const source = read('neighbour-prices/index.html');
  const cta = source.match(/<a\b[^>]*>Get a written valuation<\/a>/i)?.[0];
  assert.ok(cta?.includes('href="' + destination + '"'), 'ordinary link works without JS or storage');
  const postal = read('valuation.html').match(/<input\b[^>]*\bid="postalCode"[^>]*>/)?.[0];
  assert.ok(postal && !/\b(readonly|disabled)\b/i.test(postal));
});

test('legacy deep links retain the lookup or editable prefill, not the code in the analytics URL', () => {
  for (const [route, expectedEvent] of [['/neighbour-prices/','lookup'], ['/valuation.html','input']]) {
    const page = visit(route + '?utm_source=guide&postal=012345#section');
    assert.equal(page.beforeReady, origin + route + '?utm_source=guide#section');
    assert.equal(page.input.value, '012345');
    assert.deepEqual(page.events, [expectedEvent]);
    assert.deepEqual([...page.analytics, ...page.context.dataLayer], []);
    const bad = visit(route + '?postal=x1234y');
    assert.equal(bad.beforeReady, origin + route);
    assert.equal(bad.input.value, '');
    assert.deepEqual(bad.events, []);
  }
});

test('only normal activation hands off the last result; the writable value is consumed once and never tracked', () => {
  const source = visit('/neighbour-prices/');
  const {click, link} = linkOnPage(source, '111111');
  // The input may be changed without submitting; use the rendered result, not this text.
  source.input.value = '999999';
  source.context.jtBindWrittenValuation(link, '012345');
  assert.equal(source.store.size, 0, 'a lookup alone must not persist a postal code');
  for (const variation of [{ctrlKey:true}, {metaKey:true}, {shiftKey:true}, {altKey:true}, {button:1}]) {
    click(variation);
    assert.equal(source.store.size, 0);
  }
  click({detail:0}); // keyboard activation is a primary click with detail zero.
  assert.equal(link.href, origin + destination);
  const valuation = visit(destination, source.store);
  assert.equal(valuation.input.value, '012345');
  assert.deepEqual(valuation.events, ['input']);
  assert.equal(valuation.store.size, 0);
  assert.equal(valuation.location.href, origin + destination);
  valuation.input.value = '654321';
  assert.equal(valuation.input.value, '654321');
  assert.equal(visit(destination, source.store).input.value, '', 'no prefill on a fresh visit');
  assert.deepEqual([...source.analytics, ...valuation.analytics, ...source.context.dataLayer, ...valuation.context.dataLayer], []);
});

test('stale or inaccessible handoffs fall back to the ordinary blank form', () => {
  for (const reason of ['direct navigation','expired','malformed','blocked']) {
    const source = visit('/neighbour-prices/');
    const {click} = linkOnPage(source, '012345');
    click();
    assert.equal(source.store.size, 1);
    if (reason === 'malformed') source.store.set([...source.store.keys()][0], 'not valid JSON');
    const page = visit(reason === 'direct navigation' ? '/valuation.html' : destination, source.store, {
      blocked:reason === 'blocked', now:initialTime + (reason === 'expired' ? 86_400_000 : 0),
    });
    assert.equal(page.input.value, '', reason);
    if (reason !== 'blocked') assert.equal(visit(destination, source.store).input.value, '', reason);
  }
  const blocked = visit('/neighbour-prices/', new Map(), {blocked:true});
  const cta = linkOnPage(blocked, '012345');
  assert.equal(cta.click().defaultPrevented, false, 'normal navigation remains available');
  assert.equal(blocked.store.size, 0);
});

test('correcting a postal code clears only its error before address lookup completes', () => {
  const source = read('valuation.html').match(/postalEl\.addEventListener\('input',[\s\S]*?\n\}\);/)[0];
  const attrs = new Map([['aria-invalid','true'], ['aria-describedby','err-postalCode']]);
  const postalEl = Object.assign(new EventTarget(), {
    hasAttribute: key => attrs.has(key), removeAttribute: key => attrs.delete(key),
  });
  const classes = new Set(['show']);
  const form = {querySelector(selector) {
    assert.equal(selector, '[data-error-for="postalCode"]');
    return {classList:{remove: name => classes.delete(name)}};
  }};
  const waAlt = {setAttribute(key, value) { this[key] = value; }};
  vm.runInNewContext(source, {
    postalEl, form, waAlt, waAltBase:'message:', addrBox:{style:{}}, detectPostalAddress() {},
  });
  function edit(code) {
    postalEl.value = code;
    postalEl.dispatchEvent(new Event('input'));
  }
  for (const code of ['', '310', '31000x']) {
    edit(code);
    assert.ok(classes.has('show'));
    assert.equal(attrs.get('aria-invalid'), 'true');
    assert.equal(waAlt.href, 'message:');
  }
  edit('310001');
  assert.ok(!classes.has('show'));
  assert.equal(attrs.size, 0);
  assert.equal(waAlt.href, 'message:310001');
});

test('a delayed OneMap response cannot replace or hide the address for an edited prefill', async () => {
  const source = read('valuation.html').match(/function debounce\([\s\S]*?\n(?=\/\/ ── Validation)/)?.[0];
  assert.ok(source, 'valuation page postal input handler');
  const input = Object.assign(new EventTarget(), {value:'012345', hasAttribute:() => false});
  const address = {style:{}, appendChild() {}};
  const requests = new Map();
  let timer;
  const location = {textContent:'345678 · #12-34'};
  const context = vm.createContext({
    current:2, submitButton:{disabled:false},
    Event, document:{
      getElementById:id => ({postalCode:input, addrDetected:address, reviewLocation:location}[id] || null),
      createElement:() => ({}), createTextNode:s => s,
    },
    setTimeout:cb => {timer = cb; return 1;}, clearTimeout:() => {},
    AbortSignal, fetch:(url, options) => new Promise((resolve, reject) => {
      assert.equal(url, '/api/postal-address');
      requests.set(JSON.parse(options.body).postal, {resolve, reject});
    }),
  });
  vm.runInContext(source, context);
  const oldLookup = timer();
  function edit(code) {input.value = code; input.dispatchEvent(new Event('input')); return timer();}
  const secondLookup = edit('234567');
  const lastLookup = edit('345678');
  function reply(code) {
    requests.get(code).resolve({ok:true, json:async () => ({results:[{BLK_NO:'9', ROAD_NAME:'TEST ROAD', POSTAL:code}]})});
  }
  reply('345678');
  await lastLookup;
  reply('012345');
  await oldLookup;
  requests.get('234567').reject(Error('network failure'));
  await secondLookup;
  assert.match(vm.runInContext('detectedAddress', context), /345678$/);
  assert.equal(location.textContent,'9 TEST ROAD, Singapore 345678 · #12-34');
  assert.equal(address.style.display, 'block');
  const mismatch = edit('456789');
  requests.get('456789').resolve({ok:true, json:async()=>({results:[{POSTAL:'345678', ROAD_NAME:'TEST ROAD'}]})});
  await mismatch;
  assert.equal(vm.runInContext('detectedAddress', context), '');
  assert.match(address.textContent,/still continue/);
  assert.equal(location.textContent,'9 TEST ROAD, Singapore 345678 · #12-34');
  await edit('');
  assert.equal(vm.runInContext('detectedAddress', context), '');
  assert.equal(address.style.display, 'none');
});

test('the postal code and unit fields can stack when the visitor enlarges text', () => {
  assert.match(read('valuation.html'), /\.val-location\{grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,[\d.]+rem\),1fr\)\)\}/);
});

test('both valuation forms send a saved block only after the visitor confirms it', async () => {
  const load = "import('/assets/block-suggestion.mjs')";
  for (const [path, pattern, ids, saved] of [
    ['index.html', /function _valDebounce\([\s\S]*?\n\},400\)\);/, {input:'valPostalInput', box:'valAddrBox'}, 'valDetectedAddress'],
    ['valuation.html', /const detectPostalAddress = [\s\S]*?(?=\/\/ ── Validation)/, {input:'postalEl', box:'addrBox'}, 'detectedAddress'],
  ]) {
    const source = read(path).match(pattern)?.[0];
    assert.ok(source?.includes(load), path);
    const input = Object.assign(new EventTarget(), {value:'', hasAttribute:() => false});
    const feedback = [];
    const box = {style:{}, focus() {feedback.push('focus');},
      scrollIntoView({block, behavior}) {feedback.push([block, behavior, this.textContent]);},
      appendChild(node) {this.textContent += node.textContent ?? node;},
      replaceChildren(...nodes) {this.textContent = nodes.map(n => n.textContent ?? n).join(' ');}};
    const sent = [], offers = [];
    let timer, reply;
    const context = vm.createContext({
      [ids.input]:input, [ids.box]:box, [saved]:'', current:0, submitButton:{disabled:false},
      debounce:fn => (...args) => {timer = () => fn(...args);},
      document:{getElementById:() => null, createElement:() => ({}), createTextNode:s => s},
      setTimeout:fn => {timer = fn; return 1;}, clearTimeout() {}, AbortSignal,
      fetch:async (url, options) => {sent.push(JSON.parse(options.body)); return reply;},
      loadCard:async () => ({offerBlock:(...args) => offers.push(args)}),
    });
    vm.runInContext(source.replace(load, 'loadCard()'), context);
    const lookup = async (code, data, ok = true) => {
      input.value = code;
      reply = {ok, json:async () => data};
      input.dispatchEvent(new Event('input'));
      await timer();
      return vm.runInContext(saved, context);
    };
    const suggestion = {block:'139', street:'TAMPINES ST 11', accessed:'2026-12-27'};
    const address = blockAddress(suggestion.block, suggestion.street);

    // Unanswered, the block is on screen but not in the enquiry.
    assert.equal(await lookup('521139', {results:[], suggestion}), '', path);
    assert.deepEqual(sent.at(-1), {postal:'521139', suggestBlock:true, suggestAddress:true});
    assert.deepEqual(offers[0].slice(0, 3), [box, input, suggestion]);
    assert.equal(offers[0][4], true, 'asks without taking focus');
    assert.equal(box.style.display, 'block');
    assert.deepEqual(feedback, [], 'typing a postal code must not move the visitor');
    offers[0][3](address, true);
    assert.equal(vm.runInContext(saved, context), '139 TAMPINES ST 11, Singapore 521139', path);
    assert.match(box.textContent, /Your address 139 TAMPINES ST 11/);
    assert.deepEqual(feedback.splice(0), ['focus', ['nearest', 'instant', box.textContent]], path);

    // Editing the postal code drops the confirmed block; "No" never records one.
    assert.equal(await lookup('5211', {}), '');
    assert.equal(box.style.display, 'none');
    await lookup('521139', {results:[], suggestion});
    offers.at(-1)[3](address, false);
    assert.equal(vm.runInContext(saved, context), '');
    assert.match(box.textContent, /Check the postal code, or continue and Joe will confirm/);
    assert.deepEqual(feedback.splice(0), ['focus', ['nearest', 'instant', box.textContent]], path);

    // Live matches, real "not found" replies and outages behave as before.
    const asked = offers.length;
    assert.equal(await lookup('521139', {results:[{BLK_NO:'139', ROAD_NAME:'TAMPINES STREET 11', POSTAL:'521139'}]}), '139 TAMPINES STREET 11, Singapore 521139');
    assert.equal(await lookup('000000', {results:[]}), '');
    assert.match(box.textContent, /ot found.*still continue/);
    assert.equal(await lookup('000000', {error:'unavailable'}, false), '');
    assert.match(box.textContent, /lookup is unavailable.*still continue/);
    assert.equal(offers.length, asked);
    assert.deepEqual(feedback, [], 'a lookup alone must not move the visitor');
  }
});

test('switching the estimate to another building clears the previous unit and property details only', () => {
  const source = read('valuation.html').match(/const HDB_TYPE_VALUE=[\s\S]*?(?=const detectPostalAddress)/)[0];
  for (const [code,locked] of [['012345',false],['023456',false],['023456',true]]) {
    const box = new EventTarget(), postalEl = Object.assign(new EventTarget(), {value:'012345'});
    const field = value => ({value});
    const radios = [{checked:true},{checked:true}];
    const form = {unitNumber:field('#03-04'),yearBuilt:field('2001'),fullName:field('Test'),querySelectorAll:()=>radios};
    const card = {scrollIntoView(){},querySelector:()=>null};
    const ctx = {Event,postalEl,form,industrialBuilding:field('Vertex'),industrialSize:field('600'),industrialGoal:field('Sale price'),
      current:2, steps:[{}], showStep(index){ctx.current=index;}, clearErrors(){}, updateConditionalFields(){},
      submitButton:{disabled:locked},document:{getElementById:()=>box,querySelector:()=>card}};
    vm.runInNewContext(source,ctx);
    box.dispatchEvent(new CustomEvent('jte:valuation',{detail:{postal:code}}));
    const changed = !locked && code!=='012345';
    assert.equal(ctx.current,locked?2:0);
    assert.equal(postalEl.value,locked?'012345':code);
    assert.equal(form.fullName.value,'Test');
    assert.equal(form.unitNumber.value,changed?'':'#03-04');
    assert.equal(form.yearBuilt.value,changed?'':'2001');
    assert.equal(ctx.industrialSize.value,changed?'':'600');
    assert.ok(radios.every(r=>r.checked===!changed));
  }
});

test('a manual sales check can suggest HDB without replacing a valuation draft or inferring the flat type', () => {
  const code = read('valuation.html').match(/const HDB_TYPE_VALUE=[\s\S]*?(?=const detectPostalAddress)/)[0];
  for (const [selected, postcode, match, expected] of [
    [false, '', true, true], [false, '', false, false], [true, '', true, false], [false, '123456', true, false],
  ]) {
    const box = new EventTarget(), type = new EventTarget(), postalEl = {value:postcode};
    let changes = 0;
    type.addEventListener('change', () => changes++);
    vm.runInNewContext(code,{Event,postalEl,document:{
      getElementById: id => id === 'valEstimate' ? box : null,
      querySelector: selector => {
        if (selector === '[name="propType"]:checked') return selected ? {value:'Condo / Apartment'} : null;
        assert.equal(selector, '[name="propType"][value="HDB"]');
        return type;
      },
    }});
    box.dispatchEvent(new CustomEvent('jte:valuation',{detail:{manual:true,propType:match?'HDB':''}}));
    assert.equal(!!type.checked,expected);
    assert.equal(changes,Number(expected));
    assert.equal(postalEl.value,postcode);
  }
});

import postalService from '../netlify/functions/postal-address.js';
import { blockAddress, abbrevRoad } from '../assets/block-estimate-core.mjs';

const request = {httpMethod:'POST', headers:{'content-type':'application/json'}, body:'{"postal":"012345"}'};
const account = {ONEMAP_EMAIL:'test@example.org', ONEMAP_PASSWORD:'test-only'};
const token = value => Response.json({access_token:value, expiry_timestamp:Date.now()/1000+3600});

const salesRequest = (postal, suggestBlock = true) => ({...request, body:JSON.stringify({postal, suggestBlock})});

test('every dated HDB suggestion is unique and can use the existing manual sales lookup', () => {
  const {source, streets} = JSON.parse(read('netlify/functions/lib/hdb-postal-blocks.json'));
  assert.match(source.accessed, /^\d{4}-\d\d-\d\d$/);
  assert.equal(source.sources.length, 3);
  const codes = new Set(), addresses = new Set();
  for (const [street, rows] of Object.entries(streets)) {
    assert.equal(abbrevRoad(street), street);
    for (const [postal, block] of Object.entries(rows)) {
      assert.match(postal, /^\d{6}$/);
      assert.deepEqual(blockAddress(block, street), {block, road:street, building:''});
      assert.ok(!codes.has(postal) && !addresses.has(block+' '+street));
      codes.add(postal);
      addresses.add(block+' '+street);
    }
  }
  assert.equal(codes.size, 10817);
});

test('only opted-in searches get a separate suggestion during an outage', async () => {
  const logs = [];
  const handler = postalService.createHandler(assert.fail, {}, (...args) => logs.push(args));
  for (const [postal, block, street] of [['560640','640','ANG MO KIO AVE 6'], ['085201','1B','CANTONMENT RD']]) {
    const result = await handler(salesRequest(postal));
    assert.equal(result.statusCode, 200);
    assert.equal(result.headers['Cache-Control'], 'no-store');
    assert.deepEqual(JSON.parse(result.body), {results:[], suggestion:{block, street, accessed:'2026-12-27'}});
  }
  assert.deepEqual(logs, [['configuration'], ['configuration']]);
  for (const event of [{...request, body:'{"postal":"560640"}'}, salesRequest('560640', false),
    salesRequest('560640', 'true'), salesRequest('000000')]) {
    const result = await handler(event);
    assert.equal(result.statusCode, 503);
    assert.deepEqual(JSON.parse(result.body), {error:'unavailable'});
  }
  assert.equal((await handler(salesRequest(560640))).statusCode, 400);
  const timeout = postalService.createHandler(async () => {throw new DOMException('slow','TimeoutError');}, account);
  assert.equal((await timeout(salesRequest('000000'))).statusCode, 504);
  assert.equal(JSON.parse((await timeout(salesRequest('560640'))).body).suggestion.block, '640');
});

test('condo and landed addresses are unique, never overlap the HDB list and leave out building names', () => {
  const {source, roads} = JSON.parse(read('netlify/functions/lib/private-postal-addresses.json'));
  assert.match(source.archived, /^\d{4}-\d\d-\d\d$/);
  assert.equal(source.licence, 'https://www.onemap.gov.sg/legal/opendatalicence.html');
  const hdb = new Set(Object.values(JSON.parse(read('netlify/functions/lib/hdb-postal-blocks.json')).streets).flatMap(Object.keys));
  const codes = new Set();
  for (const [road, rows] of Object.entries(roads)) {
    assert.match(road, /^[A-Z0-9][A-Z0-9 '.()\/&-]+$/);
    for (const [postal, number] of Object.entries(rows)) {
      if (!/^\d{6}$/.test(postal) || !/^\d+[A-Z]*$/.test(number) || hdb.has(postal) || codes.has(postal)) assert.fail(postal);
      codes.add(postal);
    }
  }
  assert.equal(codes.size, 107074);
});

test('only the valuation forms get a condo or landed address during an outage', async () => {
  const handler = postalService.createHandler(assert.fail, {});
  const ask = async fields => {
    const result = await handler({...request, body:JSON.stringify(fields)});
    return [result.statusCode, JSON.parse(result.body)];
  };
  const suggestion = {number:'35', road:'MANDALAY ROAD', archived:'2026-06-04'};
  assert.deepEqual(await ask({postal:'308215', suggestBlock:true, suggestAddress:true}), [200, {results:[], suggestion}]);
  for (const fields of [{suggestBlock:true}, {suggestAddress:true}, {suggestBlock:true, suggestAddress:'true'}, {}]) {
    assert.deepEqual(await ask({postal:'308215', ...fields}), [503, {error:'unavailable'}]);
  }
  // An HDB postal code still gets its HDB block, and an unlisted one still gets no guess.
  assert.equal((await ask({postal:'560640', suggestBlock:true, suggestAddress:true}))[1].suggestion.block, '640');
  assert.equal((await ask({postal:'000000', suggestBlock:true, suggestAddress:true}))[0], 503);
  assert.doesNotMatch(read('assets/block-estimate.js') + read('neighbour-prices/index.html'), /suggestAddress/);
});

test('an authoritative result, no match or conflicting postal response never triggers a suggestion', async () => {
  const row = {POSTAL:'560640', BLK_NO:'640', ROAD_NAME:'ANG MO KIO AVENUE 6', BUILDING:'NIL'};
  for (const [reply, expected] of [
    [{results:[row]}, {results:[row]}],
    [{results:[],found:0}, {results:[]}],
    [{results:[{...row, POSTAL:'000000'}]}, {error:'unavailable'}],
  ]) {
    const lookup = postalService.createHandler(async url => url.includes('getToken') ? token('test') : Response.json(reply), account);
    assert.deepEqual(JSON.parse((await lookup(salesRequest('560640'))).body), expected);
  }
});

test('address service validates input and keeps provider errors separate from no match', async () => {
  const noCall = () => {throw Error('unexpected request');};
  const handler = postalService.createHandler(noCall, account);
  assert.equal((await handler({...request,httpMethod:'GET'})).statusCode,405);
  assert.equal((await handler({...request,body:'{"postal":123456}'})).statusCode,400);
  assert.equal((await postalService.createHandler(noCall, {})(request)).statusCode,503);
  for (const [reply, expected] of [[{results:[],found:0},200],[{error:'failed',results:[]},503],
    [{results:[{POSTAL:'111111',ROAD_NAME:'Other'}]},503]]) {
    const lookup = postalService.createHandler(async url => url.includes('getToken') ? token('test') : Response.json(reply), account);
    const response = await lookup(request);
    assert.equal(response.statusCode,expected);
    if (expected === 200) assert.deepEqual(JSON.parse(response.body),{results:[]});
  }
  const timeout = postalService.createHandler(async () => {throw new DOMException('slow','TimeoutError');},account);
  assert.equal((await timeout(request)).statusCode,504);
});

test('postal service diagnostics distinguish failures without logging a query or provider content', async () => {
  const detail = '012345 test@example.org private token do-not-print';
  const status = n => new Response(detail,{status:n});
  for (const [stage, provider, reason] of [
    ['token', () => status(401), 'token-denied'],
    ['token', () => status(404), 'token-not-found'],
    ['token', () => Response.json({error:detail}), 'token-error'],
    ['token', () => status(429), 'token-rate-limit'],
    ['token', () => Response.json({message:detail}), 'token-format'],
    ['token', () => Response.json({access_token:detail,expiry_timestamp:1}), 'token-expired'],
    ['token', () => { throw Error(detail); }, 'token-request'],
    ['token', () => { throw new DOMException(detail,'TimeoutError'); }, 'token-timeout'],
    ['search', () => status(403), 'search-denied'],
    ['search', () => status(503), 'search-provider'],
    ['search', () => status(400), 'search-rejected'],
    ['search', () => status(200), 'search-json'],
    ['search', () => Response.json({error:detail}), 'search-error'],
    ['search', () => Response.json({results:detail}), 'search-format'],
    ['search', () => Response.json({results:[{POSTAL:'654321',ROAD_NAME:detail}]}), 'search-mismatch'],
    ['search', () => { throw new DOMException(detail,'TimeoutError'); }, 'search-timeout'],
  ]) {
    const logs = [];
    const send = async url => stage === 'search' && url.endsWith('getToken') ? token(detail) : provider();
    const result = await postalService.createHandler(send, account, (...args) => logs.push(args))(request);
    assert.deepEqual(logs, [[reason]]);
    const timedOut = reason.endsWith('-timeout');
    assert.equal(result.statusCode, timedOut ? 504 : 503);
    assert.deepEqual(JSON.parse(result.body), {error:timedOut?'timeout':'unavailable'});
    assert.equal(result.headers['Cache-Control'],'no-store');
  }
});

test('a failed token is never cached and diagnostics leave validation, successful and empty searches alone', async () => {
  let attempt = 0;
  const logs = [];
  const service = postalService.createHandler(async url => {
    if (url.endsWith('getToken')) return ++attempt === 1 ? new Response(null,{status:401}) : token('ok');
    return Response.json({results:[],found:0});
  }, account, reason => logs.push(reason));
  assert.equal((await service({...request,body:'bad'})).statusCode,400);
  assert.equal((await service(request)).statusCode,503);
  assert.equal((await service(request)).statusCode,200);
  assert.equal((await service(request)).statusCode,200);
  assert.equal(attempt,2);
  assert.deepEqual(logs,['token-denied']);
  const absent = postalService.createHandler(null, {}, reason => { logs.push(reason); throw Error('offline'); });
  assert.equal((await absent(request)).statusCode,503);
  assert.deepEqual(logs,['token-denied','configuration']);
});

test('parallel lookups share renewal, retry expired credentials once and return only address fields', async () => {
  let count = 0;
  const logs = [];
  const lookup = postalService.createHandler(async (url, options) => {
    if (url.endsWith('getToken')) return token('key'+(++count));
    if (options.headers.Authorization === 'key1') return new Response(null,{status:401});
    assert.equal(options.headers.Authorization,'key2');
    return Response.json({results:[{POSTAL:'012345',BLK_NO:'3',ROAD_NAME:'Test Road',extra:'omit'}]});
  }, account, reason => logs.push(reason));
  for (const result of await Promise.all([lookup(request),lookup(request)])) {
    assert.equal(result.headers['Cache-Control'],'no-store');
    assert.deepEqual(JSON.parse(result.body),{results:[{POSTAL:'012345',BLK_NO:'3',ROAD_NAME:'Test Road'}]});
  }
  assert.equal(count,2);
  assert.deepEqual(logs,[]);
});

test('a successful response reporting expiry cannot supply an address or evict a newer session', async () => {
  let count = 0;
  const logs = [];
  const sessions = [];
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const expired = () => Response.json({
    error:'Authentication token expired. Token is valid for 3 days.',
    results:[{POSTAL:'012345', ROAD_NAME:'Discard Road'}],
  });
  const lookup = postalService.createHandler(async (url, options) => {
    if (url.endsWith('getToken')) return token('key'+(++count));
    const key = options.headers.Authorization;
    sessions.push(key);
    if (sessions.length === 1) return first;
    if (key === 'key1') return expired();
    return Response.json({results:[{POSTAL:'012345', ROAD_NAME:'Test Road'}]});
  }, account, reason => logs.push(reason));
  const slow = lookup(request);
  const fresh = await lookup(request);
  release(expired());
  for (const response of [fresh, await slow, await lookup(request)]) {
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), {results:[{POSTAL:'012345', ROAD_NAME:'Test Road'}]});
  }
  assert.equal(count, 2);
  assert.deepEqual(sessions, ['key1','key1','key2','key2','key2']);
  assert.deepEqual(logs, []);
});

test('only a documented expiry retries once, with no provider text in the error or log', async () => {
  for (const [error, expected, reason] of [
    ['Authentication token expired. Do not expose 012345', 2, 'search-expired'],
    ['Invalid authentication token.', 1, 'search-error'],
    ['Service unavailable.', 1, 'search-error'],
    [{message:'Authentication token expired.'}, 1, 'search-error'],
  ]) {
    let count = 0;
    const logs = [];
    const lookup = postalService.createHandler(async url => {
      if (url.endsWith('getToken')) return token('key'+(++count));
      return Response.json({error, found:0, results:[]});
    }, account, (...args) => logs.push(args));
    const result = await lookup(request);
    assert.equal(count, expected);
    assert.deepEqual(logs, [[reason]]);
    assert.equal(result.statusCode, 503);
    assert.equal(result.headers['Cache-Control'], 'no-store');
    assert.deepEqual(JSON.parse(result.body), {error:'unavailable'});
  }
});

test('all postal lookup clients use the server route, including the homepage popup', () => {
  for (const path of ['index.html','assets/block-estimate.js','valuation.html','neighbour-prices/index.html']) {
    const html = read(path);
    assert.ok(html.includes("fetch('/api/postal-address'"),path);
    assert.doesNotMatch(html,/api\/common\/elastic|ONEMAP_PASSWORD/);
  }
  assert.ok(read('index.html').includes('if(valPostalInput.value!==code)return;'));
  assert.ok(read('assets/block-estimate.js').includes("propType: '', range: null"));
});
