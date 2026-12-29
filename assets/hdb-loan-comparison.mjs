// Use the same schedule for the published example and a reader's own loan.
// Stages map the first year of each period to an annual percentage rate.
export function loanExample(stages, principal = 450000, years = 25) {
  let balance = principal;
  let interest = 0;
  const interestThroughYear = [];
  const payments = [];
  let rate, payment, firstCents, fourthYearPayment;
  for (let year = 1; year <= years; year++) {
    if (Object.hasOwn(stages, year)) {
      rate = stages[year] / 1200;
      const months = (years + 1 - year) * 12;
      payment = rate === 0 ? balance / months : balance * rate / -Math.expm1(-months * Math.log1p(rate));
      payments.push(dollars(payment, 2));
      if (year === 1) firstCents = Math.round(payment * 100);
    }
    if (year === 4) fourthYearPayment = dollars(payment, 2);
    for (let month = 0; month < 12; month++) {
      const cost = balance * rate;
      interest += cost;
      balance -= payment - cost;
    }
    interestThroughYear[year] = interest;
  }
  return { payments, firstCents, interestThroughYear, fourthYearPayment };
}

export function dollars(amount, digits = 0) {
  return '$' + amount.toLocaleString('en-SG', {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
}

export function compareInstalments(packages, principal, years) {
  if (!Number.isFinite(principal) || principal < 1 || principal > 100000000
      || !Number.isInteger(years) || years < 5 || years > 25) return null;
  const caption = `Monthly payments on a ${dollars(principal, Number.isInteger(principal) ? 0 : 2)} loan over ${years} years`;
  const rows = {};
  const savings = [];
  const excluded = [];
  const reference = loanExample(packages.HDB.rates, principal, years);
  for (const [name, { rates, minimum }] of Object.entries(packages)) {
    if (principal < minimum) {
      excluded.push(`${name} requires at least ${dollars(minimum)}.`);
      continue;
    }
    const loan = name === 'HDB' ? reference : loanExample(rates, principal, years);
    rows[name] = [loan.payments[0], loan.fourthYearPayment];
    if (name !== 'HDB') {
      const difference = reference.interestThroughYear[5] - loan.interestThroughYear[5];
      savings.push(`${dollars(Math.abs(difference))} ${difference < 0 ? 'more' : 'less'} with ${name}`);
    }
  }
  const interest = savings.length
    ? `Compared with HDB, five years of interest would cost about ${savings.join(' and ')} before fees.` : '';
  return { caption, rows, interest, excluded: excluded.join(' ') };
}
