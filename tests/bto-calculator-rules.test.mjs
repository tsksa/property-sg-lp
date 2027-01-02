import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// The BTO calculator deliberately mirrors /calculator/'s tested loan rules
// rather than importing them — this repo is build-less and the affordability
// calculator's own tests pin its INLINE source, so a physical extraction would
// have rewritten that regression net. These tests do two jobs instead:
//   1. pin the BTO page's own regulatory constants, and
//   2. assert the two pages' shared rules are byte-identical (drift guard),
//      so a rule change on one page cannot silently strand the other.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'bto-calculator', 'index.html'), 'utf8');
const resaleHtml = fs.readFileSync(path.join(ROOT, 'calculator', 'index.html'), 'utf8');

const amortisedLoan = (monthlyPayment, annualRate, years) => {
  const r = annualRate / 12;
  const n = years * 12;
  return monthlyPayment * (1 - (1 + r) ** -n) / r;
};

test('tenure is capped at the 25-year HDB ceiling and by age 65', () => {
  assert.match(html, /const tenure = Math\.min\(25, ageCapTenure\)/);
  assert.match(html, /const ageCapTenure = Math\.floor\(65 - age\)/);
  assert.doesNotMatch(html, /oldest applicant/i);
  assert.match(html, /href="\/calculator\/#joint-loan-age"/);
  assert.doesNotMatch(html, /Math\.min\(30,/, 'the private 30-year ceiling has crept in');
});

test('HDB eligibility uses the 3% floor while the displayed payment stays at 2.6%; no unsourced bank rate', () => {
  assert.match(html, /const annualRate = loanType === 'HDB' \? Math\.max\(0\.03, 0\.026\) : 0\.040/);
  assert.match(html, /const marketRate = loanType === 'HDB' \? 0\.026 : annualRate;/);
  assert.doesNotMatch(html, /illustrative bank rate/, 'bank repayment must not use an unsourced market rate');
});

test('shared loan rules are byte-identical with the resale calculator (drift guard)', () => {
  for (const rule of [
    /const ageCapTenure = Math\.floor\(65 - age\)/,
    /const annualRate = loanType === 'HDB' \? Math\.max\(0\.03, 0\.026\) : 0\.040/,
    /const marketRate = loanType === 'HDB' \? 0\.026 : annualRate;/,
    /const msrMax = income \* 0\.30/,
    /const ltv = 0\.75/,
  ]) {
    const inBto = html.match(rule)?.[0];
    const inResale = resaleHtml.match(rule)?.[0];
    assert.ok(inBto, `BTO page lost rule ${rule}`);
    assert.ok(inResale, `resale calculator lost rule ${rule} — update BOTH pages together`);
    assert.equal(inBto, inResale);
  }
});

test('budget maths: downpayment-bound and loan-bound regimes both correct', () => {
  // Mirrors the page's formula: maxPrice = min(maxLoan + savings, savings / 0.25)
  const income = 7000, savings = 60000;
  const maxLoan = amortisedLoan(income * 0.30, 0.03, 25);
  const maxPrice = Math.min(maxLoan + savings, savings / 0.25);
  assert.equal(maxPrice, 240000, 'with $60k savings the 25% downpayment must bind at $240k');
  assert.match(html, /Math\.min\(maxLoan \+ funds, funds \/ \(1 - ltv\)\)/);

  // savings-rich: the loan binds instead, and the buyer over-downpays legally
  const richPrice = Math.min(maxLoan + 400000, 400000 / 0.25);
  assert.ok(Math.abs(richPrice - (maxLoan + 400000)) < 1e-6);
});

function btoEstimate(loanType, overrides = {}) {
  const values = { income: 7000, savings: 100000, bookingCash: '', flatType: 2000, age: 30, ...overrides };
  const fields = new Map(Object.entries(values).map(([id, value]) => [id, {value: String(value)}]));
  const get = id => {
    if (!fields.has(id)) fields.set(id, {});
    return fields.get(id);
  };
  for (const id of ['income', 'savings', 'bookingCash', 'age']) {
    get(id).setAttribute = (key, value) => { get(id)[key] = value; };
    get(id).setCustomValidity = message => { get(id).validationMessage = message; };
  }
  const document = {getElementById: get, querySelector: () => ({value: loanType})};
  const code = html.slice(html.indexOf('const EHG_FAMILY_TIERS'), html.indexOf('let recalcTimer'));
  const run = vm.runInNewContext(code + '\n() => { recalc(); return resultSummary; }', {document});
  run();
  return {get, run};
}

test('standard timeline counts the option fee once and reconciles signing, keys and loan', () => {
  for (const [type, signing, keys] of [['HDB', 38000, 60000], ['Bank', 78000, 20000]]) {
    const {get} = btoEstimate(type);
    assert.equal(get('maxBudget').textContent, '$400,000');
    assert.equal(get('loanAmount').textContent, '$300,000');
    const amounts = id => [...get(id).textContent.matchAll(/\$([\d,]+)/g)].map(m => Number(m[1].replaceAll(',', '')));
    assert.deepEqual(amounts('tlOption'), [2000]);
    assert.deepEqual(amounts('tlSigning'), type === 'HDB' ? [signing] : [signing, 20000]);
    assert.deepEqual(amounts('tlKeys'), [keys, 300000]);
    assert.equal(2000 + signing + keys + 300000, 400000);
  }
  const {get} = btoEstimate('HDB', {income: 4000, savings: 140000});
  assert.equal(get('maxBudget').textContent, '$393,052');
  assert.match(get('tlSigning').textContent, /\$37,305/);
  assert.match(get('tlKeys').textContent, /\$100,695.*\$253,052/);
});

test('ages above 60 shorten the term and clearing the age removes stale budget and contact details', () => {
  const {get, run} = btoEstimate('Bank', {age: 61});
  assert.match(get('loanDetail').textContent, /4-year tenure/);
  for (const age of ['65', '20', '']) {
    get('age').value = age;
    assert.equal(run(), '');
    assert.equal(get('maxBudget').textContent, '—');
    assert.equal(get('tlKeys').textContent, '—');
    assert.equal(get('ehgRow').hidden, true);
    assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /budget|tenure|\$/);
  }
  get('age').value = '43.34';
  assert.match(run(), /Bank, 21 years/);
});

