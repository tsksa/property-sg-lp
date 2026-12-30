// Pure, browser-local arithmetic. These estimates do not determine loan eligibility.
function amount(value, label, maximum) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) {
    throw new RangeError(`${label} must be between 0 and ${maximum.toLocaleString('en-SG')}.`);
  }
  return value;
}

const cents = value => Math.round((value + Number.EPSILON) * 100);

function checkTermAndRate(years, annualRatePercent) {
  amount(annualRatePercent, 'Annual interest rate', 100);
  // 30 years, not 25: Monthly repayment also serves bank loans on private homes,
  // where the standard tenure ceiling is 30 years. HDB flats stay at 25 in the
  // affordability tool's own tenure field.
  if (!Number.isInteger(years) || years < 1 || years > 30) {
    throw new RangeError('Loan term must be a whole number from 1 to 30 years.');
  }
}

// Present value of equal month-end payments at one constant rate. Round the
// loan down to whole dollars, then let the usual schedule handle the cents.
export function loanFromPayment({ paymentCents, annualRatePercent, years }) {
  checkTermAndRate(years, annualRatePercent);
  if (!Number.isSafeInteger(paymentCents) || paymentCents <= 0) return null;
  const months = years * 12;
  const rate = annualRatePercent / 1200;
  const factor = rate === 0 ? months : -Math.expm1(-months * Math.log1p(rate)) / rate;
  const principal = Math.floor(paymentCents * factor / 100);
  return principal >= 1 && principal <= 100000000 ? principal : null;
}

export function repaymentEstimate({ principal, annualRatePercent, years }) {
  amount(principal, 'Loan amount', 100000000);
  checkTermAndRate(years, annualRatePercent);
  const principalCents = cents(principal);
  const months = years * 12;
  const rate = annualRatePercent / 1200;
  // The form accepts rates to four decimal places. Divide only after the
  // multiplication so half a cent rounds up (5.75 / 1200 drifts below it).
  const rateUnits = Math.round(annualRatePercent * 10000);
  const divisor = 1200 * 10000;
  const exactRate = rateUnits / 10000 === annualRatePercent;
  const paymentCents = Math.round(rate === 0
    ? principalCents / months
    : principalCents * rate / -Math.expm1(-months * Math.log1p(rate)));
  let balanceCents = principalCents;
  let interestCents = 0;
  let totalPaidCents = 0;
  let finalPaymentCents = 0;
  const schedule = [];
  // Month-end totals let the quote comparison use this same rounding when
  // checking when a lower rate covers an upfront fee.
  const cumulativeInterestCents = [];
  for (let month = 1; month <= months; month++) {
    // Split off the whole units to keep the product within safe integers
    // even at the largest loan and rate. Preserve higher-precision callers.
    const interest = exactRate
      ? Math.floor(balanceCents / divisor) * rateUnits +
        Math.round((balanceCents % divisor) * rateUnits / divisor)
      : Math.round(balanceCents * rate);
    const payment = month === months
      ? balanceCents + interest
      : Math.min(paymentCents, balanceCents + interest);
    balanceCents -= payment - interest;
    interestCents += interest;
    cumulativeInterestCents.push(interestCents);
    totalPaidCents += payment;
    finalPaymentCents = payment;
    if (month % 12 === 1) schedule.push({ year: Math.ceil(month / 12), paidCents: 0, interestCents: 0, principalCents: 0, balanceCents: 0 });
    const year = schedule.at(-1);
    year.paidCents += payment;
    year.interestCents += interest;
    year.principalCents += payment - interest;
    year.balanceCents = balanceCents;
  }
  return { principalCents, paymentCents, finalPaymentCents, interestCents, totalPaidCents, schedule, cumulativeInterestCents };
}

// A single rate change at a year boundary, keeping the original payoff date.
// Use the rounded balance already shown in the annual repayment schedule.
export function rateChangeEstimate({ principal, annualRatePercent, years, afterYears, nextRatePercent }) {
  const first = repaymentEstimate({ principal, annualRatePercent, years });
  if (!Number.isInteger(afterYears) || afterYears < 1 || afterYears >= years) {
    throw new RangeError('Choose a whole year before the end of the loan.');
  }
  const balanceCents = first.schedule[afterYears - 1].balanceCents;
  const remainingYears = years - afterYears;
  const next = repaymentEstimate({ principal: balanceCents / 100, years: remainingYears, annualRatePercent: nextRatePercent });
  const initialInterest = first.schedule.slice(0, afterYears).reduce((sum, row) => sum + row.interestCents, 0);
  return {
    balanceCents,
    remainingYears,
    paymentCents: next.paymentCents,
    changeCents: next.paymentCents - first.paymentCents,
    totalInterestCents: initialInterest + next.interestCents,
  };
}

export function commissionEstimate({ salePrice, ratePercent, gstTreatment, extras }) {
  amount(salePrice, 'Sale price', 100000000);
  amount(ratePercent, 'Commission rate', 100);
  return fixedCommissionEstimate({ fee: salePrice * ratePercent / 100, gstTreatment, extras });
}

export function fixedCommissionEstimate({ fee, gstTreatment, extras }) {
  amount(fee, 'Quoted fee', 100000000);
  amount(extras, 'All-in extras', 1000000);
  if (!['none', 'exclusive', 'inclusive'].includes(gstTreatment)) throw new RangeError('Choose a GST treatment.');
  const quotedCents = cents(fee);
  const feeCents = gstTreatment === 'inclusive' ? Math.round(quotedCents / 1.09) : quotedCents;
  const gstCents = gstTreatment === 'exclusive' ? Math.round(feeCents * 0.09)
    : gstTreatment === 'inclusive' ? quotedCents - feeCents : 0;
  const extrasCents = cents(extras);
  return { feeCents, gstCents, extrasCents, totalCents: feeCents + gstCents + extrasCents };
}
