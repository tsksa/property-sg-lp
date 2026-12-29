import { dollarCents } from './property-amount.mjs';
import { dollars } from './listing-comparison.mjs';

// Use cents throughout. The total price already includes the option money.
// Compare the loan and required CPF refund before deducting sale expenses.
const fields = ['price', 'loan', 'cpf', 'duty', 'costs', 'received'];

export function condoProceeds(values) {
  const cents = {};
  for (const key of fields) {
    const n = dollarCents(values[key] ?? '');
    if (n === null || (key === 'price' && !n)) return { invalid: key };
    cents[key] = BigInt(n);
  }
  const { price, loan, cpf, duty, costs, received } = cents;
  if (received > price) return { invalid: 'received' };
  if (loan > price) return { review: 'loan' };
  if (cpf > price - loan) return { review: 'cpf' };
  const cash = price - loan - cpf - duty - costs;
  if (cash < 0n) return { review: 'costs', gap: -cash };
  return { cash, remaining: cash - received };
}

function setup(form) {
  const get = key => form.querySelector('#proceeds-' + key);
  const error = get('error');
  const result = get('result');
  const summary = get('summary');
  const example = get('example');
  const restore = get('restore');
  const values = () => Object.fromEntries(fields.map(key => [key, get(key).value]));
  let saved;

  function clear() {
    result.hidden = true;
    summary.replaceChildren();
    error.textContent = '';
    for (const key of fields) {
      const input = get(key);
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', input.id + '-hint');
    }
  }

  function calculate() {
    clear();
    const estimates = condoProceeds(values());
    const { invalid, review, cash, remaining } = estimates;
    if (invalid) {
      const input = get(invalid);
      input.after(error);
      error.textContent = invalid === 'price' ? 'Enter the full sale price, such as 1,600,000 or 1.6m.'
        : invalid === 'received' ? 'Enter the amount received, from zero up to the full sale price.'
        : 'Enter a dollar amount such as 2,500 or 2.5k. Use 0 if none applies.';
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id + ' ' + input.id + '-hint');
      input.focus();
      return;
    }

    const heading = document.createElement('strong');
    let note;
    if (review === 'loan') {
      heading.textContent = 'Check the loan repayment';
      note = 'The sale price is below the bank redemption amount. Ask the bank and your lawyer what you would need to pay.';
    } else if (review === 'cpf') {
      heading.textContent = 'Check the CPF refund';
      note = 'After repaying the bank there is too little for the full CPF refund. Include any cash option money when checking with CPF Board and your lawyer.';
    } else if (review === 'costs') {
      heading.textContent = dollars(estimates.gap) + ' short of selling costs';
      note = 'The price covers the loan and CPF refund, but leaves too little for duty and other costs. Any money received is already part of the price.';
    } else {
      heading.textContent = dollars(cash) + ' estimated cash after costs';
      note = remaining < 0n
        ? 'You have already received ' + dollars(-remaining) + ' more than this amount. Check the bills and refunds still due with your lawyer.'
        : dollars(cash - remaining) + ' already received. ' + dollars(remaining) + ' left in the budget. Your bank credit can differ if you paid bills earlier.';
    }
    if (saved && fields.every(key => get(key).value === get(key).dataset.example)) {
      heading.textContent = 'Example · ' + heading.textContent;
    }
    summary.append(heading, note);
    restore.hidden = !saved;
    result.hidden = false;
    result.focus();
    result.scrollIntoView({ block: 'start' });
  }

  form.addEventListener('input', clear);
  form.addEventListener('submit', event => {
    event.preventDefault();
    calculate();
  });
  function restoreFigures() {
    if (!saved) return;
    for (const key of fields) get(key).value = saved[key];
    saved = null;
    example.textContent = 'Try the example';
    clear();
    get('price').focus();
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
  get('edit').addEventListener('click', () => get('price').focus());
  form.hidden = false;
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('condo-proceeds-form');
  if (form) setup(form);
}