test('option fees match the published HDB schedule', () => {
  assert.match(html, /<option value="500">2-room Flexi<\/option>/);
  assert.match(html, /<option value="1000">3-room<\/option>/);
  assert.match(html, /<option value="2000" selected>4-room<\/option>/);
  assert.match(html, /\$500 for a 2-room Flexi flat, \$1,000 for a 3-room flat, and \$2,000 for a 4-room/);
});

test('blank or invalid numbers never leave a first-timer budget, grant, copy or draft behind', () => {
  const {get, run} = btoEstimate('HDB');
  get('firstTimer').checked = true;
  for (const [id, invalid] of [
    ['income', ['', '0', '-5', 'eight', '6,00', '2e5', '100.123', '99999999999999999']],
    ['savings', ['', '-1', '60,00', '$', '0.005', 'Infinity']],
    ['age', ['', '20', '65']],
  ]) {
    const old = get(id).value;
    for (const value of invalid) {
      assert.match(run(), /Estimated EHG included: \$30,000/);
      get(id).value = value;
      assert.equal(run(), '', id + ' ' + value);
      assert.equal(get(id)['aria-invalid'], 'true');
      assert.equal(get(id + 'Error').hidden, false);
      assert.equal(get('ehgRow').hidden, true);
      assert.equal(get('copyResult').hidden, true);
      assert.equal(get('btoBreakdown').hidden, true);
      for (const field of ['maxBudget', 'loanAmount', 'monthlyPay', 'ehgValue', 'downpayment', 'tlOption', 'tlSigning', 'tlKeys']) {
        assert.equal(get(field).textContent, '—');
      }
      assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /\$|tenure/);
      get(id).value = old;
    }
    assert.match(run(), /Maximum flat budget: \$520,000/);
    assert.equal(get(id)['aria-invalid'], 'false');
    assert.equal(get('copyResult').hidden, false);
    assert.equal(get('btoBreakdown').hidden, false);
  }
});

