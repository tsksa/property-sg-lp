import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'valuation.html'), 'utf8');
const homepage = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('the valuation lookup starts its two imports together at low priority', () => {
  const entry = '<script type="module" src="/assets/block-estimate.js"></script>';
  assert.ok(html.includes(entry));
  const script = fs.readFileSync(path.join(ROOT, 'assets/block-estimate.js'), 'utf8');
  const imports = [...script.matchAll(/from ['"]\.\/([^'"]+\.mjs)['"]/g)].map(m => '/assets/' + m[1]);
  const hints = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)" fetchpriority="low">/g)];
  assert.equal(hints.length, 2);
  assert.deepEqual(hints.map(m => m[1]).sort(), imports.sort());
  assert.ok(hints.every(m => m.index < html.indexOf(entry)));
});

test('slow mobile fonts do not rewrap the heading over an active valuation form', () => {
  assert.match(html, /data-jt-fonts="optional"/);
  assert.doesNotMatch(html, /font-display:swap/);
  const localFaces = homepage.match(/^@font-face\{font-family:'DM Sans Fallback'.+$/m)?.[0];
  assert.ok(localFaces && html.includes(localFaces), 'same local fallbacks as the homepage');
  assert.ok(html.includes("body{font-family:'DM Sans','DM Sans Fallback','DM Sans Fallback Android',sans-serif;"));
  assert.ok(html.includes(".val-intro h1{font-family:'Fraunces','Fraunces Display Fallback','Fraunces Display Fallback Linux','Fraunces Display Fallback Android',Georgia,serif;"));
});

test('both valuation entry points allow optional unit number and backup email', () => {
  for (const [source, unitId, emailId] of [[homepage, 'valUnitNumber', 'valEmail'], [html, 'unitNumber', 'email']]) {
    const unit = source.match(new RegExp(`<input[^>]*id="${unitId}"[^>]*>`))?.[0];
    assert.ok(unit);
    assert.doesNotMatch(unit, /\brequired\b/);
    const email = source.match(new RegExp(`<input[^>]*id="${emailId}"[^>]*>`))?.[0];
    assert.ok(email);
    assert.doesNotMatch(email, /\brequired\b/);
    assert.match(source, /email is used as a backup copy/);
  }
  assert.match(homepage, /Unit number \(optional\)/);
  assert.match(homepage, /aria-describedby="valEmailHelp"/);
  assert.match(html, /Unit no\. <span[^>]*>\(optional\)/);
});

test('popup submits a blank unit once and retains postal and email validation', () => {
  const handler = homepage.match(/valPopupForm\.addEventListener\('submit',e=>\{([\s\S]*?)\n\}\);/)?.[1];
  assert.ok(handler);
  for (const [unit, postal, email, emailValid, expectedError] of [
    ['', '520123', '', true, null], ['', '520123', 'test@example.com', true, null],
    ['#12-34', '520123', 'test@example.com', true, null],
    ['', '123', '', true, /postal code/], ['', '520123', 'invalid', false, /email address/],
  ]) {
    const errors = [], submissions = [];
    const form = {company_website:{value:''}, postal_code:{value:postal}, unit_number:{value:unit}, email:{value:email,checkValidity:()=>emailValid}};
    vm.runInNewContext(`(e=>{${handler}})({target:form,preventDefault(){}})`, {
      form, valContactWrap:{style:{display:'none'}},
      valContext:{fullName:'Test',mobile:'81234567',propType:'Condo',newsletter_opt_in:0},
      valDetectedAddress:'', valPostalInput:form.postal_code,
      clearValErr(){}, showValErr:message=>errors.push(message),
      handleFormSubmit:(_form,data)=>submissions.push(data),
    });
    if (expectedError) { assert.match(errors[0], expectedError); assert.equal(submissions.length,0); }
    else { assert.equal(errors.length,0); assert.equal(submissions.length,1); assert.equal(submissions[0].unit_number,unit); }
  }
});

function step(number) {
  const match = html.match(
    new RegExp(`<section class="val-step(?: active)?" data-step="${number}"[\\s\\S]*?<\\/section>`),
  );
  assert.ok(match, `missing valuation step ${number}`);
  return match[0];
}

test('valuation page presents the promised three short sections', () => {
  const numberedSteps = [...html.matchAll(/<section class="val-step(?: active)?" data-step="(\d)"/g)];

  assert.deepEqual(numberedSteps.map((match) => match[1]), ['1', '2', '3']);
  assert.match(html, /role="progressbar"[^>]+aria-valuemax="3"[^>]+aria-valuenow="1"/);
  assert.match(html, /Step <span id="stepNum">1<\/span> of 3/);
});

test('the valuation page exposes direct contact until the POST handler and steps are available', () => {
  const section = html.match(/<form id="valForm"[\s\S]*?<\/form>/)[0];
  assert.match(section,/^<form [^>]*method="post"[^>]*data-inline-errors/);
  const [fallback,fields] = section.split('<fieldset id="valFields" disabled hidden>');
  assert.match(fallback,/class="val-direct"[\s\S]*href="https:\/\/wa\.me\/6581881488\?text=[^"]+"[\s\S]*href="tel:\+6581881488"/);
  assert.doesNotMatch(fallback,/<input|<button|<select/);
  assert.match(fields,/name="postalCode"[\s\S]*name="fullName"[\s\S]*name="consent"[\s\S]*<\/fieldset>/);
  const activate = html.indexOf('fields.disabled=false;');
  for (const listener of ["document.querySelectorAll('[data-next]')", "document.getElementById('valForm').addEventListener('submit'"]) {
    const start = html.indexOf(listener);
    assert.ok(start>0 && start<activate);
  }
  assert.match(html.slice(activate),/fields.hidden=false;[\s\S]*form\.querySelector\('\.val-direct'\).hidden=true;/);
});

test('the condo valuation source has a working district search before a project is chosen', () => {
  assert.match(html, /<a id="cv-source" href="\/condo-prices\/#districts">/);
  const directory = fs.readFileSync(path.join(ROOT, 'condo-prices/index.html'), 'utf8');
  assert.match(directory, /id="districts"/);
});

test('the condo estimate links can set the property type only on an empty first step', () => {
  const handler = html.match(/document\.querySelectorAll\('#condo-valuation a\[href="#valForm"\]'\)[\s\S]*?\n\}\);/)?.[0];
  assert.ok(handler);
  for (const draft of [{}, { type: 'HDB' }, { postal: '123' }, { unit: '#05-02' }, { step: 1 },
    { step: 2 }, { disabled: true }, { ctrlKey: true }]) {
    const condo = new EventTarget();
    const events = [];
    for (const name of ['input', 'change']) condo.addEventListener(name, e => events.push([name, e.bubbles]));
    const form = {
      propType: { value: draft.type || '' }, postalCode: { value: draft.postal || '' }, unitNumber: { value: draft.unit || '' },
      querySelector(selector) {
        assert.equal(selector, '[name="propType"][value="Condo / Apartment"]');
        return condo;
      },
    };
    const link = new EventTarget();
    vm.runInNewContext(handler, {
      document: { querySelectorAll: () => [link] }, form, Event,
      current: draft.step || 0, submitButton: { disabled: !!draft.disabled },
    });
    link.dispatchEvent(Object.assign(new Event('click'), { ctrlKey: !!draft.ctrlKey }));
    const empty = !Object.keys(draft).length;
    assert.equal(!!condo.checked, empty);
    assert.deepEqual(events, empty ? [['input', true], ['change', true]] : []);
  }
});

