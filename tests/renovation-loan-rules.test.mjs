import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { auditPage } from '../scripts/aeo-audit.mjs';
import { calculatorValue } from '../assets/calculator-input.mjs';

// Check the published single-applicant example, both calculation methods
// and the actual script that updates the estimate. The rate stays editable.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'renovation-loan-calculator', 'index.html'), 'utf8');
const code = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)]
  .find(m => m[1].includes('const RENO_CAP'))[1].replace(/^import .+;$/m, '');

function calculator() {
  const fields = {}, events = [];
  let timer, frame;
  function field(id) {
    return fields[id] ??= {
      id, validity: { valid: true },
      addEventListener(type, fn) { this[type] = fn; },
      setAttribute(key, value) { this[key] = value; },
      getAttribute(key) { return this[key]; },
      focus() { document.activeElement = this; },
      scrollIntoView(options) { this.scroll = options.block; },
    };
  }
  for (const id of ['income', 'amount', 'rate']) {
    const input = html.match(new RegExp(`<input [^>]*id="${id}"[^>]*>`))[0];
    const value = input.match(/value="([^"]+)"/)[1];
    const sgdMin = input.match(/data-sgd-min="([^"]+)"/)?.[1];
    Object.assign(field(id), { value, dataset: { sgdMin }, valueAsNumber: sgdMin ? NaN : Number(value) });
  }
  for (const id of ['basis', 'tenure']) {
    field(id).value = html.match(new RegExp(`name="${id}" value="([^"]+)" checked`))[1];
  }
  const generic = html.match(/<a href="([^"]+)"\s+id="calcWhatsapp"/)[1];
  field('calcWhatsapp').href = generic;
  const document = {
    getElementById: field,
    querySelector: selector => field(selector.match(/name="([^"]+)"/)[1]),
    querySelectorAll: () => [field('basis'), field('tenure')],
  };
  const window = { addEventListener() {}, jtTrackCalculator: (...args) => events.push(args) };
  const estimate = vm.runInNewContext(code + '\nrenovationEstimate', {
    calculatorValue, document, window, setTimeout(fn) { timer = fn; }, clearTimeout() { timer = null; },
    requestAnimationFrame(fn) { frame = fn; },
  });
  return { fields, generic, events, estimate, flush: () => timer?.(), reveal: () => frame?.() };
}

test('the loan controls only become interactive after the amount module loads', () => {
  const { fields } = calculator();
  for (const id of ['renoFields', 'renoResults']) {
    assert.ok(html.includes(`id="${id}" tabindex="-1" inert`));
    assert.equal(fields[id].inert, false);
  }
  assert.match(html, /id="renoFallback" hidden>[^<]+<a href="#examples">/);
  const fallback = html.match(/document\.addEventListener\('DOMContentLoaded', \(\) => \{\s+const fields = document\.getElementById\('renoFields'\);[\s\S]*?\n\}\);/)[0];
  const panels = { renoFields: { hasAttribute: () => true }, renoResults: {}, renoFallback: { hidden: true } };
  vm.runInNewContext(fallback, { document: { addEventListener(name, fn) { fn(); }, getElementById: id => panels[id] } });
  assert.equal(panels.renoFields.hidden, true);
  assert.equal(panels.renoResults.hidden, true);
  assert.equal(panels.renoFallback.hidden, false);
});

test('the cap is min($30,000, 6× monthly income) and tenure tops out at 5 years', () => {
  assert.match(html, /const RENO_CAP = 30000/);
  assert.match(html, /const RENO_INCOME_MULTIPLE = 6/);
  assert.match(html, /const RENO_MAX_TENURE_YEARS = 5/);
  assert.match(html, /Math\.min\(RENO_CAP, RENO_INCOME_MULTIPLE \* income\)/);
});

test('the interest rate is a user input, not a hard-coded bank rate', () => {
  assert.match(html, /<input type="number" id="rate"/);
  assert.match(html, /4\.5% is an example/);
  const { fields } = calculator();
  assert.equal(fields.monthlyPay.textContent, '$559.29');
  fields.rate.valueAsNumber = 5.88;
  fields.rate.input();
  assert.equal(fields.monthlyPay.textContent, '$578.31');
  assert.equal(fields.totalInterest.textContent, '$4,698.69'); // DBS worked example
  assert.match(fields.monthlyDetail.textContent, /5\.88% · monthly rest/);
  fields.basis.value = 'flat';
  fields.basis.change();
  assert.equal(fields.monthlyPay.textContent, '$647.00');
  assert.equal(fields.totalInterest.textContent, '$8,820.00');
  assert.match(fields.monthlyDetail.textContent, /5\.88% · flat rate/);
});

