import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

// submit-lead.js silently discards anything under its time-on-form floor — it still
// returns HTTP 200 (deliberately, so bots can't tell), which each client reads as
// success. index.html (hero form, valuation popup, exit popup, footer newsletter),
// valuation.html, and the new-launches registration modal all compute and send
// time_on_form_ms but shipped with no client-side gate on it — so a real visitor
// whose autofill fills name+phone in under a second got told they succeeded while
// the lead was silently dropped (same bug class fixed for js/estate-lead.js and
// new-launches/project-page-form.js). Assert none of these clients ever open that
// window, whatever either threshold is set to.

function serverFloor() {
  const server = read('netlify/functions/submit-lead.js');
  const match = server.match(/tOnForm\s*<\s*(\d+)/);
  assert.ok(match, 'could not find the server time-on-form floor to compare against');
  return Number(match[1]);
}

test('the homepage shares the server minimum with its form helper and fallback', () => {
  const client = read('index.html');
  const gate = client.match(/jtWaitForSpamFloor\(form,_pageLoadedAt,(\d+),retry\)/);
  assert.ok(Number(gate?.[1]) >= serverFloor());
  const local = client.match(/const remaining=(\d+)-\(Date.now\(\)-_pageLoadedAt\)/);
  assert.ok(Number(local?.[1]) >= serverFloor());
});

function homeSubmit(shared) {
  const client = read('index.html');
  const handler = client.slice(client.indexOf('async function handleFormSubmit('), client.indexOf('// ── Hero form'));
  const button = {disabled:false,innerHTML:'Send'};
  const timers = [], sent = [], tracks = [];
  let now = 520;
  const form = {
    hidden:false, elements:{website_url:{value:''}}, value:'initial',
    closest(){ return this.dialog; },
    querySelector(selector){ return selector.startsWith('button') ? button : null; },
    requestSubmit(){ return context.handleFormSubmit(form,{full_name:form.value}); },
  };
  const context = vm.createContext({
    _pageLoadedAt:0, Date:{now:()=>now},
    setTimeout(fn,ms){ timers.push({fn,ms}); },
    jtTrackLeadFormStage(_form,stage){ tracks.push(stage); },
    submitLead(data){ sent.push([now,data.full_name]); },
    showFormSuccess(){},
    showFormError(){ assert.fail('Unexpected error'); },
  });
  if (shared) context.jtWaitForSpamFloor = (target,start,floor,retry) => {
    assert.equal(target, form);
    if (now-start >= floor) return true;
    button.disabled = true;
    context.setTimeout(()=>{ button.disabled=false; retry(); },floor-(now-start));
    return false;
  };
  vm.runInContext(handler,context);
  return { form, button, sent, timers, tracks, tick(){
    const {fn,ms}=timers.shift();
    now+=ms;
    fn();
  }};
}

for (const shared of [true,false]) {
  const helper = shared ? 'with' : 'without';
  test(`a fast homepage double tap ${helper} the shared helper queues one revalidated request`, async () => {
    const h = homeSubmit(shared);
    await h.form.requestSubmit();
    await h.form.requestSubmit();
    assert.equal(h.button.disabled,true);
    assert.equal(h.timers.length,1);
    assert.deepEqual(h.sent,[]);
    assert.deepEqual(h.tracks,[]);
    h.form.value='edited';
    h.tick();
    assert.deepEqual(h.sent,[[serverFloor(),'edited']]);
    assert.deepEqual(h.tracks,['start','submit_attempt']);
  });
  test(`a homepage retry ${helper} the shared helper respects dismissal and honeypots`, async () => {
    for (const cancel of [
      f=>f.hidden=true, f=>f.dialog={classList:{contains:()=>false}},
      f=>f.elements.website_url.value='filled', f=>f.elements.company_website={value:'filled'},
    ]) {
      const h = homeSubmit(shared);
      await h.form.requestSubmit();
      cancel(h.form);
      h.tick();
      assert.equal(h.button.disabled,false);
      assert.deepEqual(h.sent,[]);
      assert.deepEqual(h.tracks,[]);
    }
  });
}

test('valuation.html never lets a submit through before the server time-on-form floor', () => {
  const client = read('valuation.html');
  const gate = client.match(/jtWaitForSpamFloor\(form,PAGE_LOADED_AT,(\d+),retry\)/);
  const fallback = client.match(/const remaining=(\d+)-\(Date.now\(\)-PAGE_LOADED_AT\)/);
  assert.ok(Number(gate?.[1]) >= serverFloor(), 'shared wait must cover the server minimum');
  assert.ok(Number(fallback?.[1]) >= serverFloor(), 'local wait must cover the server minimum');
  assert.match(client, /if\(!validateStep\(current\) \|\| !readyToSend\(\)\) return;/);
});

test('new-launches.js registration modal never lets a submit through before the server time-on-form floor', () => {
  const client = read('new-launches/new-launches.js');
  const gate = client.match(/jtWaitForSpamFloor\(modalForm,\s*modalOpenedAt,\s*(\d+)/);
  assert.ok(gate, 'could not find the queued client time-on-form gate in new-launches.js submitModal()');
  assert.ok(
    Number(gate[1]) >= serverFloor(),
    `new-launches.js allows submit at ${gate[1]}ms but the server floor is ${serverFloor()}ms — ` +
      'a real submission in that gap gets shown success while the lead is silently dropped',
  );
});

test('high-intent landing forms validate before queuing a fast valid submission', () => {
  for(const file of ['sell/index.html', 'sell-hdb/singapore/index.html', 'rent-out/index.html']){
    const client = read(file);
    const validation = client.indexOf('jtValidateLeadForm(form');
    const wait = client.indexOf('jtWaitForSpamFloor(form,_pageLoadedAt,3000');
    assert.ok(validation !== -1, `${file}: persistent validation helper missing`);
    assert.ok(wait > validation, `${file}: spam-floor wait runs before validation`);
    assert.match(client, /class="lp-form-success" role="status" aria-live="polite"/);
    assert.match(client, /heading\.focus\(\)/);
  }

  const modal = read('new-launches/new-launches.js');
  assert.ok(
    modal.indexOf('jtWaitForSpamFloor(modalForm,modalOpenedAt,3000') > modal.indexOf('jtValidateLeadForm(modalForm'),
    'new-launch modal must validate before it queues a fast submission',
  );
});
