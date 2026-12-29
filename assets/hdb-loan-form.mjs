import { priceCents } from './property-amount.mjs';
import { compareInstalments } from './hdb-loan-comparison.mjs';

const options = document.getElementById('loan-options');
if (options) {
  const packages = JSON.parse(options.dataset.packages);
  const form = options.querySelector('form');
  const amount = form.querySelector('input');
  const years = form.querySelector('select');
  const result = document.getElementById('loan-payments');
  const summary = options.querySelector('summary');
  const error = document.getElementById('loan-error');
  const caption = result.querySelector('caption');
  let last = { amount: amount.defaultValue, term: '25' };

  function clearError() {
    error.hidden = true;
    amount.removeAttribute('aria-invalid');
  }

  // Closing the editor without calculating restores the last comparison.
  options.addEventListener('toggle', () => {
    if (!options.open) {
      amount.value = last.amount;
      years.value = last.term;
      clearError();
      result.hidden = false;
    }
  });
  form.addEventListener('input', () => {
    clearError();
    result.hidden = true;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const cents = priceCents(amount.value);
    const loan = cents && compareInstalments(packages, cents / 100, Number(years.value));
    if (!loan) {
      result.hidden = true;
      amount.setAttribute('aria-invalid', 'true');
      error.hidden = false;
      amount.focus();
      return;
    }
    clearError();
    last = { amount: amount.value, term: years.value };
    for (const link of result.querySelectorAll('[data-lender]')) {
      const row = link.closest('tr');
      const payments = loan.rows[link.dataset.lender];
      row.hidden = !payments;
      if (payments) {
        row.querySelector('[data-first]').textContent = payments[0];
        row.querySelector('[data-later]').textContent = payments[1];
      }
    }
    caption.textContent = loan.caption;
    result.querySelector('[data-interest]').textContent = loan.interest;
    result.querySelector('[data-excluded]').textContent = loan.excluded;
    options.open = false;
    result.hidden = false;
    summary.focus({ preventScroll: true });
    summary.scrollIntoView({ block: 'start', behavior: 'instant' });
  });

  options.hidden = false;
}