test('property, contact, and consent fields are split into focused steps', () => {
  const property = step(1);
  const contact = step(2);
  const review = step(3);

  for (const field of ['propType', 'postalCode', 'unitNumber']) {
    assert.match(property, new RegExp(`name="${field}"`));
  }
  assert.doesNotMatch(property, /name="(?:fullName|mobile|email|consent)"/);

  for (const field of ['fullName', 'mobile', 'email']) {
    assert.match(contact, new RegExp(`name="${field}"`));
  }
  assert.doesNotMatch(contact, /name="consent"/);

  assert.match(review, /class="val-review"/);
  assert.match(review, /name="consent"[^>]+required/);
  assert.match(review, /type="submit"[^>]+id="submitBtn"/);
});

test('step changes are accessible and funnel tracking stays privacy-safe', () => {
  assert.match(html, /steps\[current\]\.querySelector\('h2'\)\?\.focus/);
  assert.match(html, /progressBar\.setAttribute\('aria-valuetext'/);
  assert.match(html, /jtObserveLeadForm\(form,\{leadType:'valuation'\}\)/);
  assert.match(html, /jtTrackConversion\('lead_form_step_view',\{/);

  const trackingPayload = html.match(/jtTrackConversion\('lead_form_step_view',\{([\s\S]*?)\}\);/)?.[1];
  assert.ok(trackingPayload, 'missing step-view tracking payload');
  assert.doesNotMatch(trackingPayload, /fullName|mobile|email|postal|address/);
});

test('a fast valuation retries only on the same review, even without the shared helper', () => {
  const wait = html.match(/function readyToSend\(\)\{[\s\S]*?\n\}/)[0];
  for (const shared of [true, false]) {
    for (const destination of ['same', 'edit', 'reopened']) {
      const button = {disabled:false,textContent:'Send'};
      let queued, count = 0;
      const ctx = vm.createContext({
        PAGE_LOADED_AT:0, Date:{now:()=>750}, current:2, reviewVersion:1,
        submitButton:button, form:{requestSubmit(){count++;}}, steps:[{},{},{}],
        setTimeout(fn,ms){ assert.equal(ms,2250); queued=fn; }, window:{},
      });
      if(shared) ctx.window.jtWaitForSpamFloor = (_form,started,floor,fn)=>{
        assert.equal(started,0);
        assert.equal(floor,3000);
        queued=fn;
        return false;
      };
      vm.runInContext(wait,ctx);
      assert.equal(ctx.readyToSend(),false);
      if(!shared) assert.equal(button.disabled,true);
      if(destination==='edit') ctx.current=1;
      if(destination==='reopened') ctx.reviewVersion++;
      assert.equal(count,0);
      queued();
      assert.equal(button.disabled,false);
      assert.equal(button.textContent,'Send');
      assert.equal(count,destination==='same'?1:0);
    }
  }
});

test('valuation submit rechecks consent, blocks duplicate sends and recovers from an unconfirmed response', async () => {
  const handler = html.match(/document\.getElementById\('valForm'\)\.addEventListener\('submit',[\s\S]*?\n\}\);/)[0];
  const field = value => ({value});
  const review = {textContent:'Original'};
  const previous = {}, submitButton = {}, retryNotice = {hidden:true,focus(){},scrollIntoView(){}};
  let submit, finish, sent = 0, confirmed = 0;
  const form = {
    _honeypot:field(''), elements:{website_url:field('')}, consent:{checked:true}, propType:field('Condo / Apartment'),
    fullName:field('Test'), mobile:field('81234567'), email:field(''), postalCode:field('012345'), unitNumber:field(''),
    querySelector:()=>review, addEventListener(_type,listener){ submit=()=>listener({preventDefault(){},target:form}); },
  };
  const checks = [];
  vm.runInNewContext(handler, {
    window:{}, document:{getElementById:()=>form}, location:{pathname:'/valuation.html'}, PAGE_LOADED_AT:0,
    steps:[{},{},{querySelector:()=>previous}], current:2, submitButton, retryNotice, detectedAddress:'',
    clearDeliveryError(){retryNotice.hidden=true;}, updateReview(){review.textContent='Changed';}, readyToSend:()=>true,
    validateStep(index){checks.push(index); return index<2 || form.consent.checked;},
    FORM_ENDPOINT:'/test', fetch(){sent++;return new Promise(resolve=>{finish=resolve;});},
    showSuccess(){confirmed++;},
  });
  await submit();
  assert.deepEqual(checks,[0,1,2]);
  assert.equal(form.consent.checked,false);
  assert.equal(sent,0);
  form.consent.checked=true;
  const pending = submit();
  await submit();
  assert.equal(sent,1);
  for (const control of [previous,form.consent,submitButton]) assert.equal(control.disabled,true);
  finish({ok:true,json:async()=>({})});
  await pending;
  assert.equal(confirmed,0);
  assert.equal(retryNotice.hidden,false);
  for (const control of [previous,form.consent,submitButton]) assert.equal(control.disabled,false);
  const retry = submit();
  assert.equal(sent,2);
  assert.equal(retryNotice.hidden,true);
  finish({ok:true,json:async()=>({ok:true})});
  await retry;
  assert.equal(confirmed,1);
});

test('standalone contact validation accepts blank backup email and rejects a malformed supplied address', () => {
  const handler = html.match(/function validateStep\(index\)\{([\s\S]*?)\n\}\n\nfunction showSuccess/)?.[1];
  assert.ok(handler);
  for (const [value, valid] of [['', true], ['test@example.com', true], ['invalid', false]]) {
    const errors = [];
    const email = { name:'email', type:'email', value, required:false, checkValidity:()=>valid };
    const fields = [{name:'fullName',type:'text',value:'Test',required:true,checkValidity:()=>true}, email];
    const result = vm.runInNewContext(`(index=>{${handler}})(0)`, {
      steps:[{querySelectorAll:selector=>fields.filter(field=>field.required || selector.includes('email'))}],
      form:{}, window:{}, clearErrors(){}, showFieldError:(_form,field)=>errors.push(field.name),
    });
    assert.equal(result, valid, value || '(blank)');
    assert.deepEqual(errors, valid ? [] : ['email']);
  }
});

test('review shows only the current property type and retains the unit after address lookup', () => {
  const review = html.match(/function updateReview\(\)\{([\s\S]*?)\n\}/)?.[1];
  assert.ok(review);
  for (const [type, address, unit, expectedProperty, expectedLocation, year='1998'] of [
    ['HDB', '1 TEST ROAD, Singapore 123456', '#12-34', 'HDB · 4-room', '1 TEST ROAD, Singapore 123456 · #12-34'],
    ['Condo / Apartment', '1 TEST ROAD, Singapore 123456', '#12-34', 'Condo / Apartment', '1 TEST ROAD, Singapore 123456 · #12-34'],
    ['Landed', '', '', 'Landed', '123456', ''],
    ['Landed', '', '', 'Landed · Built in 1998', '123456'],
    ['HDB', '', '#12-34', 'HDB · 4-room', '123456 · #12-34'],
  ]) {
    const outputs = {};
    const field = value => ({value});
    vm.runInNewContext(review, {
      form: {propType:field(type), postalCode:field('123456'), unitNumber:field(unit), yearBuilt:field(year),
        fullName:field('Test'), mobile:field('81234567'), email:field(''), querySelector:()=>field('4-room')},
      detectedAddress: address,
      document:{getElementById:id=>(outputs[id] ||= {})},
    });
    assert.equal(outputs.reviewProperty.textContent, expectedProperty);
    assert.equal(outputs.reviewLocation.textContent, expectedLocation);
    assert.equal(outputs.reviewContact.textContent, 'Test · 81234567');
  }
});

test('enquiry forms require an explicit successful JSON response before confirming delivery', async () => {
  const seller = fs.readFileSync(path.join(ROOT, 'sell-hdb/singapore/index.html'), 'utf8');
  for (const [page, source] of [['homepage', homepage], ['valuation', html], ['HDB seller', seller]]) {
    const responseCheck = source.match(/const result\s*=\s*await res\.json\(\)[\s\S]*?throw new Error\('submit failed'\);/)?.[0];
    assert.ok(responseCheck, page);
    for (const [status, payload, accepted] of [
      [200, '{"ok":true}', true], [201, '{"ok":true}', true],
      [200, '<html>upstream error</html>', false], [204, '', false],
      [200, '{}', false], [200, 'null', false], [200, '{"ok":"true"}', false],
      [200, '{"ok":false}', false], [503, '{"ok":true}', false],
    ]) {
      const res = {ok:status>=200 && status<300, json:async()=>JSON.parse(payload)};
      const check = vm.runInNewContext(`(async()=>{${responseCheck}})()`, {res});
      if (accepted) await assert.doesNotReject(check, `${page}: ${status} ${payload}`);
      else await assert.rejects(check, `${page}: ${status} ${payload}`);
    }
  }
});

test('the MOP price check opens the HDB form or a separate seller conversation', () => {
  const guide = fs.readFileSync(path.join(ROOT, 'insights/selling-hdb-after-mop-singapore.html'), 'utf8');
  const pricing = guide.split('<h2 id="step-3-')[1].split('<h2 id="step-4-')[0];
  assert.ok(pricing.includes('href="/valuation.html?propType=HDB" data-cta-location="mop_price_check"'));
  assert.match(pricing, /https:\/\/wa.me\/6581881488\?text=[^"]+MOP[^"]+"[^>]+data-cta-location="mop_move_plan" data-lead-type="seller"/);
});

test('industrial details appear on review and only travel with an industrial request', () => {
  const review = html.match(/function updateReview\(\)\{([\s\S]*?)\n\}/)[1];
  const build = html.slice(html.indexOf('const propType = f.propType.value;'), html.indexOf('const previousButton=steps[current]'));
  const field = value => ({value});
  const form = {propType:field('Industrial'), postalCode:field('012345'), unitNumber:field(''),
    fullName:field('Test'), mobile:field('81234567'), email:field('')};
  const outputs = {};
  const ctx = {form, f:form, detectedAddress:'', window:{}, PAGE_LOADED_AT:0, location:{pathname:'/valuation.html'},
    industrialBuilding:field('Tradehub 21'), industrialGoal:field('Sale price'), industrialSize:field('4000'),
    document:{getElementById:id=>(outputs[id] ||= {})}};
  const submit = () => vm.runInNewContext('(()=>{'+review+'})(); (()=>{'+build+';return data})()',ctx);
  const data = submit();
  assert.equal(outputs.reviewProperty.textContent, 'Tradehub 21 · Sale price · 4000 sq ft');
  assert.equal(data.industrial_building,'Tradehub 21');
  assert.equal(data.intent,'Sale price');
  assert.equal(data.floor_area_sqft,4000);
  ctx.industrialSize.value = '';
  assert.ok(!('floor_area_sqft' in submit()));
  form.propType.value = 'Commercial';
  const changed = submit();
  assert.equal(outputs.reviewProperty.textContent, 'Commercial');
  for (const key of ['industrial_building','intent','floor_area_sqft']) assert.ok(!(key in changed));
});
