// Calculator layout (JOE-398, UI audit step 5): inputs on the left and the
// result on the right, with the result live rather than hidden behind a button.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('calculator/index.html');
const css = read('assets/decision-tools.css');
const js = read('assets/repayment-calculator.mjs');

test('large HDB and BTO amounts scale with the available result width', () => {
  const bto = read('bto-calculator/index.html');
  for (const page of [html, bto]) {
    assert.match(page, /\.calc-result\{[^}]*container-type:inline-size/);
    assert.match(page, /\.calc-result-value\.big\{[^}]*font-size:2\.3rem;font-size:min\(2\.3rem,16cqi\)/);
  }
  assert.match(html, /\.calc-result-value\{[^}]*font-size:1\.8rem;font-size:min\(1\.8rem,16cqi\)/);
  assert.match(bto, /#btoBreakdown \.calc-result-value\{[^}]*font-size:min\(1\.48rem,16cqi\)[^}]*flex-shrink:0;max-width:100%/);
});

test('reduced motion leaves enlarged text at its final size for fragment navigation', () => {
  const rule = html.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([^}]+)\}/)?.[1];
  assert.match(rule, /transition:\s*none\s*!important/);
  assert.match(rule, /scroll-behavior:\s*auto\s*!important/);
});

test('a guide link stays on the cash or repayment section after the initial result opens', async () => {
  const script = html.match(/<script data-jt-loan-link>([\s\S]*?)<\/script>/)[1];
  async function visit({hash = '#resaleCashPanel', y = 835, type = 'navigate', cancel, hidden} = {}) {
    const window = new EventTarget();
    window.location = { hash };
    const calls = [];
    const target = {
      getClientRects: () => hidden ? [] : [{}],
      getBoundingClientRect: () => ({ top: y }),
      scrollIntoView: options => calls.push([options.block, options.behavior]),
    };
    const fonts = Promise.withResolvers();
    runInNewContext(script, {
      window, AbortController,
      document: { fonts: { ready: fonts.promise }, getElementById: id => '#' + id === hash ? target : null },
      performance: { getEntriesByType: () => [{ type }] },
      getComputedStyle: () => ({ scrollMarginTop: '96px' }),
      requestAnimationFrame: fn => fn(),
    });
    window.dispatchEvent(new Event('load'));
    if (cancel) window.dispatchEvent(new Event(cancel));
    assert.deepEqual(calls, []);
    fonts.resolve();
    await new Promise(resolve => setImmediate(resolve));
    return calls;
  }
  for (const hash of ['#resaleCashPanel', '#repaymentPanel', '#worked-example-title', '#bank-loan-by-age', '#hdb-budget',
    '#joint-loan-age', '#town-sales-example', '#repaymentOutput', '#calculatorModes']) {
    assert.deepEqual(await visit({hash}), [['start', 'instant']]);
  }
  for (const cancel of ['pointerdown', 'touchstart', 'keydown', 'wheel', 'pagehide', 'hashchange']) {
    assert.deepEqual(await visit({cancel}), []);
  }
  for (const skip of [{type: 'reload'}, {type: 'back_forward'}, {hash: '#income'}, {hash: ''}, {hidden: true}, {y: 112}]) {
    assert.deepEqual(await visit(skip), []);
  }
});

