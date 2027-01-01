#!/usr/bin/env node
// Generates the two short service pages from audit item G5, for the audiences
// that had no page of their own:
//
//   buy/index.html    resale buyers (HDB and private)
//   rent/index.html   tenants
//
// Same template as the seller's guide hub (generate-seller-cluster.mjs), whose
// head, byline and footer helpers are reused. Every rule and figure is one the
// official page in SOURCES states, read on the review date below; the renting
// rules are the ones the landlord guide checked on 15 Nov 2026. Nothing here
// states a fee, a track record or a testimonial: commission is described the
// way the commission guide already describes it (no fixed rate, agreed in
// writing).
//
//   node scripts/generate-buy-rent-pages.mjs          # write
//   node scripts/generate-buy-rent-pages.mjs --check  # fail if any page is stale

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { consentBannerHtml } from './lib/consent-banner.mjs';
import { siteHeaderHtml } from './lib/site-header.mjs';
import { AUTHOR, BYLINE, FOOTER, PUBLISHER, SOURCES as SELLER_SOURCES, esc, headHtml, whatsapp } from './generate-seller-cluster.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
export const reviewed = '16 Nov 2026';

export const SOURCES = {
  ceaBuying: 'https://www.cea.gov.sg/consumers/engaging-a-property-agent/buying-or-selling/',
  hdbHfe: 'https://www.hdb.gov.sg/buying-a-flat/flat-grant-and-loan-eligibility/application-for-an-hdb-flat-eligibility-hfe-letter',
  hdbOtp: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase',
  hdbDashboard: SELLER_SOURCES.hdbDashboard,
  hdbRfv: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase/request-for-value',
  holidays2026: 'https://www.mom.gov.sg/newsroom/press-releases/2025/0616-public-holidays-for-2026',
  holidays2027: 'https://www.mom.gov.sg/newsroom/press-releases/2026/0618-public-holidays-for-2027',
  hdbApplication: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-application/application-process',
  hdbApproval: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-application/approval-of-application',
  hdbFindFlat: 'https://homes.hdb.gov.sg/home/finding-a-flat',
  hdbListingGuide: 'https://file.go.gov.sg/hdb-rfl-buyer-guide.pdf#page=38',
  hdbListings: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/finding-a-resale-flat?anchor=resale-flat',
  cpfLease: 'https://www.cpf.gov.sg/service/article/how-much-cpf-savings-can-i-use-to-buy-a-property-if-its-lease-does-not-cover-the-youngest-buyer-to-age-95',
  cpfUsage: 'https://www.cpf.gov.sg/member/tools-and-services/calculators/cpf-housing-usage',
  hdbCompletion: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-completion',
  irasWhenToPay: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/paying-stamp-duty/when-to-pay-stamp-duty',
  irasStampRates: 'https://www.iras.gov.sg/quick-links/tax-rates/stamp-duty',
  irasLease: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/renting-a-property',
  irasPayer: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/basics-of-stamp-duty-for-property/who-should-pay-stamp-duty/',
  hdbRentEligibility: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/eligibility',
  hdbRentRegulations: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/regulations',
  hdbTenantEligibility: 'https://www.hdb.gov.sg/renting-a-flat/renting-from-open-market/eligibility',
  hdbTenantRules: 'https://www.hdb.gov.sg/renting-a-flat/renting-from-open-market/regulations-for-renting-a-flat-or-a-bedroom-from-open-market',
  hdbBedrooms: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/regulations',
  hdbRoomEligibility: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/eligibility',
  ceaTenant: 'https://www.cea.gov.sg/consumers/transacting-on-your-own/renting-an-hdb-flat-or-bedroom/',
  hdbTenantCheck: 'https://services2.hdb.gov.sg/webapp/BR12AWEnquireTenant/BR12PEnquirer.jsp',
  hdbQuota: 'https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/',
  uraRenting: 'https://www.ura.gov.sg/guidelines/property-and-business-owners/property/renting-property/',
};

const src = (key, text) => `<a href="${SOURCES[key]}" target="_blank" rel="noopener">${text}</a>`;

const DISCLAIMER = 'This page is general information, not legal, tax or financial advice. HDB, URA, IRAS and CPF Board apply the prevailing rules to the facts of your own case; check the official page or ask a lawyer before you commit.';

const PAGE_CSS = `
.article-body ul.sg-links{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:12px}
.article-body ul.sg-links li{margin:0;padding:16px 18px;border:1px solid rgba(11,30,63,.14);border-radius:12px;background:#fff}
.article-body ul.sg-links a{display:inline-block;font-weight:700;margin-bottom:4px}
.article-body ul.sg-links span{display:block;font-size:.93rem;line-height:1.5;color:#4a5872}
@media(min-width:720px){.article-body ul.sg-links{grid-template-columns:1fr 1fr}}
.article-body h2[id]{scroll-margin-top:84px}
html.jt-theme-dark .article-body ul.sg-links li{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.14)}
html.jt-theme-dark .article-body ul.sg-links span{color:#c3cede}`;

const listingFields = (key) => `
    <fieldset>
      <legend>Home ${key}</legend>
      <label for="home-${key}-price">Price (S$)</label>
      <input id="home-${key}-price" inputmode="decimal" type="text" placeholder="Asking price" required>
      <label for="home-${key}-area">Floor area</label>
      <input id="home-${key}-area" inputmode="decimal" type="text" placeholder="Area" required>
      <label for="home-${key}-unit">Area unit</label>
      <select id="home-${key}-unit">
        <option value="sqm">sq m</option>
        <option value="sqft">sq ft</option>
      </select>
    </fieldset>`;

