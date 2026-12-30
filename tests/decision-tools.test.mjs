import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { loanFromPayment, repaymentEstimate, rateChangeEstimate, commissionEstimate, fixedCommissionEstimate } from '../assets/decision-calculations.mjs';
import { dollarCents } from '../assets/property-amount.mjs';
import { calculatorValue } from '../assets/calculator-input.mjs';

const loan = { principal: 300000, annualRatePercent: 2.6, years: 25 };

test('a monthly payment gives the present value of the instalments, rounded down to dollars', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const example = html.split('id="loan-from-payment"')[1].split('</p>')[0];
  for (const [annualRatePercent, years, expected] of [[2.6, 25, 440849], [2.6, 20, 373979], [3.5, 25, 399501]]) {
    const principal = loanFromPayment({ paymentCents: 200000, years, annualRatePercent });
    assert.equal(principal, expected);
    assert.ok(example.includes('S$' + expected.toLocaleString('en-SG')));
  }
  for (const years of [1, 10, 25, 30]) {
    for (const annualRatePercent of [0, 0.0001, 2.6, 3.625, 5.75, 12]) {
      const paymentCents = 123456;
      const principal = loanFromPayment({ paymentCents, years, annualRatePercent });
      let discounted = 0;
      for (let i = 1; i <= years * 12; i++) discounted += paymentCents / (1 + annualRatePercent / 1200) ** i;
      assert.equal(principal, Math.floor(discounted / 100));
      const result = repaymentEstimate({ principal, years, annualRatePercent });
      assert.ok(result.paymentCents <= paymentCents);
      assert.equal(result.schedule.at(-1).balanceCents, 0);
    }
  }
});

test('monthly payment input respects cents, term, rate and supported principal range', () => {
  const from = (paymentCents, years = 25, annualRatePercent = 0) =>
    loanFromPayment({ paymentCents, years, annualRatePercent });
  assert.equal(from(200000), 600000);
  assert.equal(from(1), 3);
  assert.equal(from(1, 1), null);
  assert.equal(from(33333333), 99999999);
  assert.equal(from(33333334), null);
  for (const invalid of [null, '', 0, -1, 1.5, Infinity, Number.NaN, Number.MAX_SAFE_INTEGER]) {
    assert.equal(from(invalid), null);
  }
  for (const years of [0, 1.5, 31]) assert.throws(() => from(100, years), RangeError);
  for (const rate of [-1, 101, NaN]) assert.throws(() => from(100, 10, rate), RangeError);
});
const quote = { salePrice: 600000, ratePercent: 1, gstTreatment: 'exclusive', extras: 0 };

test('repayment matches the published example and reconciles every cent', () => {
  const result = repaymentEstimate(loan);
  assert.equal(result.paymentCents, 136101);
  assert.equal(result.interestCents, 10830238);
  assert.equal(result.totalPaidCents, 40830238);
  assert.equal(result.finalPaymentCents, 136039);
  assert.equal(result.schedule.length, 25);
  assert.equal(result.schedule.at(-1).balanceCents, 0);
  assert.equal(result.schedule.reduce((sum, year) => sum + year.principalCents, 0), result.principalCents);
  assert.equal(result.schedule.reduce((sum, year) => sum + year.paidCents, 0), result.totalPaidCents);
  assert.equal(result.totalPaidCents, result.principalCents + result.interestCents);
});

test('monthly interest rounds a half cent up at the start and partway through a loan', () => {
  // $1,035,000 × 5.75% / 12 = $4,959.375.
  const loan = repaymentEstimate({ principal: 1035000, annualRatePercent: 5.75, years: 25 });
  assert.equal(loan.cumulativeInterestCents[0], 495938);
  // The balance before payment 166 is $136,840. Its interest is $359.205.
  const second = repaymentEstimate({ principal: 250000, annualRatePercent: 3.15, years: 25 });
  const interest = second.cumulativeInterestCents;
  assert.equal(second.principalCents - 165 * second.paymentCents + interest[164], 13684000);
  assert.equal(interest[165] - interest[164], 35921);
  assert.equal(interest[165], 8604401);
});

test('zero interest, zero principal, short terms and tiny loans stay finite', () => {
  const zero = repaymentEstimate({ principal: 120000, annualRatePercent: 0, years: 10 });
  assert.equal(zero.paymentCents, 100000);
  assert.equal(zero.interestCents, 0);
  assert.equal(zero.totalPaidCents, 12000000);
  for (const principal of [0, 0.01, 1, 100000000]) {
    for (const annualRatePercent of [0, 0.01, 2.6, 100]) {
      for (const years of [1, 25, 30]) {
        const result = repaymentEstimate({ principal, annualRatePercent, years });
        assert.ok(Number.isSafeInteger(result.totalPaidCents));
        assert.equal(result.totalPaidCents, result.principalCents + result.interestCents);
        assert.equal(result.schedule.at(-1).balanceCents, 0);
        assert.equal(result.cumulativeInterestCents.length, years * 12);
        let paid = 0;
        for (const year of result.schedule) {
          paid += year.paidCents;
          assert.equal(result.cumulativeInterestCents[year.year * 12 - 1], paid + year.balanceCents - result.principalCents);
        }
        assert.ok(result.schedule.every(year => year.balanceCents >= 0 && year.paidCents >= 0));
      }
    }
  }
});

