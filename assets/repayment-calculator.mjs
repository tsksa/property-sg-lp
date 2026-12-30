import { loanFromPayment, repaymentEstimate, rateChangeEstimate } from './decision-calculations.mjs';
import { dollarCents } from './property-amount.mjs';

const money = cents => 'S$' + (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const form = document.getElementById('repaymentForm');
const output = document.getElementById('repaymentOutput');
const quick = document.getElementById('repaymentQuick');
const jump = document.getElementById('repaymentJump');
const hint = document.getElementById('repaymentHint');
const fieldHints = {
  repaymentPrincipal: 'Check the loan amount.',
  repaymentYears: 'Use 1 to 30 whole years.',
  repaymentRate: 'Check the annual rate.',
  comparisonRate: 'Check or clear the second rate.',
};
const fieldErrors = {
  repaymentPrincipal: 'Enter a loan amount from S$0 to S$100,000,000, such as S$300,000 or 300k.',
  repaymentYears: 'Enter a whole-number term from 1 to 30 years.',
  repaymentRate: 'Enter an annual rate from 0% to 100% with up to four decimal places.',
  comparisonRate: 'Enter a second rate from 0% to 100% with up to four decimal places, or leave it blank.',
};
const error = document.getElementById('repaymentError');
const fields = [...form.querySelectorAll('input')];
const loanAmount = document.getElementById('repaymentPrincipal');
const switchInput = document.getElementById('repaymentSwitch');
const tryPayment = document.getElementById('tryMonthlyPayment');
const intro = document.getElementById('repaymentIntro');
const originalIntro = intro.textContent;
const paymentNotice = document.getElementById('paymentNotice');
let byPayment = false;
let otherAmount = '2000';
const comparisonRate = document.getElementById('comparisonRate');
const comparison = document.getElementById('rateComparison');
const rateChange = document.getElementById('rateChange');
const firstPeriod = document.getElementById('changeAfterYears');
const feeComparison = document.getElementById('feeComparison');
const compareYears = document.getElementById('compareYears');
const quoteFees = document.getElementById('quoteFees');
const firstFees = document.getElementById('firstFees');
const secondFees = document.getElementById('secondFees');
const showQuoteFees = document.getElementById('showQuoteFees');
const termLabel = document.getElementById('repaymentTermsLabel');
const terms = document.getElementById('repaymentTerms');
const resultFields = [...fields, firstPeriod, compareYears];
let renderedValues;
let quotes = null;
const difference = cents => cents === 0 ? 'no change' : money(Math.abs(cents)) + (cents < 0 ? ' less' : ' more');

function periodYears(select, maximum) {
  if (select.options.length !== maximum) {
    const selected = Number(select.value) || 2;
    select.replaceChildren(...Array.from({ length: maximum }, (_, i) => {
      const option = document.createElement('option');
      option.value = String(i + 1);
      option.textContent = i === 0 ? '1 year' : (i + 1) + ' years';
      return option;
    }));
    select.value = String(Math.min(selected, maximum));
  }
  return Number(select.value);
}

function showRateChange(principal, years, annualRatePercent, nextRatePercent) {
  if (years < 2 || annualRatePercent === nextRatePercent || principal === 0) return;
  const afterYears = periodYears(firstPeriod, years - 1);
  const result = rateChangeEstimate({ principal, years, annualRatePercent, nextRatePercent, afterYears });
  const term = result.remainingYears === 1 ? '1 year' : result.remainingYears + ' years';
  document.getElementById('rateChangeBalance').textContent =
    'After ' + afterYears * 12 + ' payments at ' + annualRatePercent + '%, the balance is ' + money(result.balanceCents) + '.';
  document.getElementById('rateChangePayment').textContent =
    'At ' + nextRatePercent + '% for the remaining ' + term + ', the monthly payment is ' +
    money(result.paymentCents) + ' (' + difference(result.changeCents) + ').';
  document.getElementById('rateChangeInterest').textContent =
    'Total interest across both periods is ' + money(result.totalInterestCents) + '.';
  rateChange.hidden = false;
}

function loanCents(raw) {
  const cents = dollarCents(raw);
  return cents !== null && cents <= 100000000 * 100 ? cents : null;
}

function readFee(field) {
  const raw = field.value.trim();
  const cents = loanCents(raw);
  field.setAttribute('aria-invalid', String(raw !== '' && cents === null));
  return cents;
}

function compareCosts(first, second, months, fee1, fee2) {
  const cost1 = first[months - 1] + fee1;
  const cost2 = second[months - 1] + fee2;
  // Count only a break-even point that holds through the selected period.
  // Compare cumulative interest, not instalments that also repay principal.
  let covered = null;
  if (fee1 !== fee2) {
    for (let i = months - 1; i >= 0; i--) {
      const a = first[i] + fee1;
      const b = second[i] + fee2;
      if (fee1 > fee2 ? a > b : b > a) break;
      covered = i + 1;
    }
  }
  return { cost1, cost2, covered };
}

function renderFees() {
  if (!quotes) return;
  const { first, second, months } = quotes;
  const a = readFee(firstFees);
  const b = readFee(secondFees);
  const entered = firstFees.value.trim() !== '' || secondFees.value.trim() !== '';
  const complete = a !== null && b !== null;
  const message = document.getElementById('feeMessage');
  document.getElementById('quoteCosts').hidden = !complete;
  document.getElementById('feeThreshold').hidden = entered;
  message.hidden = !entered || complete;
  if (!complete) {
    const bad = (a === null && firstFees.value.trim()) || (b === null && secondFees.value.trim());
    message.textContent = bad
      ? 'Use a fee from S$0 to S$100,000,000, such as 500 or 2,200.50.'
      : 'Enter both fees to compare costs. Use 0 if a quote has no fees.';
    return;
  }
  message.textContent = '';
  const { cost1, cost2, covered } = compareCosts(first, second, months, a, b);
  document.getElementById('firstCost').textContent = money(cost1);
  document.getElementById('secondCost').textContent = money(cost2);
  document.getElementById('feeOutcome').textContent = cost1 === cost2
    ? `Both quotes cost the same over ${months} months.`
    : `Quote ${cost1 < cost2 ? 1 : 2} costs ${money(Math.abs(cost2 - cost1))} less over ${months} months.`;
  const higher = a > b ? 1 : 2;
  const extra = money(Math.abs(a - b));
  document.getElementById('feeRecovery').textContent = a === b
    ? 'Both quotes have the same fees.'
    : covered === null
      ? `Interest savings do not cover the extra ${extra} in fees for quote ${higher} in this period.`
      : `Interest savings cover the extra ${extra} in fees for quote ${higher} from month ${covered}.`;
}

for (const field of [firstFees, secondFees]) field?.addEventListener('input', renderFees);
showQuoteFees?.addEventListener('click', () => {
  if (!quotes || feeComparison.hidden) return;
  feeComparison.open = true;
  feeComparison.querySelector('summary').focus({ preventScroll: true });
  feeComparison.scrollIntoView({ block: 'start' });
});

function showFeeComparison(first, second, rate, otherRate) {
  if (first.principalCents === 0) return;
  const years = periodYears(compareYears, first.schedule.length);
  // Compare interest alone. Different instalments also pay down different amounts of principal.
  const interest = loan => loan.schedule.slice(0, years).reduce((sum, row) => sum + row.interestCents, 0);
  const a = interest(first);
  const b = interest(second);
  document.getElementById('periodInterest').textContent =
    'Interest for the first ' + years * 12 + ' months is ' + money(a) + ' at ' + rate + '% and ' + money(b) + ' at ' + otherRate + '%.';
  document.getElementById('feeThreshold').textContent = a === b
    ? 'Interest is the same. Compare the fees for each quote.'
    : 'The ' + (a < b ? rate : otherRate) + '% quote saves ' + money(Math.abs(a - b)) +
      ' in interest. If its extra fees exceed those savings, it costs more over this period.';
  feeComparison.hidden = false;
  // Keep the interest-only comparison if a cached page or loan module
  // predates the fee inputs or the monthly totals.
  if (!quoteFees || !first.cumulativeInterestCents || !second.cumulativeInterestCents) return;
  quotes = { first: first.cumulativeInterestCents, second: second.cumulativeInterestCents, months: 12 * years };
  document.getElementById('firstFeesRate').textContent = 'at ' + rate + '%';
  document.getElementById('secondFeesRate').textContent = 'at ' + otherRate + '%';
  quoteFees.hidden = false;
  showQuoteFees.hidden = false;
  renderFees();
}

function showComparison(principal, years, rate, first) {
  rateChange.hidden = true;
  feeComparison.hidden = true;
  quotes = null;
  if (showQuoteFees) showQuoteFees.hidden = true;
  comparison.hidden = comparisonRate.value === '';
  if (comparison.hidden) return;
  const otherRate = comparisonRate.valueAsNumber;
  const second = repaymentEstimate({ principal, years, annualRatePercent: otherRate });
  document.getElementById('comparisonHeading').textContent = 'Second quote at ' + otherRate + '% vs ' + rate + '%';
  document.getElementById('comparisonPayment').textContent =
    money(second.paymentCents) + ' per month (' + difference(second.paymentCents - first.paymentCents) + ')';
  document.getElementById('comparisonInterest').textContent =
    money(second.interestCents) + ' total interest (' + difference(second.interestCents - first.interestCents) + ')';
  showRateChange(principal, years, rate, otherRate);
  showFeeComparison(first, second, rate, otherRate);
}

const whatsapp = document.getElementById('repaymentWhatsapp');
const booking = document.getElementById('repaymentBooking');
const copyButton = document.getElementById('copyRepaymentSummary');
const copyStatus = document.getElementById('repaymentCopyStatus');
let lastSummaryText = '';

function resetResultActions() {
  if (paymentNotice) paymentNotice.hidden = true;
  comparison.hidden = true;
  rateChange.hidden = true;
  feeComparison.hidden = true;
  quotes = null;
  if (showQuoteFees) showQuoteFees.hidden = true;
  lastSummaryText = '';
  if (whatsapp) whatsapp.href = 'https://wa.me/6581881488';
  if (copyStatus) {
    copyStatus.hidden = true;
    copyStatus.textContent = '';
  }
}

// The result updates as the visitor types (JOE-398), so `quiet` runs skip the
// error message and never move focus mid-keystroke; pressing the button still
// reports what is wrong and focuses the field.
function calculate(trackResult = false, { quiet = false } = {}) {
  fields.forEach(field => field.removeAttribute('aria-invalid'));
  // Keep the original text until parsing. Number inputs can silently turn 450k into 450.
  const entered = loanCents(loanAmount.value);
  let invalid = fields.find(field => {
    if (!field.validity.valid || (field.required && field.value.trim() === '')) return true;
    if (field === loanAmount) return entered === null || (byPayment && entered === 0);
    return field.value !== '' && !Number.isFinite(field.valueAsNumber);
  });
  const annualRatePercent = document.getElementById('repaymentRate').valueAsNumber;
  const years = document.getElementById('repaymentYears').valueAsNumber;
  let principalCents = entered;
  let outsideRange = false;
  if (byPayment && !invalid) {
    const loan = loanFromPayment({ paymentCents: entered, annualRatePercent, years });
    if (loan === null) {
      outsideRange = true;
      invalid = loanAmount;
    } else principalCents = loan * 100;
  }
  hint.hidden = !invalid;
  if (invalid) {
    renderedValues = resultFields.map(field => field.value);
    resetResultActions();
    output.hidden = true;
    jump.hidden = true;
    quick.textContent = '';
    const paymentError = byPayment && invalid === loanAmount;
    hint.textContent = paymentError ? 'Check the monthly payment.' : fieldHints[invalid.id];
    if (quiet) return false;
    error.textContent = outsideRange ? 'Adjust the payment to give a loan between S$1 and S$100,000,000.'
      : paymentError ? 'Enter a positive monthly payment, such as S$2,000 or 2k.' : fieldErrors[invalid.id];
    invalid.setAttribute('aria-invalid', 'true');
    invalid.focus();
    return false;
  }
  const principal = principalCents / 100;
  const result = repaymentEstimate({ principal, annualRatePercent, years });
  if (paymentNotice) {
    paymentNotice.hidden = !byPayment || result.finalPaymentCents <= entered;
    if (!paymentNotice.hidden) {
      const rounding = result.schedule[0].principalCents === 0
        ? 'At this rate and term, the regular payments only cover interest after rounding.'
        : 'Rounding can change the last instalment.';
      paymentNotice.textContent = rounding + ' The final payment is ' + money(result.finalPaymentCents) +
        ', above the monthly amount you entered.';
    }
  }
  error.textContent = '';
  const monthly = money(result.paymentCents);
  document.getElementById('repaymentMonthly').textContent = monthly;
  const amount = byPayment ? 'S$' + principal.toLocaleString('en-SG') : money(principalCents);
  document.getElementById('repaymentAmount').textContent = amount;
  if (termLabel && terms) {
    terms.textContent = `${years} ${years === 1 ? 'year' : 'years'} at ${annualRatePercent}%`;
    termLabel.hidden = terms.hidden = false;
  }
  quick.textContent = byPayment ? amount : monthly;
  document.getElementById('repaymentInterest').textContent = money(result.interestCents);
  document.getElementById('repaymentTotal').textContent = money(result.totalPaidCents);
  document.getElementById('repaymentFinal').textContent = money(result.finalPaymentCents);
  showComparison(principal, years, annualRatePercent, result);
  // Comparison periods can change when a shorter term limits the options.
  renderedValues = resultFields.map(field => field.value);
  const body = document.getElementById('repaymentSchedule');
  body.replaceChildren(...result.schedule.map(year => {
    const row = document.createElement('tr');
    [String(year.year), money(year.paidCents), money(year.interestCents), money(year.balanceCents)].forEach((value, index) => {
      const cell = document.createElement(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      cell.textContent = value;
      row.append(cell);
    });
    return row;
  }));
  lastSummaryText = [
    'Joe Tay home loan calculator estimate',
    `Loan amount: ${money(principalCents)}`,
    `Loan term: ${years} years`,
    `Interest rate: ${annualRatePercent}% p.a.`,
    `Estimated monthly repayment: ${money(result.paymentCents)}`,
    `Estimated total interest: ${money(result.interestCents)}`,
    'Planning estimate only. Your lender or HFE letter determines the actual approved amount.',
  ].join('\n');
  if (whatsapp) {
    const message = `${lastSummaryText}\n\nHi Joe, can you help me review this estimate?`;
    whatsapp.href = `https://wa.me/6581881488?text=${encodeURIComponent(message)}`;
  }
  if (copyStatus) {
    copyStatus.hidden = true;
    copyStatus.textContent = '';
  }
  output.hidden = false;
  jump.hidden = false;
  if (trackResult && typeof window.jtTrackCalculator === 'function') {
    window.jtTrackCalculator('repayment', 'result');
  }
  return true;
}

// Live updates: recalculate shortly after typing stops. The first result the
// visitor produces counts as a 'result' event, as the button press used to;
// the defaults shown on load do not.
let liveTimer;
let liveTracked = false;
function liveUpdate() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    const ok = calculate(false, { quiet: true });
    if (ok && !liveTracked) {
      liveTracked = true;
      window.jtTrackCalculator?.('repayment', 'result');
    }
  }, 400);
}