export const PAGES = [
  {
    path: 'buy/index.html',
    pagePath: '/buy/',
    url: 'https://joetay.com/buy/',
    modified: '2027-01-01',
    citations: [SOURCES.ceaBuying, SOURCES.hdbHfe, SOURCES.hdbOtp, SOURCES.hdbRfv, SOURCES.holidays2026, SOURCES.holidays2027, SOURCES.hdbApplication, SOURCES.hdbApproval, SOURCES.hdbCompletion, SOURCES.hdbListings, SOURCES.hdbListingGuide, SOURCES.cpfLease, SOURCES.cpfUsage],
    crumb: 'Buying a home',
    jumps: `<nav class="seller-jumps" aria-label="Buyer tools">
  <a href="#compare-listings">Compare prices</a>
  <a href="/hdb-prices/#resale-budgets">Sales by budget</a>
  <a href="#resale-listings">HDB listings</a>
  <a href="#hdb-option-calculator">OTP dates &amp; fees</a>
</nav>`,
    title: 'Resale HDB and Condo Buyer’s Agent in Singapore | PropertySG',
    headline: 'Buying a resale HDB flat or condo in Singapore',
    description: 'Compare asking prices per square foot, see recent HDB sales and check option deadlines. Joe Tay represents buyers of resale flats and condos in Singapore.',
    lede: 'Joe Tay can act as your buyer’s agent, check asking prices against nearby sales and help you plan an offer.',
    serviceType: 'Buyer’s agent for resale HDB flats and private homes',
    leadType: 'buyer',
    ctaLocation: 'buy_page',
    extraCss: `
html.jt-theme-dark #main .article{background:transparent}
.article:has(.listing-check) .article-header{margin-bottom:24px;padding-bottom:22px}
.article:has(.listing-check) :is(.article-body h2[id],.listing-check input,.listing-check select,.listing-check button,.listing-method summary){scroll-margin-block:100px}
.article-body #compare-listings{margin-bottom:10px;line-height:1.25}
.article-body #compare-listings+p{margin-bottom:16px;line-height:1.55}
.listing-check{container-type:inline-size}
.listing-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.listing-pair fieldset,#listing-answer .listing-pair>div{min-width:0;margin:0;padding:10px 14px 14px;border:1px solid #ccd6df;border-radius:12px}
.listing-pair legend{color:var(--navy);font-weight:700;padding:0 4px}
.listing-check label{display:block;font-size:.9rem;font-weight:600;margin:8px 0 4px}
.listing-check label:first-of-type{margin-top:0}
.listing-check :is(input,select,button){width:100%;min-width:0;min-height:48px;border-radius:10px;font:inherit;font-size:1rem;line-height:1.35;padding:10px}
.listing-check :is(input,select){display:block;color:#102447;background-color:white;border:1px solid #77869a}
.listing-check input::placeholder{color:#5d697a;opacity:1}
.listing-check select{
  appearance:none;padding-right:32px;
  background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
  background-position:right 16px center,right 10px center;background-size:6px 6px;background-repeat:no-repeat
}
@media(forced-colors:active){.listing-check select{appearance:auto;background-image:none}}
.listing-actions{display:flex;align-items:stretch;gap:10px;margin:14px 0}
.listing-actions button{color:#052e22;background:#10b981;font-weight:700;border:1px solid transparent;cursor:pointer}
.listing-actions button:hover{filter:brightness(.96)}
.listing-check #listing-example{color:#0b1e3f;background:#f0f6f3;border-color:#97afa6}
.listing-check [aria-invalid]{border:2px solid #b42318}
.article-body #listing-error{margin:12px 0 0;color:#a62016}
.article-body #listing-error:empty{margin:0}
#listing-answer:not(:empty){margin:14px 0;line-height:1.5;scroll-margin-block:100px}
#listing-answer .listing-pair{margin-top:12px}
#listing-answer .listing-pair>div{background:#f0f6f3;color:#102447;padding-block:12px}
#listing-answer span{display:block;font-size:.9375rem;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#listing-answer span:first-child{font-weight:700}
#listing-answer span+span{margin-top:8px}
#listing-answer b{font-size:1.0625rem;display:block}
.listing-method{margin-bottom:18px;container-type:inline-size}
#listing-help{scroll-margin-block-start:max(160px,9rem)}
#three-room-budget{margin-bottom:10px;scroll-margin-block:100px}
.article-body .budget-example{margin:14px 0 18px;table-layout:fixed;font-variant-numeric:tabular-nums}
.budget-example caption{text-align:left;font-size:.9rem;font-weight:600;margin-bottom:8px}
.article-body .budget-example :is(th,td){padding:9px 6px;line-height:1.35;text-align:center;text-transform:none;letter-spacing:normal;overflow-wrap:anywhere}
.article-body .budget-example th{font-size:.9rem}
.article-body .budget-example th:first-child{text-align:left;width:46%}
.article-body .budget-example tbody th{font-weight:500;background:transparent}
.budget-example tbody tr:last-child{font-weight:700}
@container (max-width:18rem){
  .article-body .budget-example,.budget-example :is(caption,tbody,tr){display:block}
  .budget-example thead{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
  .article-body .budget-example th:first-child{display:block;width:100%;font-weight:700}
  .article-body .budget-example td{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px}
  .budget-example td::before{content:attr(data-town);font-weight:400}
}
.listing-method summary{cursor:pointer;color:#047857;font-weight:600;min-height:44px;padding-block:9px}
.article-body .listing-method p{margin:0 0 12px}
:is(.listing-method summary,.listing-check input,.listing-check select,.listing-check button):focus-visible{outline:3px solid #047857;outline-offset:2px}
html.jt-theme-dark :is(.listing-check legend,.listing-check label){color:#e8ecf3}
html.jt-theme-dark .listing-check :is(fieldset,input,select,#listing-example),html.jt-theme-dark #listing-answer .listing-pair>div{color:#e8ecf3;background-color:#102447;border-color:#93a0b4}
html.jt-theme-dark .listing-check input::placeholder{color:#b9c7dc}
html.jt-theme-dark .listing-check [aria-invalid]{border-color:#ffbab2}
html.jt-theme-dark #listing-error{color:#ffbab2}
html.jt-theme-dark .listing-method summary{color:#6ee7c1}
html.jt-theme-dark :is(.listing-method summary,.listing-check input,.listing-check select,.listing-check button):focus-visible{outline-color:#6ee7c1}
@container(max-width:26rem){
  .listing-pair{gap:8px}
  .listing-pair fieldset,#listing-answer .listing-pair>div{padding-inline:8px}
  .listing-check :is(input,button){padding-inline:6px}
}
@container(max-width:20rem){
  .listing-check button{font-size:.9375rem}
  #listing-answer span{font-size:.875rem}
  #listing-answer b{font-size:.97rem}
}
@container(max-width:16.5rem){
  .listing-pair{grid-template-columns:minmax(0,1fr)}
  .listing-actions{flex-direction:column}
}
@media(max-width:25rem){
  .article:has(.listing-check) .seller-jumps{grid-template-columns:repeat(2,minmax(0,1fr))}
  .article:has(.listing-check) .seller-jumps a{overflow-wrap:anywhere}
}
.article-body #hdb-option-calculator{scroll-margin-top:112px;line-height:1.25;margin-bottom:12px;text-wrap:balance}
.article-body #hdb-option-calculator + p{line-height:1.55;margin-bottom:16px}
.article-body #hdb-option-tool{margin-top:16px}
.otp-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem;margin-top:.5rem}
.otp-fields label{display:block;font-weight:600}
.otp-fields input{display:block;box-sizing:border-box;min-width:0;width:100%;min-height:48px;margin:6px 0;padding:8px 10px;border:1px solid currentColor;border-radius:8px;font:inherit;font-size:1rem;color:inherit;background:transparent}
.otp-fields input:focus-visible{outline:3px solid var(--emerald-aa);outline-offset:3px}
.otp-fields output{display:block;font-weight:600;font-variant-numeric:tabular-nums}
.otp-fields output span{display:block}
.otp-fields #otp-request:not(:empty){margin-bottom:.6rem}
html.jt-theme-dark .otp-fields input{color-scheme:dark;border-color:#93a0b4}
html.jt-theme-dark .otp-fields input:focus-visible{outline-color:#6ee7c1}`,
    whatsappText: 'Hi Joe, I am looking to buy a home and would like you to act for me.',
    body: `
<div class="callout"><strong>Buying an HDB resale flat?</strong><p>You can <a href="#resale-listings">browse listings</a> before your HDB Flat Eligibility (HFE) letter arrives. You need a valid letter before the seller grants you an Option to Purchase (OTP). Already have an OTP? <a href="#hdb-steps">Check how to request the valuation</a>. Buying a <a href="#private">resale condo</a> follows different steps.</p></div>

<h2 id="representation">Who works for you when you buy</h2>
<p>The salesperson advertising a home represents the seller. CEA says an agent cannot collect commission from more than one party in the same transaction, and that doing so is an offence. So the seller’s agent cannot also act for you. Source: ${src('ceaBuying', 'CEA, buying or selling with a property agent')}.</p>
<p>If you appoint Joe, the scope and the fee go into CEA’s prescribed estate agency agreement for the purchase of residential property, signed before viewings start. CEA says there are no fixed commission rates. The <a href="/insights/property-agent-commission-singapore.html">commission guide</a> sets out what to agree.</p>

<h2 id="what-joe-does">What Joe does for a buyer</h2>
<ul>
  <li><strong>Budget first.</strong> Works out the loan, CPF and cash the purchase needs from your HFE letter or bank in-principle approval, including any extra cash needed if HDB values the flat below the price.</li>
  <li><strong>Shortlist.</strong> Searches the towns or projects you name and checks each home against registered sales of the same flat type, storey band and remaining lease.</li>
  <li><strong>Price.</strong> Recommends an offer from those sales, and for an HDB flat, how likely the price is to sit above HDB’s valuation.</li>
  <li><strong>Negotiate.</strong> Deals with the seller’s agent on price, the option terms, the completion date and any items left in the home.</li>
  <li><strong>Paperwork.</strong> Takes you through the Option to Purchase, HDB’s Request for Value, the resale application or your lawyer’s conveyancing, stamp duty and completion.</li>
</ul>

<h2 id="hdb-steps">Buying an HDB resale flat, in order</h2>
<ol>
  <li><strong>Get an HDB Flat Eligibility (HFE) letter.</strong> You need a valid ${src('hdbHfe', 'HFE letter')} before the seller grants you an option and when you submit the resale application. It is valid for 9 months from issue. Allow a month after you submit all documents, or longer around sales exercises.</li>
  <li><strong>Set the budget.</strong> Add up the loan, CPF and grants your HFE letter shows, and keep cash for the option fees and any amount above valuation.</li>
  <li><strong>Price flats from registered sales.</strong> Compare the same flat type nearby, giving most weight to recent sales on a similar storey and lease.</li>
  <li><strong>Take the option.</strong> When the seller grants ${src('hdbOtp', 'HDB’s Option to Purchase')}, pay the agreed Option Fee of $1 to $1,000. You forfeit this fee if you let the option expire.</li>
  <li><strong>By the next working day after the Option Date,</strong> submit the ${src('hdbRfv', 'Request for Value')} if you’re using CPF or a housing loan. Open ${src('hdbDashboard', 'My Flat Dashboard on HDB’s website')} and choose “I am a resale flat buyer”. Upload page 1 of the OTP and pay HDB’s $120 processing fee. A buyer paying entirely in cash can skip this step.</li>
  <li><strong>Confirm your financing.</strong> If a valuation request is required, wait for the <a href="/insights/hdb-valuation-explained.html#hdb-valuation-result">result in My Flat Dashboard</a>. Check <a href="#offer-budget">how much cash you need above valuation</a>. For a bank loan, have a valid Letter of Offer from the bank before exercising.</li>
  <li><strong>Exercise the OTP by the deadline.</strong> All buyers sign the Acceptance on page 8. Deliver the signed OTP to the seller and pay the agreed Option Exercise Fee. The two fees together cannot exceed $5,000 and count towards the price.</li>
  <li><strong>Submit the resale application.</strong> Meet the deadline agreed in Clause 12 of the OTP. Once either side submits, ${src('hdbApplication', 'the other must submit within 7 calendar days')}. Both deadlines apply.</li>
  <li><strong>Prepare for completion.</strong> Endorse the documents and ${src('hdbApproval', 'make the payments HDB requests by its deadline')}. Confirm stamp duty arrangements with HDB or your lawyer. ${src('hdbCompletion', 'Resale completion')} is about 8 weeks after HDB accepts the application.</li>
</ol>

<h2 id="hdb-option-calculator">HDB valuation request and OTP deadlines</h2>
<p>Using CPF or a housing loan? Submit the Request for Value by the <strong>next working day</strong> after the Option Date. The OTP expires at 4pm on the 21st day after that date, Singapore time.</p>
<div class="callout" id="hdb-option-tool" hidden>
  <strong>HDB resale option calculator</strong>
  <div class="otp-fields">
    <div>
      <label for="otp-date">Option Date on your OTP</label>
      <input type="date" id="otp-date" autocomplete="off" aria-describedby="otp-dates">
      <output id="otp-dates" for="otp-date" aria-live="polite" aria-atomic="true"><span id="otp-request"></span><span id="otp-expiry"></span></output>
    </div>
    <div>
      <label for="otp-fee">Option Fee paid (S$)</label>
      <input type="text" inputmode="decimal" id="otp-fee" autocomplete="off" aria-describedby="otp-maximum">
      <output id="otp-maximum" for="otp-fee" aria-live="polite" aria-atomic="true"></output>
    </div>
  </div>
</div>
<script src="/assets/hdb-option.js" defer></script>
<p><strong>Which days count?</strong> Skip weekends and Singapore public holidays for the valuation request. To exercise the OTP, count 21 calendar days, including weekends and public holidays. Waiting for the valuation does not restart the 21 days.</p>
<p><strong>Example.</strong> For an Option Date of 31 December 2026, submit the valuation request by Monday 4 January 2027. New Year’s Day falls on Friday. The OTP expires at 4pm on 21 January 2027.</p>
<p>If you paid S$800 for the option, the maximum exercise fee is S$4,200. The agreed fee can be lower.</p>
<p>The valuation deadline uses the Ministry of Manpower’s ${src('holidays2026', '2026')} and ${src('holidays2027', '2027')} public holidays, including replacement Mondays. Check with HDB if a holiday changes. <a href="/sell/guide/#hdb-valuation-request">See what to upload and where to find your result</a>.</p>
<p>Check the expiry date and agreed fees on your signed OTP. These ${src('hdbOtp', 'HDB option rules')} apply to resale flats. <a href="#private">Private condo options</a> have their own terms.</p>
<p>Selling your current home too? <a href="${whatsapp('Hi Joe, can you help me plan the timing of my sale and HDB resale purchase?')}" target="_blank" rel="noopener" data-cta-location="buy_option_timeline" data-lead-type="hdb_buyer">Ask Joe to check how your sale and purchase dates fit together</a>.</p>

<h2 id="resale-listings">Where can I find HDB flats for sale and check the asking price?</h2>
<p>Open ${src('hdbFindFlat', 'Find a Flat on the HDB Flat Portal')}. Under <strong>Mode of sale</strong>, choose <strong>Resale</strong>. Set your location, flat type and price range. Use <strong>More filters</strong> to narrow the remaining lease and floor range.</p>
<p>You can see the asking price without an HFE letter. With a valid HFE letter, you can ${src('hdbListings', 'contact the seller or their agent through HDB')} to arrange a viewing. See ${src('hdbListingGuide', 'HDB’s buyer guide (PDF, page 38)')}.</p>
<details class="listing-method">
  <summary>What if Find a Flat won’t open?</summary>
  <p id="listing-help">Have one listing? <a href="/neighbour-prices/#block-search">Check sales in the same block</a> using the block number and street. Leave out the unit number.</p>
  <p>If you saved two listings, <a href="#compare-listings">compare their asking prices</a> using the price and floor area of each flat.</p>
  <p>No listing yet? <a href="/hdb-prices/#resale-budgets">Compare towns by budget and lease</a> using past sales. Check current availability with the seller or their agent.</p>
  <p>Want help finding a flat? <a href="${whatsapp('Hi Joe, could you help me shortlist HDB resale flats?')}" target="_blank" rel="noopener" data-cta-location="buy_hdb_shortlist" data-lead-type="hdb_buyer">Ask Joe for a shortlist on WhatsApp</a>. Mention your preferred towns, flat type, budget and move-in month.</p>
</details>
<ol>
  <li><strong>Check which sales fit your budget.</strong> <a href="/hdb-prices/#resale-budgets">Compare towns at your price</a>. Check <a href="#three-room-budget">3-room sales up to S$400,000</a> or look at <a href="/hdb-prices/jurong-west/5-room/">Jurong West 5-room sales</a> at S$600,000 or less by block and remaining lease. For a 4-room flat at S$1 million or less, see <a href="/hdb-prices/queenstown/#4-room">Queenstown sales</a>. These counts show past purchases. Availability changes as sellers list or withdraw homes.</li>
  <li><strong>Compare the block.</strong> Use the block number and street in the <a href="/neighbour-prices/">HDB sold price lookup</a>. Match the flat type, floor area, storey range and lease. Ask what work the flat needs before paying a premium.</li>
  <li><strong>Walk to the station.</strong> For example, compare <a href="/hdb-prices/bukit-panjang/4-room/">Bukit Panjang 4-room sales by LRT station</a>. The guide measures 500 m in a straight line to an exit. Check the actual route from the block for road crossings and shelter.</li>
  <li><strong>Check the remaining lease.</strong> Suppose the youngest buyer is 30. A 60-year lease would last to age 90. A 70-year lease would last to age 100. CPF usage can be ${src('cpfLease', 'prorated if the lease falls short of age 95')}. Check the actual dates for both flats in the ${src('cpfUsage', 'CPF housing usage calculator')}.</li>
</ol>
<h3 id="three-room-budget">Could S$400,000 buy a 3-room HDB flat of at least 70 m²?</h3>
<p>Yes. In 2026, <strong>17 sales in Jurong West and five in Bukit Batok</strong> met both limits even with a 60-year minimum for the remaining lease. For flats under 70 m² with the same price and lease limits, Bukit Batok had 36 sales and Jurong West had none.</p>
<details class="listing-method">
  <summary>Compare sales by price, remaining lease and size</summary>
  <table class="budget-example" role="table">
    <caption>3-room HDB sales, January to December 2026</caption>
    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Apply each limit in turn</th><th scope="col" role="columnheader">Bukit Batok</th><th scope="col" role="columnheader">Jurong West</th></tr></thead>
    <tbody role="rowgroup">
      <tr role="row"><th scope="row" role="rowheader">S$400,000 or less</th><td role="cell" data-town="Bukit Batok">118</td><td role="cell" data-town="Jurong West">194</td></tr>
      <tr role="row"><th scope="row" role="rowheader">Also 60 yrs or more left</th><td role="cell" data-town="Bukit Batok">41</td><td role="cell" data-town="Jurong West">17</td></tr>
      <tr role="row"><th scope="row" role="rowheader">Also 70 m² or more</th><td role="cell" data-town="Bukit Batok">5</td><td role="cell" data-town="Jurong West">17</td></tr>
    </tbody>
  </table>
  <p>Of the flats that met the size and lease limits, 5 of 14 in Bukit Batok and 17 of 25 in Jurong West sold within budget.</p>
  <p>All 17 Jurong West flats measured 73 m². Eleven were on Street 91 and six on Street 92. Of the five in Bukit Batok, three were on Street 34 and one each on Streets 33 and 52.</p>
  <p>Try the same limits on the latest sales in <a href="/hdb-prices/bukit-batok/3-room/#by-size">Bukit Batok</a> or <a href="/hdb-prices/jurong-west/3-room/#by-size">Jurong West</a>. Select “70 or more” in the floor area table. Enter 400k for the maximum price and choose “60 or more” for the lease.</p>
  <p>Would a smaller flat work? <a href="/hdb-prices/bukit-batok/2-room/">Compare 2-room and 3-room flats in Bukit Batok</a> at the same S$400,000 limit.</p>
  <p>The <a href="https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view" rel="noopener">HDB records</a> show approximate floor areas and leases at registration. Check today’s asking price and remaining lease separately.</p>
</details>
<h2 id="compare-listings">Compare two asking prices</h2>
<p>Divide the asking price by the floor area in square feet to get the price per square foot (PSF). For a listing in square metres, multiply the area by about 10.764 first.</p>
<form class="listing-check" aria-label="Compare two asking prices" autocomplete="off" novalidate hidden>
  <div class="listing-pair">${listingFields('A')}${listingFields('B')}
  </div>
  <p id="listing-error" role="alert"></p>
  <div class="listing-actions">
    <button type="submit" aria-controls="listing-answer">Compare prices</button>
    <button type="button" id="listing-example">Use example</button>
  </div>
  <div id="listing-answer" role="status" aria-atomic="true"></div>
</form>
<script type="module" src="/assets/listing-comparison.mjs"></script>
<details class="listing-method">
  <summary>Example and calculation</summary>
  <p>Suppose Home A lists at S$600,000 for 90 sq m and Home B at S$630,000 for 100 sq m. Home A costs S$30,000 less overall, but Home B costs less per sq ft (S$585.29 compared with S$619.35).</p>
  <p>One square foot is 0.09290304 sq m. The comparison uses the stated floor areas and rounds the rates to the nearest cent. It does not account for lease length, floor level or condition.</p>
</details>
<p>Check the asking prices against <a href="/neighbour-prices/#block-search">HDB sales in the block</a> or <a href="/condo-prices/">condo sales by project</a> before deciding on an offer.</p>
<p>Choosing between two flats? <a href="${whatsapp('Hi Joe, can you compare two HDB resale listings against nearby sales? I can share the links.')}" target="_blank" rel="noopener" data-cta-location="buy_compare_listings" data-lead-type="hdb_buyer">Ask Joe to compare the asking prices</a>. Share the listing links, your budget and when you’d like to move.</p>

<h2 id="offer-budget">How much can I offer if I have S$10,000 for COV?</h2>
<p>Suppose you have S$10,000 left for cash over valuation after setting aside your other costs. You’re looking at a flat listed at S$600,000. Try two possible HDB values before you make an offer.</p>
<ul>
  <li><strong>If the value is S$595,000,</strong> an offer of S$600,000 leaves S$5,000 to pay in cash above valuation. That fits your COV budget.</li>
  <li><strong>If the value is S$588,000,</strong> the same offer leaves a S$12,000 gap. An offer of S$598,000 would use the full S$10,000 you set aside.</li>
</ul>
<p>These figures illustrate the risk of a lower valuation. Check your loan, CPF and other cash needs separately. <a href="/insights/hdb-valuation-explained.html#cov-calculator">Try your own price in the HDB cash over valuation calculator</a>.</p>

<p><strong>Comparing asking prices?</strong> Check recent HDB sales in <a href="/hdb-prices/jurong-west/#for-sale">Jurong West for 5-room flats</a>, <a href="/hdb-prices/woodlands/#for-sale">Woodlands</a>, <a href="/hdb-prices/yishun/#for-sale">Yishun</a> or <a href="/hdb-prices/queenstown/#for-sale">Queenstown</a>. You can also <a href="/hdb-prices/">browse all towns</a> or <a href="/calculator/" data-calculator="repayment" data-entry-point="buy_resale" data-cta-location="buy_resale_loan" data-lead-type="hdb_buyer">estimate your monthly home loan payment</a>.</p>

<h2 id="private">Buying a resale condo</h2>
<p>A private purchase runs through lawyers rather than HDB. Price the unit from URA caveats for the same bedroom type in the project. Your bank lends against the lower of the price and its own valuation, so a price above that valuation is paid in cash. For a private sale the option fee, option period and exercise deposit are agreed between buyer and seller. A 1% option fee, a 14-day option and a further 4% on exercise are market conventions, not rules. The <a href="/insights/how-to-sell-condo-singapore.html">condo selling guide</a> follows the same transaction from the seller’s side.</p>

<p>Comparing a resale condo with a new launch near Great World? Check <a href="/condo-prices/d09/#district-projects">District 9 resale transactions by project</a>, then use the <a href="/new-launches/river-modern.html">River Modern layouts and virtual tours</a> to see how much living space your budget buys. Compare units with the same bedroom count and check when you can move in.</p>

<h2 id="guides">Guides for buyers</h2>
<p>Buying space for a business? Check how the block affects your shortlist at <a href="/industrial/tradehub-21/">Tradehub 21</a> or compare ramp and lift access at <a href="/industrial/vertex/">Vertex in Ubi</a>.</p>
<ul class="sg-links">
  <li><a href="/insights/hfe-letter-singapore-guide.html">HFE letter application</a><span>Documents, processing time and the nine-month validity.</span></li>
  <li><a href="/insights/hdb-loan-eligibility-singapore.html">HDB loan eligibility</a><span>Who qualifies for an HDB loan and how much it can be.</span></li>
  <li><a href="/insights/msr-vs-tdsr-singapore.html">MSR vs TDSR</a><span>The two limits on how much of your income can go to the loan.</span></li>
  <li><a href="/insights/hdb-resale-grants-singapore.html">HDB resale grants</a><span>Which CPF housing grants a resale buyer can combine.</span></li>
  <li><a href="/insights/hdb-downpayment-cash-cpf-grants.html">HDB downpayment</a><span>How cash, CPF and grants fit together.</span></li>
  <li><a href="/insights/hdb-valuation-explained.html">HDB valuation and COV</a><span>When HDB values a flat and what cash over valuation means for you.</span></li>
  <li><a href="/neighbour-prices/">Sold prices by block</a><span>Recent registered HDB sales by block and street or postal code.</span></li>
  <li><a href="/condo-prices/">Condo prices by district</a><span>Resale prices per square foot from URA caveats.</span></li>
  <li><a href="/calculator/#hdb-budget">HDB flat budget calculator</a><span>Estimate a flat price from your income, CPF and cash.</span></li>
  <li><a href="/stamp-duty-calculator/">Stamp duty calculator</a><span>Buyer’s Stamp Duty and ABSD on your purchase.</span></li>
  <li><a href="/renovation-loan-calculator/">Renovation loan calculator</a><span>Check the monthly payment and how much of a contractor’s quote you still need to cover.</span></li>
</ul>
<p>Selling a home to fund this one? <a href="/insights/sell-hdb-first-or-buy-condo-first.html">Sell first or buy first</a> sets out the stamp duty, loan and timing consequences of each order.</p>`,
    faqs: [
      ['How do I check an HDB asking price before making an offer?', 'Compare registered sales of the same flat type in the block or street. Check the floor area, storey range, remaining lease and registration month. The asking price can differ from the value HDB determines after the seller grants the Option to Purchase.'],
      ['Why can a more expensive flat have a lower price per square foot?', 'A larger floor area can offset the higher price. For example, S$630,000 for 100 sq m works out to S$585.29 per sq ft, while S$600,000 for 90 sq m works out to S$619.35 per sq ft. Compare recent sales with a similar lease, floor level and condition before making an offer.'],
      ['Do I need my own agent to buy a resale flat?', 'No. You may buy without one. The agent advertising a flat represents the seller, so appoint your own agent only if you want someone negotiating for you, and agree the fee in writing first.'],
      ['Who pays a buyer’s agent?', 'The buyer who appoints them. CEA says an agent cannot collect commission from more than one party in the same transaction, and there are no fixed commission rates.'],
      ['Can I browse HDB resale listings without an HFE letter?', 'Yes. You can browse resale flats on the HDB Flat Portal without an HFE letter. You need a valid letter to use the portal to see a seller’s contact details, book a viewing or appoint an agent.'],
      ['When do I need an HFE letter?', 'You need a valid HFE letter before you obtain an Option to Purchase from an HDB flat seller and when you submit the resale application. It is valid for 9 months from the date of issue.'],
      ['Can I exercise my HDB option while waiting for the valuation?', 'If you’re using CPF or a housing loan, wait for the Request for Value outcome before exercising the OTP. The 21 calendar days run from the Option Date. If you’re borrowing from a bank, you also need its valid Letter of Offer before you exercise.'],
      ['How much is the HDB Option Exercise Fee?', 'The buyer and seller agree the fee in the OTP. Subtract the Option Fee already paid from S$5,000 to find the maximum exercise fee. For example, paying S$800 for the option leaves a maximum of S$4,200. Both fees count towards the purchase price.'],
      ['How long does an HDB resale purchase take?', 'The option runs up to 21 calendar days. After you exercise it, both sides submit the resale application, and HDB says completion is about 8 weeks after it accepts the application.'],
    ],
    reviewLine: `Reviewed ${reviewed} against HDB, CEA and IRAS guidance. Checked CPF lease guidance on 23 Dec 2026 and the resale application and completion steps on 24 Dec 2026. Checked the option and valuation deadlines against HDB and the public holiday calendar on 27 Dec 2026. Checked when buyers need an HFE letter against HDB’s listing guide and eligibility rules on 29 Dec 2026. Checked the 2026 three-room sales against HDB records on 1 Jan 2027.`,
  },
  {
    path: 'rent/index.html',
    pagePath: '/rent/',
    url: 'https://joetay.com/rent/',
    modified: '2027-01-01',
    citations: [SOURCES.hdbTenantEligibility, SOURCES.hdbTenantRules, SOURCES.hdbRoomEligibility, SOURCES.hdbBedrooms, SOURCES.ceaTenant, SOURCES.hdbQuota, SOURCES.hdbRentRegulations, SOURCES.uraRenting, SOURCES.irasLease, SOURCES.irasPayer, SOURCES.irasWhenToPay],
    crumb: 'Renting a home',
    jumps: `<nav class="seller-jumps" aria-label="Tenant checks">
  <a href="#hdb">HDB eligibility</a>
  <a href="#hdb-tenant-check">HDB approval</a>
  <a href="#private">Private homes</a>
  <a href="#agreement">Lease &amp; duty</a>
</nav>`,
    title: 'Singapore Tenant’s Agent & HDB Rental Rules | PropertySG',
    headline: 'Renting a home in Singapore with a tenant’s agent',
    description: 'Renting an HDB flat or room? Check tenant eligibility, quotas and approval. See how Joe Tay helps you shortlist Singapore homes and negotiate a lease.',
    lede: 'Joe Tay can help you shortlist HDB flats and private homes, check rental rules and negotiate your lease.',
    serviceType: 'Tenant’s agent for HDB flats and private homes',
    leadType: 'tenant',
    ctaLocation: 'rent_page',
    whatsappText: 'Hi Joe, I am looking for a home to rent.',
    extraCss: `
.article-body #hdb-tenant-check{scroll-margin-top:112px;text-wrap:balance}
.article-body :is(#hdb,#private,#agreement,#hdb-ownership,#hdb-whole-flat,#hdb-bedroom){scroll-margin-top:112px;text-wrap:balance}
.tenant-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:12px;margin:20px 0}
.article-body .tenant-options>div{border:1px solid #becac7;border-radius:12px;padding:16px;min-width:0;overflow-wrap:anywhere}
.article-body .tenant-options h3{margin:0 0 10px;font-size:1.1rem;line-height:1.35}
.article-body .tenant-options p{margin:0 0 10px;font-size:.96rem;line-height:1.55}
.article-body .tenant-options p:last-child{margin:0}
html.jt-theme-dark .tenant-options>div{border-color:#506783}
.article-body :is(#lease-duty,#hdb-lease-term){scroll-margin-top:96px}
.lease-tool{--lease-line:#b8cdc6;--lease-bg:#f4f9f6;--lease-accent:#075f4b;--lease-result:#fff;--lease-error:#a21d28;margin:20px 0;border:1px solid var(--lease-line);border-radius:14px;background:var(--lease-bg);padding:20px;overflow-wrap:anywhere}
html.jt-theme-dark .lease-tool{--lease-line:#527775;--lease-bg:#0a3040;--lease-accent:#80f1ce;--lease-result:#102447;--lease-error:#fecaca}
.article-body .lease-tool h3{font-size:1.3rem;line-height:1.24;margin:0}
.article-body .lease-tool p{font-size:.94rem;line-height:1.45;margin:6px 0 0}
.lease-tool label{display:block;font-size:.98rem;font-weight:700;line-height:1.4;margin:14px 0 5px}
.lease-tool input,.lease-tool button{box-sizing:border-box;width:100%;min-height:46px;padding:10px 12px;border-radius:9px;font:inherit;font-size:1rem;line-height:1.4}
.lease-tool input{color:inherit;background:var(--lease-result);border:1px solid var(--lease-line)}
.lease-tool button{background:#07654f;color:#fff;cursor:pointer;font-weight:700;border:0;margin-top:16px}
.lease-tool button:hover{background:#05523f}
.lease-tool :is(input,button,[tabindex]){scroll-margin-block:100px}
.lease-tool :focus-visible{outline:3px solid var(--lease-accent);outline-offset:3px}
.lease-tool [aria-invalid="true"]{border-color:var(--lease-error)}
.lease-tool #lease-error{color:var(--lease-error);font-weight:700}
.lease-tool #lease-error:empty{display:none}
.lease-tool #lease-months-hint,.lease-tool #lease-summary{color:var(--lease-accent);font-weight:700}
.lease-tool #lease-result{margin-top:16px;background:var(--lease-result);border:1px solid var(--lease-line);border-radius:10px;padding:14px}
.lease-tool #lease-summary{display:block;font-size:1.15rem;line-height:1.35;font-variant-numeric:tabular-nums}
@media(max-width:600px){.lease-tool{padding:14px}.lease-tool label{margin-top:10px}}
`,
    body: `
<div class="callout"><strong>The short answer</strong><p>The minimum stay is 6 months for an HDB flat or bedroom and 3 consecutive months for a private home. Check <a href="#hdb-lease-term">how long HDB approval lasts</a> and <a href="#hdb-tenant-check">your registration</a> before moving in.</p><p>For a new lease, the higher of agreed and market rent determines stamp duty. <a href="#lease-duty">Check your lease term and stamp duty</a>.</p></div>

<h2 id="representation">Who works for you when you rent</h2>
<p>The agent advertising a rental normally represents the landlord. An agent can collect commission from only one party in the same transaction, so if you want someone negotiating for you, appoint your own tenant’s agent. The party who appoints the agent pays them. There is no fixed rate; Joe quotes rental work case by case and agrees it in writing before viewings start.</p>

<h2 id="what-joe-does">What Joe does for a tenant</h2>
<ul>
  <li><strong>Shortlist.</strong> Finds homes in your budget and area, using recent rents for the same flat or unit type to tell you what is fair.</li>
  <li><strong>Check the rules.</strong> For an HDB flat, confirms the owner may rent it out and that you, and everyone moving in with you, fit HDB’s tenant and quota rules. For a condo, checks the occupancy cap.</li>
  <li><strong>Viewings and offer.</strong> Arranges viewings, then negotiates the rent, term, deposit, repairs and early-termination terms with the landlord’s agent.</li>
  <li><strong>Tenancy agreement.</strong> Goes through the agreement with you before you sign, gets it stamped on time and records the condition of the home at handover.</li>
</ul>

<h2 id="hdb">HDB rental eligibility for tenants</h2>
<p>Singapore citizens, permanent residents and eligible pass holders living legally in Singapore can apply to rent a <a href="#hdb-whole-flat">whole flat</a> or <a href="#hdb-bedroom">bedroom</a> from an HDB owner. Tourists cannot. Each tenant must rent for at least 6 months. <a href="#hdb-tenant-check">Check HDB approval</a> before you move in.</p>
<p>Already an HDB tenant or homeowner? <a href="#hdb-ownership">Check how that affects your eligibility</a> before you sign.</p>
<p><strong>Check your pass expiry.</strong> Your pass must have at least 6 months left on the owner’s application date. HDB lists the Employment Pass, S Pass, Work Permit, Student Pass, Dependant Pass and Long-Term Social Visit Pass.</p>
<h3 id="hdb-lease-term">Can I rent an HDB flat or bedroom for three years?</h3>
<p>Yes, if all tenants are Singaporean or Malaysian and HDB approves the full term. If any tenant is neither, including a non-Malaysian Singapore permanent resident, the maximum is two years per approval. In both cases each tenant must rent for at least six months.</p>
<p>The approval letter gives the actual dates. The owner must reapply for a renewal. Compare ${src('hdbTenantRules', 'HDB’s rental periods')} or <a href="#lease-duty">check your lease length and duty</a>.</p>
<div class="tenant-options">
  <div>
    <h3 id="hdb-whole-flat">Renting a whole flat</h3>
    <p><strong>Quota.</strong> If any tenant is neither Singaporean nor Malaysian, including a non-Malaysian permanent resident, use ${src('hdbQuota', 'HDB’s rental quota checker')} in the month the owner applies to HDB. Check again if the month changes.</p>
    <p><strong>Work Permits.</strong> In the construction, manufacturing, marine and process sectors, only Malaysian Work Permit holders can rent a whole flat.</p>
    <p><strong>Headcount.</strong> The usual limits are 4 tenants in a 1-room or 2-room flat, 6 in a 3-room flat and 8 in a larger flat through 31 December 2028. The limit does not apply if all tenants belong to one family.</p>
  </div>
  <div>
    <h3 id="hdb-bedroom">Renting a bedroom</h3>
    <p><strong>Quota.</strong> The non-citizen rental quota does not apply to bedrooms. The owner and authorised occupiers must continue living in the flat.</p>
    <p><strong>Work Permits.</strong> Construction, marine and process workers on Work Permits must be Malaysian. For manufacturing workers, this rule applies only to a whole flat.</p>
    <p><strong>Headcount.</strong> ${src('hdbRoomEligibility', 'HDB allows bedroom rentals')} in 3-room flats (6 people) and larger flats (8 people through 31 December 2028). Count everyone living there, including owners, authorised occupiers and family members.</p>
  </div>
</div>
<p><strong>Does your lease run into 2029?</strong> For a rental extending beyond 31 December 2028, the limit of 8 drops to 6 in a 4-room or larger flat. See ${src('hdbTenantRules', 'HDB’s rental limits')} and ${src('hdbBedrooms', 'bedroom rules')}, or <a href="/insights/renting-out-hdb-condo-singapore.html#hdb-rental-limits">check how many people can stay</a> by flat size and lease end date.</p>
<h3 id="hdb-ownership">What if I already rent or own a home?</h3>
<p>If you are an HDB public rental tenant or own another HDB flat, you generally cannot rent from an HDB owner. ${src('hdbTenantEligibility', 'HDB’s tenant eligibility rules')} list two exceptions.</p>
<ul>
  <li>After divorce or legal separation, only one party can rent an HDB flat from another owner.</li>
  <li>If you qualify to rent out your entire HDB flat, you must rent it out within one month of renting another HDB flat.</li>
</ul>
<p>You cannot rent an HDB flat or bedroom if you own an executive condominium that has yet to meet its five-year minimum occupation period. Check your circumstances against the ${src('ceaTenant', 'Council for Estate Agencies’ tenant guide')} before signing.</p>
<h3>Does the HDB rental quota apply to my household?</h3>
<p>For whole flats, the non-citizen limits are 8% for the neighbourhood and 11% for the block. The quota does not apply if the family includes at least one Singaporean and all unrelated tenants are Singaporean or Malaysian. See <a href="/insights/renting-out-hdb-condo-singapore.html#hdb-rental-quota">how the check works for friends sharing a flat</a>.</p>
<p>Check HDB’s ${src('hdbRentEligibility', 'eligibility criteria for renting out a flat')} and ${src('hdbRentRegulations', 'regulations for flat owners')}.</p>

<h2 id="hdb-tenant-check">How do I check if I’m registered as an HDB tenant?</h2>
<p>Use ${src('hdbTenantCheck', 'HDB’s Enquiry on Authorised Tenants')} and sign in with Singpass. HDB updates tenant details within 2 days of rental approval. This applies to both whole flats and bedrooms.</p>
<ul>
  <li><strong>Before signing for a whole flat,</strong> ask the owner for HDB’s confirmation that they can rent it out. This shows the owner’s eligibility.</li>
  <li><strong>Before moving in,</strong> ask to see HDB’s approval letter for your tenancy. Only authorised tenants may move in.</li>
  <li><strong>If your name is missing,</strong> ask the owner to check with HDB and show you the <a href="/insights/renting-out-hdb-condo-singapore.html#hdb-tenant-list">registered tenant list from MyHDB Page</a>.</li>
</ul>
<p>See ${src('hdbTenantEligibility', 'HDB’s checks for tenants')} for the approval and registration steps.</p>

<h2 id="private">Renting a condo or private home</h2>
<p>No government approval is needed, but URA’s rules apply. Every occupant must stay at least three consecutive months. A home smaller than 90 square metres may house up to six unrelated persons; a larger home registered with URA may house up to eight until 31 December 2028. The development’s by-laws also bind you, for example on move-in and renovation hours. Source: ${src('uraRenting', 'URA, renting property')}.</p>

<h2 id="agreement">The tenancy agreement and stamp duty</h2>
<p>For an HDB rental, see the ${src('ceaTenant', 'CEA tenant checklist and sample tenancy agreement')} in steps 2 and 3. The template is optional. HDB recommends making the agreement conditional on the owner getting approval to rent out the flat or bedroom.</p>
<p>The agreement should state the rent, term, deposit, repairs and any early exit terms. The tenant pays stamp duty unless the agreement says otherwise. If signed in Singapore, pay within 14 days of signing. If signed overseas, pay within 30 days of receiving the agreement in Singapore. Check ${src('irasPayer', 'who pays')} and ${src('irasWhenToPay', 'when to pay')} with IRAS.</p>
<section class="lease-tool" aria-labelledby="lease-duty">
  <h3 id="lease-duty">Lease stamp duty calculator</h3>
  <p>For a new residential lease with fixed monthly rent. Your figures stay in this browser.</p>
  <form id="lease-form" hidden novalidate autocomplete="off" aria-labelledby="lease-duty">
    <label for="lease-months">Lease length in months</label>
    <input id="lease-months" type="text" inputmode="numeric" required aria-describedby="lease-months-hint">
    <p id="lease-months-hint" role="status" aria-atomic="true"></p>
    <label for="lease-rent">Agreed monthly rent (S$)</label>
    <input id="lease-rent" type="text" inputmode="decimal" required aria-describedby="lease-rent-hint">
    <p id="lease-rent-hint">Include monthly charges such as furniture, maintenance and service fees. Exclude GST.</p>
    <label for="lease-market">Monthly market rent (S$, optional)</label>
    <input id="lease-market" type="text" inputmode="decimal" aria-describedby="lease-market-hint">
    <p id="lease-market-hint">Use the same basis. If blank, we assume market rent is no higher.</p>
    <button type="submit">Calculate lease duty</button>
    <p id="lease-error" role="alert"></p>
    <div id="lease-result" tabindex="-1" aria-labelledby="lease-summary" aria-describedby="lease-explanation" role="group" hidden>
      <strong id="lease-summary"></strong>
      <p id="lease-explanation"></p>
      <p>Renting an HDB flat or room? <a href="#hdb-tenant-check">Check approval before moving in</a>.</p>
    </div>
  </form>
  <p>For changing rent, a premium or a lease variation, check ${src('irasLease', 'IRAS’s lease duty examples')}.</p>
</section>
<script type="module" src="/assets/lease-duty.mjs"></script>
<p><strong>How does IRAS calculate lease duty?</strong> Use the higher of the agreed rent and market rent, including charges such as furniture and service fees but excluding GST. If average annual rent is $1,000 or less, the lease is exempt. Otherwise, for a lease of up to four years, duty is 0.4% of the total rent. For longer or indefinite leases use 0.4% of four times the average annual rent. Round down to the nearest dollar, with a $1 minimum when duty applies. See ${src('irasStampRates', 'IRAS stamp duty rates')}.</p>
<div class="callout"><strong>How much is stamp duty on a two-year lease at $3,400 a month?</strong>
<p>If market rent is no higher and there are no extra charges, the rent comes to $81,600. Lease duty is 0.4% × $81,600 = $326, rounded down to the nearest dollar.</p>
<p>If market rent is $3,600 a month, use $3,600 × 24 = $86,400 instead. The duty is <strong>$345</strong> after rounding.</p></div>

<h2 id="guides">Useful for tenants</h2>
<p>Renting a workspace? Compare the monthly cost of two quotes, including fit-out, at <a href="/industrial/tradehub-21/#compare">Tradehub 21</a> or <a href="/industrial/vertex/#compare">Vertex in Ubi</a>.</p>
<ul class="sg-links">
  <li><a href="/insights/singapore-rental-market-3q-2026.html#hdb-median-rents-by-town">HDB rents by town in 3Q 2026</a><span>Compare monthly rents by flat type in 25 towns.</span></li>
  <li><a href="/insights/renting-out-hdb-condo-singapore.html">The rules from the landlord’s side</a><span>Approval, minimum periods, occupancy caps, stamp duty and tax.</span></li>
  <li><a href="/faq/">Selling and renting FAQ</a><span>Short answers to the questions owners and tenants ask most.</span></li>
  <li><a href="/glossary/">Property glossary</a><span>Terms such as OTP, MOP and COV explained.</span></li>
</ul>
<p>Own the home and want to let it? See <a href="/rent-out/">renting out with Joe</a>.</p>`,
    faqs: [
      ['Do tenants pay agent commission in Singapore?', 'Only if they appoint their own agent. The agent advertising a rental normally represents the landlord, and an agent can collect commission from only one party in the same transaction. There is no fixed rate.'],
      ['What is the minimum rental period?', 'At least 6 months per tenant for a whole HDB flat or bedroom, and at least three consecutive months for a private home. For HDB rentals, one approval can cover up to three years if all tenants are Singaporean or Malaysian, or up to two years otherwise.'],
      ['Can I rent an HDB bedroom if the owner lives elsewhere?', 'No. The owner and authorised occupiers must keep living in the flat during the bedroom rental. The flat must be a 3-room or larger flat, and the owner needs HDB approval before you move in.'],
      ['Who pays the stamp duty on a tenancy agreement?', 'The tenant pays unless the agreement says otherwise. IRAS uses the higher of agreed rent and market rent. If the agreement is signed in Singapore, pay within 14 days of signing. If signed overseas, pay within 30 days of receiving it in Singapore.'],
      ['Can a foreigner rent a whole HDB flat?', 'Yes, if the tenant meets HDB’s eligibility rules and the owner obtains approval. A foreign tenant who is not a permanent resident needs an eligible pass valid for at least 6 months when the owner applies. Work Permit sector rules and the non-citizen quota may also apply. Tourists cannot rent an HDB flat.'],
    ],
    reviewLine: `Reviewed ${reviewed}. On 30 Dec 2026 we checked lease duty, payment deadlines and rental periods against IRAS, HDB and URA. On 29 Dec 2026 we checked tenant eligibility and bedroom rules against HDB and CEA guidance. We checked rental approval and tenant registration on 28 Dec and household exceptions in HDB’s rental quota checker on 24 Dec 2026. The other rental rules were checked in November 2026.`,
  },
];

