import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dollarCents, priceCents } from '../assets/property-amount.mjs';

// The affordability calculator models an HDB purchase (MSR is applied on both the HDB
// and bank branches). Two regulatory constants drive every number it shows, and both
// were wrong in production — the bank branch used the 30-year private-property tenure
// ceiling, and the HDB branch computed eligibility at 2.6% instead of the 3% floor.
// Together they overstated a buyer's maximum price by up to ~$64k, which is the kind
// of error that surfaces only after an offer has been made.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'calculator', 'index.html'), 'utf8');

// Execute the actual production calculation/rendering, not a duplicate formula.
function renderAffordability(overrides = {}, loanType = 'HDB', tracking = {}) {
  const values = { income: 8000, cash: 20000, cpfOA: 50000, age: 35, tenure: 25, otherDebt: 0, bankRate: 4, ...overrides };
  const elements = new Map(Object.entries(values).map(([id, value]) => [id, {
    value: String(value), validity: { valid: tracking.valid !== false },
    setAttribute(name, value) { this[name] = value; },
  }]));
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {});
      return elements.get(id);
    },
    querySelector: () => ({ value: loanType }),
    activeElement: null,
  };
  const source = html.slice(html.indexOf('const fmt ='), html.indexOf('// Debounce recalc'));
  vm.runInNewContext(source + `\nrecalc(${tracking.interacted === true});`, {
    dollarCents, document, window: {jtTrackCalculator: (...args) => tracking.events?.push(args)},
  });
  return (id, prop = 'textContent') => elements.get(id)[prop];
}

test('Back reconciles the HDB budget, bank fields and draft without recording a new estimate', () => {
  const inputs = { income: 8000, cash: 50000, cpfOA: 80000, age: 35, tenure: 25, otherDebt: 0, bankRate: 4 };
  const fields = {};
  const get = id => fields[id] ??= { addEventListener() {}, setAttribute() {} };
  for (const [id, amount] of Object.entries(inputs)) get(id).value = String(amount);
  const hdb = { value: 'HDB', checked: true };
  const bank = { value: 'Bank', checked: false };
  const document = {
    getElementById: get,
    querySelector: () => hdb.checked ? hdb : bank,
    querySelectorAll: () => [],
  };
  const events = [];
  const window = {
    addEventListener(name, fn) { this[name] = fn; },
    jtTrackCalculator(...args) { events.push(args); },
  };
  const start = html.indexOf('const fmt =');
  vm.runInNewContext(html.slice(start, html.indexOf('</script>', start)), { document, dollarCents, window });
  const draft = () => new URL(get('calcWhatsapp').href).searchParams.get('text');
  assert.equal(get('budgetQuick').textContent, '$520,000');
  assert.equal(get('bankChecks').disabled, true);

  // Chromium can restore the loan selection, age and term after the module runs.
  hdb.checked = false;
  bank.checked = true;
  get('age').value = '55';
  get('tenure').value = '15';
  window.pageshow({ persisted: false });
  assert.equal(get('bankChecks').hidden, false);
  assert.equal(get('bankChecks').disabled, false);
  assert.equal(get('budgetQuick').textContent, '$367,048');
  assert.equal(get('maxLoan').textContent, '$237,048');
  assert.equal(get('monthlyPayment').textContent, '$2,400');
  assert.ok(draft().includes('$367,048 (Bank loan, 10-year tenure)'));

  get('bankRate').value = '5.25';
  window.pageshow({ persisted: true });
  assert.equal(get('maxPrice').textContent, '$353,689');
  assert.ok(draft().includes('$353,689'));

  get('age').value = '65';
  window.pageshow({ persisted: false });
  assert.equal(get('budgetQuick').textContent, 'Check entries');
  assert.equal(get('maxPrice').textContent, '—');
  assert.doesNotMatch(draft(), /budget|tenure|\$/);
  assert.deepEqual(events, []);
});

