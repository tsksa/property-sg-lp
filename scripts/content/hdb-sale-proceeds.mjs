// One single-question guide for HDB sellers, rendered by
// generate-seller-cluster.mjs as
// insights/hdb-sale-proceeds-when-you-get-the-money.html.
//
// Every rule and deadline was read on 28 Dec 2026 from the HDB or CPF Board
// page linked beside it. Planning advice that no agency sets is worded as
// advice. The worked dates are computed below, not typed.

export const SALE_SOURCES = {
  hdbCompletion: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-completion',
  hdbApplication: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/application-process',
  hdbApproval: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/approval-of-application',
  hdbIntent: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/intent-to-sell',
  hdbOption: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/option-to-purchase',
  hdbExtension: 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/request-for-temporary-extension-of-stay',
  hdbExtensionTerms: 'https://www.hdb.gov.sg/-/media/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/request-for-temporary-extension-of-stay/Terms--Conditions-for-Temporary-Extension-of-Stay-19-Feb-2026.pdf',
  hdbContra: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-application/request-for-enhanced-contra-facility',
  hdbContraTerms: 'https://www.hdb.gov.sg/-/media/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-application/request-for-enhanced-contra-facility/ECF-TC.pdf',
  cpfProceeds: 'https://www.cpf.gov.sg/member/infohub/educational-resources/sales-proceeds-after-selling-your-home',
  cpfOrder: 'https://www.cpf.gov.sg/service/article/what-will-happen-to-my-sales-proceeds-after-the-sale-of-my-property',
  cpfUse: 'https://www.cpf.gov.sg/service/article/when-i-sell-my-existing-property-what-can-i-do-with-the-sale-proceeds-that-are-refunded-to-my-cpf-accounts',
};
const S = SALE_SOURCES;

const PUBLISHED = '2026-12-28';
const CHECKED = '28 Dec 2026';

/** The nth Monday-to-Friday after an ISO date. The example has no public holidays in range. */
export function workingDaysAfter(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  for (let left = days; left > 0;) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() % 6) left -= 1;
  }
  return date.toISOString().slice(0, 10);
}

export const EXAMPLE = {
  option: '2027-01-04', exercise: '2027-01-22', accepted: '2027-02-09', completion: '2027-04-06',
  price: 600_000, optionFee: 1_000, exerciseFee: 4_000, loan: 150_000, cpf: 200_000,
};
EXAMPLE.cash = EXAMPLE.price - EXAMPLE.loan - EXAMPLE.cpf - EXAMPLE.optionFee - EXAMPLE.exerciseFee;

const day = (iso) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(`${iso}T00:00:00Z`)).replace(',', '');
export const money = (value) => `$${value.toLocaleString('en-SG', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;

export function table(label, heads, rows) {
  const cell = (value, index) => (index
    ? `<td role="cell" data-label="${heads[index]}">${value}</td>`
    : `<th scope="row" role="rowheader" data-label="${heads[0]}">${value}</th>`);
  return `<div class="guide-data cols-${heads.length}">
<table aria-label="${label}" role="table">
  <thead role="rowgroup"><tr role="row">${heads.map((head) => `<th scope="col" role="columnheader">${head}</th>`).join('')}</tr></thead>
  <tbody role="rowgroup">
${rows.map((row) => `  <tr role="row">${row.map(cell).join('')}</tr>`).join('\n')}
  </tbody>
</table>
</div>`;
}

export const link = (href, text) => `<a href="${href}" rel="noopener">${text}</a>`;

export const SALE_PROCEEDS_ARTICLE = {
  slug: 'hdb-sale-proceeds-when-you-get-the-money',
  title: 'When Are HDB Sale Proceeds Paid? Cash and CPF | PropertySG',
  headline: 'When do you get the money after selling your HDB flat?',
  breadcrumb: 'When HDB sale proceeds are paid',
  description: 'If HDB acts for you, cash arrives by the next working day after completion and CPF within 7 to 14 working days. See each date and what can delay it.',
  category: 'Selling',
  published: PUBLISHED,
  readTime: '6 min read',
  lede: 'The money does not arrive in one lump. You receive the deposit early, the cash just after completion, and the CPF refund last.',
  body: `
<div class="callout"><strong>The short answer</strong><p>If HDB acts for you, your cash proceeds reach your bank account <b>by the next working day after completion</b>. HDB arranges the refund to your CPF account <b>within 7 to 14 working days of the completion appointment</b>. Completion itself is about 8 weeks after HDB accepts the resale application, and accepting a complete application can take up to 28 working days. ${link(S.hdbCompletion, 'Source: HDB resale completion')}.</p></div>