test('cash for booking or bank signing cannot come from projected grants', () => {
  for (const fee of [500, 1000, 2000]) {
    const {get, run} = btoEstimate('HDB', {flatType: fee, savings: 0});
    get('firstTimer').checked = true;
    for (const savings of [0, fee - 0.01]) {
      get('savings').value = String(savings);
      assert.equal(run(), '');
      assert.match(get('btoError').textContent, /in cash to book/);
      assert.equal(get('maxBudget').textContent, '—');
    }
    get('savings').value = String(fee);
    assert.match(run(), /in cash when booking/);
    assert.equal(get('btoError').hidden, true);
  }
  const {get, run} = btoEstimate('Bank', {savings: '7,499.99'});
  get('firstTimer').checked = true;
  assert.equal(run(), '');
  assert.match(get('btoError').textContent, /\$7,500 in cash/);
  get('savings').value = 'S$7,500';
  assert.match(run(), /Maximum flat budget: \$150,000/);
  assert.match(get('tlSigning').textContent, /\$7,500 in cash/);
});

test('cash is part of combined savings and is checked separately for a bank loan', () => {
  const { get, run } = btoEstimate('Bank');
  const original = run();
  assert.equal(get('cashCheck').hidden, true);
  assert.match(original, /Maximum flat budget: \$400,000/);
  get('bookingCash').value = '10,000';
  assert.equal(run(), '');
  assert.match(get('btoError').textContent, /\$400,000.*\$20,000 in cash.*\$10,000 short/);
  assert.equal(get('bookingCashHelp').hidden, true);
  assert.equal(get('maxBudget').textContent, '—');
  assert.equal(get('copyResult').hidden, true);
  assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /\$400,000|\$10,000/);
  get('bookingCash').value = '19,999.99';
  assert.equal(run(), '');
  assert.match(get('maxBudgetDetail').textContent, /\$0\.01 short/);
  get('bookingCash').value = '20,000';
  assert.equal(run(), original);
  assert.match(get('cashCheck').textContent, /covers the \$20,000 minimum/);
  assert.equal(get('bookingCashHelp').hidden, false);
  get('bookingCash').value = '25,432.98';
  assert.equal(run(), original);
  assert.doesNotMatch(decodeURIComponent(get('calcWhatsapp').href), /25,?432/);
  get('bookingCash').value = ' ';
  assert.equal(run(), original);
  assert.equal(get('cashCheck').textContent, '');
});

test('a 5% cash minimum uses cents on the displayed whole-dollar price', () => {
  const { get, run } = btoEstimate('Bank', { savings: '100,000.25', bookingCash: '20,000.05' });
  assert.match(run(), /Maximum flat budget: \$400,001/);
  assert.match(get('tlSigning').textContent, /\$20,000\.05 in cash/);
  get('bookingCash').value = '20000.04';
  assert.equal(run(), '');
  assert.match(get('btoError').textContent, /\$0\.01 short/);
  assert.equal(get('cashCheck').hidden, true);
});

test('CPF and the family grant cannot cover the option fee when the cash portion is known', () => {
  for (const fee of [500, 1000, 2000]) {
    const { get, run } = btoEstimate('HDB', { flatType: fee, bookingCash: '0' });
    get('firstTimer').checked = true;
    assert.equal(run(), '');
    assert.match(get('btoError').textContent, /in cash to book/);
    get('bookingCash').value = String(fee - 0.01);
    assert.equal(run(), '');
    assert.match(get('btoError').textContent, /\$0\.01 short at booking/);
    get('bookingCash').value = String(fee);
    assert.match(run(), /in cash when booking/);
    assert.match(get('cashCheck').textContent, /booking fee/);
  }
});

test('a mistyped cash portion clears estimates until it fits the total', () => {
  const { get, run } = btoEstimate('Bank');
  for (const cash of ['100000.01', '-3', '2.001', '1,00', '1e5']) {
    get('bookingCash').value = cash;
    assert.equal(run(), '');
    assert.equal(get('bookingCash')['aria-invalid'], 'true');
    assert.equal(get('bookingCashError').hidden, false);
    assert.equal(get('btoBreakdown').hidden, true);
  }
  get('bookingCash').value = 'S$20,000';
  assert.ok(run());
  assert.equal(get('bookingCash')['aria-invalid'], 'false');
  get('savings').value = '19,999.99';
  assert.equal(run(), '');
  assert.equal(get('bookingCashError').hidden, false);
  assert.match(html, /id="bookingCash" inputmode="decimal" autocomplete="off"/);
  assert.match(html, /'savings', 'bookingCash', 'age'\] *\) field\(id\)\.addEventListener\('input', update\)/);
  assert.match(html, /\$10,000 cash shortfall/);
});

