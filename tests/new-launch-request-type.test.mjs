import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// Five hand-built pages use inline submit handlers. The default is a
// general enquiry. A specific action can add the request_type input at
// runtime. The server uses the submitted value to label Joe's notification.
// On 2026-08-17 the pages framed their form as "Ask about X" / "This form is the
// secondary contact option" / "Send enquiry →" — a generic enquiry — but all
// hardcoded (or defaulted to) 'vvip', so Joe's notification called each one a
// VVIP registration regardless of what the visitor actually asked for. The sixth
// hand-built page, former-thomson-view, was the only genuine VVIP-preview page;
// it was deleted after its URL became a permanent redirect to Thomson Reserve.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NL_DIR = path.join(ROOT, 'new-launches');

const GENERIC_ENQUIRY_PAGES = [
  'dunearn-house.html',
  'narra-residences.html',
  'river-modern.html',
  'vela-bay.html',
  'newport-residences.html',
];

function requestTypeSent(html) {
  const m = html.match(/request_type:\s*(?:form\.request_type\s*\?\s*form\.request_type\.value\s*:\s*)?'([a-z]+)'/);
  return m ? m[1] : null;
}

test('generic-enquiry hand-built new-launch pages send request_type=interest, not vvip', () => {
  for (const file of GENERIC_ENQUIRY_PAGES) {
    const html = fs.readFileSync(path.join(NL_DIR, file), 'utf8');
    assert.match(html, /This form is the secondary contact option/, `${file} no longer reads as a generic-enquiry page — re-check whether it still belongs in this test's page list`);
    assert.equal(requestTypeSent(html), 'interest', `${file} should send request_type: 'interest' to match its "secondary contact option" framing`);
  }
});

test('a brochure link remains a direct contact until a working form can take the request', () => {
  const files = fs.readdirSync(NL_DIR).filter(file => file.endsWith('.html'));
  const tagged = [];
  for (const file of files) {
    const html = fs.readFileSync(path.join(NL_DIR, file), 'utf8');
    for (const [link] of html.matchAll(/<a [^>]*href="https:\/\/wa\.me\/[^"]*brochure[^"]*"[^>]*>/gi)) {
      assert.match(link, /data-cta="brochure-request"/, file);
      assert.doesNotMatch(link, /data-lead=|onclick=/, file);
      assert.match(link, /target="_blank"/, file);
      tagged.push(file);
    }
  }
  assert.equal(tagged.length, 10);
  for (const file of GENERIC_ENQUIRY_PAGES) assert.ok(tagged.includes(file), file);
});

test('brochure links can return to WhatsApp when the form has been replaced by a confirmation', () => {
  const js = fs.readFileSync(path.join(NL_DIR, 'new-launches.js'), 'utf8');
  const start = js.indexOf('function enableBrochureForm(');
  const end = js.indexOf('// Explicit data-lead bindings', start);
  assert.ok(start > 0 && end > start);
  let callback, disconnected;
  class MutationObserver {
    constructor(fn) { callback = fn; }
    observe(node) { assert.equal(node, form); }
    disconnect() { disconnected = true; }
  }
  const window = { location: { pathname: '/new-launches/vela-bay.html' }, MutationObserver };
  const enable = vm.runInNewContext(js.slice(start, end) + '\nenableBrochureForm;', { window, MutationObserver });
  const direct = { href: 'https://wa.me/example?text=brochure', target: '_blank' };
  const attrs = { ...direct };
  const link = {
    getAttribute: key => attrs[key],
    setAttribute(key, value) { attrs[key] = value; },
    removeAttribute(key) { delete attrs[key]; },
  };
  let enabled = false, complete = false;
  const form = { querySelector: s => s === 'input[name="name"]:enabled' ? enabled : s === '.pf-success' && complete };
  enable(link, form);
  assert.deepEqual(attrs, direct);
  enabled = true;
  enable(link, form);
  assert.equal(attrs.href, '/new-launches/vela-bay.html#projectForm');
  assert.equal(attrs.target, undefined);
  assert.equal(attrs['data-lead'], 'ebrochure');
  assert.equal(attrs['data-cta-location'], 'brochure_request');
  callback();
  assert.equal(attrs['data-lead'], 'ebrochure');
  complete = true;
  callback();
  assert.equal(disconnected, true);
  assert.deepEqual(attrs, direct);
});

test('a hand-built page may send request_type=vvip only when its copy promises a VVIP preview', () => {
  for (const file of fs.readdirSync(NL_DIR)) {
    if (!file.endsWith('.html')) continue;
    const html = fs.readFileSync(path.join(NL_DIR, file), 'utf8');
    if (requestTypeSent(html) !== 'vvip') continue;
    assert.match(html, /Register for VVIP Preview/, `${file} no longer reads as a VVIP-preview page — re-check whether it still belongs in this test's page list`);
  }
});

test('no hand-built new-launch page whose form is a "secondary contact option" claims a VVIP request', () => {
  // General form of the same invariant, independent of the specific page list
  // above, so a future hand-built page copy-pasting the same form card doesn't
  // reintroduce the mislabel.
  for (const file of fs.readdirSync(NL_DIR)) {
    if (!file.endsWith('.html')) continue;
    const html = fs.readFileSync(path.join(NL_DIR, file), 'utf8');
    if (!/This form is the secondary contact option/.test(html)) continue;
    assert.notEqual(requestTypeSent(html), 'vvip', `${file}'s form is a generic secondary contact option but sends request_type: 'vvip'`);
  }
});
