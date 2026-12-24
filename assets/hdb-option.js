(() => {
  'use strict';
  const tool = document.getElementById('hdb-option-tool');
  const date = document.getElementById('otp-date');
  const fee = document.getElementById('otp-fee');
  const expiry = document.getElementById('otp-expiry');
  const maximum = document.getElementById('otp-maximum');
  if (!tool || date?.type !== 'date' || !fee || !expiry || !maximum) return;

  const calendar = new Intl.DateTimeFormat('en-SG', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  const dollars = new Intl.NumberFormat('en-SG', {
    minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger',
  });

  function checkDate() {
    // Date inputs represent calendar dates at midnight UTC. Keep that same
    // calendar day even when the buyer is using a device outside Singapore.
    const start = date.valueAsNumber;
    const invalid = date.validity.badInput || (date.value !== '' &&
      (!Number.isFinite(start) || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)));
    date.setAttribute('aria-invalid', String(invalid));
    if (!date.value || invalid) {
      expiry.textContent = invalid ? 'Enter a complete Option Date.' : 'Select a date to see the deadline.';
      return;
    }
    const end = calendar.format(start + 21 * 86400000);
    expiry.textContent = `Exercise by 4pm on ${end} (Singapore time).`;
  }

  function checkFee() {
    const raw = fee.value.trim();
    const amount = Number(raw.replace(',', ''));
    const valid = /^(?:\d{1,4}|1,000)(?:\.\d{1,2})?$/.test(raw) && amount >= 1 && amount <= 1000;
    fee.setAttribute('aria-invalid', String(Boolean(raw) && !valid));
    if (!valid) {
      maximum.textContent = 'Enter an amount from S$1 to S$1,000.';
      return;
    }
    const cents = 500000 - Math.round(amount * 100);
    maximum.textContent = `Maximum exercise fee S$${dollars.format(cents / 100)}.`;
  }

  date.addEventListener('input', checkDate);
  fee.addEventListener('input', checkFee);
  checkDate();
  checkFee();
  tool.hidden = false;
})();
