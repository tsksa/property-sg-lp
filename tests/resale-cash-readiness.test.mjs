import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { dollarCents } from '../assets/property-amount.mjs';
import { resaleCashReadiness } from '../assets/resale-cash-readiness.mjs';

const example = { price: 280000, valuation: 280000, loan: 210000, cpf: 50000, deposit: 0, cash: 20000, reserve: 3800 };

test('calculator choices and downpayment guide link to the focusable cash breakdown', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const guide = fs.readFileSync(new URL('../insights/hdb-downpayment-cash-cpf-grants.html', import.meta.url), 'utf8');
  assert.match(html, /href="#resaleCashPanel"[^>]*data-calculator="resale_cash_readiness"[^>]*data-entry-point="calculator_choices"[^>]*>Check resale cash needed<\/a>/);
  assert.ok(html.indexOf('href="#resaleCashPanel"') < html.indexOf('id="repaymentPanel"'));
  assert.match(html, /id="resaleCashPanel"[^>]*tabindex="-1"/);
  assert.match(guide, /href="\/calculator\/#resaleCashPanel"[^>]*data-calculator="resale_cash_readiness"[^>]*data-entry-point="downpayment_guide"[^>]*>Check resale cash needed<\/a>/);
});

test('the valuation guide example counts COV and the paid deposit only once', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const sample = html.split('id="cash-after-deposit"')[1].split('</section>')[0];
  const input = { price: 600000, valuation: 588000, loan: 420000, cpf: 150000, deposit: 5000, reserve: 10000, cash: 30000 };
  const result = resaleCashReadiness(input);
  const dollars = n => `S$${n.toLocaleString('en-SG')}`;
  assert.ok(sample.includes('href="/insights/hdb-valuation-explained.html#a-worked-example"'));
  assert.ok(sample.includes(`${dollars(input.price)} flat valued at ${dollars(input.valuation)}`));
  assert.ok(sample.includes(`includes ${dollars(result.cov / 100)} of COV`));
  assert.ok(sample.includes(`loan of ${dollars(input.loan)}, ${dollars(input.cpf)} from CPF and a ${dollars(input.deposit)} deposit`));
  assert.ok(sample.includes(`<strong>${dollars(result.cashForPrice / 100)} in cash</strong>`));
  assert.ok(sample.includes(`another ${dollars(input.reserve)} for unpaid costs`));
  assert.ok(sample.includes(`<strong>${dollars(result.cashRequired / 100)} from now</strong>`));
  assert.ok(sample.includes(`With ${dollars(input.cash)} on hand after paying the deposit, the shortfall is <strong>${dollars(result.shortfall / 100)}</strong>`));
  assert.ok(sample.includes('href="#resaleCashPanel"'));
});

test('purchase funds reconcile and stamp-duty reserve exposes the shortfall', () => {
  const r = resaleCashReadiness(example);
  assert.equal(r.cashForPrice, 2000000);
  assert.equal(r.cashRequired, 2380000);
  assert.equal(r.shortfall, 380000);
  assert.equal(r.price, r.loan + r.deposit + r.cpfApplied + r.cashForPrice);
});

test('paid deposit reduces both cash on hand and remaining price exactly once', () => {
  const before = resaleCashReadiness(example);
  const after = resaleCashReadiness({ ...example, deposit: 5000, cash: 15000 });
  assert.equal(after.shortfall, before.shortfall);
  assert.equal(after.cashForPrice, before.cashForPrice - 500000);
});

test('COV is cash-only even with excess CPF and is not added a second time', () => {
  const r = resaleCashReadiness({ ...example, price: 300000, valuation: 280000, cpf: 100000, deposit: 5000, reserve: 0 });
  assert.equal(r.cov, 2000000);
  assert.equal(r.cpfApplied, 7000000);
  assert.equal(r.cashForPrice, 1500000);
  assert.equal(r.cashRequired, 1500000);
  assert.equal(r.unusedCpf, 3000000);
});

test('deposit larger than COV does not create negative cash or CPF amounts', () => {
  const r = resaleCashReadiness({ ...example, price: 282000, cpf: 100000, deposit: 5000, reserve: 0 });
  assert.equal(r.cashForPrice, 0);
  assert.equal(r.cpfApplied, 6700000);
});