// Keep the visitor's two entries separate. Switch the question and the
// leading result together without changing the rate, term or second quote.
function usePayment(enabled) {
  if (byPayment !== enabled) {
    clearTimeout(liveTimer);
    resetResultActions();
    error.textContent = '';
    byPayment = enabled;
    [loanAmount.value, otherAmount] = [otherAmount, loanAmount.value];
    document.getElementById('repaymentTitle').textContent = enabled ? 'Estimated loan amount' : 'Monthly loan repayment';
    document.getElementById('repaymentInputLabel').textContent = enabled ? 'Monthly payment (S$)' : 'Loan amount (S$)';
    intro.textContent = enabled
      ? 'Enter S$2,000 or 2k. The estimate uses the first rate and term, before fees. Your lender decides how much you can borrow.'
      : originalIntro;
    document.getElementById('repaymentSubmit').textContent = enabled ? 'Estimate loan amount' : 'Calculate repayment';
    switchInput.textContent = enabled ? 'Start with a loan amount' : 'Start with a monthly payment';
    const amount = document.getElementById('repaymentAmount');
    amount.previousElementSibling.textContent = enabled ? 'Estimated loan amount' : 'Loan amount used';
    const first = enabled ? amount : document.getElementById('repaymentMonthly');
    first.parentElement.prepend(first.previousElementSibling, first);
    calculate(false, { quiet: true });
  }
  loanAmount.focus({ preventScroll: true });
  document.getElementById('repaymentPanel').scrollIntoView({ block: 'start', behavior: 'instant' });
  loanAmount.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
if (switchInput && tryPayment) {
  switchInput.hidden = tryPayment.hidden = false;
  switchInput.addEventListener('click', () => usePayment(!byPayment));
  tryPayment.addEventListener('click', () => usePayment(true));
}

form.addEventListener('submit', event => {
  event.preventDefault();
  // A pending quiet update would clear the submitted field's invalid state.
  clearTimeout(liveTimer);
  calculate(true);
});
firstPeriod.addEventListener('change', () => calculate(false, { quiet: true }));
compareYears.addEventListener('change', () => calculate(false, { quiet: true }));
form.addEventListener('input', () => {
  window.jtTrackCalculator?.('repayment', 'start');
  error.textContent = '';
  fields.forEach(field => field.removeAttribute('aria-invalid'));
  resetResultActions();
  liveUpdate();
});
document.getElementById('useHdbRate').addEventListener('click', () => {
  document.getElementById('repaymentRate').value = '2.6';
  document.getElementById('repaymentRate').removeAttribute('aria-invalid');
  error.textContent = '';
  resetResultActions();
  liveUpdate();
});

copyButton?.addEventListener('click', async () => {
  if (!lastSummaryText) return;
  try {
    await navigator.clipboard.writeText(lastSummaryText);
    copyStatus.textContent = 'Result copied. You can paste it into your notes or a message.';
    copyStatus.hidden = false;
    if (typeof window.jtTrackConversion === 'function') {
      window.jtTrackConversion('calculator_result_copied', { calculator: 'repayment' });
    }
  } catch {
    copyStatus.textContent = 'Could not copy automatically. Please try again.';
    copyStatus.hidden = false;
  }
});

booking?.addEventListener('click', () => {
  if (typeof window.jtTrackConversion === 'function') {
    window.jtTrackConversion('calculator_result_action', { calculator: 'repayment', action: 'book_call' });
  }
});

const modes = document.getElementById('calculatorModes');
function changeMode() {
  const repayment = document.querySelector('[name="calculatorMode"]:checked').value === 'repayment';
  document.getElementById('repaymentPanel').hidden = !repayment;
  for (const id of ['affordabilityForm', 'affordabilityResults', 'affordabilityDisclaimer']) document.getElementById(id).hidden = repayment;
}
// A cash example or a loan rule can be viewed with either calculator open.
// Remember the selected tool on that history entry, never the input values.
function saveMode() {
  const mode = document.querySelector('[name="calculatorMode"]:checked').value;
  try {
    if (modeForHash(window.location.hash)) {
      const hash = mode === 'affordability' ? '#hdb-budget' : '#repaymentPanel';
      window.history.replaceState(window.history.state, '', hash);
    } else {
      window.history.replaceState({ ...window.history.state, jtLoanMode: mode }, '');
    }
  } catch { /* History may be restricted. Switching tools still works. */ }
}

modes.addEventListener('change', () => {
  changeMode();
  saveMode();
});

function modeForHash(hash) {
  if (hash === '#hdb-budget') return 'affordability';
  if (['#repaymentPanel', '#home-loan-rate-change', '#refinancing-savings', '#loan-from-payment'].includes(hash)) return 'repayment';
}

function revealMode(hash) {
  const mode = modeForHash(hash);
  if (!mode) return;
  document.querySelector(`[name="calculatorMode"][value="${mode}"]`).checked = true;
  changeMode();
}

// Reveal the target before native fragment navigation scrolls to it.
for (const link of document.querySelectorAll('a[href="#home-loan-rate-change"], a[href="#repaymentPanel"], a[href="#refinancing-savings"], a[href="#hdb-budget"], a[href="/calculator/#hdb-budget"], a[href="/calculator/#repaymentPanel"]')) {
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
    revealMode(link.hash);
  });
}
function restoreMode(event) {
  const hash = window.location.hash;
  if (!modeForHash(hash)) {
    const saved = window.history?.state?.jtLoanMode;
    if (saved === 'affordability') revealMode('#hdb-budget');
    else if (saved === 'repayment' || (!hash && event?.oldURL?.endsWith('#hdb-budget'))) revealMode('#repaymentPanel');
    else saveMode();
    return;
  }
  const target = document.getElementById(hash.slice(1));
  const hidden = event && !target.getClientRects().length;
  revealMode(hash);
  if (hidden) target.scrollIntoView({ block: 'start', behavior: 'instant' });
}
window.addEventListener('hashchange', restoreMode);
// Browsers can restore controls silently after the initial calculation.
// Keep the visible quote, schedule and share actions on the same inputs.
window.addEventListener('pageshow', () => {
  changeMode();
  if (resultFields.every((field, i) => field.value === renderedValues[i])) return;
  error.textContent = '';
  calculate(false, { quiet: true });
});
restoreMode();
modes.disabled = false;
document.getElementById('repaymentSubmit').disabled = false;
document.getElementById('useHdbRate').disabled = false;
document.getElementById('repaymentFallback').hidden = true;
changeMode();
calculate();
