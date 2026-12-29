// One single-question guide for HDB sellers, rendered by
// generate-seller-cluster.mjs as insights/hdb-intent-to-sell.html.
//
// Every rule was read on 29 Dec 2026 from the HDB page or PDF linked beside
// it. Anything HDB does not state is worded as advice, or the guide says HDB
// does not state it. The example dates are computed below, not typed.

import { SALE_SOURCES as S, link, table } from './hdb-sale-proceeds.mjs';

export const INTENT_SOURCES = {
  dashboard: 'https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard',
  optionNotes: 'https://www.hdb.gov.sg/-/media/managing-my-home/selling-a-flat/process-for-selling-a-flat/option-to-purchase/OTP-Important-Notes.pdf',
  listingGuide: 'https://file.go.gov.sg/hdb-rfl-seller-guide.pdf',
};

const PUBLISHED = '2026-12-29';
const CHECKED = '29 Dec 2026';

export const INTENT_EXAMPLE = { registered: '2027-01-04', wait: 7, option: '2027-03-01', optionDays: 21 };

/** An ISO date moved forward by a number of calendar days. */
export function daysAfter(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** HDB shows the exact expiry date, so the example gives only the month, 12 months on. */
const expiryMonth = (iso) => new Date(`${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const E = INTENT_EXAMPLE;

export const INTENT_TO_SELL_ARTICLE = {
  slug: 'hdb-intent-to-sell',
  title: 'HDB Intent to Sell: Validity & How to Register | PropertySG',
  headline: 'HDB Intent to Sell: how to register and how long it lasts',
  breadcrumb: 'HDB Intent to Sell',
  description: 'An HDB Intent to Sell is free and lasts 12 months. Register with Singpass, wait at least 7 days before granting an OTP, and see what to do if it expires.',
  category: 'Selling',
  published: PUBLISHED,
  readTime: '5 min read',
  lede: 'Registering an Intent to Sell is the first formal step in selling an HDB flat. It is quick, but the dates matter.',
  body: `
<div class="callout"><strong>The short answer</strong><p>An Intent to Sell is valid for <b>12 months</b>. One owner registers it on HDB’s My Flat Dashboard with Singpass, and it is <b>free</b>. You must then wait <b>at least 7 days</b> before granting an Option to Purchase (OTP). It must still be valid when you grant the OTP and when you submit the resale application.</p></div>

<h2 id="what-it-is">What an Intent to Sell is</h2>
<p>It tells HDB that you plan to sell, and HDB does a first check on whether you can. It is not HDB’s approval of the sale. HDB decides that after you and the buyer submit the resale application.</p>
<p>It is also not an advertisement. Listing the flat for sale is a separate step.</p>
<p>Source: HDB’s ${link(S.hdbIntent, 'Intent to Sell')} page.</p>

<h2 id="before-you-register">Check these before you register</h2>
<ul>
  <li><strong>Your Minimum Occupation Period.</strong> Confirm that you can sell. See <a href="/insights/selling-hdb-after-mop-singapore.html">when your MOP ends</a>.</li>
  <li><strong>Divorce or an owner’s estate.</strong> HDB asks owners to settle these matters before registering.</li>
  <li><strong>Your details.</strong> You cannot change them after you register. They should match what you later put in the resale application.</li>
  <li><strong>Your bank account.</strong> If HDB will act for you in the sale, you need a DBS/POSB, OCBC or UOB account. If you appoint a solicitor, give them your bank details instead.</li>
</ul>

<h2 id="how-to-register">How to register an Intent to Sell</h2>
<ol>
  <li>Open HDB’s ${link(INTENT_SOURCES.dashboard, 'My Flat Dashboard')} and choose <strong>I am a seller</strong>.</li>
  <li>Log in with Singpass.</li>
  <li>Fill in the Intent to Sell and check every detail before you submit it.</li>
  <li>Write down two dates: the first day you may grant an OTP, and the day the Intent to Sell expires.</li>
</ol>
<p>An owner must register personally, even if an agent is handling the sale. If the flat has several owners, one can register for everyone.</p>

<h2 id="after-you-register">What HDB shows you after you register</h2>
${table('What HDB shows a seller after registering an Intent to Sell', ['What you get', 'Why it matters'], [
    ['HDB’s OTP form', 'You must use this form. Print one copy only, because each has its own serial number'],
    ['Estimated sale proceeds', 'Shows roughly what is left after your loan and CPF refund'],
    ['Ethnic and SPR quota for your block', 'May limit which buyers can buy your flat'],
    ['Upgrading status and billing', 'Shows any upgrading cost you may still owe'],
    ['Recent prices nearby', 'A starting point for your asking price'],
    ['Resale levy, if you owe one', 'Affects your budget for the next home'],
  ])}
<p>Check the quota before you market the flat, because it can change. Then compare <a href="/neighbour-prices/">recent sales in your block</a> before you set a price.</p>

<h2 id="seven-day-wait">The 7-day wait before you grant an OTP</h2>
<p>The wait applies to granting the OTP. During it, you can already <a href="/insights/how-to-sell-hdb-flat-singapore.html#set-price">work out your price</a> and prepare the flat. With a valid Intent to Sell you can also use HDB’s Resale Flat Listing service.</p>
${table('Example dates for an Intent to Sell', ['Step', 'Example date'], [
    ['You register', day(E.registered)],
    ['Earliest date to grant an OTP', `${day(daysAfter(E.registered, E.wait))}, or a later date if HDB shows one`],
    ['You grant an OTP', day(E.option)],
    ['The OTP expires', `4pm on ${day(daysAfter(E.option, E.optionDays))}`],
    ['The Intent to Sell expires', `${expiryMonth(E.registered)}. Use the exact date HDB shows you`],
  ])}
<p><strong>Do not grant the OTP early.</strong> HDB says it will not accept the resale application if the Intent to Sell timeline was not followed. The buyer must also hold a valid HDB Flat Eligibility (HFE) letter before you grant it.</p>
<p>Use our <a href="/insights/how-to-sell-hdb-flat-singapore.html#intent-to-sell">7-day date checker</a> for your own dates. Sources: HDB’s ${link(INTENT_SOURCES.optionNotes, 'Important Notes for the OTP (PDF, 1 Dec 2026)')} and ${link(S.hdbOption, 'Option to Purchase')} page.</p>

<h2 id="expiry">What happens if your Intent to Sell expires</h2>
<p>You can register another one. Until you do, you cannot grant an OTP or submit a resale application. Your listing on HDB’s Resale Flat Listing service, your appointed salespersons and your viewing appointments there are removed.</p>
<p>Leave room for the new registration. Because it must be made at least 7 days before you grant an OTP, register again before you have a buyer waiting.</p>
<p><strong>Selling close to the expiry date?</strong> Granting the OTP in time is not enough. The buyer has up to 21 days to exercise it, and the resale application comes after that. If your Intent to Sell could run out in between, ask HDB what to do before you grant the OTP.</p>
<p>Source: HDB’s ${link(INTENT_SOURCES.listingGuide, 'listing guide for sellers (PDF)')}.</p>

<h2 id="change-or-cancel">Can you change or cancel it?</h2>
<p>You cannot edit an Intent to Sell. To correct a mistake, cancel it and register a new one. HDB warns that wrong information can stop you from moving to the next step, or lead it to reject the resale application.</p>
<p>Allow at least 7 days between the new registration and your OTP. Fix mistakes before you agree on dates with a buyer.</p>

<h2 id="intent-to-buy">Is there an Intent to Buy for buyers?</h2>
<p>Not any more. Since 9 May 2023, buyers apply for an HFE letter instead. See our <a href="/insights/hfe-letter-singapore-guide.html">HFE letter guide</a>.</p>

<h2>What to do next</h2>
<p>Follow the <a href="/insights/how-to-sell-hdb-flat-singapore.html">full steps to sell an HDB flat</a>, or see <a href="/insights/how-long-to-sell-hdb-singapore-2026.html">how long a sale takes</a> and plan back from your moving date.</p>

<h2>Official sources and review date</h2>
<p>Checked ${CHECKED} against HDB’s ${link(S.hdbIntent, 'Intent to Sell')} and ${link(S.hdbOption, 'Option to Purchase')} pages, its ${link(INTENT_SOURCES.optionNotes, 'OTP notes')} and its ${link(INTENT_SOURCES.listingGuide, 'listing guide')}. Registering again before you have a buyer waiting is our advice, not an HDB rule.</p>`,
  faqs: [
    ['How long is an HDB Intent to Sell valid for?', 'It is valid for 12 months. It must still be valid when you grant the Option to Purchase and when you submit the resale application.'],
    ['How do I register an Intent to Sell for my HDB flat?', 'Log in to HDB’s My Flat Dashboard with Singpass as a seller and submit the form. It is free. One owner can register for all the owners.'],
    ['Can my agent register the Intent to Sell for me?', 'No. An owner must register it personally, even if an agent is handling the sale.'],
    ['Can I grant an OTP before the 7 days are up?', 'No. You must register at least 7 days before you grant an Option to Purchase. HDB says it will not accept the resale application if this timeline was not followed.'],
    ['Can I renew an Intent to Sell after it expires?', 'You register a new one on My Flat Dashboard. Do it at least 7 days before you plan to grant an Option to Purchase.'],
  ],
};