test('a payable option fee above the signing share keeps the budget without a negative instalment', () => {
  for (const loan of ['HDB', 'Bank']) {
    const {get, run} = btoEstimate(loan, {savings: 2100});
    const summary = run();
    assert.equal(get('maxBudget').textContent, '$8,400');
    assert.equal(get('loanAmount').textContent, '$6,300');
    assert.equal(get('downpayment').textContent, '$2,100');
    assert.equal(get('copyResult').hidden, false);
    assert.match(decodeURIComponent(get('calcWhatsapp').href), /\$8,400/);
    assert.match(summary, /option fee exceeds the standard signing amount/);
    assert.doesNotMatch(get('tlSigning').textContent + get('tlKeys').textContent, /\$/);
    get('savings').value = '60,000';
    assert.match(run(), /more at signing/);
    assert.match(get('tlKeys').textContent, /loan covers \$180,000/);
  }
});

test('family grant steps, rounded totals and project caveats survive copying', () => {
  const {get, run} = btoEstimate('HDB', {income: 'S$7,000.00', savings: '$60,000.50'});
  get('firstTimer').checked = true;
  assert.match(run(), /Estimated EHG included: \$30,000/);
  get('income').value = '7,000.01';
  assert.match(run(), /Estimated EHG included: \$25,000/);
  assert.equal(get('maxBudget').textContent, '$340,002');
  assert.equal(get('loanAmount').textContent, '$255,002');
  assert.equal(get('downpayment').textContent, '$85,000');
  assert.match(run(), /Estimated downpayment: \$85,000/);
  get('flatType').value = '500';
  get('income').value = '8000';
  run();
  assert.equal(get('budgetCaution').hidden, true);
  assert.equal(get('flatHelp').hidden, false);
  get('income').value = '8000.01';
  assert.match(run(), /\$8,000.*2-room Flexi/);
  get('flatType').value = '1000';
  assert.match(run(), /3-room project ceiling/);
  assert.equal(get('flatHelp').hidden, true);
  get('flatType').value = '2000';
  get('income').value = '16000.01';
  assert.match(run(), /usual \$16,000 family ceiling/);
  assert.equal(get('ehgValue').textContent, '$0');
  get('firstTimer').checked = false;
  get('income').value = '7000';
  run();
  assert.equal(get('budgetCaution').hidden, true);
  assert.equal(get('ehgValue').textContent, '');
});