test('calculator amounts accept explicit zero without changing the positive-only property price parser', () => {
  for (const raw of ['0', ' S$0.00 ', 'SGD 0', '.00']) {
    assert.equal(dollarCents(raw), 0);
    assert.equal(priceCents(raw), null);
  }
  assert.equal(dollarCents('S$1,700.50'), 170050);
  assert.equal(dollarCents('.50'), 50);
  assert.equal(dollarCents('3.8k'), 380000);
  assert.equal(dollarCents('1.2M'), 120000000);
  for (const raw of ['', '  ', '8k+2k', '-10', '1,00', '100.001', '0.000000001m', '1e10', 'USD 2000']) {
    assert.equal(dollarCents(raw), null, raw);
  }
});

test('HDB and bank budgets keep the full income, cash, CPF and debt amounts', () => {
  const grouped = { income: '8k', cash: 'S$20,000', cpfOA: '0.05M', otherDebt: '1.7005k' };
  for (const branch of ['HDB', 'Bank']) {
    const plain = renderAffordability({ otherDebt: 1700.50 }, branch);
    const result = renderAffordability(grouped, branch);
    for (const key of ['maxPrice', 'maxLoan', 'monthlyPayment', 'downpayment', 'downpaymentDetail']) {
      assert.equal(result(key), plain(key), key);
    }
    assert.equal(result('calcWhatsapp', 'href'), plain('calcWhatsapp', 'href'));
  }
  assert.equal(renderAffordability(grouped)('maxPrice'), '$280,000');
  for (const key of Object.keys(grouped)) {
    const result = renderAffordability({ ...grouped, [key]: '2,0,000' }, 'Bank');
    assert.equal(result('maxPrice'), '—');
    assert.equal(result(key, 'aria-invalid'), 'true');
    assert.doesNotMatch(decodeURIComponent(result('calcWhatsapp', 'href')), /budget|tenure|\$/);
  }
});

test('HDB renders the actual-rate repayment and the correct CPF/cash split', () => {
  const result = renderAffordability();
  assert.equal(result('maxPrice'), '$280,000');
  assert.equal(result('maxLoan'), '$210,000');
  assert.equal(result('downpayment'), '$70,000');
  assert.equal(result('monthlyPayment'), '$953');
  assert.match(result('monthlyDetail'), /2.6%.*11.9%.*3% assessment rate: \$996/);
  assert.match(result('maxPriceDetail'), /eligibility assessment rate, not repayment rate/);
  assert.match(result('downpaymentDetail'), /\$50,000 CPF OA \+ \$20,000 cash/);
  assert.match(result('downpaymentDetail'), /Excludes stamp duty, fees and cash-over-valuation/);
});

test('result tracking excludes defaults, blank inputs and invalid inputs', () => {
  const events = [];
  renderAffordability({}, 'HDB', {events});
  renderAffordability({}, 'HDB', {events, interacted: true, valid: false});
  renderAffordability({cash: ''}, 'HDB', {events, interacted: true});
  assert.equal(events.length, 0);
  renderAffordability({}, 'HDB', {events, interacted: true});
  assert.deepEqual(events, [['affordability', 'result']]);
});

test('HDB contribution handles CPF-only, cash-only and zero funds without false coverage claims', () => {
  assert.match(renderAffordability({ cash: 0, cpfOA: 70000 })('downpaymentDetail'), /\$70,000 CPF OA \+ \$0 cash/);
  assert.match(renderAffordability({ cash: 70000, cpfOA: 0 })('downpaymentDetail'), /\$0 CPF OA \+ \$70,000 cash/);
  assert.equal(renderAffordability({ cash: 0, cpfOA: 0 })('monthlyPayment'), '$0');
  assert.equal(renderAffordability({ income: 0 })('downpaymentDetail'), '');
  assert.doesNotMatch(html, /Can be fully covered by CPF OA/);
});