test('a home loan rate change uses the rounded outstanding balance over the years left', () => {
  // Independently amortised to cents, including the final rounding adjustment.
  for (const [principal, annualRatePercent, years, afterYears, nextRatePercent, balanceCents, paymentCents, changeCents, totalInterestCents] of [
    [300000, 2, 25, 2, 3.5, 28112326, 148436, 21280, 14020088],
    [450000, 2.1982, 25, 2, 2.2982, 42238097, 197173, 2067, 14102285],
    [300000, 3.5, 25, 4, 0, 26775247, 106251, -43936, 3984223],
    [100000, 0, 2, 1, 4, 4999996, 425749, 9082, 108994],
    [210000, 1.18, 30, 29, 2.98, 826083, 69956, 661, 3954137],
  ]) {
    const result = rateChangeEstimate({ principal, annualRatePercent, years, afterYears, nextRatePercent });
    assert.deepEqual(result, { balanceCents, remainingYears: years - afterYears, paymentCents, changeCents, totalInterestCents });
  }
});

test('a rate change needs a valid new rate and at least one whole year on either side', () => {
  const example = { ...loan, afterYears: 2, nextRatePercent: 3 };
  for (const afterYears of [0, -1, 1.25, loan.years, loan.years + 1, NaN, null]) {
    assert.throws(() => rateChangeEstimate({ ...example, afterYears }), RangeError);
  }
  for (const nextRatePercent of [-1, 100.01, NaN, Infinity, null]) {
    assert.throws(() => rateChangeEstimate({ ...example, nextRatePercent }), RangeError);
  }
});

test('a shorter term reduces interest, while a higher rate increases repayments', () => {
  const base = repaymentEstimate(loan);
  const short = repaymentEstimate({ ...loan, years: 15 });
  const high = repaymentEstimate({ ...loan, annualRatePercent: 4 });
  assert.ok(short.paymentCents > base.paymentCents);
  assert.ok(short.interestCents < base.interestCents);
  assert.ok(high.paymentCents > base.paymentCents);
  assert.ok(high.interestCents > base.interestCents);
});

test('invalid loan inputs are rejected instead of coerced to reassuring zero results', () => {
  for (const invalid of ['', null, undefined, NaN, Infinity, -1]) {
    assert.throws(() => repaymentEstimate({ ...loan, principal: invalid }), RangeError);
    assert.throws(() => repaymentEstimate({ ...loan, annualRatePercent: invalid }), RangeError);
    assert.throws(() => repaymentEstimate({ ...loan, years: invalid }), RangeError);
  }
  for (const years of [0, 1.5, 31]) assert.throws(() => repaymentEstimate({ ...loan, years }), RangeError);
  assert.throws(() => repaymentEstimate({ ...loan, principal: 100000001 }), RangeError);
  assert.throws(() => repaymentEstimate({ ...loan, annualRatePercent: 101 }), RangeError);
});

test('GST-exclusive commission and all-in extras do not double-tax extras', () => {
  assert.deepEqual(commissionEstimate({ ...quote, extras: 109 }), {
    feeCents: 600000, gstCents: 54000, extrasCents: 10900, totalCents: 664900,
  });
});

test('GST-inclusive quotes preserve the quoted total, and non-GST quotes add none', () => {
  const inclusive = commissionEstimate({ ...quote, ratePercent: 1.09, gstTreatment: 'inclusive' });
  assert.equal(inclusive.feeCents, 600000);
  assert.equal(inclusive.gstCents, 54000);
  assert.equal(inclusive.totalCents, 654000);
  const none = commissionEstimate({ ...quote, gstTreatment: 'none' });
  assert.equal(none.totalCents, 600000);
  assert.equal(none.gstCents, 0);
});

test('a fixed quote and a percentage producing the same fee handle GST and extras identically', () => {
  for (const gstTreatment of ['none', 'inclusive', 'exclusive']) {
    const costs = { gstTreatment, extras: 109.11 };
    assert.deepEqual(fixedCommissionEstimate({ fee: 6000, ...costs }),
      commissionEstimate({ salePrice: 600000, ratePercent: 1, ...costs }));
  }
  assert.deepEqual(fixedCommissionEstimate({ fee: 6540, gstTreatment: 'inclusive', extras: 109.11 }),
    { feeCents: 600000, gstCents: 54000, extrasCents: 10911, totalCents: 664911 });
  assert.equal(fixedCommissionEstimate({ fee: 0, gstTreatment: 'none', extras: 129.45 }).totalCents, 12945);
  for (const fee of [NaN, Infinity, null, -1, '6000', 100000001]) {
    assert.throws(() => fixedCommissionEstimate({ fee, gstTreatment: 'exclusive', extras: 0 }), RangeError);
  }
});

test('fractional commission amounts reconcile to cents in every GST mode', () => {
  for (const gstTreatment of ['none', 'inclusive', 'exclusive']) {
    const result = commissionEstimate({ salePrice: 543210.12, ratePercent: 1.23, gstTreatment, extras: 123.45 });
    assert.equal(result.totalCents, result.feeCents + result.gstCents + result.extrasCents);
    assert.ok(Object.values(result).every(Number.isSafeInteger));
  }
  assert.equal(commissionEstimate({ ...quote, ratePercent: 0 }).totalCents, 0);
});

test('invalid commission inputs and unsupported tax treatment fail closed', () => {
  for (const key of ['salePrice', 'ratePercent', 'extras']) {
    for (const invalid of ['', null, undefined, NaN, Infinity, -1]) {
      assert.throws(() => commissionEstimate({ ...quote, [key]: invalid }), RangeError);
    }
  }
  assert.throws(() => commissionEstimate({ ...quote, gstTreatment: 'unknown' }), RangeError);
  assert.throws(() => commissionEstimate({ ...quote, ratePercent: 101 }), RangeError);
  assert.throws(() => commissionEstimate({ ...quote, extras: 1000001 }), RangeError);
});