test('flat-rate instalment maths is correct', () => {
  const { estimate } = calculator();
  assert.equal(estimate(5000, 30000, 4.5, 5, 'flat').monthly, 612.5);
  assert.equal(estimate(4000, 30000, 4.5, 5, 'flat').monthly, 490);
});

test('monthly rest pays down the balance with no early rounding', () => {
  const { estimate } = calculator();
  for (const years of [1, 2, 3, 4, 5]) {
    for (const rate of [0, 0.0001, 4.5, 5.88, 20]) {
      const { loan, monthly, interest } = estimate(3950.25, 30000, rate, years, 'monthly');
      let outstanding = loan, charged = 0;
      for (let month = 0; month < years * 12; month++) {
        const cost = outstanding * rate / 1200;
        charged += cost;
        outstanding += cost - monthly;
      }
      assert.ok(Math.abs(outstanding) < 1e-7);
      assert.ok(Math.abs(interest - charged) < 1e-7);
    }
  }
});

test('the income cap binds before the $30k ceiling for lower incomes', () => {
  const { estimate, fields } = calculator();
  for (const method of ['monthly', 'flat']) {
    assert.equal(estimate(4000, 30000, 4.5, 5, method).loan, 24000);
    assert.equal(estimate(5000, 30001, 4.5, 5, method).loan, 30000);
    assert.equal(estimate(10000, 20000, 4.5, 5, method).loan, 20000);
    assert.equal(estimate(4000, 30000, 0, 5, method).monthly, 400);
    assert.equal(estimate(0, 30000, 4.5, 5, method), null);
  }
  fields.income.value = '1,999.99';
  fields.income.input();
  assert.match(fields.maxLoanDetail.textContent, /below the DBS annual minimum/);
  fields.income.value = '2k';
  fields.income.input();
  assert.doesNotMatch(fields.maxLoanDetail.textContent, /below the DBS annual minimum/);
});

test('pasting a renovation amount preserves its scale or clears the estimate and draft', () => {
  const { fields, generic, flush, events } = calculator();
  for (const id of ['income', 'amount']) {
    assert.ok(html.includes(`type="text" id="${id}" required data-sgd-min="0.01"`));
  }
  fields.income.value = 'SGD 5,000';
  for (const raw of ['30000', '30k', 'S$30,000.00', '0.03m']) {
    fields.amount.value = raw;
    fields.amount.input();
    assert.equal(fields.monthlyPay.textContent, '$559.29');
    assert.equal(fields.maxLoan.textContent, '$30,000');
    assert.equal(fields.amountError.hidden, true);
  }
  for (const raw of ['', '0', '-5', '30,00', '30kk', '1.009']) {
    fields.amount.value = raw;
    fields.amount.input();
    flush();
    assert.equal(fields.amountError.hidden, false);
    assert.equal(fields.amount['aria-invalid'], 'true');
    assert.equal(fields.monthlyPay.textContent, '—');
    assert.equal(fields.calcWhatsapp.href, generic);
    assert.ok(events.every(([, event]) => event === 'start'));
  }
  fields.amount.value = '24K';
  fields.amount.input();
  assert.equal(fields.maxLoan.textContent, '$24,000');
  assert.equal(fields.amount['aria-invalid'], 'false');
});

test('invalid input clears the result and the shared draft without logging amounts', () => {
  const { estimate, fields, generic, events, flush } = calculator();
  assert.deepEqual(events, []);
  for (const change of [NaN, Infinity, -1, 21]) assert.equal(estimate(4000, 30000, change, 5, 'flat'), null);
  assert.equal(estimate(4000, 30000, 4, 6, 'monthly'), null);
  assert.equal(estimate(4000, 30000, 4, 2, 'unknown'), null);
  fields.income.value = '4.123k';
  fields.income.input();
  const draft = new URL(fields.calcWhatsapp.href).searchParams.get('text');
  assert.ok(draft.includes('$24,738') && draft.includes(fields.monthlyPay.textContent));
  assert.doesNotMatch(draft, /4,?123/);
  fields.rate.validity.valid = false;
  fields.rate.input();
  flush();
  for (const id of ['monthlyPay', 'maxLoan', 'totalInterest']) assert.equal(fields[id].textContent, '—');
  assert.equal(fields.rate['aria-invalid'], 'true');
  assert.equal(fields.rateError.hidden, false);
  assert.equal(fields.calcWhatsapp.href, generic);
  assert.ok(events.every(([, event]) => event === 'start'));
  fields.rate.validity.valid = true;
  fields.rate.valueAsNumber = 0;
  fields.rate.input();
  flush();
  assert.equal(fields.totalInterest.textContent, '$0.00');
  assert.equal(fields.rateError.hidden, true);
  assert.deepEqual(events.at(-1), ['renovation-loan', 'result']);
  assert.ok(events.every(args => args.length === 2 && args[0] === 'renovation-loan'));
});

