import { dollarCents } from './property-amount.mjs';
import { dollars } from './listing-comparison.mjs';

const fields = ['cash', 'early', 'sale', 'balance', 'cpf', 'costs'];

// All six amounts are cash flows for one move. The price balance already
// excludes the loan and any deposit included in the early payments.
export function upgradeCash(values) {
  const cents = {};
  for (const key of fields) {
    const n = dollarCents(values[key] ?? '');
    if (n === null) return { invalid: key };
    cents[key] = BigInt(n);
  }
  const { cash, early, sale, balance, cpf, costs } = cents;
  if (cpf > balance) return { invalid: 'cpf', reason: 'balance' };
  if (early + balance + costs === 0n) return { invalid: 'early', reason: 'empty' };

  const before = cash - early;
  const later = balance - cpf + costs;
  const after = before + sale - later;
  return { before, after, saleNeeded: later > before ? later - before : 0n };
}

function setup(form) {
  const get = key => form.querySelector('#upgrade-' + key);
  const result = get('result');
  const error = get('error');
  const example = get('example');
  const restore = get('restore');
  const values = () => Object.fromEntries(fields.map(key => [key, get(key).value]));
  let saved;

  function clear() {
    result.hidden = true;
    for (const key of ['before', 'after', 'need', 'note']) get(key).textContent = '';
    error.textContent = '';
    for (const key of fields) {
      const input = get(key);
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', input.id + '-hint');
    }
  }

  function calculate() {
    clear();
    const { invalid, reason, before, after, saleNeeded } = upgradeCash(values());
    if (invalid) {
      const input = get(invalid);
      input.after(error);
      error.textContent = reason === 'balance'
        ? 'Enter only the CPF you can use towards the remaining price, up to that balance.'
        : reason === 'empty'
          ? 'Enter a payment due before or after the sale.'
          : 'Enter an amount such as 50,000 or 50k. Use 0 if none applies.';
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id + ' ' + input.id + '-hint');
      input.focus();
      return;
    }

    const isExample = saved && fields.every(key => get(key).value === get(key).dataset.example);
    get('before').textContent = (isExample ? 'Example · ' : '') + (before < 0n
      ? dollars(-before) + ' short before the sale funds arrive'
      : before === 0n ? 'Early payments covered exactly' : dollars(before) + ' left after early payments');
    get('after').textContent = after < 0n
      ? dollars(-after) + ' short overall'
      : after === 0n ? 'The overall budget breaks even' : dollars(after) + ' left overall';
    get('need').textContent = 'You need ' + dollars(saleNeeded) + ' in net sale cash to break even overall.';
    get('note').textContent = before < 0n
      ? 'Later proceeds cannot cover an earlier deadline. Check the payment dates and funding with your lawyer and bank before committing.'
      : 'Confirm when the cash and CPF will be available for each later payment. Allow for changes in costs.';
    restore.hidden = !saved;
    result.hidden = false;
    result.focus();
    result.scrollIntoView({ block: 'start' });
  }

  function restoreFigures() {
    if (!saved) return;
    for (const key of fields) get(key).value = saved[key];
    saved = null;
    example.textContent = 'Try the example';
    clear();
    get('cash').focus();
  }

  example.addEventListener('click', () => {
    if (saved) return restoreFigures();
    saved = values();
    const label = fields.some(key => saved[key]) ? 'Restore my figures' : 'Clear example';
    example.textContent = restore.textContent = label;
    for (const key of fields) get(key).value = get(key).dataset.example;
    calculate();
  });
  restore.addEventListener('click', restoreFigures);
  get('edit').addEventListener('click', () => get('cash').focus());
  form.addEventListener('input', clear);
  form.addEventListener('submit', event => {
    event.preventDefault();
    calculate();
  });
  form.hidden = false;
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('upgrade-form');
  if (form) setup(form);
}