test('bank loan keeps its assessment-rate headline and mandatory cash explanation', () => {
  const result = renderAffordability({}, 'Bank');
  assert.equal(result('maxPrice'), '$280,000');
  assert.equal(result('monthlyPayment'), '$1,108');
  assert.match(result('monthlyDetail'), /At 4% stress rate/);
  assert.match(result('downpaymentDetail'), /Min 5% cash \(\$14,000\)/);
});

test('budget includes funds beyond the minimum downpayment without relaxing cash or debt limits', () => {
  const funds = { income: 7114, cash: 30000, cpfOA: 120000 };
  const bank = renderAffordability(funds, 'Bank');
  assert.equal(bank('maxLoan'), '$404,329');
  assert.equal(bank('maxPrice'), '$554,329');
  assert.equal(bank('downpayment'), '$150,000');
  assert.equal(renderAffordability(funds)('maxPrice'), '$600,000');
  assert.equal(renderAffordability({ ...funds, cash: 20000 }, 'Bank')('maxPrice'), '$400,000');
  assert.equal(renderAffordability({ ...funds, otherDebt: 4000 }, 'Bank')('maxPrice'), '$0');
  assert.equal(renderAffordability({ ...funds, income: 0 })('maxPrice'), '$0');
});

test('a missing or invalid amount cannot create a budget, draft or tracking event', () => {
  const events = [];
  for (const loan of ['HDB', 'Bank']) {
    const ids = ['income', 'cash', 'cpfOA'];
    if (loan === 'Bank') ids.push('otherDebt', 'bankRate');
    for (const id of ids) {
      for (const value of ['', ' ', -1, '1e999', '2oops', 'NaN', 1e16]) {
        const view = renderAffordability({ [id]: value }, loan, { events, interacted: true });
        assert.equal(view(id, 'aria-invalid'), 'true', id);
        assert.equal(view(id + 'Problem', 'hidden'), false);
        assert.equal(view('maxPriceDetail'), view(id + 'Problem'));
        for (const key of ['maxPrice', 'maxLoan', 'downpayment', 'monthlyPayment']) assert.equal(view(key), '—');
        assert.doesNotMatch(decodeURIComponent(view('calcWhatsapp', 'href')), /budget|tenure|\$/);
      }
    }
  }
  assert.equal(events.length, 0);
  assert.equal(renderAffordability({ otherDebt: '', bankRate: '' })('maxPrice'), '$280,000');
  assert.equal(renderAffordability({ bankRate: 101 }, 'Bank')('maxPrice'), '—');
});

test('invalid budget fields each explain their own error when several entries are missing', () => {
  const labels = { income: /income/, cash: /cash/, cpfOA: /CPF/, age: /age/, tenure: /years/, otherDebt: /debt/, bankRate: /assessment rate/ };
  const blank = Object.fromEntries(Object.keys(labels).map(id => [id, '']));
  const incomplete = renderAffordability(blank, 'Bank');
  const complete = renderAffordability({}, 'Bank');
  for (const [id, label] of Object.entries(labels)) {
    const error = id + 'Problem';
    const field = html.match(new RegExp('<input type="(?:text|number)" id="' + id + '"[^>]*>'))[0];
    assert.ok(field.includes('aria-errormessage="' + error + '"'));
    assert.equal(html.split('id="' + error + '"').length, 2);
    assert.equal(incomplete(error, 'hidden'), false);
    assert.match(incomplete(error), label);
    assert.equal(complete(error, 'hidden'), true);
    assert.equal(complete(error), '');
  }
  assert.equal(incomplete('maxPriceDetail'), incomplete('incomeProblem'));
  const partial = renderAffordability({ ...blank, income: 8000 }, 'Bank');
  assert.equal(partial('maxPriceDetail'), partial('cashProblem'));
});