test('the loan choices reserve their space and the short result links to the existing breakdown', () => {
  const choices = html.match(/<fieldset[^>]*id="calculatorModes"[^>]*>/)[0];
  assert.match(choices, /disabled/);
  assert.doesNotMatch(choices, /hidden/);
  assert.ok(html.includes('href="#repaymentOutput" id="repaymentJump" aria-describedby="repaymentTitle" hidden'));
  assert.match(html, /id="repaymentOutput" tabindex="-1" hidden/);
  assert.match(html, /#repaymentOutput\{scroll-margin-top:\d+px/);
  assert.match(html, /<p class="decision-placeholder">.*id="repaymentFallback"[^>]*>.*href="#worked-example-title"/);
  assert.doesNotMatch(html.match(/<form id="repaymentForm"[\s\S]*?<\/form>/)[0], /id="repaymentFallback"/);
  assert.match(html, /id="repaymentHint"><a href="#worked-example-title"/);
  assert.match(html, /<noscript><style>[^<]*#calculatorModes[^<]*#repaymentForm[^<]*display:none/);
  assert.match(html, /<button type="submit" id="repaymentSubmit" disabled/);
  const links = html.split('<nav class="calc-other-tools"')[1].split('</nav>')[0];
  assert.ok(links.includes('href="#home-loan-rate-change"'));
  assert.ok(links.includes('href="#resaleCashPanel"'));
});

test('both HDB loan calculator tools put the inputs and the result side by side', () => {
  for (const [panel, form, output] of [
    ['repaymentPanel', 'repaymentForm', 'repaymentOutput'],
    ['resaleCashPanel', 'resaleCashForm', 'resaleCashOutput'],
  ]) {
    const section = html.match(new RegExp(`<section class="decision-tool" id="${panel}"[\\s\\S]*?</section>`))[0];
    const layout = section.indexOf('<div class="decision-layout">');
    const inputs = section.indexOf('<div class="decision-inputs">');
    const result = section.indexOf('<div class="decision-result">');
    assert.ok(layout !== -1 && layout < inputs && inputs < section.indexOf(`<form id="${form}"`), `${panel}: form must sit in the inputs column`);
    assert.ok(result > section.indexOf('</form>') && result < section.indexOf(`id="${output}"`), `${panel}: result must sit in the result column`);
    assert.match(section.slice(result), /<p class="decision-placeholder">/, `${panel}: result column needs a placeholder for the empty state`);
  }
  assert.match(css, /@media\(min-width:900px\)\{\s*\.decision-layout\{grid-template-columns:minmax\(0,1\.05fr\) minmax\(0,1fr\)\}/);
  assert.match(css, /\.decision-result>:not\(\[hidden\]\)~\.decision-placeholder\{display:none\}/);
  assert.match(css, /#repaymentPanel \.decision-result\{position:sticky/);
});

test('the repayment result updates as you type without stealing focus', () => {
  assert.match(js, /function calculate\(trackResult = false, \{ quiet = false \} = \{\}\)/);
  assert.match(js, /if \(quiet\) return false;\s*error\.textContent = /, 'quiet runs must return before showing an error or moving focus');
  const onInput = js.match(/form\.addEventListener\('input', \(\) => \{([\s\S]*?)\}\);/)[1];
  assert.match(onInput, /liveUpdate\(\)/);
  assert.doesNotMatch(onInput, /output\.hidden = true/, 'typing must not hide a valid result');
  assert.match(js, /calculate\(false, \{ quiet: true \}\)/);
  assert.match(js, /if \(ok && !liveTracked\)/, 'the first live result is tracked once');
});

test('the calculator heroes stay compact so the inputs start high', () => {
  for (const page of ['calculator', 'stamp-duty-calculator', 'bto-calculator', 'renovation-loan-calculator']) {
    assert.ok(read(`${page}/index.html`).includes('.calc-hero{padding:36px 24px 24px;'), `${page}: hero padding`);
  }
});

test('the affordability card stays in its grid row above the resale cash panel', () => {
  const html = read('calculator/index.html');
  assert.match(html, /<aside class="calc-results" id="affordabilityResults"/);
  assert.match(html, /id="resaleCashPanel"/);
  const positions = html.match(/(?:\.calc-results|#affordabilityResults)\s*\{[^}]*\}/g);
  assert.ok(positions?.length);
  assert.doesNotMatch(positions.join('\n'), /position:\s*(?:sticky|fixed|absolute)/);
});

test('budget links are for HDB buyers and private home links lead to repayment estimates', () => {
  assert.match(html, /id="hdb-budget" tabindex="-1">\s*<fieldset[^>]+id="calculatorModes"/);
  assert.match(html, /id="budgetFallback"[^>]*>[^<]*<a href="#loan-rules">/);
  for (const path of ['buy/index.html', 'insights/cheapest-4-room-5-room-hdb-resale-flats.html',
    'insights/hdb-downpayment-cash-cpf-grants.html', 'insights/msr-vs-tdsr-singapore.html']) {
    assert.ok(read(path).includes('href="/calculator/#hdb-budget"'), path);
  }
  for (const path of [
    'insights/ec-vs-private-condo-2027.html', 'insights/sell-hdb-first-or-buy-condo-first.html',
    'insights/q3-2026-ura-private-home-prices.html', 'insights/15-month-wait-out-removed-private-owners-hdb.html',
    'insights/new-condo-launches-2026-2027-calendar.html', 'insights/singapore-mega-launches-2027.html',
    ...fs.readdirSync(new URL('../condo-prices/', import.meta.url)).filter(name => /^d[0-9]{2}$/.test(name))
      .map(name => `condo-prices/${name}/index.html`),
  ]) {
    const page = read(path).split('data-jt-site-footer')[0];
    assert.ok(page.includes('href="/calculator/#repaymentPanel"'), path);
    assert.doesNotMatch(page, /href="\/calculator\/#hdb-budget"|href="\/calculator\/"[^>]*>[^<]*affordability/i, path);
  }
});
