import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function serverFloor() {
  const server = read('netlify/functions/submit-lead.js');
  const match = server.match(/tOnForm\s*<\s*(\d+)/);
  assert.ok(match, 'could not find the server time-on-form floor');
  return Number(match[1]);
}

const landers = [
  ['sell', 'sellForm', ['name', 'phone', 'propType']],
  ['rent-out', 'rentForm', ['name', 'phone', 'propType']],
  ['sell-hdb/singapore', 'sellHdbForm', ['name', 'phone', 'hdbOwner', 'timeline']],
  ['zh/sell-hdb', 'sellHdbForm', ['name', 'phone', 'hdbOwner', 'timeline']],
];

for (const [dir, firstId, fields] of landers) {
  const page = dir + '/index.html';
  const html = read(page);
  test(`${page} never submits before submit-lead.js's time-on-form floor`, () => {
    const match = html.match(/jtWaitForSpamFloor\(form,\s*_pageLoadedAt,\s*(\d+)/);
    assert.ok(match, `${page} has no queued client-side time-on-form gate`);
    assert.ok(
      Number(match[1]) >= serverFloor(),
      `${page} allows submission at ${match[1]}ms, before the server accepts it`,
    );
  });

  const ids = [firstId, firstId + 'Final'];
  for (const formId of ids) {
    test(`${dir} ${formId} has labels, privacy information and direct contact before initialisation`, () => {
      const form = html.match(new RegExp(`<form id="${formId}"[\\s\\S]*?</form>`))?.[0];
      assert.ok(form, `missing ${formId}`);
      assert.match(form, /^<form [^>]*method="post"/);
      assert.match(form, /^<form [^>]*data-inline-errors/);
      const inputs = form.match(/<fieldset disabled hidden>([\s\S]+?)<\/fieldset>/)?.[1];
      assert.ok(inputs, 'do not accept details before the submit listener is attached');
      assert.match(inputs, /<button type="submit"/);
      for (const name of fields) {
        const field = inputs.match(new RegExp(`<(?:input|select)[^>]*name="${name}"[^>]*>`))?.[0];
        assert.ok(field, `missing ${name}`);
        const id = field.match(/id="([^"]+)"/)?.[1];
        assert.ok(id, `${name} needs a stable label target`);
        assert.match(inputs, new RegExp(`<label for="${id}">[^<]+</label>`));
        assert.equal(html.split(`id="${id}"`).length - 1, 1, 'label target must be unique across both forms');
        assert.match(field, /\brequired\b/);
      }
      assert.match(inputs, /class="lp-form-micro"[\s\S]*href="\/privacy-policy.html"/);
      assert.match(inputs, /class="lp-hp" aria-hidden="true"/);
      assert.match(inputs, /name="newsletter_opt_in"/);
      assert.doesNotMatch(inputs.match(/<input[^>]*name="newsletter_opt_in"[^>]*>/)[0], /\bchecked\b/);
      const fallback = form.split('</fieldset>')[1];
      assert.doesNotMatch(fallback, /<input|<button|<noscript/);
      assert.match(fallback, /<div class="lp-form-fallback">/);
      assert.match(fallback, /href="https:\/\/wa\.me\/6581881488"/);
      assert.match(fallback, /href="tel:\+6581881488"/);
    });
  }

  test(`${dir} activates each form only after intercepting native submission`, () => {
    const start = html.indexOf(`['${firstId}','${firstId}Final'].forEach`);
    assert.ok(start >= 0);
    const script = html.slice(start, html.indexOf('</script>', start));
    const calls = [];
    const forms = ids.map(id => {
      const group = { hidden: true, disabled: true };
      const fallback = { hidden: false };
      return {
        id, group, fallback,
        querySelector(selector) { return { fieldset: group, '.lp-form-fallback': fallback }[selector]; },
        addEventListener(type, fn) {
          assert.equal(type, 'submit');
          assert.ok(group.hidden && group.disabled && !fallback.hidden);
          this.submit = fn;
        },
      };
    });
    vm.runInNewContext(script, {
      document: { getElementById(id) { return forms.find(form => form.id === id); } },
      handleSubmit(form) { calls.push(form.id); },
    });
    for (const form of forms) {
      assert.ok(!form.group.hidden && !form.group.disabled && form.fallback.hidden);
      form.submit({ target: form, preventDefault() { calls.push('prevent'); } });
    }
    assert.deepEqual(calls, ['prevent', ids[0], 'prevent', ids[1]]);
  });
}

test('the service pages keep the WhatsApp and back-to-top buttons separate', () => {
  for (const dir of ['sell', 'sell-hdb/singapore', 'zh/sell-hdb', 'rent-out']) {
    const html = read(dir + '/index.html');
    assert.match(html, /<main id="main" tabindex="-1">[\s\S]*<\/main>\s*<footer class="lp-footer">/, dir);
    assert.equal(html.match(/class="lp-form-card"/g)?.length, 2, dir);
    assert.equal(html.match(/src="\/assets\/landing-enquiry-controls\.js"/g)?.length, 1, dir);
    assert.match(html, /<p class="creds">.*href="tel:\+6581881488">\+65 8188 1488<\/a>/, dir);
    const css = read((dir === 'zh/sell-hdb' ? 'sell-hdb/singapore' : dir) + '/ads-landing.css');
    assert.match(css, /\.back-to-top\{position:fixed;bottom:calc\(94px \+ env\(safe-area-inset-bottom/, dir);
    assert.match(css, /@media\(max-width:640px\)\{\.back-to-top\{bottom:calc\(84px /, dir);
    assert.match(css, /\.lp-enquiry-visible \.lp-wa-float,\.lp-enquiry-visible \.back-to-top\{visibility:hidden;pointer-events:none\}/, dir);
    assert.match(css, /\.lp-footer-inner\{padding-right:calc\(64px \+ env\(safe-area-inset-right/, dir);
    assert.match(css, /\.lp-footer \.creds a\{white-space:nowrap\}/, dir);
  }
});

test('floating controls stay clear until the enquiry cards and answers leave the viewport', () => {
  const script = read('assets/landing-enquiry-controls.js');
  const cards = [{}, {}, {}];
  const observed = [];
  let callback;
  let hidden;
  const document = {
    body: { classList: { toggle(name, value) { assert.equal(name, 'lp-enquiry-visible'); hidden = value; } } },
    querySelectorAll(selector) { assert.equal(selector, '.lp-form-card, .lp-faq'); return cards; },
  };
  class IntersectionObserver {
    constructor(fn) { callback = fn; }
    observe(card) { observed.push(card); }
  }
  vm.runInNewContext(script, { window: { IntersectionObserver }, IntersectionObserver, document });
  assert.deepEqual(observed, cards);
  callback([{ target: cards[0], isIntersecting: true }]);
  assert.equal(hidden, true);
  callback([{ target: cards[1], isIntersecting: true }, { target: cards[0], isIntersecting: false }]);
  assert.equal(hidden, true);
  callback([{ target: cards[2], isIntersecting: true }, { target: cards[1], isIntersecting: false }]);
  assert.equal(hidden, true);
  callback([{ target: cards[2], isIntersecting: false }]);
  assert.equal(hidden, false);
  assert.doesNotThrow(() => vm.runInNewContext(script, { window: {} }));
});
