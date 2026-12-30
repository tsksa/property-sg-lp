import { dollarCents } from './property-amount.mjs';

// A first bank loan for an HDB flat with no other property obligations.
// Divide cents by 30 or 55 to get gross dollars. Round each minimum up so
// a whole-dollar result never understates either ratio.
export function incomeForFlat(payment, otherDebt) {
  const loan = dollarCents(payment);
  const debt = dollarCents(otherDebt);
  if (!loan) return { field: 'payment', message: 'Enter the assessed instalment above S$0, for example 2,400.' };
  if (debt === null || !Number.isSafeInteger(loan + debt)) {
    return { field: 'debt', message: 'Check the other monthly debts. Enter 0 if there are none.' };
  }
  const msr = Math.ceil(loan / 30);
  const tdsr = Math.ceil((loan + debt) / 55);
  return { msr, tdsr, income: Math.max(msr, tdsr) };
}

const money = amount => 'S$' + amount.toLocaleString('en-SG');

function mount(panel) {
  const form = panel.querySelector('form');
  const result = panel.querySelector('#income-result');
  const error = panel.querySelector('#loan-error');
  const fields = { payment: form.querySelector('#assessed-payment'), debt: form.querySelector('#monthly-debts') };

  function clear() {
    result.hidden = true;
    error.hidden = true;
    for (const field of Object.values(fields)) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }

  form.addEventListener('input', clear);
  form.addEventListener('submit', event => {
    event.preventDefault();
    clear();
    const estimate = incomeForFlat(fields.payment.value, fields.debt.value);
    if (estimate.field) {
      const input = fields[estimate.field];
      error.textContent = estimate.message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id);
      input.focus();
      return;
    }
    const { income, msr, tdsr } = estimate;
    result.querySelector('strong').textContent = money(income) + ' in gross income a month to meet both ratios.';
    result.querySelector('span').textContent = 'MSR requires ' + money(msr) + ' and TDSR requires ' + money(tdsr) +
      ', rounded up to whole dollars. The bank still checks your application.';
    result.hidden = false;
    result.focus();
  });
  panel.hidden = false;
}

if (typeof document !== 'undefined') {
  const panel = document.querySelector('[data-income-check]');
  if (panel) mount(panel);
}