test('DBS deductions reduce the amount for work and keep the repayment principal intact', () => {
  const { fields } = calculator();
  assert.equal(fields.monthlyPay.textContent, '$559.29');
  assert.match(fields.interestDetail.textContent, /\$33,557\.43/);
  for (const [income, quote, loan, contractor, handling, insurance, gap] of [
    ['5k', '30k', '30,000', '29,100.00', '600.00', '300.00', '900.00'],
    ['4k', '30k', '24,000', '23,280.00', '480.00', '240.00', '6,720.00'],
    ['2k', '10k', '10,000', '9,700.00', '200.00', '100.00', '300.00'],
    ['5k', '36k', '30,000', '29,100.00', '600.00', '300.00', '6,900.00'],
    ['5k', '5,000.25', '5,000.25', '4,850.24', '100.01', '50.00', '150.01'],
  ]) {
    fields.income.value = income;
    fields.amount.value = quote;
    fields.amount.input();
    assert.equal(fields.maxLoan.textContent, '$' + loan);
    assert.equal(fields.contractorAmount.textContent, '$' + contractor);
    assert.ok(fields.feeDetail.textContent.includes('$' + handling));
    assert.ok(fields.feeDetail.textContent.includes('$' + insurance));
    assert.ok(fields.fundingGap.textContent.includes('$' + gap));
  }
  assert.match(html, /www\.dbs\.com\.sg\/personal\/support\/loans-homeloan-reno-loan-application\.html/);
  assert.match(html, /2% handling fee.*1% insurance premium/);
  assert.match(html, /\$23,280.*\$6,720/);
});

test('the bank payout example stops below its published range or when an entry is invalid', () => {
  const { fields } = calculator();
  fields.amount.value = '5,000';
  fields.amount.input();
  assert.equal(fields.contractorAmount.textContent, '$4,850.00');
  fields.amount.value = '4,999.99';
  fields.amount.input();
  assert.equal(fields.contractorAmount.textContent, '—');
  assert.match(fields.feeDetail.textContent, /starts at \$5,000/);
  fields.amount.value = '30k';
  fields.income.value = '1,999.99';
  fields.income.input();
  assert.equal(fields.contractorAmount.textContent, '—');
  assert.match(fields.feeDetail.textContent, /income minimum/);
  fields.income.value = 'invalid';
  fields.income.input();
  assert.equal(fields.contractorAmount.textContent, '—');
  for (const id of ['fundingGap', 'interestDetail', 'feeDetail']) assert.equal(fields[id].textContent, '');
});

test('Enter and View payment reveal a valid estimate or the first error without stealing focus', () => {
  const { fields, reveal } = calculator();
  const enter = { key: 'Enter', preventDefault() {} };
  fields.amount.keydown({ ...enter, isComposing: true });
  reveal();
  assert.equal(fields.renoResults.scroll, undefined);
  fields.amount.keydown(enter);
  fields.rate.focus();
  reveal();
  assert.equal(fields.renoResults.scroll, undefined);
  fields.amount.keydown(enter);
  reveal();
  assert.equal(fields.renoResults.scroll, 'start');
  fields.income.value = '0';
  fields.renoView.click();
  reveal();
  assert.equal(fields.income.scroll, 'center');
});

test('buyer, BTO and financing guides link directly to the renovation estimate', () => {
  for (const page of ['buy', 'bto-calculator', 'insights']) {
    const body = fs.readFileSync(path.join(ROOT, page, 'index.html'), 'utf8').split('<footer')[0];
    assert.equal(body.match(/href="\/renovation-loan-calculator\/"/g)?.length, 1, page);
  }
});

