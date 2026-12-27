(() => {
  'use strict';
  const tool = document.getElementById('intent-dates');
  const start = document.getElementById('intent-registered');
  const plan = document.getElementById('intent-option');
  const result = document.getElementById('intent-result');
  const clear = document.getElementById('intent-clear');
  if (!tool || start?.type !== 'date' || plan?.type !== 'date' || !result || !clear) return;

  // A date input is midnight UTC. Keep these calendar dates independent of
  // the device time zone and daylight saving changes.
  const day = 86400000;
  const calendar = new Intl.DateTimeFormat('en-SG', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  function invalid(input) {
    const bad = input.validity.badInput || (input.value !== '' &&
      (!Number.isFinite(input.valueAsNumber) || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(input.value)));
    input.setAttribute('aria-invalid', String(bad));
    return bad;
  }

  function check() {
    const badStart = invalid(start);
    const badPlan = invalid(plan);
    clear.disabled = !badStart && !badPlan && !start.value && !plan.value;
    const from = start.valueAsNumber;
    const to = plan.valueAsNumber;
    const gap = (to - from) / day;
    result.dataset.warning = String(badStart || badPlan || gap < 7 || gap >= 365);
    if (badStart || badPlan) return 'Enter a complete date with a four-digit year, or clear the field.';
    if (!start.value && !plan.value) return 'Enter either date to count 7 days. Enter both to check the gap.';

    if (!start.value) return `Register by ${calendar.format(to - 7 * day)} to allow at least 7 days.`;
    const after = calendar.format(from + 7 * day);
    if (!plan.value) return `Seven days after registration is ${after}.`;
    if (gap < 0) return 'The planned Option Date is before registration. Check both dates.';
    const span = `${gap} ${gap === 1 ? 'day' : 'days'} between dates.`;
    if (gap < 7) return `${span} That is too soon. Seven days after registration is ${after}.`;
    // Do not infer HDB's expiry date from a fixed number of days.
    if (gap >= 365) return `${span} Registration lasts 12 months. Ask HDB if you need to register again.`;
    return `${span} This covers the 7-day minimum. Check that registration will still cover your resale application.`;
  }

  function render() {
    const message = check();
    if (result.textContent !== message) result.textContent = message;
  }
  for (const input of [start, plan]) {
    // An incomplete date can change badInput while its value stays empty,
    // so the browser may not fire an input event.
    for (const event of ['input', 'keyup', 'blur']) input.addEventListener(event, render);
  }
  clear.addEventListener('click', () => {
    // WebKit can keep partially filled segments when assigned an empty string.
    start.valueAsNumber = plan.valueAsNumber = NaN;
    render();
    start.focus();
  });
  render();
  tool.hidden = false;
})();