test('valuation above price, no loan, no CPF, and exact-funding cases', () => {
  const r = resaleCashReadiness({ ...example, valuation: 300000, loan: 0, cpf: 0, cash: 283800 });
  assert.equal(r.cov, 0);
  assert.equal(r.shortfall, 0);
  assert.equal(r.cashRemaining, 0);
  assert.equal(resaleCashReadiness({ ...example, cpf: 30000 }).shortfall, 2380000);
});

test('confirmed smaller loan is honoured without recalculating eligibility', () => {
  assert.equal(resaleCashReadiness({ ...example, loan: 180000 }).cashForPrice, 5000000);
});

test('bank minimum reserves cash on the lower value and keeps COV and the deposit separate', () => {
  const input = { price: 600000, valuation: 580000, loan: 435000, cpf: 145000, bankCashPercent: 5,
    deposit: 5000, cash: 20000, reserve: 3000 };
  const result = resaleCashReadiness(input);
  assert.equal(result.cov, 2000000);
  assert.equal(result.bankMinimum, 2900000);
  assert.equal(result.cpfApplied, 11600000);
  assert.equal(result.unusedCpf, 2900000);
  assert.equal(result.cashForPrice, 4400000);
  assert.equal(result.cashRequired, 4700000);
  assert.equal(result.shortfall, 2700000);
  const sample = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8')
    .split('id="bank-cash-example"')[1].split('</section>')[0];
  for (const cents of [result.price, 58000000, result.cov, result.bankMinimum,
    result.cov + result.bankMinimum, result.deposit, result.cashForPrice]) {
    assert.ok(sample.includes('S$' + (cents / 100).toLocaleString('en-SG')));
  }
  assert.equal(resaleCashReadiness({ ...input, deposit: 0 }).cashForPrice, 4900000);
  assert.equal(resaleCashReadiness({ ...input, cpf: 116000 }).cashForPrice, 4400000);
  assert.equal(resaleCashReadiness({ ...input, cpf: 100000 }).cashForPrice, 6000000);
  assert.equal(resaleCashReadiness({ ...input, bankCashPercent: 0 }).cashForPrice, 1500000);
  assert.deepEqual(resaleCashReadiness(example), resaleCashReadiness({ ...example, bankCashPercent: 0 }));
});

test('cash never falls below the selected percentage or the amount left after CPF', () => {
  for (const pct of [5, 10, 25]) {
    for (const price of [20000, 280000, 300000.01, 350000]) {
      for (const cpf of [0, 10000, 600000]) {
        for (const deposit of [0, 5000]) {
          const basis = Math.min(price, 300000.01);
          const loan = Math.floor(basis / 3);
          const r = resaleCashReadiness({ ...example, bankCashPercent: pct, price,
            valuation: 300000.01, deposit, cpf, loan });
          const cents = Math.round(basis * 100);
          const minimum = Math.ceil(cents * pct / 100);
          assert.equal(r.bankMinimum, minimum);
          assert.equal(r.cashForPrice, Math.max(0, r.price - cents + minimum - r.deposit,
            r.price - r.loan - cpf * 100 - r.deposit));
          assert.equal(r.cashForPrice + r.cpfApplied + r.loan + r.deposit, r.price);
        }
      }
    }
  }
  for (const pct of [-1, 3, 100, NaN, null, '5', Infinity]) {
    assert.throws(() => resaleCashReadiness({ ...example, bankCashPercent: pct }), /cash percentage/);
  }
  assert.throws(() => resaleCashReadiness({ ...example, loan: 270000, bankCashPercent: 5 }), /bank cash minimum/);
});

test('invalid, blank, non-finite and contradictory inputs fail closed', () => {
  for (const value of [-1, NaN, Infinity, '', null, 100000001]) {
    assert.throws(() => resaleCashReadiness({ ...example, cash: value }), RangeError);
  }
  for (const change of [{ price: 0 }, { valuation: 0 }, { loan: 280001 }, { deposit: 5001 }, { loan: 280000, deposit: 1 }]) {
    assert.throws(() => resaleCashReadiness({ ...example, ...change }), RangeError);
  }
});