test('both public pages load the tested modules and keep inputs local and labelled', () => {
  for (const [path, module, formId] of [
    ['calculator/index.html', 'repayment-calculator', 'repaymentForm'],
    ['insights/property-agent-commission-singapore.html', 'commission-comparison', 'commissionForm'],
  ]) {
    const html = fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.ok(html.includes(`<script type="module" src="/assets/${module}.mjs"></script>`));
    assert.ok(html.includes('/assets/decision-tools.css'));
    const form = html.match(new RegExp(`<form id="${formId}"[^>]*>([\\s\\S]*?)</form>`))[1];
    assert.doesNotMatch(form, /type="(?:email|tel)"|action=/);
    for (const match of form.matchAll(/<(?:input|select)[^>]*id="([^"]+)"/g)) {
      assert.ok(form.includes(`for="${match[1]}"`), `missing label for ${match[1]}`);
    }
    const js = fs.readFileSync(new URL(`../assets/${module}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(js, /fetch\(|localStorage|sessionStorage|sendBeacon|innerHTML/);
    assert.match(js, /output.hidden = true/);
    assert.match(js, /aria-invalid/);
  }
});

test('repayment and affordability stay separate with keyboard-accessible modes', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  assert.match(html, /name="calculatorMode" value="repayment" checked/);
  assert.match(html, /name="calculatorMode" value="affordability"/);
  assert.match(html, /id="affordabilityForm" hidden/);
  assert.doesNotMatch(html, /\.calc-loan-type input\{display:none/);
  assert.match(html, /does not assess MSR, TDSR, CPF usage or loan approval/);
  assert.match(html, /not guaranteed for the whole term/);
});

test('repayment results offer privacy-safe next actions', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../assets/repayment-calculator.mjs', import.meta.url), 'utf8');

  assert.match(html, /id="repaymentWhatsapp"/);
  assert.match(html, /data-cta-location="calculator_repayment_result"/);
  assert.match(html, /id="repaymentBooking"/);
  assert.match(html, /id="copyRepaymentSummary"/);
  assert.match(html, /id="repaymentCopyStatus"[^>]+role="status"[^>]+aria-live="polite"/);
  assert.match(js, /navigator\.clipboard\.writeText\(lastSummaryText\)/);
  assert.match(js, /jtTrackCalculator\('repayment', 'result'\)/);
  assert.match(js, /calculator_result_action/);
  assert.match(js, /calculator_result_copied/);
  assert.doesNotMatch(js, /calculator_result_(?:generated|copied)'[^;]+(?:principal|annualRatePercent|years|paymentCents)/);
});

test('the repayment field keeps dollar signs, commas and k or m suffixes for validation', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  assert.match(html, /<input type="text" id="repaymentPrincipal"[^>]*inputmode="decimal"[^>]*required aria-describedby="repaymentIntro repaymentError"/);
  assert.match(html, /id="repaymentIntro">[^<]*S\$300,000 or 300k/);
  assert.match(html, /<dt>Loan amount used<\/dt><dd id="repaymentAmount"><\/dd>/);
});

test('mortgage quotes use the full loan amount and only the first rate reaches the contact link', () => {
  const js = fs.readFileSync(new URL('../assets/repayment-calculator.mjs', import.meta.url), 'utf8');
  const element = () => ({addEventListener() {}, append() {}, replaceChildren() {}, removeAttribute() {},
    setAttribute(key, value) { this[key] = value; }, focus() {}});
  const fields = {};
  const get = id => fields[id] ??= element();
  const set = (id, value, valid = true) => Object.assign(get(id), {
    id, value: String(value), valueAsNumber: Number(value), validity:{valid}, required:id !== 'comparisonRate',
  });
  const inputs = [set('repaymentPrincipal', 300000), set('repaymentYears', 25),
    set('repaymentRate', 2.6), set('comparisonRate', '')];
  const fees1 = set('firstFees', '');
  const fees2 = set('secondFees', '');
  for (const field of [fees1, fees2]) field.addEventListener = (name, fn) => { field[name] = fn; };
  get('repaymentForm').querySelectorAll = () => inputs;
  get('repaymentForm').addEventListener = (name, fn) => { get('repaymentForm')[name] = fn; };
  const firstPeriod = get('changeAfterYears');
  const compareYears = get('compareYears');
  for (const select of [firstPeriod, compareYears]) {
    select.options = [];
    select.replaceChildren = (...options) => { select.options = options; };
  }
  const repaymentMode = { value: 'repayment', checked: true };
  const budgetMode = { set checked(value) { repaymentMode.checked = !value; } };
  const jump = { hash: '#home-loan-rate-change', addEventListener(name, listener) { this[name] = listener; } };
  const win = { location: { hash: '' }, addEventListener: jump.addEventListener };
  const context = vm.createContext({repaymentEstimate, loanFromPayment, rateChangeEstimate, dollarCents, window:win, document:{
    getElementById:get, createElement:element,
    querySelector:selector => selector.includes('value="affordability"') ? budgetMode
      : selector.includes(':checked') && !repaymentMode.checked ? { value: 'affordability' } : repaymentMode,
    querySelectorAll:selector => selector.includes('#home-loan-rate-change') ? [jump] : [],
  }});
  vm.runInContext(js.replace(/^import .*$/gm, ''), context);
  const originalLink = get('repaymentWhatsapp').href;
  assert.equal(get('calculatorModes').disabled, false);
  assert.equal(get('repaymentSubmit').disabled, false);
  assert.equal(get('useHdbRate').disabled, false);
  assert.equal(get('repaymentFallback').hidden, true);
  assert.equal(get('repaymentQuick').textContent, 'S$1,361.01');
  assert.equal(get('repaymentJump').hidden, false);
  assert.equal(get('repaymentHint').hidden, true);

  // Returning from a guide can restore rates and the term after module setup
  // with no input event. The amount can stay at the page default.
  const events = [];
  win.jtTrackCalculator = (...args) => events.push(args);
  set('repaymentYears', 15);
  set('repaymentRate', 4);
  set('comparisonRate', 3);
  repaymentMode.checked = false;
  win.pageshow({ persisted: false });
  assert.equal(get('repaymentPanel').hidden, true);
  assert.equal(get('repaymentQuick').textContent, 'S$2,219.06');
  assert.equal(get('repaymentMonthly').textContent, 'S$2,219.06');
  assert.equal(get('repaymentInterest').textContent, 'S$99,431.74');
  assert.equal(get('repaymentTerms').textContent, '15 years at 4%');
  assert.equal(get('rateComparison').hidden, false);
  const updated = vm.runInContext('lastSummaryText', context);
  assert.equal(new URL(get('repaymentWhatsapp').href).searchParams.get('text').split('\n\n')[0], updated);
  assert.ok(updated.includes('S$2,219.06') && updated.includes('15 years') && updated.includes('4% p.a.'));
  assert.ok(!updated.includes('S$1,361.01') && !updated.includes('3% p.a.'));
  get('repaymentCopyStatus').textContent = 'Already copied';
  win.pageshow({ persisted: true });
  assert.equal(get('repaymentCopyStatus').textContent, 'Already copied');
  compareYears.value = '3';
  win.pageshow({ persisted: false });
  assert.match(get('periodInterest').textContent, /36 months/);
  set('repaymentYears', 31, false);
  win.pageshow({ persisted: false });
  assert.equal(get('repaymentJump').hidden, true);
  assert.equal(get('repaymentOutput').hidden, true);
  assert.equal(get('repaymentQuick').textContent, '');
  assert.equal(get('repaymentWhatsapp').href, 'https://wa.me/6581881488');
  assert.equal(vm.runInContext('lastSummaryText', context), '');
  set('repaymentYears', 25);
  set('repaymentRate', 2.6);
  set('comparisonRate', '');
  compareYears.value = '2';
  repaymentMode.checked = true;
  win.pageshow({ persisted: false });
  assert.equal(get('repaymentPanel').hidden, false);
  assert.equal(get('repaymentWhatsapp').href, originalLink);
  assert.deepEqual(events, []);
  delete win.jtTrackCalculator;

  for (const [input, expected] of [
    ['450k', 450000], [' S$450,000 ', 450000], ['1.2M', 1200000], ['SGD 450.00001k', 450000.01],
    ['0', 0], ['$0.00', 0], ['.50', 0.5], ['100,000,000', 100000000],
  ]) {
    set('repaymentPrincipal', input);
    assert.ok(vm.runInContext('calculate()', context), input);
    const summary = get('repaymentWhatsapp').href;
    const amount = 'S$' + expected.toLocaleString('en-SG', { minimumFractionDigits: 2 });
    assert.equal(get('repaymentAmount').textContent, amount);
    assert.ok(new URL(summary).searchParams.get('text').includes('Loan amount: ' + amount + '\n'));
    if (expected === 450000) assert.equal(get('repaymentQuick').textContent, 'S$2,041.51');
  }
  for (const bad of ['-450k', '4,50,000', '450kb', '1.123', '1e6', '100000000.01', '0.000000001m']) {
    set('repaymentPrincipal', bad);
    assert.equal(vm.runInContext('calculate()', context), false, bad);
    assert.ok(get('repaymentOutput').hidden && get('repaymentJump').hidden);
    assert.match(get('repaymentError').textContent, /loan amount/);
    assert.equal(get('repaymentPrincipal')['aria-invalid'], 'true');
    assert.equal(vm.runInContext('lastSummaryText', context), '');
    assert.equal(get('repaymentWhatsapp').href, 'https://wa.me/6581881488');
  }
  set('repaymentPrincipal', '300k');
  assert.ok(vm.runInContext('calculate()', context));
  assert.equal(get('repaymentWhatsapp').href, originalLink);
  // Pressing Enter before the live update runs must leave the submitted error in place.
  let pending;
  context.setTimeout = fn => { pending = fn; return 1; };
  context.clearTimeout = id => { if (id === 1) pending = null; };
  set('repaymentPrincipal', '4,50,000');
  get('repaymentForm').input();
  assert.equal(typeof pending, 'function');
  get('repaymentForm').submit({ preventDefault() {} });
  assert.equal(pending, null);
  assert.equal(get('repaymentPrincipal')['aria-invalid'], 'true');
  set('repaymentPrincipal', 300000);
  assert.ok(vm.runInContext('calculate()', context));
  for (const [field, previous, label] of [
    ['repaymentPrincipal', 300000, /loan amount/],
    ['repaymentYears', 25, /whole years/],
    ['repaymentRate', 2.6, /annual rate/],
  ]) {
    set(field, '');
    assert.equal(vm.runInContext('calculate(false, { quiet: true })', context), false);
    assert.equal(get('repaymentHint').hidden, false);
    assert.match(get('repaymentHint').textContent, label);
    assert.equal(get('repaymentError').textContent, '');
    assert.equal(get('repaymentJump').hidden, true);
    set(field, previous);
    assert.equal(vm.runInContext('calculate()', context), true);
    assert.equal(get('repaymentHint').hidden, true);
  }
  assert.ok(get('rateComparison').hidden);
  assert.ok(get('rateChange').hidden);
  assert.ok(get('feeComparison').hidden);
  function compare(rate, valid) {
    set('comparisonRate', rate, valid);
    return vm.runInContext('calculate()', context);
  }
  set('repaymentPrincipal', 'S$300,000');
  assert.ok(compare(0));
  assert.equal(get('rateComparison').hidden, false);
  assert.equal(get('comparisonPayment').textContent, 'S$1,000.00 per month (S$361.01 less)');
  assert.equal(get('comparisonInterest').textContent, 'S$0.00 total interest (S$108,302.38 less)');
  assert.equal(firstPeriod.options.length, 24);
  assert.equal(firstPeriod.value, '2');
  assert.equal(get('rateChange').hidden, false);
  assert.equal(get('feeComparison').hidden, false);
  assert.equal(compareYears.options.length, 25);
  assert.equal(compareYears.value, '2');
  assert.match(get('periodInterest').textContent, /24 months.*15,167\.99 at 2\.6%.*0\.00 at 0%/);
  assert.match(get('feeThreshold').textContent, /0% quote saves S\$15,167\.99/);
  assert.ok(!get('showQuoteFees').hidden && get('quoteCosts').hidden);
  fees1.value = 'S$0.00';
  fees1.input();
  assert.ok(!get('feeMessage').hidden && get('quoteCosts').hidden);
  fees2.value = '1,500.50';
  fees2.input();
  assert.equal(get('quoteCosts').hidden, false);
  assert.equal(get('firstCost').textContent, 'S$15,167.99');
  assert.equal(get('secondCost').textContent, 'S$1,500.50');
  assert.match(get('feeOutcome').textContent, /Quote 2 costs S\$13,667\.49 less over 24 months/);
  assert.match(get('feeRecovery').textContent, /from month 3\./);
  assert.ok(get('feeThreshold').hidden && get('feeMessage').hidden);
  assert.equal(get('repaymentWhatsapp').href, originalLink);
  assert.doesNotMatch(vm.runInContext('lastSummaryText', context), /1,500\.50/);
  for (const bad of ['-10', '1,20', '1.001', '£50', '100000001', '1e4']) {
    fees2.value = bad;
    fees2.input();
    assert.equal(fees2['aria-invalid'], 'true');
    assert.ok(!get('feeMessage').hidden && get('quoteCosts').hidden);
    assert.equal(get('repaymentQuick').textContent, 'S$1,361.01');
  }
  fees2.value = '0';
  fees2.input();
  assert.equal(fees2['aria-invalid'], 'false');
  assert.match(get('feeRecovery').textContent, /same fees/);
  assert.ok(compare(2.6));
  assert.match(get('feeOutcome').textContent, /cost the same/);
  assert.equal(get('secondFeesRate').textContent, 'at 2.6%');
  fees1.value = fees2.value = '';
  fees2.input();
  assert.ok(get('quoteCosts').hidden && !get('feeThreshold').hidden && get('feeMessage').hidden);
  assert.ok(get('rateChange').hidden);
  assert.match(get('feeThreshold').textContent, /Interest is the same/);
  assert.match(get('comparisonPayment').textContent, /no change/);
  assert.ok(compare(3.15));
  assert.match(get('comparisonInterest').textContent, /more/);
  firstPeriod.value = '4';
  compareYears.value = '3';
  assert.ok(compare(3.15));
  assert.match(get('periodInterest').textContent, /36 months.*22,405\.21 at 2\.6%.*27,227\.64 at 3\.15%/);
  assert.match(get('feeThreshold').textContent, /2\.6% quote saves S\$4,822\.43/);
  assert.match(get('rateChangeBalance').textContent, /48 payments at 2\.6%/);
  assert.match(get('rateChangePayment').textContent, /3\.15% for the remaining 21 years/);
  assert.doesNotMatch(vm.runInContext('lastSummaryText', context), /3\.15%/);
  assert.equal(get('repaymentWhatsapp').href, originalLink);
  assert.equal(compare(101, false), false);
  assert.ok(get('repaymentOutput').hidden);
  assert.ok(get('repaymentJump').hidden);
  assert.equal(get('repaymentQuick').textContent, '');
  assert.match(get('repaymentHint').textContent, /second rate/);
  assert.match(get('repaymentError').textContent, /second rate/);
  assert.ok(compare(''));
  assert.ok(get('showQuoteFees').hidden);
  assert.ok(get('rateComparison').hidden);
  assert.ok(get('rateChange').hidden);
  assert.ok(get('feeComparison').hidden);
  assert.equal(get('repaymentOutput').hidden, false);
  set('repaymentYears', 2);
  assert.ok(compare(3));
  assert.equal(get('repaymentJump').hidden, false);
  assert.notEqual(get('repaymentQuick').textContent, 'S$1,361.01');
  assert.equal(get('repaymentQuick').textContent, get('repaymentMonthly').textContent);
  assert.equal(firstPeriod.value, '1');
  assert.equal(compareYears.value, '2');
  assert.match(get('rateChangePayment').textContent, /remaining 1 year,/);
  set('repaymentYears', 1);
  assert.ok(compare(3));
  assert.ok(get('rateChange').hidden);
  assert.equal(get('rateComparison').hidden, false);
  assert.equal(compareYears.value, '1');
  assert.match(get('periodInterest').textContent, /12 months/);
  set('repaymentPrincipal', 300000);
  set('repaymentYears', 20);
  set('repaymentRate', 2.5);
  compareYears.value = '2';
  fees1.value = '500';
  fees2.value = '2,200';
  assert.ok(compare(2.25));
  assert.equal(get('firstCost').textContent, 'S$14,936.73');
  assert.equal(get('secondCost').textContent, 'S$15,180.08');
  assert.match(get('feeOutcome').textContent, /Quote 1 costs S\$243\.35 less over 24 months/);
  assert.match(get('feeRecovery').textContent, /do not cover the extra S\$1,700\.00/);
  assert.doesNotMatch(get('feeRecovery').textContent, /month 29/);
  compareYears.value = '3';
  assert.ok(compare(2.25));
  assert.match(get('feeOutcome').textContent, /Quote 2 costs S\$449\.22 less over 36 months/);
  assert.match(get('feeRecovery').textContent, /from month 29/);
  compareYears.value = '2';
  fees2.value = '1956.65';
  assert.ok(compare(2.25));
  assert.match(get('feeOutcome').textContent, /same over 24 months/);
  assert.match(get('feeRecovery').textContent, /from month 24/);
  fees2.value = '1,500';
  fees2.input();
  assert.match(get('feeOutcome').textContent, /Quote 2 costs S\$456\.65 less over 24 months/);
  assert.match(get('feeRecovery').textContent, /quote 2 from month 17/);
  fees1.value = '1,500';
  fees2.value = '500';
  set('repaymentRate', 2.25);
  assert.ok(compare(2.5));
  assert.match(get('feeOutcome').textContent, /Quote 1 costs S\$456\.65 less over 24 months/);
  assert.match(get('feeRecovery').textContent, /quote 1 from month 17/);
  set('repaymentPrincipal', 0);
  assert.ok(compare(3));
  assert.ok(get('feeComparison').hidden);
  assert.ok(get('showQuoteFees').hidden);
  repaymentMode.checked = false;
  vm.runInContext('changeMode()', context);
  assert.ok(get('repaymentPanel').hidden);
  jump.click({ ctrlKey: true });
  assert.ok(get('repaymentPanel').hidden);
  jump.click({});
  assert.equal(get('repaymentPanel').hidden, false);
  assert.ok(get('affordabilityForm').hidden);
  jump.hash = '#hdb-budget';
  jump.click({ metaKey: true });
  assert.equal(get('repaymentPanel').hidden, false);
  jump.click({});
  assert.equal(get('affordabilityForm').hidden, false);
  assert.equal(get('affordabilityResults').hidden, false);
  assert.equal(get('affordabilityDisclaimer').hidden, false);
  assert.ok(get('repaymentPanel').hidden);
  win.location.hash = '#resaleCashPanel';
  win.hashchange();
  assert.ok(get('repaymentPanel').hidden);
  win.location.hash = '#repaymentPanel';
  const panel = get('repaymentPanel');
  panel.getClientRects = () => panel.hidden ? [] : [{}];
  let scrolls = 0;
  panel.scrollIntoView = () => { scrolls++; assert.equal(panel.hidden, false); };
  win.hashchange({});
  win.hashchange({});
  assert.equal(scrolls, 1);
  assert.equal(get('affordabilityForm').hidden, true);
  jump.click({});
  assert.equal(panel.hidden, true);
  win.location.hash = '';
  win.hashchange({ oldURL: 'https://joetay.com/calculator/#hdb-budget' });
  assert.equal(panel.hidden, false);
  assert.equal(scrolls, 1);
  assert.equal(get('affordabilityForm').hidden, true);
  jump.click({});
  jump.hash = '#repaymentPanel';
  jump.click({});
  assert.equal(panel.hidden, false);

  // Back to a neutral fragment should restore its own prior tool.
  win.location.hash = '#resaleCashPanel';
  win.history = { state: { source: 'guide' }, replaceState(state) { this.state = state; } };
  win.hashchange();
  assert.equal(win.history.state.jtLoanMode, 'repayment');
  assert.equal(win.history.state.source, 'guide');
  assert.deepEqual(Object.keys(win.history.state).sort(), ['jtLoanMode', 'source']);
  jump.hash = '#hdb-budget';
  jump.click({});
  assert.equal(panel.hidden, true);
  win.hashchange({ oldURL: 'https://joetay.com/calculator/#hdb-budget' });
  assert.equal(panel.hidden, false);
  win.location.hash = '#worked-example-title';
  win.history.state = { jtLoanMode: 'affordability' };
  win.hashchange({ oldURL: 'https://joetay.com/calculator/#repaymentPanel' });
  assert.equal(panel.hidden, true);
  assert.equal(scrolls, 1);

  // A payment question reopens the repayment panel. The two amounts stay separate.
  win.location.hash = '#loan-from-payment';
  get('loan-from-payment').getClientRects = () => [{}];
  win.hashchange({});
  assert.equal(panel.hidden, false);
  let leading;
  get('repaymentPrincipal').scrollIntoView = () => {};
  for (const name of ['repaymentAmount', 'repaymentMonthly']) {
    get(name).previousElementSibling = {};
    get(name).parentElement = { prepend(label, figure) { leading = figure; } };
  }
  set('repaymentYears', 25);
  set('repaymentRate', 2.6);
  set('repaymentPrincipal', 'S$300,000');
  set('comparisonRate', 3.5);
  get('repaymentForm').input();
  vm.runInContext('usePayment(true)', context);
  assert.equal(pending, null);
  assert.equal(leading, get('repaymentAmount'));
  assert.equal(get('repaymentPrincipal').value, '2000');
  assert.equal(get('repaymentQuick').textContent, 'S$440,849');
  assert.equal(get('repaymentAmount').previousElementSibling.textContent, 'Estimated loan amount');
  assert.equal(get('repaymentMonthly').textContent, 'S$2,000.00');
  assert.equal(get('repaymentFinal').textContent, 'S$1,998.93');
  assert.equal(get('paymentNotice').hidden, true);
  const message = new URL(get('repaymentWhatsapp').href).searchParams.get('text');
  assert.match(message, /Loan amount: S\$440,849\.00/);
  assert.doesNotMatch(message, /3\.5%/);
  set('repaymentRate', 4);
  assert.ok(vm.runInContext('calculate()', context));
  assert.equal(get('paymentNotice').hidden, false);
  assert.match(get('paymentNotice').textContent, /final payment is S\$2,002\.64/);
  set('repaymentRate', 100);
  set('repaymentYears', 30);
  assert.ok(vm.runInContext('calculate()', context));
  assert.match(get('paymentNotice').textContent, /only cover interest.*S\$25,998\.92/);
  set('repaymentRate', 2.6);
  set('repaymentPrincipal', '2k');
  set('repaymentYears', 20);
  assert.ok(vm.runInContext('calculate()', context));
  assert.equal(get('repaymentQuick').textContent, 'S$373,979');
  assert.equal(get('paymentNotice').hidden, true);
  vm.runInContext('usePayment(false)', context);
  assert.equal(leading, get('repaymentMonthly'));
  assert.equal(get('repaymentAmount').previousElementSibling.textContent, 'Loan amount used');
  assert.equal(get('repaymentPrincipal').value, 'S$300,000');
  vm.runInContext('usePayment(true)', context);
  assert.equal(get('repaymentPrincipal').value, '2k');
  for (const invalid of ['0', '3,00k', '2000000']) {
    set('repaymentPrincipal', invalid);
    assert.equal(vm.runInContext('calculate()', context), false);
    assert.ok(get('repaymentOutput').hidden);
    assert.match(get('repaymentError').textContent, /payment/);
    assert.equal(get('repaymentWhatsapp').href, 'https://wa.me/6581881488');
  }
});

test('the quote tool ignores non-price inputs and shows a usable comparison or field error', () => {
  const html = fs.readFileSync(new URL('../insights/property-agent-commission-singapore.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="commissionForm" novalidate hidden>/);
  assert.match(html, /id="commissionFallback".*href="#commission-worked-examples"/);
  const inputs = [...html.matchAll(/<input type="(?:number|text)" id="(commission\w+)"[^>]+value="([\d.]+)"/g)];
  assert.equal(inputs.length, 5);
  const elements = {}, listeners = {};
  let focused;
  function get(id) {
    assert.ok(html.includes(`id="${id}"`), id);
    return elements[id] ??= {
      id, attrs: {}, labels: [{ textContent: id }], validity: { valid: true },
      hasAttribute(k) { return k in this.attrs; },
      setAttribute(k, v) { this.attrs[k] = v; },
      removeAttribute(k) { delete this.attrs[k]; },
      focus() { focused = id; },
      after(el) { this.next = el; },
      scrollIntoView() {},
    };
  }
  const numbers = inputs.map(([tag, id, value]) => {
    const dataset = {};
    if (tag.includes('type="text"')) {
      dataset.sgdMin = tag.match(/data-sgd-min="(\d+)"/)[1];
      dataset.sgdMax = tag.match(/data-sgd-max="(\d+)"/)[1];
    }
    return Object.assign(get(id), { value, dataset, valueAsNumber: dataset.sgdMin ? NaN : Number(value) });
  });
  const extra = { id: 'website_url_0', value: '', validity: { valid: true } };
  for (const side of ['A', 'B']) {
    get('commissionBasis' + side).value = 'rate';
    numbers.push(Object.assign(get('commissionFixed' + side), {
      disabled: true, dataset: { sgdMax: '100000000' }, value: '',
    }));
  }
  Object.assign(get('commissionForm'), {
    hidden: true,
    querySelectorAll: s => s === 'select'
      ? ['BasisA', 'BasisB', 'GstA', 'GstB'].map(key => get('commission' + key))
      : s === 'input[type="number"], input[data-sgd-min]' ? numbers : [...numbers, extra],
    addEventListener: (name, fn) => { listeners[name] = fn; },
  });
  get('commissionGstA').value = get('commissionGstB').value = 'exclusive';
  const script = fs.readFileSync(new URL('../assets/commission-comparison.mjs', import.meta.url), 'utf8');
  let reveal;
  vm.runInNewContext(script.replace(/^import .+;$/gm, ''), {
    document: { getElementById: get, get activeElement() { return elements[focused]; } },
    window: { addEventListener(name, fn) { listeners[name] = fn; } },
    pricing: { commissionEstimate, fixedCommissionEstimate }, calculatorValue, requestAnimationFrame(fn) { reveal = fn; },
  });
  assert.equal(get('commissionForm').hidden, false);
  assert.equal(get('commissionFallback').hidden, true);
  const compare = () => listeners.submit({ preventDefault() {} });
  compare();
  assert.equal(get('commissionOutput').hidden, false);
  assert.equal(get('commissionTotalA').textContent, '6,540.00');
  assert.equal(get('commissionTotalB').textContent, '13,080.00');
  assert.equal(get('commissionDifference').textContent, 'Quote A costs S$6,540.00 less.');
  assert.equal(focused, 'commissionDifference');
  let scrolls = 0;
  get('commissionOutput').scrollIntoView = () => { scrolls++; };
  reveal();
  assert.equal(scrolls, 1);
  compare();
  get('commissionPrice').focus();
  reveal();
  assert.equal(scrolls, 1);
  const price = get('commissionPrice');
  const extras = get('commissionExtrasA');
  for (const [field, bad, valid] of [[price, '100.01m', '600k'], [extras, '1,000,000.01', 'S$1,000.50'], [price, '6,00', 'SGD 600,000']]) {
    field.value = bad;
    compare();
    assert.equal(focused, field.id);
    assert.equal(field.attrs['aria-invalid'], 'true');
    assert.equal(get('commissionOutput').hidden, true);
    field.value = valid;
    listeners.input();
  }
  compare();
  listeners.change({ target: { tagName: 'INPUT' } });
  assert.equal(get('commissionOutput').hidden, false);
  assert.equal(get('commissionTotalA').textContent, '7,540.50');
  extras.value = '0';
  price.value = '600k';
  const rate = get('commissionRateB');
  rate.value = '';
  listeners.input();
  assert.equal(get('commissionOutput').hidden, true);
  compare();
  assert.equal(focused, rate.id);
  assert.equal(rate.next, get('commissionError'));
  assert.equal(rate.attrs['aria-invalid'], 'true');
  assert.equal(rate.attrs['aria-errormessage'], rate.next.id);
  Object.assign(rate, { value: '1', valueAsNumber: 1 });
  listeners.input();
  assert.deepEqual(rate.attrs, {});
  assert.equal(rate.next.textContent, '');
  compare();
  assert.equal(get('commissionDifference').textContent, 'Both quotes cost S$6,540.00 each.');
  get('commissionGstB').value = 'inclusive';
  listeners.change({ target: { tagName: 'SELECT' } });
  assert.equal(get('commissionOutput').hidden, true);
  compare();
  assert.equal(get('commissionDifference').textContent, 'Quote B costs S$540.00 less.');
  const changeType = (side, value) => {
    get('commissionBasis' + side).value = value;
    listeners.change({ target: { tagName: 'SELECT' } });
    assert.equal(get('commissionOutput').hidden, true);
    assert.equal(get('commissionRate' + side).disabled, value === 'fixed');
    assert.equal(get('commissionFixed' + side).disabled, value === 'rate');
  };
  changeType('A', 'fixed');
  const fixed = get('commissionFixedA');
  compare();
  assert.equal(focused, fixed.id);
  assert.equal(fixed.attrs['aria-invalid'], 'true');
  fixed.value = 'S$6,000';
  price.value = '500k';
  get('commissionGstB').value = 'exclusive';
  compare();
  assert.equal(get('commissionTypeA').textContent, 'Fixed fee');
  assert.equal(get('commissionTypeB').textContent, '1%');
  assert.equal(get('commissionTotalA').textContent, '6,540.00');
  assert.equal(get('commissionTotalB').textContent, '5,450.00');
  assert.equal(get('commissionDifference').textContent, 'Quote B costs S$1,090.00 less.');
  price.value = '700k';
  compare();
  assert.equal(get('commissionTotalB').textContent, '7,630.00');
  assert.equal(get('commissionDifference').textContent, 'Quote A costs S$1,090.00 less.');
  changeType('B', 'fixed');
  assert.equal(price.disabled, true);
  assert.equal(get('commissionEdit').href, '#commissionBasisA');
  price.value = '';
  get('commissionFixedB').value = '6.54k';
  get('commissionGstB').value = 'inclusive';
  compare();
  assert.equal(get('commissionDifference').textContent, 'Both quotes cost S$6,540.00 each.');
  fixed.value = '6,00';
  compare();
  assert.equal(focused, fixed.id);
  changeType('A', 'rate');
  assert.equal(price.disabled, false);
  assert.equal(get('commissionEdit').href, '#commissionPrice');
  compare();
  assert.equal(focused, 'commissionPrice');
  price.value = '700k';
  compare();
  assert.equal(get('commissionTotalA').textContent, '7,630.00');
  assert.equal(get('commissionTypeB').textContent, 'Fixed fee');
  changeType('B', 'rate');
  compare();
  assert.equal(get('commissionTypeA').textContent, '1%');
  assert.equal(get('commissionTypeB').textContent, '1%');

  // Back may restore only the fee selectors and leave the cash inputs blank.
  listeners.pageshow({ persisted: true });
  assert.equal(get('commissionOutput').hidden, false);
  get('commissionBasisA').value = get('commissionBasisB').value = 'fixed';
  fixed.value = '';
  listeners.pageshow({ persisted: false });
  assert.equal(get('commissionOutput').hidden, true);
  assert.equal(get('commissionPriceBox').hidden, true);
  assert.equal(get('commissionEdit').href, '#commissionBasisA');
  for (const side of ['A', 'B']) {
    assert.equal(get('commissionRateBox' + side).hidden, true);
    assert.equal(get('commissionRate' + side).disabled, true);
    assert.equal(get('commissionFixedBox' + side).hidden, false);
    assert.equal(get('commissionFixed' + side).disabled, false);
  }
  compare();
  assert.equal(focused, fixed.id);
  assert.equal(fixed.attrs['aria-invalid'], 'true');
  fixed.value = '6000';
  listeners.pageshow({ persisted: true });
  assert.equal(fixed.attrs['aria-invalid'], undefined);
  assert.equal(get('commissionError').textContent, '');
  compare();
  assert.equal(get('commissionOutput').hidden, false);
  get('commissionGstA').value = 'inclusive';
  listeners.pageshow({ persisted: true });
  assert.equal(get('commissionOutput').hidden, true);
  get('commissionBasisB').value = 'rate';
  listeners.pageshow({ persisted: false });
  assert.equal(get('commissionPriceBox').hidden, false);
  assert.equal(get('commissionEdit').href, '#commissionPrice');
  assert.equal(get('commissionFixedB').disabled, true);
  assert.equal(get('commissionRateB').disabled, false);
});

test('using the fee or upgrade tool leaves reCAPTCHA for the actual lead forms', () => {
  const handlers = {}, scripts = [], injected = [];
  const form = id => ({ id, matches: () => false, querySelector: () => null, appendChild: () => injected.push(id) });
  const quoteForm = form('commissionForm'), upgrade = form('upgrade-form');
  const lead = form('checklist'), flatCheck = form('flatCheckForm');
  const document = {
    readyState: 'interactive',
    querySelectorAll: () => [quoteForm, upgrade, lead, flatCheck],
    addEventListener: (type, handler) => { handlers[type] = handler; },
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
    head: { appendChild: s => scripts.push(s.src) },
  };
  vm.runInNewContext(fs.readFileSync(new URL('../js/recaptcha-helper.js', import.meta.url), 'utf8'), { document, window: {} });
  assert.deepEqual(injected, ['checklist', 'flatCheckForm']);
  const interact = f => ['focusin', 'touchstart'].forEach(k => handlers[k]({ target: { closest: () => f } }));
  interact(quoteForm);
  interact(upgrade);
  assert.equal(scripts.length, 0);
  interact(lead);
  interact(flatCheck);
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /recaptcha\/api\.js/);
});
