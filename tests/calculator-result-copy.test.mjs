import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { attachResultCopy } from '../assets/calculator-result-copy.mjs';

function element(values = {}) {
  const listeners = {};
  return { listeners, value: '100', valueAsNumber: 100, type: 'number', validity: {}, textContent: '',
    addEventListener(name, fn) { listeners[name] = fn; }, focus() { this.focused = true; }, ...values };
}
function setup(overrides = {}) {
  const button = element({ type: 'button', hidden: true });
  const status = element();
  const fields = [element()];
  const copied = [], events = [];
  attachResultCopy({ button, status, fields, calculator: 'bto',
    buildSummary: () => `Estimate ${fields[0].value}`,
    clipboard: { writeText: async text => copied.push(text) },
    track: (...args) => events.push(args), ...overrides });
  return { button, status, fields, copied, events, click: button.listeners.click };
}
test('copies fresh values and sends only a calculator identifier to analytics', async () => {
  const h = setup();
  h.fields[0].value = '987654';
  await h.click();
  assert.deepEqual(h.copied, ['Estimate 987654']);
  assert.deepEqual(h.events, [['calculator_result_copied', { calculator: 'bto' }]]);
  assert.match(h.status.textContent, /Result copied/);
  assert.equal(h.button.hidden, false);
  h.fields[0].listeners.input();
  assert.equal(h.status.textContent, '');
});
test('empty, non-finite and out-of-range inputs cannot be copied', async () => {
  for (const values of [{ value: '' }, { valueAsNumber: NaN }, { validity: { rangeUnderflow: true } }, { validity: { rangeOverflow: true } }]) {
    const h = setup(); Object.assign(h.fields[0], values);
    await h.click();
    assert.equal(h.copied.length, 0);
    assert.equal(h.fields[0].focused, true);
    assert.equal(h.events.length, 0);
  }
});
test('empty estimate cannot be copied', async () => {
  const h = setup({ buildSummary: () => '' });
  await h.click(); assert.equal(h.copied.length, 0);
  assert.match(h.status.textContent, /produce an estimate/);
});
test('denied or unavailable clipboard gives a recoverable error without tracking', async () => {
  for (const clipboard of [null, { writeText: async () => { throw new Error('denied'); } }]) {
    const h = setup({ clipboard }); await h.click();
    assert.match(h.status.textContent, /Could not copy/);
    assert.equal(h.events.length, 0);
    assert.equal(h.button.disabled, false);
  }
});
test('editing during clipboard write cannot announce an obsolete result as current', async () => {
  let finish;
  const h = setup({ clipboard: { writeText: () => new Promise(resolve => { finish = resolve; }) } });
  const pending = h.click();
  assert.equal(h.button.disabled, true);
  h.fields[0].listeners.change(); finish(); await pending;
  assert.equal(h.status.textContent, '');
  assert.equal(h.button.disabled, false);
});
test('analytics failure does not change clipboard success', async () => {
  const h = setup({ track: () => { throw new Error('offline'); } });
  await h.click(); assert.match(h.status.textContent, /Result copied/);
});