test('the bank budget counts existing debts and uses the higher of the thereafter rate and the MAS floor', () => {
  const inputs = { income: 8000, cash: 30000, cpfOA: 120000, otherDebt: 3000 };
  const at = bankRate => renderAffordability({ ...inputs, bankRate }, 'Bank');
  for (const rate of [0, 2.6, 4, 4.125, 4.5, 5, 6]) {
    const expected = amortisedLoan(1400, Math.max(4, rate) / 100, 25);
    const view = at(rate);
    assert.equal(view('maxLoan'), '$' + Math.round(expected).toLocaleString('en-SG'));
    assert.equal(view('monthlyPayment'), '$1,400');
    assert.equal(view('budgetQuick'), view('maxPrice'));
    assert.ok(view('monthlyDetail').includes('At ' + Math.max(4, rate) + '% stress rate'));
    assert.ok(decodeURIComponent(view('calcWhatsapp', 'href')).includes(view('maxPrice')));
  }
  for (const rate of [4, 4.5]) {
    const view = at(rate);
    for (const key of ['maxLoan', 'maxPrice']) assert.ok(html.includes('S' + view(key)));
  }
  assert.equal(at(4)('maxPrice'), '$415,233');
  assert.equal(at(4.5)('maxPrice'), '$401,874');
  assert.equal(renderAffordability({ ...inputs, otherDebt: 0 }, 'Bank')('maxPrice'), '$600,000');
  assert.match(renderAffordability({ ...inputs, otherDebt: 4500 }, 'Bank')('maxPriceBinding'), /other debts/);
  assert.match(renderAffordability({ ...inputs, cash: 0 }, 'Bank')('maxPriceBinding'), /5% cash/);
});

test('round a binding monthly allowance of S$1,049.50 up to S$1,050', () => {
  const view = renderAffordability({ income: 5000, cash: 21567, cpfOA: 60000, otherDebt: 1700.50, bankRate: 9 }, 'Bank');
  assert.equal(view('monthlyPayment'), '$1,050');
  assert.match(view('maxLoanDetail'), /TDSR \$1,050/);
});

test('the budget fields allow the worked salary and fractional debt payments', () => {
  for (const id of ['income', 'cash', 'cpfOA', 'otherDebt']) {
    const field = html.match(new RegExp('<input type="text" id="' + id + '"[^>]*>'))[0];
    assert.match(field, /inputmode="decimal" autocomplete="off"/);
    assert.match(field, /required/);
    assert.ok(field.includes('aria-errormessage="' + id + 'Problem"'));
  }
  assert.match(html, /id="bankChecks" hidden disabled/);
  assert.match(html, /id="bankRate" min="0" max="100" step="0\.0001"/);
});

test('bank estimates by age agree with the flat budget and an independent present value calculation', () => {
  const example = html.match(/<h3 id="bank-loan-by-age"[^>]*>[\s\S]+?<\/table>[\s\S]+?<\/div>\s*<p>[\s\S]+?<\/div>/)?.[0];
  assert.ok(example);
  assert.match(html, /id="ageHelp"[^>]*>[^\n]*href="#bank-loan-by-age"/);
  assert.match(example, /href="#hdb-budget"/);
  assert.match(example, /S\$8,000 gross a month with no other debts/);
  assert.match(example, /S\$50,000 cash, S\$80,000 of usable CPF/);
  assert.match(example, /4% assessment rate/);
  const rows = [...example.matchAll(/<tr><th scope="row">(\d+)<\/th><td>(\d+)<\/td><td>S(\$[\d,]+)<\/td><td>S(\$[\d,]+)<\/td><\/tr>/g)];
  assert.deepEqual(rows.map(row => Number(row[1])), [35, 45, 50, 55, 60]);
  for (const [, age, years, loan, budget] of rows) {
    const view = renderAffordability({ age, income: 8000, cash: 50000, cpfOA: 80000, otherDebt: 0, bankRate: 4, tenure: 25 }, 'Bank');
    assert.equal(Number(years), Math.min(25, 65 - Number(age)));
    assert.equal(view('maxLoan'), loan);
    assert.equal(view('maxPrice'), budget);
    assert.ok(view('maxPriceDetail').includes(years + '-year tenure'));
    const capacity = Array.from({ length: 12 * Number(years) }, (_, m) => 2400 / (1 + .04 / 12) ** (m + 1))
      .reduce((a, b) => a + b, 0);
    const maxLoan = Math.min(capacity, 130000 * 3);
    assert.equal(loan, '$' + Math.round(maxLoan).toLocaleString('en-SG'));
    assert.equal(budget, '$' + Math.round(maxLoan + 130000).toLocaleString('en-SG'));
  }
  const [, , years, loan, price] = rows.find(row => row[1] === '55');
  const answer = example.split('<table')[0];
  assert.ok(answer.includes('S' + loan + ' over ' + years + ' years'));
  assert.ok(answer.includes('S' + price));
});