test('fractional dollars reconcile in integer cents', () => {
  const r = resaleCashReadiness({ ...example, price: 280000.12, valuation: 280000.12, deposit: 1000.01, reserve: 3800.25 });
  assert.equal(r.price, r.loan + r.deposit + r.cpfApplied + r.cashForPrice);
  assert.equal(r.cashRequired, r.cashForPrice + r.reserve);
});

test('UI requires explicit amounts and hides stale results when inputs change', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const ui = fs.readFileSync(new URL('../assets/resale-cash-readiness-ui.mjs', import.meta.url), 'utf8');
  for (const key of Object.keys(example)) {
    assert.match(html, new RegExp('label for="resaleInput-' + key + '"'));
    assert.match(html, new RegExp('id="resaleInput-' + key + '"[^>]*required'));
  }
  assert.match(html, /id="resaleCashOutput"[^>]*role="status"[^>]*hidden/);
  assert.match(html, /id="resaleCashStatus" tabindex="-1"/);
  assert.match(html, /href="#resaleCashForm">Edit amounts/);
  assert.match(html, /<form id="resaleCashForm"[^>]+tabindex="-1"/);
  assert.match(ui, /addEventListener\('input',[\s\S]*?output.hidden = true/);
  assert.match(ui, /invalid.focus\(\)/);
  assert.match(html, /id="resaleCashSubmit" disabled/);
  assert.match(ui, /jtTrackCalculator\('resale_cash_readiness', 'result'\)/);
  assert.doesNotMatch(ui, /jtTrackConversion\('calculator_result_generated',\s*\{[^}]*\b(?:price|valuation|loan|cpf|deposit|cash|reserve|shortfall)\b/i);
  assert.doesNotMatch(ui, /fetch\(|localStorage|gtag\(/);
});

test('resale entry reads all seven amounts as typed and refuses malformed or out-of-range text', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const ui = fs.readFileSync(new URL('../assets/resale-cash-readiness-ui.mjs', import.meta.url), 'utf8');
  const amounts = { price: '280k', valuation: 'S$280,000', loan: '0.21m', cpf: '50k', deposit: '$0', cash: '20,000', reserve: '3.8k' };
  const events = [];
  let focused;
  const inputs = Object.entries(amounts).map(([name, value]) => {
    const min = ['price', 'valuation'].includes(name) ? '0.01' : '0';
    const max = name === 'deposit' ? '5000' : '100000000';
    assert.ok(html.includes(`id="resaleInput-${name}" name="${name}" type="text" data-min="${min}" data-max="${max}" inputmode="decimal"`));
    return { name, value, dataset: { min, max }, validity: { valid: true },
      focus() { focused = name; }, setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; } };
  });
  const elements = {};
  const get = id => elements[id] ??= { addEventListener(k, fn) { this[k] = fn; } };
  const form = get('resaleCashForm');
  const bank = get('resaleBankMinimum');
  bank.value = '0';
  const select = html.match(/<select id="resaleBankMinimum"[^]*?<\/select>/)[0];
  assert.match(html, /label for="resaleBankMinimum"/);
  assert.deepEqual([...select.matchAll(/option value="(\d+)"/g)].map(m => m[1]), ['0', '5', '10', '25']);
  form.querySelectorAll = () => inputs;
  let reveal;
  const document = { getElementById: get };
  get('resaleCashStatus').focus = () => { focused = 'result'; document.activeElement = get('resaleCashStatus'); };
  get('resaleCashOutput').scrollIntoView = ({ block }) => { get('resaleCashOutput').position = block; };
  const context = vm.createContext({ document, requestAnimationFrame: fn => { reveal = fn; }, resaleCashReadiness, dollarCents,
    window: { jtTrackCalculator: (...args) => events.push(args) } });
  vm.runInContext(ui.replace(/^import .*$/gm, ''), context);
  const submit = () => form.submit({ preventDefault() {} });
  submit();
  assert.equal(get('resaleCashOutput').hidden, false);
  assert.equal(focused, 'result');
  reveal();
  assert.equal(get('resaleCashOutput').position, 'start');
  assert.equal(get('resaleCashStatus').textContent, 'Additional cash needed: S$3,800.00');
  assert.match(vm.runInContext('lastSummaryText', context), /Confirmed loan: S\$210,000.00/);
  for (const [key, bad] of [['price', '0'], ['valuation', '0'], ['loan', '2,10,000'], ['cash', '-1'],
    ['deposit', '5.001k'], ['cpf', ''], ['reserve', '100000000.01'], ['reserve', '3.8kb']]) {
    const field = inputs.find(input => input.name === key);
    field.value = bad;
    form.input();
    submit();
    assert.equal(focused, key);
    assert.equal(field['aria-invalid'], 'true');
    assert.equal(get('resaleCashOutput').hidden, true);
    assert.equal(vm.runInContext('lastSummaryText', context), '');
    field.value = amounts[key];
  }
  assert.deepEqual(events.filter(([, action]) => action === 'result'), [['resale_cash_readiness', 'result']]);
  submit();
  assert.equal(get('resaleCashOutput').hidden, false);
  assert.equal(get('resaleCashError').textContent, '');
  get('resaleCashOutput').position = null;
  document.activeElement = inputs[0];
  reveal();
  assert.equal(get('resaleCashOutput').position, null);
  assert.match(get('resaleBankNote').textContent, /No bank minimum applied/);
  inputs.find(input => input.name === 'cpf').value = '70k';
  inputs.find(input => input.name === 'price').value = '300k';
  bank.value = '5';
  form.input();
  assert.equal(get('resaleCashOutput').hidden, true);
  assert.equal(vm.runInContext('lastSummaryText', context), '');
  submit();
  assert.equal(get('resaleCashStatus').textContent, 'Additional cash needed: S$17,800.00');
  const note = get('resaleBankNote').textContent;
  assert.match(note, /5% bank minimum of S\$14,000\.00/);
  assert.match(note, /S\$34,000\.00 in cash/);
  assert.ok(vm.runInContext('lastSummaryText', context).includes(note));
  for (const [calculator, action, ...extra] of events) {
    assert.equal(calculator, 'resale_cash_readiness');
    assert.ok(['start', 'result'].includes(action));
    assert.deepEqual(extra, []);
  }
  submit();
  form.input();
  reveal();
  assert.equal(get('resaleCashOutput').position, null);
});

test('result actions keep financial figures private and copy only on request', () => {
  const html = fs.readFileSync(new URL('../calculator/index.html', import.meta.url), 'utf8');
  const ui = fs.readFileSync(new URL('../assets/resale-cash-readiness-ui.mjs', import.meta.url), 'utf8');
  const whatsapp = html.match(/<a href="([^"]+)"\s+id="resaleCashWhatsapp"/)?.[1] ?? '';
  const whatsappMessage = new URL(whatsapp).searchParams.get('text') ?? '';

  assert.match(html, /id="copyResaleCashSummary"/);
  assert.match(html, /role="group" aria-labelledby="resaleCashActionsTitle"/);
  assert.match(html, /id="resaleCashBooking"[^>]*href="\/#book"|href="\/#book"[^>]*id="resaleCashBooking"/);
  assert.match(whatsappMessage, /I used your resale cash-readiness tool/);
  assert.doesNotMatch(whatsappMessage, /(?:S\$|\$|price|loan|deposit|cpf|shortfall|\d)/i);
  assert.match(ui, /navigator\.clipboard\.writeText\(summary\)/);
  assert.match(ui, /const copiedRevision = resultRevision/);
  assert.match(ui, /if \(resultRevision !== copiedRevision\) return/);
  assert.match(ui, /calculator_result_copied', \{ calculator: 'resale_cash_readiness' \}/);
  assert.match(ui, /calculator_result_action', \{ calculator: 'resale_cash_readiness', action: 'book_call' \}/);
  assert.doesNotMatch(ui, /jtTrackConversion\('calculator_result_(?:copied|action)',\s*\{[^}]*\b(?:price|valuation|loan|cpf|deposit|cash|reserve|shortfall)\b/i);
});