<h2 id="payment-dates">When each payment arrives</h2>
${table('When each part of the HDB sale price is paid', ['Payment', 'When', 'Goes to'], [
    ['Option Fee, $1 to $1,000', 'When you grant the Option to Purchase', 'You'],
    ['Option Exercise Fee', 'When the buyer exercises the option', 'You. The two fees together cannot exceed $5,000'],
    ['Outstanding home loan', 'At completion', 'HDB or your bank, out of the sale price'],
    ['Cash proceeds', 'By the next working day after completion', 'Your bank account'],
    ['CPF refund', 'Within 7 to 14 working days of the completion appointment', 'The CPF account of each owner who used CPF'],
  ])}
<p>HDB emails you once the cash payment has gone through. If a law firm acts for you, it arranges the CPF refund and needs your bank details. HDB’s page does not say whether the next-working-day timing for cash also applies then, so ask the firm for both dates.</p>

<h2 id="worked-example">Example: a $600,000 sale, date by date</h2>
<p>This is an illustration, not a client’s sale. The flat sells for ${money(EXAMPLE.price)}. The owners still owe HDB ${money(EXAMPLE.loan)} and must return ${money(EXAMPLE.cpf)} to CPF, including accrued interest. HDB is their solicitor.</p>
${table('Payment dates for an example $600,000 HDB sale', ['Date', 'What happens', 'Amount'], [
    [day(EXAMPLE.option), 'Option granted, Option Fee received', money(EXAMPLE.optionFee)],
    [day(EXAMPLE.exercise), 'Option exercised, Option Exercise Fee received', money(EXAMPLE.exerciseFee)],
    [day(EXAMPLE.accepted), 'HDB accepts the resale application', 'None'],
    [day(EXAMPLE.completion), 'Completion, about 8 weeks later. The HDB loan is repaid', `${money(EXAMPLE.loan)} to HDB`],
    [`By ${day(workingDaysAfter(EXAMPLE.completion, 1))}`, 'Cash credited to the owners’ bank account', money(EXAMPLE.cash)],
    [`Around ${day(workingDaysAfter(EXAMPLE.completion, 7))} to ${day(workingDaysAfter(EXAMPLE.completion, 14))}`, 'CPF refund', money(EXAMPLE.cpf)],
  ])}
<p>The five amounts add up to the ${money(EXAMPLE.price)} price. The cash is ${money(EXAMPLE.cash)}, not $250,000, because the owners already have the $5,000 deposit. <a href="/insights/hdb-legal-fees-for-sellers.html">Legal fees</a>, agent commission and other selling costs still have to be paid. To use your own figures, try the <a href="/insights/selling-hdb-after-mop-singapore.html#hdb-sale-proceeds-calculator">HDB sale proceeds calculator</a>.</p>

<h2 id="avoid-delays">What to do so the money is not held up</h2>
<ol>
  <li><strong>Open the right bank account first.</strong> When HDB acts for you, it accepts only DBS/POSB, OCBC and UOB accounts. HDB says to have the account ready before you submit the resale application.</li>
  <li><strong>Send your bank details on time.</strong> HDB wants them within 3 calendar days of your submitting the application.</li>
  <li><strong>Endorse the documents promptly.</strong> They appear on My Flat Dashboard about 3 weeks after HDB accepts the application. If HDB acts for you, they include its calculation of your sale proceeds, so check the loan, CPF and deposit figures. Every seller must endorse. If you miss HDB’s deadline, the sale can be delayed or the application cancelled.</li>
  <li><strong>Pay HDB’s fees within its notice period.</strong> HDB grants approval about 2 weeks after both sides have endorsed and paid.</li>
  <li><strong>Put right any unauthorised renovation.</strong> HDB inspects the flat after accepting the application. Unauthorised works must be rectified before completion.</li>
  <li><strong>Clear the flat’s bills.</strong> Pay service and conservancy charges up to the completion date and property tax to the end of the year. You then split the property tax with the buyer at the completion appointment.</li>
</ol>
<p>Sources: HDB’s ${link(S.hdbApplication, 'application process')} and ${link(S.hdbApproval, 'approval of application')}.</p>
<p>HDB will not bring the completion date forward. You and the buyer can agree to a later date if you both confirm it to HDB in writing within a week of its acceptance letter. That moves your cash and CPF refund back too.</p>

<h2 id="how-hdb-works-out-your-cash">How HDB works out your cash</h2>
<p>HDB starts with the resale price and takes off:</p>
<ul>
  <li>your outstanding housing loan;</li>
  <li>the CPF savings used for the flat plus accrued interest, including any housing grants and, if you are 55 or older, any amount you pledged on the flat. This goes back to your own CPF account;</li>
  <li>the cash deposit the buyer has already paid you, up to $5,000; and</li>
  <li>anything else you owe, such as a resale levy or upgrading costs.</li>