for (const page of ['bto-calculator', 'stamp-duty-calculator']) {
  test(`${page} wires accessible copy controls and recalculates the actual summary`, async () => {
    const html = fs.readFileSync(new URL(`../${page}/index.html`, import.meta.url), 'utf8');
    assert.match(html, /id="copyResult"[^>]*hidden>Copy result/);
    assert.match(html, /id="copyResultStatus"[^>]*role="status"[^>]*aria-live="polite"/);
    const code = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
      .replace(/import \{ attachResultCopy \} from '[^']+';/, '')
      .replace("import('/assets/calculator-result-copy.mjs')", 'copyModule');
    const nodes = new Map();
    const defaults = { income: '7000', savings: '60000', age: '30', flatType: '2000', price: '1000000', profile: 'SC' };
    const get = id => {
      if (!nodes.has(id)) nodes.set(id, element({ value: defaults[id] || '', checked: true, classList: { toggle() {} },
        setCustomValidity(message) { this.validationMessage = message; },
        setAttribute(key, value) { this[key] = value; } }));
      return nodes.get(id);
    };
    let config;
    let count = '1';
    const countInputs = [element(), element(), element()];
    const document = { getElementById: get, querySelector: selector => ({ value: selector.includes('loanType') ? 'HDB' : count }), querySelectorAll: selector => selector === '[name="count"]' ? countInputs : [] };
    const attach = c => { config = c; };
    const context = { document, window: { addEventListener() {} }, attachResultCopy: attach, setTimeout, clearTimeout };
    if (page === 'stamp-duty-calculator') {
      get('dutyInputs').disabled = true;
      const offline = vm.runInNewContext(code, { ...context, copyModule: Promise.reject(new Error('offline')) });
      assert.equal(get('dutyInputs').disabled, false);
      assert.equal(get('totalDuty').textContent, '$24,600');
      await offline;
      assert.equal(get('copyResult').hidden, true);
      assert.equal(get('totalDuty').textContent, '$24,600');
      nodes.clear();
    }
    await vm.runInNewContext(code, { ...context, copyModule: Promise.resolve({ attachResultCopy: attach }) });
    const summary = config.buildSummary();
    assert.match(summary, /Planning estimate only/);
    assert.match(summary, new RegExp(`https://joetay.com/${page}/`));
    if (page === 'stamp-duty-calculator') {
      assert.match(summary, /BSD: \$24,600/);
      const market = get('marketValue');
      assert.equal(get('valueImpact').hidden, true);
      count = '2';
      market.value = 'S$1,050,000';
      const higher = config.buildSummary();
      assert.match(higher, /Taxable value \(market value\): \$1,050,000/);
      assert.match(higher, /Total estimated duty: \$236,600/);
      assert.equal(get('totalDuty').textContent, '$236,600');
      assert.match(get('valueImpact').textContent, /\$12,000/);
      assert.equal(get('valueImpact').hidden, false);
      assert.match(get('bsdWork').textContent, /4% of \$50,000/);
      assert.match(decodeURIComponent(get('calcWhatsapp').href), /\$236,600.*market value of \$1,050,000/);
      market.value = '1,000,000.01';
      assert.match(config.buildSummary(), /Total estimated duty: \$224,600/);
      assert.match(get('valueImpact').textContent, /rounding/);
      for (const value of ['999,333.33', '1,000,000', '  ']) {
        market.value = value;
        const lower = config.buildSummary();
        assert.match(lower, /Taxable value \(purchase price\): \$1,000,000/);
        assert.doesNotMatch(lower + decodeURIComponent(get('calcWhatsapp').href), /999,333|1,050,000/);
        assert.equal(get('valueImpact').hidden, true);
        assert.equal(get('valueImpact').textContent, '');
      }
      for (const value of ['0', '-3', '1e6', '2,00', '12.456']) {
        market.value = value;
        assert.equal(config.buildSummary(), '');
        assert.equal(market['aria-invalid'], 'true');
        assert.equal(get('marketValueError').hidden, false);
        assert.equal(get('priceError').hidden, true);
        assert.equal(get('copyResult').hidden, true);
        assert.equal(get('totalDuty').textContent, '—');
        assert.equal(get('bsdWork').textContent, '');
        assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /\$/);
      }
      market.value = '1050000';
      get('price').value = '';
      assert.equal(config.buildSummary(), '');
      assert.equal(market['aria-invalid'], 'false');
      assert.equal(get('priceError').hidden, false);
      market.value = '';
      count = '1';
      get('price').value = '2000000';
      assert.match(config.buildSummary(), /BSD: \$69,600/);
      count = '3';
      get('price').value = 'S$655,400';
      get('profile').value = 'PR';
      const thirdHome = config.buildSummary();
      assert.match(thirdHome, /ABSD: \$229,390 \(35%\)/);
      assert.match(thirdHome, /Total estimated duty: \$243,652/);
      assert.equal(get('absdValue').textContent, '$229,390');
      assert.equal(get('totalDuty').textContent, '$243,652');
      assert.match(get('bsdWork').textContent, /3% of \$295,400/);
      assert.match(decodeURIComponent(get('calcWhatsapp').href), /\$243,652.*\$655,400/);
      get('price').value = '999999.99';
      assert.match(config.buildSummary(), /BSD: \$24,599/);
      assert.equal(get('absdValue').textContent, '$349,999');
      get('profile').value = 'FR';
      assert.match(config.buildSummary(), /not applicable to the flat ABSD rate/);
      assert.ok(countInputs.every(input => input.disabled));
      assert.equal(get('countField').hidden, true);
      assert.doesNotMatch(get('absdDetail').textContent, /3rd/);
      assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /3rd/);
      get('profile').value = 'EN';
      config.buildSummary();
      assert.ok(countInputs.every(input => input.disabled));
      for (const profile of ['SC', 'PR']) {
        get('profile').value = profile;
        config.buildSummary();
        assert.ok(countInputs.every(input => !input.disabled));
        assert.equal(get('countField').hidden, false);
      }
      for (const invalid of ['', '0', '-1', '1e6', '50,00', '600000.001', '1.2.3', '99999999999999999']) {
        get('price').value = invalid;
        assert.equal(config.buildSummary(), '');
        assert.equal(get('price')['aria-invalid'], 'true');
        assert.equal(get('priceError').hidden, false);
        assert.equal(get('bsdSteps').hidden, true);
        assert.equal(get('copyResult').hidden, true);
        assert.equal(get('totalDuty').textContent, '—');
        assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /\$/);
      }
      get('price').value = '$600,000.50';
      assert.match(config.buildSummary(), /\$600,000\.50/);
      assert.equal(get('price')['aria-invalid'], 'false');
      assert.equal(get('priceError').hidden, true);
      assert.equal(get('copyResult').hidden, false);
    } else {
      assert.ok(summary.includes(get('maxBudget').textContent));
      get('income').value = '0';
      assert.equal(config.buildSummary(), '');
    }
  });
}
