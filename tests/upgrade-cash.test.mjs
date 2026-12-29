import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { upgradeCash } from '../assets/upgrade-cash.mjs';

const example = { cash: '50,000', early: '75,000', sale: '230,000', balance: '300,000', cpf: '200,000', costs: '60,000' };
const plan = override => upgradeCash({ ...example, ...override });

test('cash arriving with the flat sale cannot cover an earlier condo deposit', () => {
  assert.deepEqual(plan(), { before: -2500000n, after: 4500000n, saleNeeded: 18500000n });
  assert.deepEqual(plan({ sale: '180k' }), { before: -2500000n, after: -500000n, saleNeeded: 18500000n });
  assert.equal(plan({ sale: '1.5m' }).before, -2500000n);
  assert.equal(plan({ cpf: '0' }).after, -15500000n);
});

test('paying BSD early changes the first gap without double counting duty', () => {
  const earlier = plan({ early: '119,600', costs: '15,400' });
  assert.equal(earlier.before, -6960000n);
  assert.equal(earlier.after, plan().after);
  assert.equal(earlier.saleNeeded, plan().saleNeeded);
});

test('cash and CPF can cover the later price exactly, with no reliance on the sale', () => {
  assert.deepEqual(plan({ cash: '75k', sale: '0', cpf: '300k', costs: '0' }),
    { before: 0n, after: 0n, saleNeeded: 0n });
  assert.equal(plan({ cash: '1m' }).saleNeeded, 0n);
  assert.deepEqual(plan({ cash: '74999.99', sale: 'S$160,000.02' }),
    { before: -1n, after: 1n, saleNeeded: 16000001n });
});

test('missing, ambiguous or excessive CPF amounts never produce a total', () => {
  for (const key of Object.keys(example)) {
    for (const value of ['', '-1', '1e3', '65,00', '11.001', '  ', '90071992547410']) {
      assert.deepEqual(plan({ [key]: value }), { invalid: key });
    }
  }
  assert.deepEqual(plan({ cpf: '300000.01' }), { invalid: 'cpf', reason: 'balance' });
  assert.deepEqual(plan({ early: '0', balance: '0', cpf: '0', costs: '0' }),
    { invalid: 'early', reason: 'empty' });
});

test('the upgrade guide includes the payment dates and example with or without scripting', () => {
  const html = fs.readFileSync(new URL('../insights/sell-hdb-first-or-buy-condo-first.html', import.meta.url), 'utf8');
  const form = html.match(/<form id="upgrade-form" hidden[\s\S]*?<\/form>/)[0];
  assert.equal((form.match(/<input /g) || []).length, 6);
  assert.doesNotMatch(form, /\b(?:name|action)=/);
  for (const [key, amount] of Object.entries(example)) {
    assert.ok(form.includes('for="upgrade-' + key + '"'));
    assert.ok(form.includes('id="upgrade-' + key + '" type="text" inputmode="decimal" data-example="' + amount + '"'));
    assert.ok(form.includes('id="upgrade-' + key + '-hint"'));
  }
  assert.ok(html.includes('/assets/upgrade-cash.mjs'));
  assert.ok(html.includes('href="#upgrade-check"'));
  assert.ok(html.includes('href="/stamp-duty-calculator/#marketValue"'));
  assert.ok(html.includes('how-long-does-it-take-to-process-the-refunds'));
  assert.ok(html.includes('within three working days'));
  assert.ok(html.includes('15 working days'));
  assert.ok(html.includes('$69,600'));
});