</ul>
<p>If the price does not cover the loan, you pay the difference in cash. If it covers the loan but not the whole CPF refund, you must pay the cash deposit you received into CPF before the sale can be completed. That can be up to $5,000, so don’t spend it until you have checked the sums. You do not have to top up the rest in cash if you sold at market value.</p>
<p>Sources: ${link(S.hdbIntent, 'HDB’s computation of sale proceeds')}, and CPF Board on ${link(S.cpfProceeds, 'sales proceeds')} and ${link(S.cpfOrder, 'the order of payment')}.</p>

<h2 id="cpf-refund">Where the CPF refund goes</h2>
<ul>
  <li><strong>Below 55:</strong> the refund goes to your Ordinary Account.</li>
  <li><strong>55 and above:</strong> it first tops up your Retirement Account to your Full Retirement Sum. Whatever is left stays in your Ordinary Account.</li>
</ul>
<p>This matters if you are 55 or older and plan to pay for the next home with CPF, because part of the refund may no longer be available for it. CPF Board has an exception for some owners who move to a 3-room or smaller flat. Read ${link(S.cpfUse, 'CPF Board’s conditions')} before you commit to a purchase.</p>

<h2 id="next-home">Using the money for your next home</h2>
<p>Selling and buying on the same day does not mean the sale money is ready that day. Plan around these three cases:</p>
<ul>
  <li><strong>Another resale HDB flat.</strong> The Enhanced Contra Facility lets you put the cash proceeds and CPF refund straight into the purchase. You must ask for it in the resale application, and HDB can refuse, for example if either flat has a bank loan or needs a private solicitor. Your buyer and the seller of your next flat cannot be using it too. If your sale is delayed or HDB cancels the facility, you may have only 10 days to pay the money yourself. It cannot be used for stamp duty or legal fees, so keep cash for those. See ${link(S.hdbContra, 'HDB’s Enhanced Contra Facility')} and its ${link(S.hdbContraTerms, 'terms (PDF)')}.</li>
  <li><strong>A private home.</strong> That facility covers resale flats only. The deposit on a private home is usually due long before your flat completes, so check that you can pay it before your sale money arrives. Then allow for the working day your cash takes and the 7 to 14 working days for CPF before you agree a completion date for the new home.</li>
  <li><strong>A second HDB loan.</strong> HDB reduces the loan by your CPF refund and up to half of your cash proceeds.</li>
</ul>
<p>If your next home is ready but you need time to move, ask the buyer about a <a href="/insights/hdb-temporary-extension-of-stay-sellers.html">temporary extension of stay</a> before you grant the option. It needs HDB’s approval, and completion still takes place on the normal date. For the bigger choice, compare <a href="/insights/sell-hdb-first-or-buy-condo-first.html">selling first and buying first</a>.</p>

<h2>Official sources and review date</h2>
<p>Checked ${CHECKED} against HDB’s ${link(S.hdbCompletion, 'resale completion')}, ${link(S.hdbApplication, 'application process')}, ${link(S.hdbApproval, 'approval of application')}, ${link(S.hdbIntent, 'Intent to Sell')}, ${link(S.hdbOption, 'Option to Purchase')} and ${link(S.hdbContra, 'Enhanced Contra Facility')} pages and the facility’s ${link(S.hdbContraTerms, 'terms (PDF)')}, and CPF Board’s ${link(S.cpfProceeds, 'sales proceeds')} and ${link(S.cpfOrder, 'order of payment')} pages. The dates in the example count Monday to Friday and have no public holidays between completion and the CPF refund.</p>`,
  faqs: [
    ['How long after completion do I get my HDB sale money?', 'If HDB acts as your solicitor, it credits your cash proceeds to your bank account by the next working day after completion. If a law firm acts for you, give it your bank details and ask when it will pay you.'],
    ['How long does the CPF refund take after selling an HDB flat?', 'HDB arranges the refund within 7 to 14 working days of the completion appointment. If you appointed a private solicitor, your solicitor arranges it.'],
    ['Which bank accounts does HDB accept for sale proceeds?', 'When HDB acts for the seller, it accepts only DBS/POSB, OCBC and UOB accounts. Submit your account details within 3 calendar days of submitting the resale application.'],
    ['Do I keep the buyer’s deposit if my CPF refund falls short?', 'Not necessarily. The cash deposit is part of the sale price. If your CPF refund falls short, you must refund the deposit to CPF before the sale can be completed. You do not need to top up any remaining shortfall in cash if you sold at market value.'],
    ['Can I use my HDB sale proceeds to buy another flat at the same time?', 'Yes, if you are buying a resale HDB flat and HDB approves the Enhanced Contra Facility. HDB can refuse, for example if either flat has a bank loan. The facility does not cover stamp duty, legal fees or private homes.'],
  ],
};