test('the joint borrower example uses different ages for HDB and bank tenure', () => {
  assert.doesNotMatch(html, /youngest borrower/i);
  assert.match(html, /id="joint-loan-age"/);
  assert.match(html, /enter 45 for HDB and 50 for a bank/);
  const hdbAge = (35 + 55) / 2;
  const bankAge = (35 * 2000 + 55 * 6000) / 8000;
  for (const [loan, age, years] of [['HDB', hdbAge, 20], ['Bank', bankAge, 15], ['Bank', 43.34, 21], ['HDB', 61, 4], ['Bank', 64, 1]]) {
    const view = renderAffordability({ age }, loan);
    assert.ok(view('maxPriceDetail').includes(`${years}-year tenure`));
    assert.ok(decodeURIComponent(view('calcWhatsapp', 'href')).includes(`${years}-year tenure`));
  }
  assert.match(renderAffordability({age: 40, tenure: 10})('maxPriceDetail'), /10-year tenure/);
});

test('out-of-range ages and terms do not produce a quote, prefill or result event', () => {
  const events = [];
  for (const inputs of [{age: ''}, {age: 20}, {age: 65}, {tenure: 0}, {tenure: 4.5}, {tenure: 26}]) {
    const view = renderAffordability(inputs, 'HDB', {events, interacted: true});
    for (const id of ['maxPrice','maxLoan','monthlyPayment','downpayment']) assert.equal(view(id), '—');
    assert.doesNotMatch(decodeURIComponent(view('calcWhatsapp', 'href')), /budget|tenure|\$/);
  }
  assert.equal(events.length, 0);
});

const amortisedLoan = (monthlyPayment, annualRate, years) => {
  const r = annualRate / 12;
  const n = years * 12;
  return monthlyPayment * (1 - (1 + r) ** -n) / r;
};

test('tenure is capped at the 25-year HDB ceiling, not the private 30-year one', () => {
  assert.doesNotMatch(html, /Math\.min\(30,/, 'a 30-year tenure cap is back in the calculator');
  assert.match(html, /const maxTenure = Math\.min\(25, ageCapTenure\)/);
  assert.match(html, /id="tenure"[^>]*max="25"/, 'tenure input still allows more than 25 years');
});

test('HDB eligibility uses the 3% floor while the displayed payment stays at 2.6%', () => {
  assert.match(html, /const annualRate = loanType === 'HDB' \? Math\.max\(0\.03, 0\.026\)/);
  assert.match(html, /const marketRate = loanType === 'HDB' \? 0\.026/);
});

test('the corrected constants produce the expected maximum price', () => {
  // $8,000 income, age 30, no other debt: MSR 30% binds on HDB, TDSR 55% is looser.
  const income = 8000;
  const msrMonthly = income * 0.3;
  const ltv = 0.75;

  const bankPrice = amortisedLoan(msrMonthly, 0.04, 25) / ltv;
  const hdbPrice = amortisedLoan(msrMonthly, 0.03, 25) / ltv;

  assert.equal(Math.round(bankPrice), 606248);
  assert.equal(Math.round(hdbPrice), 674805);

  // Guard the direction of the fix: the old inputs must yield a higher, wrong number.
  assert.ok(amortisedLoan(msrMonthly, 0.04, 30) / ltv > bankPrice);
  assert.ok(amortisedLoan(msrMonthly, 0.026, 25) / ltv > hdbPrice);
});