test('BTO shortcuts clear the enlarged header and leave room for the cash field label', () => {
  assert.match(html, /#btoInputs,#btoResults,[^{]+\{scroll-margin-top:max\(78px,3rem\)/);
  assert.match(html, /#bookingCash\{scroll-margin-top:max\(150px,7rem\)/);
});

test('a static budget and schedule stay reachable when interactive estimates are unavailable', () => {
  assert.match(html, /<fieldset class="calc-form" id="btoInputs" [^>]*disabled>/);
  assert.match(html, /<noscript>[^]*?href="#bto-examples-title"[^]*?href="#bto-staggered-title"[^]*?<\/noscript>/);
  assert.match(html, /href="#btoResults" data-jt-result-actions/);
  assert.match(html, /id="btoResults"[^>]* data-jt-result-actions/);
  assert.match(html, /href="#btoInputs"/);
  assert.match(html, /href="https:\/\/www\.hdb\.gov\.sg\/[^"]+enhanced-cpf-housing-grant"/);
  assert.doesNotMatch(html, /before the November BTO exercise closes/);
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

// ── Enhanced CPF Housing Grant (JOE-13) ──
// The 16-band family table from HDB's "EHG amount for first-timer households"
// PDF (current since 20 Aug 2024). Steps are NOT uniform, so every band is
// pinned — an interpolated or drifted table produces wrong money for a live
// buyer at 10 of the 16 bands.
const EHG_EXPECTED = [
  [1500, 120000], [2000, 110000], [2500, 105000], [3000, 95000],
  [3500, 90000], [4000, 80000], [4500, 70000], [5000, 65000],
  [5500, 55000], [6000, 50000], [6500, 40000], [7000, 30000],
  [7500, 25000], [8000, 20000], [8500, 10000], [9000, 5000],
];

test('the EHG family table matches HDB, band for band', () => {
  for (const [upTo, grant] of EHG_EXPECTED) {
    assert.match(
      html,
      new RegExp(`\\{ upTo: ${upTo}, grant: ${grant} \\}`),
      `EHG band ≤$${upTo} must be $${grant}`,
    );
  }
  assert.equal((html.match(/\{ upTo: \d+, grant: \d+ \}/g) || []).length, 16,
    'the table must have exactly 16 bands');
});

test('EHG lookup semantics: boundaries inclusive, ceiling above $9,000', () => {
  // Mirrors the page's ehgFamilyGrant()
  const grant = (income) => {
    for (const [upTo, g] of EHG_EXPECTED) if (income <= upTo) return g;
    return 0;
  };
  assert.equal(grant(1500), 120000);
  assert.equal(grant(1501), 110000, 'band boundary must be inclusive of upTo');
  assert.equal(grant(9000), 5000);
  assert.equal(grant(9001), 0, 'no EHG above the $9,000 ceiling');
  assert.match(html, /return 0; \/\/ above the \$9,000 EHG income ceiling/);
});

test('EHG is opt-in and behaves as CPF-payable funds in the budget', () => {
  assert.match(html, /<input type="checkbox" id="firstTimer"/);
  assert.match(html, /const ehg = firstTimer \? ehgFamilyGrant\(income\) : 0/);
  assert.match(html, /const funds = savings \+ ehg/);
  // conditions caveat is visible where the user ticks the box
  assert.match(html, /needs 12 months(&#39;|')s? continuous employment/);
});

// ── Content sections (JOE-469 WS4) ──
// The worked examples are published figures, so they must be exactly what the
// page's own formulas return; a rule change that moves the tool must move them.
test('worked budget examples match the calculator maths, row for row', () => {
  const ehg = (income) => {
    for (const [upTo, g] of EHG_EXPECTED) if (income <= upTo) return g;
    return 0;
  };
  const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
  const instalment = (principal, annualRate, years) => {
    const r = annualRate / 12;
    return principal * r / (1 - (1 + r) ** -(years * 12));
  };
  const section = html.match(/<section class="calc-faq calc-explain" aria-labelledby="bto-examples-title">[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, 'missing the worked-examples section');
  assert.match(section, /<h2 id="bto-examples-title">BTO budget examples by household income<\/h2>/);
  const rows = [...section.matchAll(/<tr><th scope="row">([^<]+)<\/th>((?:<td>[^<]*<\/td>)+)<\/tr>/g)]
    .map(([, income, cells]) => [income, ...[...cells.matchAll(/<td>([^<]*)<\/td>/g)].map((m) => m[1])]);
  assert.equal(rows.length, 5);
  for (const [incomeText, savingsText, ehgText, budget, loanText, monthlyText, bound] of rows) {
    const income = Number(incomeText.replace(/[$,]/g, ''));
    const savings = Number(savingsText.replace(/[$,]/g, ''));
    const grant = ehgText.startsWith('None') ? 0 : ehg(income);
    if (grant) assert.equal(ehgText, money(grant));
    const tenure = Math.min(25, Math.floor(65 - 30));
    const maxLoan = amortisedLoan(income * 0.30, 0.03, tenure);
    const funds = savings + grant;
    const maxPrice = Math.min(maxLoan + funds, funds / 0.25);
    const loan = Math.min(maxLoan, maxPrice * 0.75);
    assert.equal(budget, money(maxPrice), `${incomeText}: budget`);
    assert.equal(loanText, money(loan), `${incomeText}: loan`);
    assert.equal(monthlyText, money(instalment(loan, 0.026, tenure)), `${incomeText}: monthly`);
    assert.equal(bound, maxPrice === funds / 0.25 ? '25% downpayment' : 'What you can borrow', `${incomeText}: binding limit`);
  }
});

test('the staggered downpayment section cites HDB and adds up to 25%', () => {
  const section = html.match(/<section class="calc-faq calc-explain" aria-labelledby="bto-staggered-title">[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, 'missing the staggered downpayment section');
  assert.match(section, /<h2 id="bto-staggered-title">Staggered downpayment vs the standard BTO payment schedule<\/h2>/);
  assert.match(section, /href="https:\/\/www\.hdb\.gov\.sg\/[^"]+Annex-B---Nov-2026-BTO---Final\.pdf"/);
  assert.match(section, /Checked \d{1,2} [A-Z][a-z]+ 20\d\d/);
  const splits = [...section.matchAll(/<td>\$([\d,]+) \(([\d.]+)%\)<\/td><td>\$([\d,]+) \(([\d.]+)%\)<\/td>/g)];
  assert.equal(splits.length, 3);
  for (const [, signing, signingPct, keys, keysPct] of section.matchAll(/<td>\$([\d,]+) \(([\d.]+)%\)<\/td><td>\$([\d,]+) \(([\d.]+)%\)<\/td>/g)) {
    const price = 400000;
    assert.equal(Number(signingPct) + Number(keysPct), 25);
    assert.equal(Number(signing.replace(/,/g, '')), price * Number(signingPct) / 100);
    assert.equal(Number(keys.replace(/,/g, '')), price * Number(keysPct) / 100);
  }
});

test('the four-room comparison uses HDB’s pre-grant prices and the combined Bedok starting price', () => {
  const section = html.match(/<section [^>]+aria-labelledby="bto-towns-title" data-jt-result-actions>[\s\S]*?<\/section>/)?.[0];
  assert.ok(section);
  assert.match(section, /November 2026 · 4-room starting prices before grants/);
  assert.match(section, /hdb-launches-7964-flats-across-seven-projects-in-nov-2026-bto-sales-exercise"/);
  assert.match(section, /Bayshore Sails and Bayshore Oasis · Plus/);
  assert.match(section, /Sembawang prices include floor finishes/);
  assert.match(section, /href="\/hdb-prices\/4-room-flat-prices\.html"/);
  assert.match(html, /class="bto-links".*href="#bto-towns-title"/);
  const rows = [...section.matchAll(/<th scope="row" role="rowheader">([^<]+)<span>.*?<\/th>\s*<td [^>]*>\$([\d,]+)<\/td>/g)];
  assert.deepEqual(rows.map(m => [m[1], Number(m[2].replaceAll(',', ''))]), [
    ['Sembawang', 312000], ['Tengah', 339000], ['Yishun', 353000],
    ['Geylang', 545000], ['Toa Payoh', 558000], ['Bedok', 559000],
  ]);
});

test('all six BTO examples reconcile booking, signing and key payments for both loan types', () => {
  const table = html.match(/<table class="calc-table bto-towns"[\s\S]*?<\/table>/)?.[0];
  const rows = [...table.matchAll(/<tr role="row">([\s\S]*?)<\/tr>/g)];
  const headings = [...rows.shift()[1].matchAll(/<th [^>]+>([^<]+)<\/th>/g)].slice(1).map(m => m[1]);
  assert.equal(rows.length, 6);
  for (const [, row] of rows) {
    const cells = [...row.matchAll(/<td role="cell" data-label="([^"]+)">\$([\d,]+)<\/td>/g)];
    assert.deepEqual(cells.map(m => m[1]), headings);
    const [price, total, hdb, bank, minimum] = cells.map(m => Number(m[2].replaceAll(',', '')));
    assert.deepEqual([total, hdb, bank, minimum], [25, 10, 20, 5].map(pct => price * pct / 100));
    for (const type of ['HDB', 'Bank']) {
      const {get} = btoEstimate(type, {income: 10000, savings: total, bookingCash: minimum});
      const amount = id => Number(get(id).textContent.match(/\$([\d,]+)/)[1].replaceAll(',', ''));
      const signed = amount('tlOption') + amount('tlSigning');
      assert.equal(amount('maxBudget'), price);
      assert.equal(signed, type === 'HDB' ? hdb : bank);
      assert.equal(signed + amount('tlKeys'), total);
      if (type === 'Bank') assert.ok(get('cashCheck').textContent.includes('$' + minimum.toLocaleString('en-SG')));
    }
  }
});

test('the BTO calculator title stays current and the income ceiling matches the August 2026 revision', () => {
  assert.match(html, /<title>HDB BTO Calculator — Budget &amp; Downpayment \| PropertySG<\/title>/);
  assert.doesNotMatch(html, /income ceiling is \$14,000/);
  assert.match(html, /income ceiling is \$16,000 a month for families buying a new flat/);
});