test('visitors can distinguish both methods and compare offers using EIR', () => {
  assert.match(html, /effective interest rate \(EIR\)/i);
  assert.match(html, /remaining balance each month/);
  assert.match(html, /original loan for the full term/);
  assert.match(html, /www\.moneysense\.gov\.sg\/costs-of-borrowing/);
  assert.doesNotMatch(html, /banks (advertise|quote) renovation loans at a flat rate|maximum eligible loan/i);
});

test('every FAQPage answer is rendered visibly on the page, verbatim', () => {
  const faq = JSON.parse(
    [...html.matchAll(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/g)]
      .map((m) => m[1]).find((j) => j.includes('"FAQPage"')),
  );
  const body = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  for (const q of faq.mainEntity) {
    assert.ok(body.includes(`<summary>${q.name}</summary>`), `question not visible: ${q.name}`);
    assert.ok(body.includes(`<p>${q.acceptedAnswer.text}</p>`), `answer not visible: ${q.name}`);
  }
});

test('mobile inputs are 16px so iOS does not zoom on focus', () => {
  assert.match(html, /@media\(max-width:768px\)\{\.calc-field input,\.calc-field select\{font-size:16px\}\}/);
});

// ── HDB renovation loan content (JOE-469 WS4) ──
// /calculator/ used to answer "Is this an HDB renovation loan calculator?" and
// outranked this page on its own head term. This page now answers it.
test('the page answers "is there an HDB renovation loan" under its own H2', () => {
  assert.match(html, /<title>Renovation Loan Calculator for HDB &amp; Condos \| PropertySG<\/title>/);
  assert.match(html, /<h1 id="page-hero-title">Renovation loan calculator \(HDB and condo\)<\/h1>/);
  assert.match(html, /<h2 id="hdb-renovation-loan-title">Is there an HDB renovation loan\?<\/h2>/);
  // C6: the cap is the LOWER of the two figures, cited to a bank's own page.
  assert.match(html, /lower of 6 times your monthly income or \$30,000/);
  assert.match(html, /href="https:\/\/www\.dbs\.com\.sg\/[^"]+renovation-loan"/);
  assert.match(html, /DBS’s single-applicant limit/);
  assert.match(html, /www\.cpf\.gov\.sg\/service\/article\/can-i-use-my-cpf-savings-for-renovation/);
  assert.doesNotMatch(html, /Rates and rules checked/);
  assert.match(html, /Rules checked \d{1,2} [A-Z][a-z]+ 20\d\d/);
  assert.match(html, /"dateModified": "20\d\d-\d\d-\d\d"/);
  const page = auditPage('https://joetay.com/renovation-loan-calculator/', html);
  assert.deepEqual([page.errors, page.gaps], [[], []]);
});

test('both sets of worked examples match the interactive results without requiring scripts', () => {
  const { estimate } = calculator();
  const money = n => '$' + n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const tables = [...html.matchAll(/<table class="calc-table">([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 2);
  assert.match(html, /id="rate"[^>]*value="4\.5"/);
  assert.match(html, /<noscript><p>[^<]*<a href="#examples">/);
  assert.match(html, /<h3 [^>]*id="examples">/);
  for (const [i, loan] of [15000, 30000].entries()) {
    const table = tables[i][1];
    assert.ok(table.includes(`$${loan.toLocaleString('en-SG')} loan · 4.5% a year`));
    for (const [method, label] of [['flat', 'Flat rate'], ['monthly', 'Monthly rest']]) {
      for (const years of [3, 5]) {
        const { monthly, interest } = estimate(5000, loan, 4.5, years, method);
        assert.ok(table.includes(`${label}, ${years} years</th><td>${money(monthly)}</td><td>${money(interest)}</td>`));
      }
    }
  }
  assert.doesNotMatch(html, /\d+(\.\d+)?% (p\.a\.|EIR)/);
});

test('rate method and loan term are keyboard-accessible native radio groups', () => {
  assert.match(html, /<legend>How is interest charged\?<\/legend>/);
  assert.match(html, /<legend>Loan term in years<\/legend>/);
  assert.equal((html.match(/type="radio"[^>]*name="basis"/g) || []).length, 2);
  assert.equal((html.match(/type="radio"[^>]*name="tenure"/g) || []).length, 5);
  assert.doesNotMatch(html, /\.calc-count input\{[^}]*display:\s*none/);
  assert.match(html, /\.calc-count input:focus-visible\+label/);
});
