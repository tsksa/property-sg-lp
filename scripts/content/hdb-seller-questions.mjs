// Two single-question guides for HDB sellers, rendered by
// generate-seller-cluster.mjs:
//
//   insights/hdb-temporary-extension-of-stay-sellers.html
//   insights/hdb-legal-fees-for-sellers.html
//
// Every rule and fee was read on 28 Dec 2026 from the HDB page linked beside
// it. Planning advice that no agency sets is worded as advice. The fee table
// and totals are computed below, not typed.

import { link, money, SALE_SOURCES as S, table } from './hdb-sale-proceeds.mjs';

const PUBLISHED = '2026-12-28';
const CHECKED = '28 Dec 2026';

/** HDB's fee, in dollars, when it acts for the seller in the transfer. */
export function hdbTransferFee(price) {
  const units = (amount) => Math.ceil(Math.max(0, amount) / 100);
  // Whole hundredths of a cent, so 279.45 cannot become 279.4500001 and round up twice.
  const fee = (units(Math.min(price, 30_000)) * 675
    + units(Math.min(price - 30_000, 30_000)) * 540
    + units(price - 60_000) * 450) / 10_000;
  return Math.max(21.8, Math.ceil(fee));
}

/** HDB's charge for discharging an HDB mortgage in full. */
export const DISCHARGE_FEES = [
  ['1-room', 23.95], ['2-room', 35.95], ['3-room', 47.95],
  ['4-room', 59.95], ['5-room', 71.9], ['Executive flat or maisonette', 83.9],
];
const TITLE_SEARCH = 32;
const MISCELLANEOUS = 5.45;
const DISCHARGE_REGISTRATION = 38.3;

const cents = (...amounts) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;
const FEE = hdbTransferFee(600_000);
const DISCHARGE_4_ROOM = DISCHARGE_FEES[3][1];
const TOTAL_NO_LOAN = cents(FEE, TITLE_SEARCH, MISCELLANEOUS);
const TOTAL = cents(TOTAL_NO_LOAN, DISCHARGE_4_ROOM);
const TOTAL_LEASE_ISSUED = cents(TOTAL, DISCHARGE_REGISTRATION);

