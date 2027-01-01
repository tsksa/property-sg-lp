(() => {
  'use strict';
  const tool = document.getElementById('cov-tool');
  const price = document.getElementById('cov-price');
  const value = document.getElementById('cov-value');
  const result = document.getElementById('cov-result');
  const limit = document.getElementById('cov-limit');
  const budget = document.getElementById('cov-budget');
  const comparison = document.getElementById('cov-comparison');
  const money = amount => 'S$' + amount.toLocaleString('en-SG');
  let dollarCents;

  function dollars(field) {
    const raw = field.value.trim();
    const plain = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw);
    const amount = plain ? Number(raw.replaceAll(',', '')) : (dollarCents?.(raw) ?? NaN) / 100;
    const valid = Number.isSafeInteger(amount) && (field === budget ? amount >= 0 : amount > 0);
    field.setAttribute('aria-invalid', String(!valid));
    return valid ? amount : null;
  }

  function compare(agreed, gap) {
    if (!budget.value.trim()) {
      budget.setAttribute('aria-invalid', 'false');
      comparison.textContent = '';
      return;
    }
    const cash = dollars(budget);
    if (cash === null) {
      comparison.textContent = 'Enter a whole dollar amount for your COV budget, or 0.';
      return;
    }
    if (agreed === null) {
      comparison.textContent = '';
      return;
    }
    const minimum = agreed - cash;
    const threshold = minimum > 0 ? 'The HDB value would need to be at least ' + money(minimum) + ' to stay within budget.'
      : 'Your COV budget covers the full agreed price.';
    if (gap === null) {
      comparison.textContent = threshold;
      return;
    }
    const difference = gap - cash;
    const status = difference === 0 ? 'Exactly on your COV budget.'
      : money(Math.abs(difference)) + (difference > 0 ? ' over' : ' under') + ' your COV budget.';
    comparison.textContent = status + ' ' + threshold;
  }

  function update() {
    const agreed = dollars(price);
    const valuation = dollars(value);
    const gap = agreed === null || valuation === null ? null : Math.max(0, agreed - valuation);
    if (budget) compare(agreed, gap);
    if (gap === null) {
      result.textContent = 'Enter a positive whole dollar amount for ' +
        (agreed === null ? 'the agreed price' : 'the HDB value or estimate') + ', for example 600,000.';
      return;
    }
    result.textContent = 'Cash over valuation ' + money(gap);
  }

  // The initial example is not a visitor calculation. Wait for a committed
  // edit before recording a result, rather than counting a partial number.
  tool.addEventListener('input', () => {
    update();
    window.jtTrackCalculator?.('hdb_cov', 'start');
  });
  tool.addEventListener('change', () => {
    if (dollars(price) !== null && dollars(value) !== null &&
        (!budget?.value.trim() || dollars(budget) !== null)) {
      window.jtTrackCalculator?.('hdb_cov', 'result');
    }
  });
  update();
  if (limit) limit.hidden = false;
  tool.hidden = false;

  // Show the example immediately so later headings stay put on slow connections.
  return import('./property-amount.mjs').catch(() => null).then(parser => {
    if (!parser?.dollarCents) return;
    dollarCents = parser.dollarCents;
    // Keep the space for the initial hint when the shorter example wraps
    // onto fewer lines. A link to a later answer may already be in view.
    const help = document.getElementById('cov-help');
    help.dataset.original = help.textContent;
    const example = document.createElement('span');
    example.textContent = 'Try 600,000 or 600k.';
    help.replaceChildren(example);
    update();
  });
})();
