(() => {
  'use strict';
  const tool = document.getElementById('hdb-option-tool');
  const date = document.getElementById('otp-date');
  const fee = document.getElementById('otp-fee');
  const request = document.getElementById('otp-request');
  const expiry = document.getElementById('otp-expiry');
  const maximum = document.getElementById('otp-maximum');
  const datesOnly = tool?.dataset?.datesOnly === 'true';
  if (!tool || date?.type !== 'date' || !expiry) return;
  if (datesOnly ? !request : !fee || !maximum) return;

  const calendar = new Intl.DateTimeFormat('en-SG', {
    weekday: datesOnly ? 'long' : undefined,
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  const dollars = new Intl.NumberFormat('en-SG', {
    minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger',
  });

  // MOM's published public holidays, including the Mondays observed after
  // Sunday holidays. The buyer guide links to the notices for each year.
  const holidays = new Map([
    [2026, new Set([
      '01-01', '02-17', '02-18', '03-21', '04-03', '05-01', '05-27',
      '05-31', '06-01', '08-09', '08-10', '11-08', '11-09', '12-25',
    ])],
    [2027, new Set([
      '01-01', '02-06', '02-07', '02-08', '03-10', '03-26',
      '05-01', '05-17', '05-20', '08-09', '10-28', '12-25',
    ])],
  ]);

  function requestDeadline(start) {
    const day = new Date(start);
    // Never guess a working day if the calendar runs out over New Year.
    while (holidays.has(day.getUTCFullYear())) {
      day.setUTCDate(day.getUTCDate() + 1);
      const year = holidays.get(day.getUTCFullYear());
      if (!year) break;
      if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
      if (!year.has(day.toISOString().slice(5, 10))) return calendar.format(day);
    }
    return null;
  }

  function checkDate() {
    // Date inputs represent calendar dates at midnight UTC. Keep that same
    // calendar day even when the buyer is using a device outside Singapore.
    const start = date.valueAsNumber;
    const invalid = date.validity.badInput || (date.value !== '' &&
      (!Number.isFinite(start) || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)));
    date.setAttribute('aria-invalid', String(invalid));
    if (!date.value || invalid) {
      if (request) request.textContent = '';
      expiry.textContent = invalid ? 'Enter a complete Option Date.' : 'Select a date to see the deadlines.';
      return;
    }
    if (request) {
      const due = requestDeadline(start);
      request.textContent = due
        ? `Using CPF or a loan? Submit the Request for Value by ${due}.`
        : 'Request for Value date unavailable. If using CPF or a loan, confirm the next working day with HDB.';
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
  checkDate();
  if (datesOnly) {
    // The guide reserves space above its fee and checklist links on first paint.
    date.disabled = false;
  } else {
    fee.addEventListener('input', checkFee);
    checkFee();
  }
  tool.hidden = false;
})();
