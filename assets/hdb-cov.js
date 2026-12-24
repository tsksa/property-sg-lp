(() => {
  'use strict';
  const tool = document.getElementById('cov-tool');
  const price = document.getElementById('cov-price');
  const value = document.getElementById('cov-value');
  const result = document.getElementById('cov-result');

  function dollars(field) {
    const raw = field.value.trim();
    const amount = Number(raw.replaceAll(',', ''));
    const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw) &&
      Number.isSafeInteger(amount) && amount > 0;
    field.setAttribute('aria-invalid', String(!valid));
    return valid ? amount : null;
  }

  function update() {
    const agreed = dollars(price);
    const valuation = dollars(value);
    if (agreed === null || valuation === null) {
      result.textContent = 'Enter a positive whole dollar amount for ' +
        (agreed === null ? 'the agreed price' : 'the HDB value or estimate') + ', for example 600,000.';
      return;
    }
    const gap = Math.max(0, agreed - valuation);
    result.textContent = 'Cash over valuation (COV) S$' + gap.toLocaleString('en-SG');
  }

  // The initial example is not a visitor calculation. Wait for a committed
  // edit before recording a result, rather than counting a partial number.
  tool.addEventListener('input', () => {
    update();
    window.jtTrackCalculator?.('hdb_cov', 'start');
  });
  tool.addEventListener('change', () => {
    if (dollars(price) !== null && dollars(value) !== null) {
      window.jtTrackCalculator?.('hdb_cov', 'result');
    }
  });
  update();
  tool.hidden = false;
})();