export const SELLER_QUESTION_ARTICLES = [
  {
    slug: 'hdb-temporary-extension-of-stay-sellers',
    title: 'HDB Temporary Extension of Stay: Seller Rules | PropertySG',
    headline: 'HDB temporary extension of stay: can you stay on after selling?',
    breadcrumb: 'HDB temporary extension of stay',
    description: 'Selling your HDB flat but need time to move? See who can stay on for up to 3 months, what the buyer must agree to, what it costs and what to put in writing.',
    category: 'Selling',
    published: PUBLISHED,
    readTime: '7 min read',
    lede: 'You can stay for up to 3 months after completion if you have bought a completed home, the buyer agrees and HDB approves.',
    body: `
<div class="callout"><strong>The short answer</strong><p>HDB may let you stay in the flat for <b>up to 3 months after completion</b>. You must already have committed to buy a <b>completed</b> home in Singapore. The buyer must agree, and both of you must declare it in the resale application. It cannot be extended past 3 months. ${link(S.hdbExtension, 'Source: HDB temporary extension of stay')}.</p></div>

<h2 id="who-qualifies">Who can ask for an extension of stay</h2>
<p>It depends on your next home, and how far you have got with buying it by the time you submit the resale application.</p>
${table('Whether your next home qualifies you for an extension of stay', ['Your next home', 'Can you ask?'], [
    ['Resale HDB flat, option exercised', 'Yes'],
    ['Completed condo or house, option exercised or sale agreement signed', 'Yes'],
    ['Home you have an option on but have not exercised', 'Not yet. You must have committed to the purchase by the resale application'],
    ['BTO flat or condo still being built', 'No. The home must be completed'],
    ['Rented home, or moving in with family', 'No. HDB allows it only for sellers moving to a home they have bought'],
    ['Home overseas', 'No. The home must be in Singapore'],
  ])}
<p>HDB’s terms say the home must be “ready for occupation”, meaning it is not still being built. They do not mention renovation.</p>
<p>Two more conditions apply:</p>
<ul>
  <li>You cannot be renting out the whole flat when you submit the application.</li>
  <li>If the Enhanced Contra Facility is involved, only the contra party can ask. That is the person using the money from selling one flat to buy another. If your buyer is the one using it to buy your flat, you cannot ask.</li>
</ul>

<h2 id="how-to-apply">How to arrange it, in order</h2>
<ol>
  <li><strong>Get the buyer’s agreement before you grant the option.</strong> HDB advises discussing it while you negotiate the sale. A buyer who first hears of it after the price is settled has little reason to say yes.</li>
  <li><strong>Put the terms in writing.</strong> The extension is separate from the sale, so HDB’s standard sale terms do not cover it. HDB does not need to see your agreement and will not mediate if you fall out.</li>
  <li><strong>Declare it in the resale application.</strong> You state it in your portion and the buyer states it in theirs.</li>
  <li><strong>Submit proof of your purchase.</strong> HDB asks for the exercised option or signed sale agreement, plus evidence of when you take possession, such as a solicitor’s letter.</li>
  <li><strong>Endorse HDB’s documents.</strong> Both sides do this before completion. You both also undertake to indemnify HDB, which means covering it against claims and costs that arise from the arrangement.</li>
</ol>
<p>The extension starts on the completion date. Either side can call it off before then and the sale still goes ahead, so have somewhere to go if that happens.</p>

<h2 id="who-pays">What it costs and who pays</h2>
<p>The buyer owns the flat from completion. HDB’s terms make them responsible for its outgoings from that day, even though you are still living there.</p>
${table('Costs during a temporary extension of stay and who pays them', ['Cost', 'Who pays'], [
    ['HDB’s $20 administrative fee, including GST', 'The buyer. HDB charges the seller nothing for the request'],
    ['Home loan instalments', 'The buyer'],
    ['Service and conservancy charges', 'The buyer, without any rebates during the extension'],
    ['Property tax', 'The buyer, at the higher non-owner-occupied rates during the extension'],
    ['Compensation to the buyer', 'You, if you agree to pay it'],
    ['Utilities, repairs and cleaning', 'HDB does not name these. Settle them in your agreement'],
  ])}
<p>HDB sets no rate for compensation, so it is up to the two of you. Start with what your stay adds to the buyer’s costs: the extra property tax, any conservancy rebates they miss and the $20 fee. They would owe the loan instalments whether you stayed or not. Anything more, such as a sum for the wait, is negotiable.</p>
<p>Keep the payment out of the flat’s price. HDB’s terms say the resale price cannot include any compensation for the extension.</p>

<h2 id="buyer-concerns">Why a buyer might say no</h2>
<ul>
  <li>Their Minimum Occupation Period starts only after the extension ends. That delays when they can sell, rent out the whole flat or buy a private home.</li>
  <li>They pay for a home they cannot use yet.</li>
  <li>They are answerable to HDB for any breach while you are there.</li>
  <li>If you do not leave on time, they must take action to evict you, at their own cost.</li>
</ul>
<p>You are more likely to get a yes by asking for the shortest time you need, naming a move-out date and offering fair compensation. Some buyers cannot wait at all, because their rental is ending or they have to hand over the flat they sold.</p>

<h2 id="written-agreement">What to put in the agreement</h2>
<ul>
  <li>The move-out date, no later than 3 months after completion.</li>
  <li>Any compensation, when it is paid and what happens if you leave early.</li>
  <li>Who pays for utilities, repairs and damage.</li>
  <li>The condition of the flat, with dated photos, and what you will leave behind.</li>
  <li>How either side can end the arrangement by written notice. HDB advises including this.</li>
  <li>What happens if one side cancels before completion. HDB advises this as well.</li>
  <li>What you owe if you move out late.</li>
</ul>
<p>Ask a lawyer to check the wording if the compensation is large or the dates are tight.</p>

<h2 id="rules-during-the-stay">Rules while you are still there</h2>
<ul>
  <li>Only you and the occupiers listed in HDB’s records may live in the flat. Tenants cannot stay, even if you were renting out rooms.</li>
  <li>HDB may inspect the flat to check who lives there.</li>
  <li>If your own purchase falls through, HDB’s approval ends automatically.</li>
  <li>If the rules are broken, HDB will withdraw its approval. The buyer must then move in immediately, so you would have to leave at once.</li>
  <li>HDB can also refuse a request, or withdraw approval, without giving reasons.</li>
  <li>If you end the arrangement and move out early, the buyer must tell HDB within 7 days.</li>
</ul>
<p>Source: ${link(S.hdbExtensionTerms, 'HDB’s terms and conditions, updated 19 Feb 2026 (PDF)')}.</p>

<h2 id="money">Does it delay your sale proceeds?</h2>
<p>HDB lists no different payment dates for sales with an extension. Its terms say legal completion takes place whatever happens to the extension, and the flat belongs to the buyer from that day. So plan on the usual dates for your cash and CPF refund. See <a href="/insights/hdb-sale-proceeds-when-you-get-the-money.html">when HDB sale proceeds are paid</a>.</p>
<p>That can help if you need the sale money to pay for the next home, then a few weeks to move or renovate. Check the dates carefully. The next home must already be completed, and 3 months is the limit even if the renovation runs over.</p>

<h2 id="if-you-do-not-qualify">If you do not qualify</h2>
<ul>
  <li><strong>Agree a later completion date.</strong> Both sides must confirm the new date to HDB in writing within a week of HDB’s acceptance letter.</li>
  <li><strong>List later.</strong> If your new home is still being built, work back from its completion date with the <a href="/insights/how-long-to-sell-hdb-singapore-2026.html">HDB sale timeline</a>.</li>
  <li><strong>Rent for a few months.</strong> Add the rent and a second move to your budget. See <a href="/rent/">renting between homes</a>.</li>
</ul>

<h2>Official sources and review date</h2>
<p>Checked ${CHECKED} against HDB’s ${link(S.hdbExtension, 'Request for Temporary Extension of Stay')}, its ${link(S.hdbExtensionTerms, 'terms and conditions (PDF)')} and its ${link(S.hdbCompletion, 'resale completion')} page. The suggestions on compensation, persuading a buyer and what to write down are planning advice, not HDB rules, unless we say HDB advises them.</p>`,
    faqs: [
      ['How long can I stay in my HDB flat after selling it?', 'Up to 3 months from the completion date, if you have committed to buy a completed home in Singapore, the buyer agrees and HDB approves. HDB does not allow any extension beyond 3 months. Without approval, you must move out by the completion date.'],
      ['Does the buyer have to agree to an extension of stay?', 'Yes. It is a private arrangement, so the buyer can refuse. If they agree, both of you must declare it in your portions of the resale application.'],
      ['Can I get an extension of stay if I bought a BTO flat or new launch condo?', 'Not while it is still being built. Your next home must be completed, and you must have exercised the option or signed the sale agreement by the time of the resale application.'],
      ['How much does an HDB extension of stay cost?', 'The buyer pays HDB a non-refundable $20 administrative fee, including GST. HDB charges the seller nothing for the request. Any compensation you pay the buyer is agreed privately and cannot be added to the resale price.'],
      ['Can my tenant stay in the flat during the extension?', 'No. Only the sellers and the authorised occupiers in HDB’s records may live there. HDB will withdraw its approval if anyone else does.'],
    ],
  },
  {
    slug: 'hdb-legal-fees-for-sellers',
    title: 'HDB Legal Fees for Sellers: Costs by Price | PropertySG',
    headline: 'HDB legal fees when you sell: what HDB charges and when you need a lawyer',
    breadcrumb: 'HDB legal fees for sellers',
    description: `HDB charges ${money(FEE)} to act for you on a $600,000 sale, plus small add-ons. See the fee at your price and when you must appoint a private solicitor.`,
    category: 'Selling',
    published: PUBLISHED,
    readTime: '5 min read',
    lede: 'HDB can act as your solicitor for a few hundred dollars. If you have a bank loan on the flat, you must appoint a law firm instead.',
    body: `
<div class="callout"><strong>The short answer</strong><p>If HDB acts for you on a $600,000 sale, its transfer fee is <b>${money(FEE)}</b>, including GST. For a 4-room flat with an HDB loan to discharge, HDB’s listed charges come to <b>${money(TOTAL)}</b>, or <b>${money(TOTAL_LEASE_ISSUED)}</b> if the flat’s lease has been issued. If you have a <b>bank loan</b>, you must use a private solicitor, who quotes their own fee. ${link(S.hdbApproval, 'Source: HDB fees')}.</p></div>

<h2 id="fee-by-price">HDB’s legal fee by sale price</h2>
<p>HDB charges for each $100 of the price, or part of $100: 6.75 cents on the first $30,000, 5.40 cents on the next $30,000 and 4.50 cents on the rest. It rounds the result up to the next dollar. The minimum is $21.80.</p>
${table('HDB legal fee for the seller by resale price', ['Resale price', 'HDB’s transfer fee'], [400_000, 500_000, 600_000, 700_000, 800_000, 900_000, 1_000_000].map((price) => [money(price), money(hdbTransferFee(price))]))}
<p>These fees include GST. We worked them out from HDB’s published scale. HDB’s own estimate, which you can get from its website, is the one to rely on.</p>

<h2 id="other-charges">Other charges when you sell</h2>
${table('Other charges when you sell an HDB flat', ['Charge', 'Amount', 'When it applies'], [
    ['Discharging an HDB loan', `${money(DISCHARGE_FEES[0][1])} to ${money(DISCHARGE_FEES.at(-1)[1])}`, 'You still have an HDB loan, whoever acts for you'],
    ['Registering that discharge', money(DISCHARGE_REGISTRATION), 'HDB acts for you, you have an HDB loan to discharge and the flat’s lease has been issued'],
    ['Title search', money(TITLE_SEARCH), 'HDB acts for you'],
    ['Miscellaneous fee', money(MISCELLANEOUS), 'HDB acts for you'],
  ])}
<p>The charge for discharging an HDB loan depends on the flat type:</p>
${table('HDB mortgage discharge fee by flat type', ['Flat type', 'Discharge fee'], DISCHARGE_FEES.map(([type, fee]) => [type, money(fee)]))}

<h2 id="worked-example">Example: a 4-room flat sold for $600,000</h2>
<p>The owners have an HDB loan and appoint HDB. They pay:</p>
<ul>
  <li>${money(FEE)} for the transfer;</li>
  <li>${money(DISCHARGE_4_ROOM)} to discharge the loan;</li>
  <li>${money(TITLE_SEARCH)} for the title search; and</li>
  <li>${money(MISCELLANEOUS)} in miscellaneous fees.</li>
</ul>
<p>That comes to <strong>${money(TOTAL)}</strong>. If the lease has been issued, registering the discharge adds ${money(DISCHARGE_REGISTRATION)} and the total is ${money(TOTAL_LEASE_ISSUED)}. With no loan to discharge, it would be ${money(TOTAL_NO_LOAN)}.</p>
<p>The resale application fee is separate: $80 for a 3-room or bigger flat and $40 for a 1- or 2-room flat. For every other cost, see <a href="/insights/how-to-sell-hdb-flat-singapore.html#selling-costs">what it costs to sell an HDB flat</a>.</p>

<h2 id="private-solicitor">When you must appoint a private solicitor</h2>
<p>You must appoint one if a bank or other financial institution holds your home loan, because the solicitor also has to redeem that loan. Ask your bank which law firms are on its panel.</p>
<p>With an HDB loan, or no loan, you can choose. HDB asks you to say in the resale application whether you are appointing HDB or a private solicitor.</p>
${table('Appointing HDB compared with a private solicitor', ['What changes', 'HDB acts for you', 'Private solicitor'], [
    ['Fee for the sale', 'HDB’s scale above', 'The firm’s own quote'],
    ['Bank loan on the flat', 'Not available', 'Handles the redemption'],
    ['Bank details', 'To HDB within 3 calendar days of submitting your application', 'To your solicitor'],
    ['CPF refund', 'HDB arranges it within 7 to 14 working days of completion', 'Your solicitor arranges it'],
    ['Completion appointment', 'You attend in person at HDB Hub', 'The firm’s representative may attend for you'],
  ])}
<p>Sources: HDB’s ${link(S.hdbApplication, 'application process')} and ${link(S.hdbCompletion, 'resale completion')} pages.</p>

<h2 id="law-firm-quote">What to ask a law firm before you appoint it</h2>
<p>Law firms set their own fees, so compare quotes for the same work. Our <a href="/insights/selling-hdb-after-mop-singapore.html">guide to selling after MOP</a> sets aside $2,500 for budgeting. That is an assumption, not a standard rate. Ask each firm:</p>
<ul>
  <li>Does the quote cover the sale, the loan redemption and the CPF refund?</li>
  <li>Does it include GST and disbursements, such as searches and registration?</li>
  <li>If you are also buying, what is the fee for both?</li>
  <li>Will the fee be taken from the sale proceeds or paid up front?</li>
  <li>When will you receive the cash and the CPF refund?</li>
</ul>
<p>Ask your bank separately about its redemption notice and any lock-in penalty. Those are the bank’s charges, not legal fees.</p>

<h2 id="when-to-pay">When and how you pay HDB</h2>
<p>You pay after endorsing the resale documents on My Flat Dashboard, within the notice period HDB gives you. HDB takes Visa or Mastercard, PayNow from supported banks, and NETS through AXS for payments under $9,999.</p>
<p>Have the money ready. You pay these fees before completion, but <a href="/insights/hdb-sale-proceeds-when-you-get-the-money.html">your sale proceeds arrive</a> after it. HDB grants approval about 2 weeks after both sides have endorsed and paid, and paying late can delay the sale or get it cancelled.</p>

<h2>Official sources and review date</h2>
<p>Checked ${CHECKED} against HDB’s ${link(S.hdbApproval, 'approval of application')}, ${link(S.hdbApplication, 'application process')} and ${link(S.hdbCompletion, 'resale completion')} pages. These are the seller’s charges. The buyer’s are different.</p>`,
    faqs: [
      ['How much are HDB legal fees for selling a flat?', `When HDB acts for you, the transfer fee is ${money(hdbTransferFee(500_000))} on a $500,000 sale, ${money(FEE)} on $600,000 and ${money(hdbTransferFee(800_000))} on $800,000, including GST. You also pay a ${money(TITLE_SEARCH)} title search fee, a ${money(MISCELLANEOUS)} miscellaneous fee and, if you have an HDB loan, a charge for discharging it.`],
      ['Can HDB act as my solicitor if I have a bank loan?', 'No. If a bank or other financial institution holds your loan, you must appoint a private solicitor, who also redeems the loan. Ask your bank which law firms are on its panel.'],
      ['When do I pay HDB’s legal fees as a seller?', 'After you endorse the resale documents on My Flat Dashboard, within the notice period HDB gives you. HDB approves the resale about 2 weeks after both sides have endorsed and paid.'],
      ['Do I pay the buyer’s legal fees when I sell my flat?', 'No. The seller and the buyer each pay for their own solicitor. HDB publishes separate charges for each side.'],
    ],
  },
];