export function servicePage(page) {
  const faqHtml = page.faqs.map(([question, answer]) => `<h3>${esc(question)}</h3>\n<p>${esc(answer)}</p>`).join('\n');
  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'WebPage', name: page.headline, description: page.description,
      url: page.url, inLanguage: 'en-SG', author: AUTHOR, publisher: PUBLISHER,
      ...(page.modified ? { dateModified: page.modified } : {}),
      ...(page.citations ? { citation: page.citations } : {}),
    },
    {
      '@context': 'https://schema.org', '@type': 'Service', name: page.headline, serviceType: page.serviceType,
      url: page.url, provider: PUBLISHER, areaServed: { '@type': 'Country', name: 'Singapore' },
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
        { '@type': 'ListItem', position: 2, name: page.crumb, item: page.url },
      ],
    },
    {
      '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: page.faqs.map(([name, text]) => ({
        '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text },
      })),
    },
  ];
  return `${headHtml({
    title: page.title, description: page.description, url: page.url, ogType: 'website', ogTitle: page.headline,
    schemas, stylesheet: '/insights/blog.css', extraCss: PAGE_CSS + (page.extraCss || ''),
  })}
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath: page.pagePath })}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><span aria-current="page">${esc(page.crumb)}</span></div>
<header class="article-header">
<h1 id="article-title">${esc(page.headline)}</h1><p class="article-lede">${esc(page.lede)}</p>
${page.jumps ? page.jumps + '\n' : ''}${BYLINE}</header>
<section class="article-body" aria-labelledby="article-title">
${page.body}
<h2 id="questions">Common questions</h2>
${faqHtml}
<p><em>${esc(page.reviewLine)}</em></p>
<div class="callout"><strong>Important</strong><p>${page.disclaimer ? esc(page.disclaimer) : DISCLAIMER}</p></div>
<div class="article-cta">
  <h3>${esc(page.contactTitle || 'Want Joe to act for you?')}</h3>
  <p>${esc(page.contactIntro || 'Tell Joe what you are looking for, where and your budget. He will reply on WhatsApp with what the search involves and how he works.')}</p>
  <div class="article-cta-actions">
    <a href="${whatsapp(page.whatsappText)}" target="_blank" rel="noopener" data-cta-location="${page.ctaLocation}" data-lead-type="${page.leadType}">WhatsApp Joe →</a>
    <a class="article-cta-secondary" href="tel:+6581881488" data-cta-location="${page.ctaLocation}" data-lead-type="${page.leadType}">Call +65 8188 1488</a>
  </div>
</div>
</section></article></main>
${FOOTER}
<script src="/assets/conversion-tracking.js" defer></script>
${consentBannerHtml()}
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let changed = 0;
  for (const page of PAGES) {
    const file = path.join(ROOT, page.path);
    const output = servicePage(page);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (current === output) continue;
    if (checkOnly) {
      console.error(`::error file=${page.path}::generated service page is stale — run: node scripts/generate-buy-rent-pages.mjs`);
      process.exitCode = 1;
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, output);
      changed += 1;
    }
  }
  if (!process.exitCode) console.log(checkOnly ? `Buy and rent pages are current — ${PAGES.length} pages` : `Buy and rent pages: ${changed} page(s) written`);
}
