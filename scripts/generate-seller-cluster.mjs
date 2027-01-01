#!/usr/bin/env node
// Generates the seller and landlord guides added after the November 2026 audit
// (A4, G3, G4) and the seller's guide hub that orders every selling guide:
//
//   insights/seller-stamp-duty-singapore.html
//   insights/how-to-sell-condo-singapore.html
//   insights/renting-out-hdb-condo-singapore.html
//   insights/hdb-sale-proceeds-when-you-get-the-money.html (content/hdb-sale-proceeds.mjs)
//   insights/hdb-temporary-extension-of-stay-sellers.html (content/hdb-seller-questions.mjs)
//   insights/hdb-legal-fees-for-sellers.html (content/hdb-seller-questions.mjs)
//   insights/hdb-intent-to-sell.html (content/hdb-intent-to-sell.mjs)
//   sell/guide/index.html
//
// Same shape as generate-hdb-grants-cluster.mjs. Every rule and rate below was
// read from the official page named in SOURCES on the review date; nothing is
// taken from third-party summaries. Market conventions that no agency sets
// (option fee, option period, completion time for private sales) are labelled
// as conventions in the copy.
//
//   node scripts/generate-seller-cluster.mjs          # write
//   node scripts/generate-seller-cluster.mjs --check  # fail if any page is stale

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { consentBannerHtml } from './lib/consent-banner.mjs';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { mobileHeaderAssetsHtml } from './lib/mobile-header.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { ANSWER_LINK_SCRIPT, injectToc } from './lib/article-toc.mjs';
import { injectCover, loadCover } from './lib/article-covers.mjs';
import { guideEndCtaHtml } from './lib/guide-cta.mjs';
import { SALE_PROCEEDS_ARTICLE, SALE_SOURCES } from './content/hdb-sale-proceeds.mjs';
import { SELLER_QUESTION_ARTICLES } from './content/hdb-seller-questions.mjs';
import { INTENT_TO_SELL_ARTICLE } from './content/hdb-intent-to-sell.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
export const published = '2026-11-15';
export const reviewed = '15 Nov 2026';

function visibleDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

export const SOURCES = {
  irasSsd: "https://www.iras.gov.sg/taxes/stamp-duty/for-property/selling-or-disposing-property/seller's-stamp-duty-(ssd)-for-residential-property",
  irasStampRates: 'https://www.iras.gov.sg/quick-links/tax-rates/stamp-duty',
  irasStampTiming: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/basics-of-stamp-duty-for-property/learning-the-basics-for-properties',
  irasLease: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/renting-a-property',
  irasPayer: 'https://www.iras.gov.sg/taxes/stamp-duty/for-property/basics-of-stamp-duty-for-property/who-should-pay-stamp-duty/',
  irasRentalIncome: 'https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/what-is-taxable-what-is-not/income-from-property-rented-out',
  uraRenting: 'https://www.ura.gov.sg/guidelines/property-and-business-owners/property/renting-property/',
  hdbRentEligibility: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/eligibility',
  hdbRentRegulations: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/regulations',
  hdbRentApply: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/application-process',
  myHdb: 'https://www.hdb.gov.sg/myhdb-page',
  hdbRoomApply: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/application-process',
  hdbDashboard: 'https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard',
  hdbRequestChecklist: 'https://ask.gov.sg/hdb/questions/clos8228d007a5u0x23xzt0bh',
  hdbQuota: 'https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/',
  hdbResaleQuota: 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-planning/eip-and-spr-quota',
  hdbRoomEligibility: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/eligibility',
  hdbRoomRegulations: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/regulations',
  hdbEcConditions: 'https://www.hdb.gov.sg/buying-a-flat/executive-condominiums/conditions-after-buying-an-ec',
  hdbRentBedrooms: 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms',
  ceaPrivate: 'https://www.cea.gov.sg/consumers/transacting-on-your-own/buying-or-selling-a-private-residential-property/',
  ceaFees: 'https://www.cea.gov.sg/consumers/engaging-a-property-agent/what-to-take-note-of-when-engaging-a-property-agent/',
  ceaEngaging: 'https://www.cea.gov.sg/consumers/engaging-a-property-agent/buying-or-selling/',
  ...SALE_SOURCES,
};

const DISCLAIMER = 'This guide is general education, not legal, tax or financial advice. IRAS, HDB, URA and CPF Board apply the prevailing rules to the facts of your own case; check the official page or ask a conveyancing lawyer before you commit.';

export const ARTICLES = [
  {
    slug: 'seller-stamp-duty-singapore',
    title: 'Seller’s Stamp Duty Singapore: SSD Calculator | PropertySG',
    headline: 'Seller’s Stamp Duty in Singapore: rates and calculator',
    description: 'Enter your purchase date to see when Seller’s Stamp Duty ends in Singapore. Check the 3- or 4-year holding period and estimate SSD on an HDB flat or condo.',
    category: 'Selling',
    readTime: '6 min read',
    modified: '2026-12-30',
    module: '/assets/ssd-calculator.mjs',
    lede: 'For a home bought from 4 July 2025, Seller’s Stamp Duty (SSD) starts at 16% and falls to 12%, 8% and 4% over four years. Use the higher of the sale price and market value.',
    shortcutClass: 'seller-jumps',
    shortcutLabel: 'Seller’s Stamp Duty checks',
    shortcuts: [
      ['#ssd-calculator', 'Calculate SSD'],
      ['#ssd-rates-by-purchase-date', 'Rate table'],
      ['#does-ssd-apply-to-hdb-flats', 'HDB rules'],
      ['#sales-that-are-exempt', 'Exemptions'],
    ],
    stabilizeAnswerLinks: true,
    extraCss: `
.ssd-tool .decision-grid{gap:14px 18px;margin:14px 0}
.ssd-tool .decision-help,.ssd-tool .decision-error{margin:5px 0 0;font-size:.86rem;line-height:1.45}
.ssd-tool .decision-error:empty{display:none}
.ssd-tool .decision-field :is(label,input,button),.ssd-tool button,#ssdOutput{scroll-margin-block:100px}
.ssd-tool .decision-field input{min-width:0;font-size:1rem}
.ssd-tool .decision-field label{line-height:1.35}
.ssd-tool #ssdPeriod{margin:8px 0 0;font-size:.94rem;font-weight:700;line-height:1.45;color:#065f46}
.ssd-tool #ssdPeriod:not(:empty){padding:9px 12px;border-radius:8px;background:#ebf7f1}
html.jt-theme-dark .ssd-tool #ssdPeriod{background:#07172f;color:#6ee7c1}
.ssd-tool button{width:100%}
.ssd-tool #ssd-calculator{margin:0;line-height:1.2;scroll-margin-top:114px}
.ssd-tool .decision-summary{margin:16px 0 0;line-height:1.4}
.ssd-tool .decision-summary dl{grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:8px 12px;font-variant-numeric:tabular-nums;align-items:baseline}
.ssd-tool .decision-summary dd{text-align:right;margin:0}
.ssd-tool #ssdDuty{font-size:1.25rem}
.ssd-tool .decision-summary p{margin:12px 0 0;font-size:.94rem;line-height:1.5}
.ssd-tool .ssd-scope{margin:14px 0 0;font-size:.875rem;line-height:1.5}
html.jt-theme-dark .ssd-tool{background:#102447;border-color:#40506b}
html.jt-theme-dark .ssd-tool .decision-error{color:#fecaca}
html.jt-theme-dark .ssd-tool [aria-invalid="true"]{border-color:#fca5a5}
html.jt-theme-dark .ssd-tool :focus-visible{outline-color:#6ee7c1}
.article-body .ssd-rates :is(th,td){letter-spacing:normal;text-transform:none;line-height:1.45;font-size:.92rem}
.article-body .ssd-rates tr>:not(:first-child){text-align:center}
@media(max-width:600px){
  .ssd-tool #ssd-calculator{scroll-margin-top:88px}
  .ssd-tool .decision-grid{gap:10px}
  .article-body .ssd-rates :is(th,td){padding:10px 5px;font-size:.875rem}
  .article-body .ssd-rates th:first-child{width:39%}
  .ssd-tool .decision-summary{padding:12px}
  .ssd-tool .decision-summary dl{gap:6px 10px}
}
@media(max-width:360px){
  .ssd-tool .decision-summary dl{grid-template-columns:minmax(0,1fr);gap:2px}
  .ssd-tool .decision-summary dd{text-align:left;margin-bottom:6px}
}`,
    body: `
<section class="decision-tool ssd-tool" aria-labelledby="ssd-calculator">
  <h2 id="ssd-calculator">Seller’s Stamp Duty calculator</h2>
  <p id="ssdManual">Count three years from your purchase date if you bought from 11 March 2017 to 3 July 2025, or four years if you bought from 4 July 2025. For an earlier sale, multiply the higher of your selling price and market value by the <a href="#ssd-rates-by-purchase-date">rate for your dates</a>. Round down to whole dollars, with a $1 minimum if duty applies. <a href="#what-ssd-is-charged-on">See the worked example</a>.</p>
  <form id="ssdForm" hidden novalidate autocomplete="off">
    <div class="decision-grid">
      <div class="decision-field">
        <label for="ssdBought">Date you bought</label>
        <input id="ssdBought" type="date" min="1960-01-01" max="2100-12-31" required aria-describedby="ssdBoughtHelp ssdPeriod">
        <p id="ssdPeriod" role="status" aria-atomic="true"></p>
        <p class="decision-help" id="ssdBoughtHelp">Usually when you accepted the option. For a new HDB flat, use the Agreement for Lease.</p>
      </div>
      <div class="decision-field">
        <label for="ssdSold">Date you sell</label>
        <input id="ssdSold" type="date" min="1960-01-01" max="2100-12-31" required aria-describedby="ssdSoldHelp">
        <p class="decision-help" id="ssdSoldHelp">Usually when your buyer accepts the option. <a href="#how-the-holding-period-is-counted">Check which dates count</a>.</p>
      </div>
      <div class="decision-field">
        <label for="ssdPrice">Sale price (S$)</label>
        <input id="ssdPrice" type="text" inputmode="decimal" required aria-describedby="ssdPriceHelp">
        <p class="decision-help" id="ssdPriceHelp">Use 950k, 1.5m or the full price.</p>
      </div>
      <div class="decision-field">
        <label for="ssdMarket">Market value (S$, optional)</label>
        <input id="ssdMarket" type="text" inputmode="decimal" aria-describedby="ssdMarketHelp">
        <p class="decision-help" id="ssdMarketHelp">We use the higher value on the sale date.</p>
      </div>
    </div>
    <button type="submit">Calculate SSD</button>
    <p class="decision-error" id="ssdError" role="alert"></p>
  </form>
  <div class="decision-summary" id="ssdOutput" role="status" hidden>
    <dl>
      <dt id="ssdBasisLabel">Value used</dt><dd id="ssdBasis"></dd>
      <dt>SSD rate</dt><dd id="ssdRate"></dd>
      <dt>Estimated duty</dt><dd id="ssdDuty"></dd>
    </dl>
    <p id="ssdNote"></p>
    <p>Selling a condo? Enter the estimated duty in the <a href="/insights/how-to-sell-condo-singapore.html#condo-proceeds">condo sale proceeds calculator</a> to check how much cash you could keep.</p>
  </div>
  <p class="ssd-scope">Your figures stay in this browser. This estimate uses one purchase date. For HDB flats, check the <a href="#does-ssd-apply-to-hdb-flats">Minimum Occupation Period</a> separately. Check <a href="#sales-that-are-exempt">exemptions</a> and ask your lawyer about inherited homes, transfers or shares bought on different dates.</p>
</section>

<h2>What Seller’s Stamp Duty is</h2>
<p>SSD is a duty the seller pays when a residential property is sold or disposed of within the holding period. IRAS applies it to residential properties and residential land acquired on or after 20 February 2010. It is separate from the Buyer’s Stamp Duty and Additional Buyer’s Stamp Duty a purchaser pays; use the <a href="/stamp-duty-calculator/">stamp duty calculator</a> for those.</p>

<h2>SSD rates by purchase date</h2>
<p>Your purchase date determines which column to use. Your holding period determines the rate. For an ordinary residential sale without an exemption, use the <a href="${SOURCES.irasSsd}" rel="noopener">IRAS residential SSD rates</a> below.</p>
<div class="guide-data cols-3">
<table aria-label="Seller's Stamp Duty rates by date of purchase and holding period" class="ssd-rates" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Time held</th><th scope="col" role="columnheader">Bought 11 Mar 2017 to 3 Jul 2025</th><th scope="col" role="columnheader">Bought from 4 Jul 2025</th></tr></thead>
  <tbody role="rowgroup">
    <tr role="row"><th scope="row" role="rowheader" data-label="Time held">Up to 1 year</th><td role="cell" data-label="Bought 11 Mar 2017 to 3 Jul 2025">12%</td><td role="cell" data-label="Bought from 4 Jul 2025">16%</td></tr>
    <tr role="row"><th scope="row" role="rowheader" data-label="Time held">More than 1 year, up to 2 years</th><td role="cell" data-label="Bought 11 Mar 2017 to 3 Jul 2025">8%</td><td role="cell" data-label="Bought from 4 Jul 2025">12%</td></tr>
    <tr role="row"><th scope="row" role="rowheader" data-label="Time held">More than 2 years, up to 3 years</th><td role="cell" data-label="Bought 11 Mar 2017 to 3 Jul 2025">4%</td><td role="cell" data-label="Bought from 4 Jul 2025">8%</td></tr>
    <tr role="row"><th scope="row" role="rowheader" data-label="Time held">More than 3 years, up to 4 years</th><td role="cell" data-label="Bought 11 Mar 2017 to 3 Jul 2025">No SSD</td><td role="cell" data-label="Bought from 4 Jul 2025">4%</td></tr>
    <tr role="row"><th scope="row" role="rowheader" data-label="Time held">More than 4 years</th><td role="cell" data-label="Bought 11 Mar 2017 to 3 Jul 2025">No SSD</td><td role="cell" data-label="Bought from 4 Jul 2025">No SSD</td></tr>
  </tbody>
</table>
</div>
<p><strong>When can I sell without Seller’s Stamp Duty?</strong> For a home bought on 3 July 2025, no SSD applies from 3 July 2028. Buy one day later, on 4 July 2025, and the first sale date outside the holding period is 4 July 2029. These examples assume you bought the entire property on one date.</p>
<p>In the <a href="${SOURCES.irasSsd}" rel="noopener">IRAS example</a>, the purchase date is 7 July 2025. A sale on 6 July 2029 falls in the 4% band. From 7 July 2029, no SSD is due.</p>
<p>The July 2025 change lengthened the holding period from three years to four and raised each rate by four percentage points. IRAS states it applies to purchases on or after 4 July 2025, with no transition period. Older bands, for homes bought before 11 March 2017, are listed on the <a href="${SOURCES.irasSsd}" rel="noopener">IRAS Seller’s Stamp Duty page</a>.</p>

<h2>How the holding period is counted</h2>
<p>Check both contracts before you count years. The <a href="${SOURCES.irasSsd}" rel="noopener">IRAS date rules</a> depend on how you bought and sold.</p>
<ul>
  <li><strong>Purchase.</strong> Usually use the date you accepted the Option to Purchase (OTP). For a new HDB flat, use the date of the Agreement for Lease.</li>
  <li><strong>Sale.</strong> Usually use the date your buyer accepts the OTP. A later completion or key handover does not move that date.</li>
  <li><strong>Conditional option.</strong> If the OTP depends on signing a Sale and Purchase Agreement, check the agreement date with your conveyancer before using the option date.</li>
</ul>
<h2>What SSD is charged on</h2>
<p>IRAS uses the higher of the selling price and market value on the date of sale. Multiply by the rate, then <a href="${SOURCES.irasStampRates}" rel="noopener">round down to the nearest dollar</a>. The minimum is $1 when duty applies.</p>
<div class="callout"><strong>How much is SSD on a $1.5 million condo?</strong>
<p>Suppose you bought in August 2025 and sell in October 2027. In year three the rate is 8%. If market value is no higher than your $1,500,000 price, SSD is 8% × $1,500,000 = <strong>$120,000</strong>.</p>
<p>If the market value is $1,550,000 instead, use that figure. At 8%, you pay <strong>$124,000</strong>, which is $4,000 more.</p></div>
<p>Still deciding on a price? <a href="/condo-prices/">Compare condo sales by district</a> or <a href="/valuation.html" data-cta-location="ssd_price_check" data-lead-type="valuation">ask Joe for a price range</a>. An agent’s estimate is not an official tax valuation.</p>

<h2>Who pays, and when</h2>
<p>The seller pays. For a sale contract executed in Singapore, pay <a href="${SOURCES.irasStampTiming}" rel="noopener">within <strong>14 days</strong> of execution</a>. Ask your lawyer to confirm the funds and payment date before you commit. Completion can come after the payment deadline.</p>

<h2>Does SSD apply to HDB flats?</h2>
<p>Yes. Many HDB owners sell after the SSD period has passed, but meeting the Minimum Occupation Period (MOP) alone does not settle the tax question. Check the purchase date and any later change in your share of the flat.</p>
<p>For a new HDB flat, the SSD clock starts at the Agreement for Lease. HDB counts occupation from legal completion. See <a href="/insights/selling-hdb-after-mop-singapore.html">selling after MOP</a> and <a href="${SOURCES.irasSsd}" rel="noopener">IRAS’s rules for HDB and replacement flats</a>.</p>

<h2>Sales that are exempt</h2>
<p>IRAS lists a small number of exemptions, including:</p>
<ul>
  <li>property compulsorily acquired under the Land Acquisition Act;</li>
  <li>disposals in bankruptcy or the involuntary winding up of a company;</li>
  <li>HDB flats returned to or taken back by HDB, including under the Selective En bloc Redevelopment Scheme;</li>
  <li>HDB flats that owners must dispose of under HDB rules after an inheritance or a marriage;</li>
  <li>foreigners required to sell under the Residential Property Act.</li>
</ul>
<p>An ordinary change of plan, a job move or a need for cash is not an exemption. If you think one applies to you, confirm it with IRAS or your lawyer before you price the sale.</p>

<h2>Before you sell inside the holding period</h2>
<ol>
  <li>Find your purchase date on the option or Sale and Purchase Agreement, and count forward to each anniversary.</li>
  <li>Work out the duty at the price you expect, and add it to your <a href="/insights/property-agent-commission-singapore.html">agent commission</a>, legal fees and CPF refund.</li>
  <li>Compare the result with waiting. A few months’ delay can drop the rate by four percentage points of the whole price.</li>
  <li>If you are selling to buy, read <a href="/insights/sell-hdb-first-or-buy-condo-first.html">sell first or buy first</a>; the buyer’s duties on the next home can be larger than the SSD on this one.</li>
</ol>

<h2>Official sources and review date</h2>
<p>Reviewed 30 Dec 2026 against IRAS’s <a href="${SOURCES.irasSsd}" rel="noopener">Seller’s Stamp Duty (SSD) for Residential Property</a> and the IRAS <a href="${SOURCES.irasStampRates}" rel="noopener">stamp duty rates</a> page.</p>`,
    faqs: [
      ['How much is Seller’s Stamp Duty in Singapore?', 'For a home bought on or after 4 July 2025, SSD is 16% if sold within one year, 12% in the second year, 8% in the third and 4% in the fourth. For a home bought between 11 March 2017 and 3 July 2025 it is 12%, 8% and 4% over three years. It is charged on the higher of the selling price and market value.'],
      ['How long must I hold a property to avoid SSD?', 'The holding period is four years for homes bought from 4 July 2025 and three years for homes bought from 11 March 2017 to 3 July 2025. If you bought on 3 July 2025, no SSD applies from 3 July 2028. If you bought on 4 July 2025, no SSD applies from 4 July 2029. Check the option or agreement dates before you sign.'],
      ['Who pays Seller’s Stamp Duty, and when is it due?', 'The seller pays. For a sale contract executed in Singapore, pay within 14 days of execution. Confirm when your lawyer needs the funds because completion may be later.'],
      ['Does Seller’s Stamp Duty apply to HDB flats?', 'Yes. Many HDB owners sell after the SSD holding period, but meeting the Minimum Occupation Period alone does not remove SSD. For a new flat the SSD period starts on the date of the Agreement for Lease. Check any later change of ownership with your lawyer.'],
    ],
  },
  {
    slug: 'how-to-sell-condo-singapore',
    title: 'How to Sell a Condo in Singapore: Steps & Costs | PropertySG',
    headline: 'How to sell a condo in Singapore: steps, costs and what you keep',
    description: 'Selling a condo in Singapore? Estimate cash after your loan, CPF refund, Seller’s Stamp Duty and fees. Check how the option fee affects what remains.',
    category: 'Selling',
    readTime: '8 min read',
    modified: '2026-12-30',
    module: '/assets/condo-proceeds.mjs',
    lede: 'Before you accept an offer, check how much cash you will keep. Compare recent sales in your project, then allow for your bank loan, CPF refund, stamp duty and fees.',
    citations: [SOURCES.cpfOrder, SOURCES.cpfProceeds, SOURCES.irasSsd, SOURCES.ceaPrivate, SOURCES.ceaFees],
    shortcutClass: 'seller-jumps',
    shortcutLabel: 'Condo sale checks',
    shortcuts: [
      ['#condo-proceeds', 'Cash proceeds'],
      ['/valuation.html#condo-valuation', 'Check prices'],
      ['/insights/seller-stamp-duty-singapore.html#ssd-calculator', 'Check SSD'],
      ['#what-comes-out-of-the-sale-price', 'Selling costs'],
    ],
    stabilizeAnswerLinks: true,
    extraCss: `
.proceeds-tool{margin:28px 0;overflow-wrap:anywhere}
.proceeds-tool [hidden],.proceeds-tool .decision-error:empty{display:none}
.proceeds-tool #condo-proceeds{margin:0 0 12px;line-height:1.2}
.proceeds-tool :is(h2,button,input,a,.decision-summary){scroll-margin-block:106px}
.proceeds-tool .proceeds-example{border-left:3px solid #087a5b;padding-left:14px}
.proceeds-tool .decision-grid{gap:16px 20px;margin:18px 0}
.proceeds-tool .decision-field input{min-width:0;font-size:1rem}
.proceeds-tool .decision-field label{line-height:1.35}
.proceeds-tool :is(.decision-help,.decision-error,.proceeds-note){font-size:.9rem;line-height:1.5;margin:6px 0 0}
.proceeds-tool .decision-error{color:#a21d28}
.proceeds-tool .proceeds-note{margin-top:16px}
.proceeds-tool .proceeds-try{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap}
.proceeds-tool .proceeds-try p{flex:1 1 17rem;font-size:.94rem;line-height:1.5;margin:0}
.proceeds-tool button{width:100%;white-space:normal;line-height:1.35}
.proceeds-tool button[type=button]{background:transparent;color:#065f46;border:1px solid currentColor;padding:10px 14px;width:auto}
.proceeds-tool .decision-summary{margin:16px 0 0}
.proceeds-tool .proceeds-actions{display:flex;gap:10px;flex-wrap:wrap}
.proceeds-tool #proceeds-summary{margin:0 0 12px;line-height:1.5}
.proceeds-tool #proceeds-summary strong{display:block;font-size:1.2rem;line-height:1.35;margin-bottom:6px;font-variant-numeric:tabular-nums}
html.jt-theme-dark .proceeds-tool{background:#102447;border-color:#40506b}
html.jt-theme-dark .proceeds-tool button[type=button]{color:#6ee7c1}
html.jt-theme-dark .proceeds-tool .decision-error{color:#fecaca}
html.jt-theme-dark .proceeds-tool [aria-invalid=true]{border-color:#fca5a5}
html.jt-theme-dark .proceeds-tool :focus-visible{outline-color:#6ee7c1}
@media(max-width:600px){
  .proceeds-tool .decision-grid{gap:14px}
  .proceeds-tool .decision-summary{padding:12px}
  .proceeds-tool button[type=button]{width:100%}
}`,
    body: `
<div class="callout"><strong>How do I sell my condo?</strong><p>Check the amount needed to repay your loan and refund CPF. Price your unit using recent sales, agree the terms with your buyer and grant an Option to Purchase. Your conveyancing lawyer handles completion after the buyer exercises the option.</p></div>

<section class="decision-tool proceeds-tool" aria-labelledby="condo-proceeds">
  <h2 id="condo-proceeds">Condo sale proceeds calculator</h2>
  <p>Use the full sale price for all owners. Deduct the loan, CPF refunds, Seller’s Stamp Duty (SSD) and other selling costs. Any option money you have received is part of that price.</p>
  <p class="proceeds-example"><strong>How much cash do I keep if I sell my condo for S$1.6 million?</strong> With a S$700,000 bank loan, S$300,000 in CPF refunds, no SSD and S$40,000 in costs, you keep <strong>S$560,000</strong> in cash. If you already received S$16,000, that leaves <strong>S$544,000</strong> in your budget. These are example amounts.</p>
  <form id="condo-proceeds-form" hidden novalidate autocomplete="off" aria-labelledby="condo-proceeds">
    <div class="proceeds-try">
      <p>Enter amounts in Singapore dollars. Use 0 where a cost does not apply. Your figures stay in this browser.</p>
      <button id="proceeds-example" type="button">Try the example</button>
    </div>
    <div class="decision-grid">
      <div class="decision-field">
        <label for="proceeds-price">Full sale price</label>
        <input id="proceeds-price" type="text" inputmode="decimal" data-example="1,600,000" required aria-describedby="proceeds-price-hint">
        <p class="decision-help" id="proceeds-price-hint">Include the option money in the total price.</p>
      </div>
      <div class="decision-field">
        <label for="proceeds-loan">Bank redemption amount</label>
        <input id="proceeds-loan" type="text" inputmode="decimal" data-example="700,000" required aria-describedby="proceeds-loan-hint">
        <p class="decision-help" id="proceeds-loan-hint">Get the amount to repay on your expected completion date.</p>
      </div>
      <div class="decision-field">
        <label for="proceeds-cpf">CPF refund for all owners</label>
        <input id="proceeds-cpf" type="text" inputmode="decimal" data-example="300,000" required aria-describedby="proceeds-cpf-hint">
        <p class="decision-help" id="proceeds-cpf-hint">Add up the required refunds, including accrued interest.</p>
      </div>
      <div class="decision-field">
        <label for="proceeds-duty">Seller’s Stamp Duty</label>
        <input id="proceeds-duty" type="text" inputmode="decimal" data-example="0" required aria-describedby="proceeds-duty-hint">
        <p class="decision-help" id="proceeds-duty-hint">Use your <a href="/insights/seller-stamp-duty-singapore.html#ssd-calculator">SSD estimate</a> or enter 0 if no duty applies.</p>
      </div>
      <div class="decision-field">
        <label for="proceeds-costs">Other selling costs</label>
        <input id="proceeds-costs" type="text" inputmode="decimal" data-example="40,000" required aria-describedby="proceeds-costs-hint">
        <p class="decision-help" id="proceeds-costs-hint">Include <a href="/insights/property-agent-commission-singapore.html#commissionToolTitle">commission with any GST</a>, legal fees and other charges. Leave out SSD.</p>
      </div>
      <div class="decision-field">
        <label for="proceeds-received">Cash already received</label>
        <input id="proceeds-received" type="text" inputmode="decimal" data-example="16,000" required aria-describedby="proceeds-received-hint">
        <p class="decision-help" id="proceeds-received-hint">Include only money paid to you. Leave out any deposit still held by a lawyer.</p>
      </div>
    </div>
    <p id="proceeds-error" class="decision-error" role="alert"></p>
    <button type="submit">Estimate cash after costs</button>
    <div class="decision-summary" id="proceeds-result" role="region" aria-labelledby="proceeds-summary" tabindex="-1" hidden>
      <p id="proceeds-summary"></p>
      <div class="proceeds-actions">
        <button type="button" id="proceeds-edit">Edit figures</button>
        <button type="button" id="proceeds-restore" hidden>Restore my figures</button>
      </div>
    </div>
  </form>
  <p class="proceeds-note">Use this for a private home bought or refinanced on or after 1 September 2002. For older loans, check <a href="${SOURCES.cpfOrder}" rel="noopener">CPF Board’s order of payment</a>. Ask your lawyer for the final completion statement.</p>
</section>

<h2>How a condo sale differs from an HDB sale</h2>
<div class="guide-data cols-3">
<table aria-label="Differences between selling a private condo and selling an HDB flat" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">What differs</th><th scope="col" role="columnheader">Private condo</th><th scope="col" role="columnheader">HDB flat</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="What differs">Who runs the process</td><td role="cell" data-label="Private condo">The seller’s and buyer’s lawyers</td><td role="cell" data-label="HDB flat">HDB, through its resale portal</td></tr>
  <tr role="row"><td role="cell" data-label="What differs">Option terms</td><td role="cell" data-label="Private condo">Agreed between seller and buyer</td><td role="cell" data-label="HDB flat">Set by HDB’s Option to Purchase</td></tr>
  <tr role="row"><td role="cell" data-label="What differs">Minimum Occupation Period</td><td role="cell" data-label="Private condo">None for private condos</td><td role="cell" data-label="HDB flat">Must be met before selling</td></tr>
  <tr role="row"><td role="cell" data-label="What differs">Valuation</td><td role="cell" data-label="Private condo">The buyer’s bank values the unit for its loan</td><td role="cell" data-label="HDB flat">HDB values the flat after the option is granted</td></tr>
  </tbody>
</table>
</div>
<p>Executive condominiums are different again for their first years: they are bought under HDB rules and carry their own occupation period. If you own an HDB flat rather than a condo, start with <a href="/insights/how-to-sell-hdb-flat-singapore.html">how to sell an HDB flat</a>.</p>

<h2>Step 1: check what you would owe before you price</h2>
<ul>
  <li><strong>Seller’s Stamp Duty.</strong> It applies if you sell within four years of a purchase made on or after 4 July 2025, or within three years of one made between 11 March 2017 and 3 July 2025. See <a href="/insights/seller-stamp-duty-singapore.html">Seller’s Stamp Duty: rates and rules</a>.</li>
  <li><strong>Your outstanding loan.</strong> Ask your bank for the redemption amount, and whether your loan has a lock-in period, a redemption notice period or a clawback of subsidies.</li>
  <li><strong>Your CPF refund.</strong> Check the principal and accrued interest for each owner in your CPF home ownership dashboard.</li>
</ul>

<h2>Step 2: price it from caveats in your own project</h2>
<p>URA publishes caveats lodged for private home sales. Recent sales of the same bedroom type in your project, adjusted for floor, facing, size and condition, are the evidence a buyer and their bank will look at. Start with <a href="/condo-prices/">condo prices by district</a>, which are built from URA caveats, then ask for a <a href="/valuation.html">free valuation</a> if you want it done for your stack.</p>
<p>A buyer who needs a loan can borrow only against the lower of the price and the bank’s valuation. A price well above what the banks will support narrows your buyers to those with spare cash.</p>

<h2>Step 3: decide how you will sell</h2>
<p>You may sell on your own or appoint an agent. CEA publishes <a href="${SOURCES.ceaPrivate}" rel="noopener">checklists and standard contract templates</a> for owners who transact on their own, and says to consider an agent if you are unfamiliar with the process. Commission is not fixed in Singapore; it is agreed between you and the agent. <a href="/insights/property-agent-commission-singapore.html">Property agent commission</a> explains what to compare, and <a href="/sell/">how Joe sells a condo</a> sets out what he handles.</p>

<h2>Step 4: grant the Option to Purchase</h2>
<p>When you accept an offer, you grant the buyer an Option to Purchase (OTP) in return for an option fee. The buyer then has the option period to exercise it by signing and paying the balance of the deposit.</p>
<p>No agency sets these terms for a private sale. By market convention the option fee is 1% of the price, the option period is 14 days, and the buyer pays a further 4% on exercise, making a 5% deposit. Each of these can be negotiated, and whatever you agree should be written into the option. If the buyer does not exercise the option in time, it lapses and you normally keep the option fee.</p>
<p>The date the buyer accepts the option is, in most cases, the date IRAS uses to measure your holding period for Seller’s Stamp Duty.</p>

<h2>Step 5: your lawyer takes it to completion</h2>
<p>Each side appoints a conveyancing law firm. Yours holds the deposit as the option provides, answers the buyer’s legal requisitions, arranges redemption of your loan and the CPF refund, pays any Seller’s Stamp Duty, and apportions property tax and management fees up to the completion date.</p>
<p>Completion is commonly set 8 to 12 weeks after the option is exercised. That is a convention too, and both sides can agree a shorter or longer period, which matters if you need to line it up with your next purchase.</p>

<h2>What comes out of the sale price</h2>
<div class="guide-data cols-2">
<table aria-label="Deductions from a condo sale price" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Item</th><th scope="col" role="columnheader">What to know</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Item">Outstanding housing loan</td><td role="cell" data-label="What to know">Repaid to your bank at completion. Check lock-in and notice terms early.</td></tr>
  <tr role="row"><td role="cell" data-label="Item">CPF refund</td><td role="cell" data-label="What to know">CPF Board requires the principal withdrawn and its accrued interest to be refunded to your own CPF account. It is your money, but not cash in hand.</td></tr>
  <tr role="row"><td role="cell" data-label="Item">Seller’s Stamp Duty</td><td role="cell" data-label="What to know">Only if you sell within the holding period.</td></tr>
  <tr role="row"><td role="cell" data-label="Item">Legal fees</td><td role="cell" data-label="What to know">Agreed with your law firm.</td></tr>
  <tr role="row"><td role="cell" data-label="Item">Agent commission</td><td role="cell" data-label="What to know">Check whether the agreed fee includes GST. Count any applicable GST once.</td></tr>
  <tr role="row"><td role="cell" data-label="Item">Property tax and management fees</td><td role="cell" data-label="What to know">Yours up to the completion date, then the buyer’s.</td></tr>
  </tbody>
</table>
</div>
<p>For a private home bought or refinanced on or after 1 September 2002, the housing loan comes first, followed by the required CPF refund, then other selling expenses. If you sell at market value and the proceeds after the loan fall short of the required refund, CPF Board generally does not require a cash top-up for the shortfall. You must still account for any option money you received in cash and refund it to CPF in this situation. Confirm the amounts with CPF Board and your lawyer before spending the deposit.</p>

<h2>If you are buying your next home as well</h2>
<p>The order matters more than the sale itself. Buying before you sell can mean paying Additional Buyer’s Stamp Duty on the next home; selling first can mean renting in between. Work through <a href="/insights/sell-hdb-first-or-buy-condo-first.html">sell first or buy first</a> and check the duty with the <a href="/stamp-duty-calculator/">stamp duty calculator</a> before you grant an option.</p>

<h2>Official sources and review date</h2>
<p>Calculator checked 30 Dec 2026 against CPF Board’s <a href="${SOURCES.cpfOrder}" rel="noopener">order of payment</a> and <a href="${SOURCES.cpfProceeds}" rel="noopener">refund rules</a>, IRAS’s <a href="${SOURCES.irasSsd}" rel="noopener">residential SSD rules</a> and CEA’s <a href="${SOURCES.ceaFees}" rel="noopener">commission guidance</a>.</p>
<p>Sale steps reviewed 15 Nov 2026 against CEA’s <a href="${SOURCES.ceaPrivate}" rel="noopener">Buying or selling a private residential property</a>. Option fees, option periods and completion dates depend on the agreement.</p>`,
    faqs: [
      ['How long does it take to sell a condo in Singapore?', 'Once a buyer exercises the Option to Purchase, completion is commonly set 8 to 12 weeks later, and both sides can agree a different period. Finding the buyer comes before that and depends on price, condition and demand in your project.'],
      ['Do I need to meet an MOP before selling a private condo?', 'No. Private condos have no Minimum Occupation Period. Check Seller’s Stamp Duty instead: it applies if you sell within four years of a purchase made on or after 4 July 2025, or within three years of one made between 11 March 2017 and 3 July 2025. Executive condominiums have their own occupation rules.'],
      ['Do I have to refund CPF when I sell my condo?', 'If you used CPF, check each owner’s required refund including accrued interest. A sale at market value can limit the refund to the proceeds after your housing loan. If there is a shortfall, cash option money you received still counts towards the refund. Check the payment order with CPF Board, especially for older loans.'],
      ['Does the option fee increase my condo sale proceeds?', 'No. The option fee is part of the agreed sale price. If your cash after costs is S$560,000 and you already received S$16,000, you have S$544,000 left in that budget. Count only money actually paid to you.'],
      ['Is the option fee for a private property fixed?', 'No. For a private sale the option fee, the option period and the exercise deposit are agreed between seller and buyer. A 1% option fee, a 14-day option and a further 4% on exercise are market conventions, not rules.'],
    ],
  },
  {
    slug: 'renting-out-hdb-condo-singapore',
    stabilizeAnswerLinks: true,
    title: 'Rent Out HDB or Condo: Eligibility & Approval | PropertySG',
    modified: '2027-01-01',
    citations: [SOURCES.hdbRentEligibility, SOURCES.hdbRentApply, SOURCES.hdbRoomApply, SOURCES.hdbQuota, SOURCES.hdbResaleQuota, SOURCES.hdbRoomEligibility, SOURCES.uraRenting, SOURCES.hdbRentRegulations, SOURCES.hdbRoomRegulations, SOURCES.irasLease, SOURCES.irasPayer],
    headline: 'Renting out an HDB flat or condo in Singapore: the rules, the tax and the steps',
    description: 'Check HDB rental eligibility, the $18 approval fee, the non-citizen quota and room rental rules. Covers condos, ECs, stamp duty and tax on rent too.',
    category: 'Renting out',
    readTime: '14 min read',
    breadcrumb: 'Rental rules',
    lede: 'Only Singapore Citizen owners who meet the minimum occupation period can apply to HDB to rent out a whole flat. Plus and Prime flats are excluded.',
    shortcutClass: 'rent-jumps',
    shortcutLabel: 'Rental rules by property',
    shortcuts: [
      ['#hdb-rental-limits', 'Fees and limits'],
      ['#hdb-rental-quota', 'Block quota'],
      ['#hdb-rental-application', 'HDB approval'],
      ['/rent/#hdb', 'Tenant eligibility'],
      ['#renting-out-a-whole-hdb-flat', 'Whole HDB flat'],
      ['#renting-out-hdb-rooms', 'HDB bedrooms'],
      ['#renting-out-an-ec', 'EC rules'],
      ['#renting-out-a-private-condo-or-house', 'Private homes'],
    ],
    extraCss: `
.rent-jumps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px 10px;margin-bottom:18px;overflow-wrap:anywhere}
.rent-jumps a{display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:10px;background:#f0f6f3;color:#075f4b;font-size:.92rem;font-weight:700;line-height:1.25;padding:6px;text-align:center}
.rent-jumps a:first-child{background:#0b1e3f;color:white}
.rent-jumps a:hover{text-decoration:underline}
#hdb-tenant-list{scroll-margin-top:100px}
.rent-choice{border:1px solid #d9e2dc;border-radius:14px;padding:2px 16px;margin-bottom:14px}
.rent-choice details+details{border-top:1px solid #d9e2dc}
.rent-choice summary{cursor:pointer;min-height:48px;padding:12px 0;font-size:1rem;font-weight:700;color:#0b1e3f}
.rent-choice p{font-size:.94rem;line-height:1.55;margin-bottom:12px}
.rent-count{--rc-ink:#0b1e3f;--rc-action:#075f4b;--rc-line:#a1c7bb;--rc-card:#fff;--rc-tint:#f0f8f5;
  color:var(--rc-ink);background:var(--rc-tint);border:1px solid var(--rc-line);border-radius:14px;margin:0 0 14px;
  padding:0 16px;overflow-wrap:anywhere;scroll-margin-block:100px}
html.jt-theme-dark .rent-count{--rc-ink:#f8fafc;--rc-action:#80f1ce;--rc-line:#4e8379;--rc-card:#102447;--rc-tint:#0a3040}
.rent-count summary{padding:14px 0;cursor:pointer;color:var(--rc-action);font-weight:700;line-height:1.35}
.rent-count fieldset{border:0;margin:0 0 14px;padding:0;min-width:0}
.rent-count :is(legend,label,select,button){font:inherit;font-size:1rem;line-height:1.45;color:inherit}
.rent-count legend,.rent-count label[for]{display:block;padding:0;font-weight:700}
.rent-count fieldset div{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.rent-count fieldset label{display:flex;align-items:center;gap:7px;flex:1 1 auto;cursor:pointer;min-height:46px;
  padding:8px 10px;border:1px solid var(--rc-line);background:var(--rc-card);border-radius:10px}
.rent-count input{margin:0;accent-color:#047857;width:18px;height:18px;flex:none}
.rent-count fieldset label:has(:checked){border-color:var(--rc-action);box-shadow:inset 0 0 0 1px var(--rc-action)}
.rent-count select{padding:8px;min-height:46px;width:100%;background:var(--rc-card);border:1px solid var(--rc-line);border-radius:10px}
.rent-count :is(button,summary,select):focus-visible,.rent-count label:has(:focus-visible){outline:3px solid var(--rc-action);outline-offset:3px}
.rent-count :is(input,select,button,summary){scroll-margin-block:104px}
.article-body .rent-count p{margin:6px 0 10px;color:inherit;font-size:.94rem;line-height:1.5}
.rent-count [role=status]{margin:12px 0;padding:12px 14px;background:var(--rc-card);border-radius:10px}
.article-body .rent-count [role=status] strong{font-size:1.1rem;line-height:1.35;color:var(--rc-action)}
.article-body .rent-count p:last-child{margin-bottom:0}
.rent-count button{min-height:44px;padding:4px 0 10px;color:var(--rc-action);font-weight:700;background:none;border:0;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
@media print{.rent-count{display:none}}
.rent-jumps a,.rent-choice summary{scroll-margin-block:90px}
:is(.rent-jumps a,.rent-choice summary):focus-visible{outline:3px solid #047857;outline-offset:3px}
html.jt-theme-dark .rent-jumps a{color:#6ee7c1;background:#102447}
html.jt-theme-dark .rent-jumps a:first-child{color:#04231a;background:#6ee7c1}
html.jt-theme-dark .rent-choice summary{color:#f8fafc}
html.jt-theme-dark .rent-choice,html.jt-theme-dark .rent-choice details{border-color:#586b83}
html.jt-theme-dark :is(.rent-jumps a,.rent-choice summary):focus-visible{outline-color:#6ee7c1}
@media(max-width:640px){
  .rent-jumps{grid-template-columns:repeat(2,1fr);gap:6px}
  .article:has(.rent-jumps) h1{font-size:1.72rem;line-height:1.14;margin-bottom:14px}
  .article:has(.rent-jumps) .article-lede{font-size:1.04rem;line-height:1.45}
  .article-body :is(th,td){line-height:1.4;font-size:.88rem;letter-spacing:normal;padding:10px 8px;text-transform:none}
  .article-body td:nth-child(n+2){font-variant-numeric:tabular-nums}
}
@media(max-width:360px){
  .article:has(.rent-jumps) h1{font-size:1.59rem;line-height:1.12;margin-bottom:12px}
  .article:has(.rent-jumps) .article-lede{font-size:1rem;line-height:1.4;margin-bottom:12px}
  .article:has(.rent-jumps) .article-breadcrumb{margin-bottom:10px}
}
`,
    body: `
<h2 id="hdb-rental-limits">HDB rental fees and limits by flat size</h2>
<p>HDB charges <strong>$18 per whole-flat application</strong> or <strong>$9 per bedroom</strong>. The minimum stay is six months per tenant. You need approval before the tenancy starts, including for renewals. <a href="#hdb-rental-application">See the application steps</a>. <a href="/rent/#lease-duty">Check the lease term and stamp duty</a>.</p>
<details class="rent-count" id="rent-count" hidden>
  <summary>Check how many people can stay</summary>
  <fieldset>
    <legend>What will you rent out?</legend>
    <div>
      <label><input type="radio" name="rental" value="flat" autocomplete="off">Whole flat</label>
      <label><input type="radio" name="rental" value="rooms" autocomplete="off">Bedrooms</label>
    </div>
  </fieldset>
  <fieldset>
    <legend>Flat size</legend>
    <div>
      <label><input type="radio" name="size" value="small" autocomplete="off">1 or 2-room</label>
      <label><input type="radio" name="size" value="three" autocomplete="off">3-room</label>
      <label><input type="radio" name="size" value="large" autocomplete="off">4-room or larger</label>
    </div>
  </fieldset>
  <fieldset id="rent-period" hidden disabled>
    <legend>When does the lease end?</legend>
    <div>
      <label><input type="radio" name="end" value="through" autocomplete="off">By 31 Dec 2028</label>
      <label><input type="radio" name="end" value="later" autocomplete="off">In 2029 or later</label>
    </div>
  </fieldset>
  <div id="rent-residents" hidden>
    <label for="rent-staying">How many people will keep living there?</label>
    <p id="rent-includes">Count owners, authorised occupiers and existing tenants who will stay. Leave out new tenants.</p>
    <select id="rent-staying" aria-describedby="rent-includes" autocomplete="off" disabled>
      <option value="">Choose</option>
      <option>1</option><option>2</option><option>3</option><option>4</option>
      <option>5</option><option>6</option><option>7</option><option>8</option><option>9+</option>
    </select>
  </div>
  <div role="status" aria-atomic="true"></div>
  <p>This checks the headcount only. HDB must approve the rental. Check the <a href="#renting-out-a-whole-hdb-flat">whole-flat conditions</a> or <a href="#renting-out-hdb-rooms">bedroom rules</a>.</p>
  <button type="button">Start again</button>
</details>
<script type="module" src="/assets/hdb-rental-limit.mjs"></script>
<div class="rent-choice">
  <details>
    <summary>1-room or 2-room flat</summary>
    <p>You may only rent out the whole flat if you meet the <a href="#renting-out-a-whole-hdb-flat">owner conditions</a>. The usual limit is four tenants. HDB does not allow separate bedroom rentals in these flats.</p>
  </details>
  <details>
    <summary>3-room flat</summary>
    <p><strong>Whole flat.</strong> The usual limit is six tenants.</p>
    <p><strong>Bedrooms.</strong> You can rent out one bedroom for a $9 application fee. The six-person limit includes the owners, authorised occupiers and tenants.</p>
  </details>
  <details>
    <summary>4-room flat or larger</summary>
    <p><strong>Check the lease end date.</strong> For a lease ending by 31 December 2028 the usual limit is eight. If the lease runs into 2029, the limit is six for that rental period.</p>
    <p>For a whole flat, count tenants. For a bedroom rental, count everyone in the flat. You can apply to rent out up to two bedrooms, for $9 each.</p>
    <p>For example, two owners and one authorised occupier leave space for five tenants under the eight-person limit, or three under the six-person limit. Adding four tenants brings the total to seven people. That fits the limit for a lease ending in December 2028, but exceeds the limit for a lease ending in January 2029.</p>
  </details>
</div>
<p><strong>Whole-flat rentals.</strong> If all tenants renting the whole flat belong to one family, the usual tenant limit does not apply.</p>
<p><strong>Bedroom rentals.</strong> When renting out bedrooms, the owners and authorised occupiers must continue living in the flat. The occupancy limit applies even if the tenants are all in one family.</p>
<p>Check the <a href="#hdb-rental-quota">rental quota for your block</a> in the application month. For help finding tenants, see <a href="/rent-out/">Joe’s landlord service</a>.</p>

<h2 id="renting-out-a-whole-hdb-flat">HDB rental eligibility for a whole flat</h2>
<h3>Who can rent out a flat?</h3>
<p>Only a Singapore Citizen owner can apply to rent out a whole HDB flat. Singapore Permanent Resident owners cannot. You must meet the Minimum Occupation Period (MOP) first. Even after the 10-year MOP, you cannot rent out a whole Plus or Prime flat.</p>
<h3 id="hdb-rental-mop">When does my MOP start?</h3>
<ul>
  <li><strong>You bought the flat.</strong> The usual MOP is 5 years from purchase. It is 3 years if you bought a resale flat without a housing grant before 30 August 2010.</li>
  <li><strong>Ownership was transferred to you.</strong> HDB may count from the effective transfer date or the date you became an authorised occupier. <a href="#hdb-rental-application">Check which date applies</a> in MyHDB Page before agreeing on a start date.</li>
  <li><strong>You bought or sold a share of the flat.</strong> A new MOP starts for the owners on the effective date of the part-share resale.</li>
</ul>
<p>See <a href="${SOURCES.hdbRentEligibility}" rel="noopener">HDB’s rules for whole-flat rentals</a>. If you plan to stay in the flat and let a bedroom, check the <a href="#renting-out-hdb-rooms">bedroom rules</a>.</p>
<h3>When do you need HDB rental approval?</h3>
<p>Get written approval from HDB before you rent out the flat or a bedroom. Reapply for each new tenancy or renewal. The minimum stay is 6 months per tenant. These limits apply to both <a href="${SOURCES.hdbRentRegulations}" rel="noopener">whole flats</a> and <a href="${SOURCES.hdbRoomRegulations}" rel="noopener">bedrooms</a>.</p>
<p><strong>Can I offer a three-year lease?</strong> HDB can approve up to 3 years if every tenant is Singaporean or Malaysian. If any tenant is neither, including a non-Malaysian Singapore permanent resident, the maximum is 2 years per approval. Check the dates on the approval letter before handover.</p>
<h2 id="hdb-rental-application">How to apply for HDB rental approval</h2>
<p>For a whole flat, start with a <strong>new application</strong> in MyHDB Page or the MyHDB app. Already renting to the same tenants? Choose <strong>renewal</strong> before your approval expires. HDB assesses a renewal as a new application.</p>
<ol>
  <li><strong>Check your eligibility.</strong> Sign in to <a href="${SOURCES.myHdb}" rel="noopener">MyHDB Page</a> with Singpass. Choose <strong>My Flat → Purchased Flat → Renting Out</strong>. Choose <strong>Renting Out of Flat</strong> to print your eligibility letter.</li>
  <li><strong><a href="/rent/#hdb">Check the tenants’ eligibility</a></strong> and <a href="#hdb-rental-quota">whether the non-citizen quota applies</a> to the household.</li>
  <li><strong>Apply for the whole flat.</strong> Enter your tenants’ details. If you’ll be overseas during the tenancy, <a href="#hdb-rental-overseas">prepare the Power of Attorney</a> first. The administrative fee is $18 for each application.</li>
  <li><strong>Wait for written approval</strong> before the tenants move in. The eligibility letter alone does not authorise a tenancy.</li>
  <li><strong>Tell HDB about changes within 7 days,</strong> such as a tenant moving out. A new tenant needs HDB’s approval before moving in.</li>
</ol>
<p>Use the separate <strong>Payment of administrative fee</strong> service only if HDB has given you in-principle approval.</p>
<h3 id="hdb-rental-overseas">What if I’ll be overseas during the tenancy?</h3>
<p>Ask a solicitor to prepare a Power of Attorney in HDB’s format. You must lodge a certified true copy with the High Court and include it with your application. See HDB’s <a href="${SOURCES.hdbRentApply}" rel="noopener">whole-flat application instructions</a>.</p>
<h3 id="hdb-tenant-list">How do I prove a tenant is registered?</h3>
<p>Sign in to <a href="${SOURCES.myHdb}" rel="noopener">MyHDB Page</a> and go to My Flat → Purchased Flat → Renting Out. Choose the flat or bedroom option, then <strong>Enquiry on Tenants</strong> to print HDB’s letter listing the registered tenants. Tenants can also <a href="/rent/#hdb-tenant-check">check their own registration with HDB</a>.</p>
<h3>Who may be your tenant</h3>
<p>Tenants must be Singapore Citizens, Singapore Permanent Residents, or non-citizens legally residing in Singapore on an Employment Pass, S Pass, Work Permit, Student Pass, Dependant Pass or Long-Term Social Visit Pass with at least 6 months’ validity at the date of application. For a whole flat, Work Permit holders in construction, manufacturing, marine and process must be Malaysian. The manufacturing restriction does not apply to bedrooms. Tourists cannot rent. Check the <a href="/rent/#hdb-bedroom">separate bedroom rules</a>.</p>
<p>Tenants generally cannot own another HDB flat or rent a public rental flat from HDB. HDB lists limited exceptions, including owners who may rent out their own flat and do so within a month. Someone who owns an EC still within its MOP cannot be your tenant.</p>
<h3>How many tenants</h3>
<div class="guide-data cols-2">
<table aria-label="Maximum number of tenants in an HDB flat" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Flat type</th><th scope="col" role="columnheader">Maximum tenants</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Flat type">1-room and 2-room</td><td role="cell" data-label="Maximum tenants">4</td></tr>
  <tr role="row"><td role="cell" data-label="Flat type">3-room</td><td role="cell" data-label="Maximum tenants">6</td></tr>
  <tr role="row"><td role="cell" data-label="Flat type">4-room and bigger</td><td role="cell" data-label="Maximum tenants">8, reverting to 6 for a rental period that extends beyond 31 December 2028</td></tr>
  </tbody>
</table>
</div>
<p>HDB says the maximum does not apply if all the tenants renting a whole flat are from the same family unit.</p>
<h3>Your responsibilities as owner</h3>
<p>HDB holds the owner responsible for what happens in the flat. You must make sure only the authorised tenants live there, that they are legally residing in Singapore, that they use it only as a home and that they do not sublet it. If you live overseas during the rental, you must appoint an attorney to manage the flat, and that attorney cannot be one of the tenants.</p>

<h2 id="hdb-rental-quota">How do I check the HDB rental quota for my block?</h2>
<p>Open <a href="${SOURCES.hdbQuota}" rel="noopener">HDB’s non-citizen quota checker for flat rentals</a>. Choose Flat Owner or Tenant, enter the postal code or the block number and street, then select the option that describes everyone who will rent the flat.</p>
<p><strong>Check in the month the owner applies to HDB.</strong> HDB updates the figures on the first day of each month. If you check in December and the owner submits the application in January, check again in January. The owner still needs HDB’s approval before anyone moves in.</p>
<h3>Does the quota apply to my tenants?</h3>
<p>HDB limits the share of flats rented to non-Malaysian non-citizens, including Singapore permanent residents. The limits are 8% at the neighbourhood level and 11% at the block level.</p>
<ul>
  <li><strong>Renting a bedroom?</strong> The quota does not apply. The <a href="#renting-out-hdb-rooms">bedroom rental rules</a> still apply.</li>
  <li><strong>Only Singaporean or Malaysian tenants?</strong> The quota does not apply.</li>
  <li><strong>Renting to a family?</strong> The family is exempt if it includes at least one Singaporean and all unrelated tenants are Singaporean or Malaysian.</li>
  <li><strong>Sharing with a friend?</strong> Two unrelated friends, one Singaporean and one non-Malaysian permanent resident, still need to check the quota. If either limit has been reached, they cannot rent the whole flat together.</li>
</ul>
<p>Looking for an ethnic quota? HDB’s <a href="${SOURCES.hdbResaleQuota}" rel="noopener">Ethnic Integration Policy and permanent resident quota check</a> is for resale purchases. For a tenancy, use the rental checker above.</p>

<h2 id="renting-out-hdb-rooms">Renting out rooms in your HDB flat</h2>
<p>You can rent out bedrooms in a 3-room or bigger flat with HDB approval. The owners and authorised occupiers must keep living there. Locking a room while the owner lives elsewhere does not qualify.</p>
<div class="guide-data cols-3">
<table aria-label="HDB limits for renting out bedrooms" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Flat type</th><th scope="col" role="columnheader">Rooms to let</th><th scope="col" role="columnheader">People including you</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Flat type">1-room and 2-room</td><td role="cell" data-label="Rooms to let">None</td><td role="cell" data-label="People including you">Not applicable</td></tr>
  <tr role="row"><td role="cell" data-label="Flat type">3-room</td><td role="cell" data-label="Rooms to let">1</td><td role="cell" data-label="People including you">6</td></tr>
  <tr role="row"><td role="cell" data-label="Flat type">4-room and bigger</td><td role="cell" data-label="Rooms to let">2</td><td role="cell" data-label="People including you">8, reverting to 6 for a rental period that extends beyond 31 December 2028</td></tr>
  </tbody>
</table>
</div>
<ul>
  <li><strong>Apply before the tenancy starts.</strong> In <a href="${SOURCES.myHdb}" rel="noopener">MyHDB Page</a>, choose My Flat → Purchased Flat → Renting Out. Use the <a href="${SOURCES.hdbRoomApply}" rel="noopener">bedroom application</a>. HDB gives the result immediately online.</li>
  <li><strong>Fee:</strong> $9 for each bedroom.</li>
  <li><strong>Minimum stay:</strong> 6 months for each tenant.</li>
  <li><strong>Quota:</strong> the non-citizen quota does not apply to bedrooms.</li>
  <li><strong>Rooms:</strong> only bedrooms built by HDB count. A partitioned room cannot be rented out as a bedroom.</li>
</ul>
<p>HDB’s eligibility page for bedrooms does not list a Minimum Occupation Period, unlike the page for whole flats. If you have owned your flat for under five years, check with HDB before you advertise. See HDB’s <a href="${SOURCES.hdbRoomEligibility}" rel="noopener">eligibility</a> and <a href="${SOURCES.hdbRoomRegulations}" rel="noopener">regulations</a> for bedrooms.</p>

<h2 id="renting-out-an-ec">Renting out an executive condominium (EC)</h2>
<p>You may rent out a whole EC unit only after its Minimum Occupation Period. That is 5 years for most ECs, and 10 years where the land tender closed on or after 8 May 2026. It is counted from the date of the Temporary Occupation Permit.</p>
<p><strong>Renting out an EC bedroom during the MOP?</strong> You can do so without prior HDB approval. You must register the rental with HDB within 7 days of renting out the room. Tell HDB if you renew or end the tenancy or if your tenants’ details change. See HDB’s <a href="${SOURCES.hdbEcConditions}" rel="noopener">conditions after buying an EC</a>.</p>

<h2 id="renting-out-a-private-condo-or-house">Renting out a private condo or house</h2>
<p>Every occupant must stay at least three consecutive months. A private home normally houses up to six unrelated people. For seven or eight, the owner must first register an eligible home with URA.</p>
<ul>
  <li><strong>Occupancy cap.</strong> The temporary increase to eight unrelated people runs until 31 December 2028. URA requires at least 90 square metres of lot area, registration and a $20 fee. Check <a href="${SOURCES.uraRenting}" rel="noopener">URA’s conditions for the higher cap</a>, including any prior cancellation and the MOP for an EC.</li>
  <li><strong>Subletting.</strong> The cap applies to tenants who sublet as well, and URA says the owner must ensure tenants follow the rules.</li>
</ul>
<p>Check your development’s by-laws too. The management corporation can set house rules on move-ins, renovation hours and use of facilities that your tenant must follow.</p>

<h2>The tenancy agreement and stamp duty</h2>
<p>Put the rent, term, deposit, repairs and early exit terms in writing. The <a href="${SOURCES.irasPayer}" rel="noopener">tenant pays stamp duty</a> unless the agreement says otherwise. Pay <a href="${SOURCES.irasStampTiming}" rel="noopener">within 14 days of signing</a> in Singapore, or within 30 days of receiving the agreement in Singapore if it was signed overseas.</p>
<p><a href="${SOURCES.irasLease}" rel="noopener">IRAS uses the higher of contract rent and market rent</a>. Include charges for furniture, maintenance and services. Exclude GST. Average annual rent of $1,000 or less is exempt. Otherwise, for a lease of up to four years duty is 0.4% of the total rent. For longer or indefinite leases use 0.4% of four times the average annual rent.</p>
<div class="callout"><strong>How much stamp duty applies to a two-year lease?</strong>
<p>A two-year lease at $3,400 a month has a total rent of $81,600. If market rent is no higher and there are no extra charges, lease duty is 0.4% × $81,600 = <strong>$326</strong>, rounded down to the nearest dollar.</p>
<p>With market rent of $3,600 a month, use $86,400 over 24 months. Duty rises to <strong>$345</strong>. <a href="/rent/#lease-duty">Calculate stamp duty for your lease</a>.</p></div>

<h2>Tax on rental income</h2>
<p>Net rental income is taxable and is declared in your own income tax return. IRAS taxes rent from the date it is due, not the date you receive it. You may deduct expenses incurred to produce the rent, such as mortgage interest, property tax, fire insurance, maintenance and the cost of securing a tenant.</p>
<p>For a residential property you can instead claim deemed expenses of 15% of the gross rent, and still claim mortgage interest on top. You cannot mix the two methods for the same property. Renovation, additions and initial repairs are not deductible. Keep the tenancy agreement, loan statements and receipts for at least 5 years.</p>
<p>Property tax changes too. Owner-occupier rates apply only to a home you live in, and HDB notes that the property tax on a flat is revised when it is rented out. IRAS publishes the <a href="https://www.iras.gov.sg/taxes/property-tax/property-owners/property-tax-rates" rel="noopener">current property tax rates</a>.</p>

<h2>Steps to rent out your home</h2>
<ol>
  <li>Confirm you are allowed to: citizenship and MOP for an HDB flat, and the non-citizen quota for your block.</li>
  <li>Set a rent using recent rentals in your town or project. Compare <a href="/insights/singapore-rental-market-3q-2026.html#hdb-median-rents-by-town">HDB rents by flat type in 25 towns</a> for July to September 2026.</li>
  <li>Check each prospective tenant’s identity and pass, and that the number of occupants is within the cap.</li>
  <li>Sign the tenancy agreement and have it stamped.</li>
  <li>For an HDB flat, obtain HDB’s approval before the tenants move in.</li>
  <li>Hand over with a dated inventory and photographs, and note the dates for renewal and for your tax return.</li>
</ol>
<p>If you would rather have this handled for you, see <a href="/rent-out/">renting out with Joe</a>. If you are weighing renting against selling, start with <a href="/valuation.html">a free valuation</a> so you can compare the rent with what a sale would release.</p>

<h2>Official sources and review date</h2>
<p>Reviewed ${reviewed} against HDB’s <a href="${SOURCES.hdbRentEligibility}" rel="noopener">Eligibility for renting out a flat</a> (page last updated 1 November 2026) and <a href="${SOURCES.hdbRentRegulations}" rel="noopener">Regulations for renting out a flat</a>, URA’s <a href="${SOURCES.uraRenting}" rel="noopener">Renting property</a> (last updated 6 November 2026), IRAS’s <a href="${SOURCES.irasStampRates}" rel="noopener">stamp duty rates</a> and IRAS’s <a href="${SOURCES.irasRentalIncome}" rel="noopener">Income from property rented out</a> (last updated 15 October 2026). The application, bedroom and EC sections were checked on 23 December 2026 against the HDB pages linked in each section.</p>
<p>On 24 December 2026, we checked the household exceptions and monthly update schedule in HDB’s rental quota service and reviewed HDB’s separate resale quota guidance.</p>
<p>On 1 January 2027 we checked HDB’s rules for ownership changes, applications by overseas owners and EC bedroom rentals.</p>
<p>On 30 December 2026 we checked the approval periods for flats and bedrooms, the Work Permit conditions and the lease duty examples against HDB and IRAS.</p>
<p>On 27 December 2026, we checked the fees, room limits and lease end dates against HDB’s <a href="${SOURCES.hdbRentApply}" rel="noopener">application process</a> and <a href="${SOURCES.hdbRoomEligibility}" rel="noopener">bedroom rules</a>, plus the separate <a href="${SOURCES.hdbEcConditions}" rel="noopener">EC conditions</a> and <a href="${SOURCES.uraRenting}" rel="noopener">URA occupancy limits</a>.</p>`,
    faqs: [
      ['Can I rent out my whole HDB flat?', 'Only if you are a Singapore Citizen owner who has met the Minimum Occupation Period, and only with HDB’s approval. Singapore Permanent Resident owners may not rent out a whole flat, and HDB says owners of Prime and Plus flats may not do so even after their 10-year MOP. For a transfer or part-share resale, check how HDB counts your MOP before agreeing on a start date.'],
      ['Can I apply to rent out my HDB flat if I’ll be overseas?', 'Yes, if you meet HDB’s whole-flat rental rules. Ask a solicitor to prepare a Power of Attorney in HDB’s format. A certified true copy must be lodged with the High Court and included with your application.'],
      ['How much does HDB rental approval cost?', 'HDB charges an administrative fee of $18 for each application to rent out a whole flat, and $9 for each bedroom if you rent out rooms. A renewal counts as a new application.'],
      ['Can I rent out a room in my HDB flat?', 'Yes, if you own a 3-room or bigger flat, get HDB’s approval first and keep living there. You may rent out 1 bedroom in a 3-room flat and 2 in a 4-room or bigger flat.'],
      ['Can I rent out my EC before the MOP?', 'Not the whole unit. HDB allows that only after the Minimum Occupation Period. During the MOP you may rent out bedrooms without prior HDB approval. Register the rental with HDB within 7 days and notify HDB of renewals, terminations and changes to tenants’ details.'],
      ['What is the minimum rental period in Singapore?', 'The minimum is 6 months per tenant for an HDB flat or bedroom and three consecutive months for a private home. HDB approval can cover up to three years if all tenants are Singaporean or Malaysian, or up to two years otherwise. Owners must reapply for renewals.'],
      ['How many tenants can I have?', 'In an HDB flat: 4 in a 1-room or 2-room flat, 6 in a 3-room flat and 8 in a 4-room or bigger flat, reverting to 6 for a rental period that extends beyond 31 December 2028. In a private home smaller than 90 square metres the cap is six unrelated persons; larger homes may house eight until 31 December 2028 if registered with URA.'],
      ['What is the non-citizen quota for HDB rentals?', 'For whole flats, HDB’s limits are 8% at the neighbourhood level and 11% at the block level. Check in the month the owner applies to HDB if a tenant is neither Singaporean nor Malaysian. Bedroom rentals are exempt. A family is exempt if it includes at least one Singaporean and all unrelated tenants are Singaporean or Malaysian.'],
      ['Is rental income taxable in Singapore?', 'Yes. Net rental income is taxable. You may deduct actual expenses such as mortgage interest, property tax, fire insurance and maintenance, or for a residential property claim deemed expenses of 15% of gross rent plus mortgage interest.'],
    ],
  },
  SALE_PROCEEDS_ARTICLE,
  ...SELLER_QUESTION_ARTICLES,
  INTENT_TO_SELL_ARTICLE,
];

// The seller's guide hub: every selling guide, in the order an owner needs it.
export const HUB = {
  path: 'sell/guide/index.html',
  url: 'https://joetay.com/sell/guide/',
  modified: '2027-01-01',
  title: 'HDB Valuation Request, $120 Fee & Selling Steps | PropertySG',
  headline: 'HDB valuation request and selling steps',
  description: 'Submit your HDB valuation request by the next working day after the Option Date. Have your HFE reference and OTP scan ready. The buyer pays $120.',
  steps: [
    {
      title: 'Know what your home is worth',
      intro: 'Compare sales in the same block or condo first. Look for a similar size, floor and remaining lease. Asking prices alone cannot tell you what buyers actually paid.',
      links: [
        ['/neighbour-prices/', 'Your block’s sold prices', 'Check recent HDB resale transactions by block and street or postal code.'],
        ['/hdb-prices/', 'HDB resale prices by town', 'Median price by flat type for all 26 towns, updated monthly.'],
        ['/condo-prices/', 'Condo prices by district', 'Resale prices per square foot from URA caveats.'],
        ['/insights/hdb-valuation-explained.html#hdb-valuation-fee', 'HDB valuation request and fee', 'The buyer pays HDB $120 including GST. See when to apply and how cash over valuation works.'],
      ],
    },
    {
      title: 'Check that you can sell, and what it triggers',
      intro: 'An HDB flat must meet its Minimum Occupation Period. Any home sold soon after purchase may attract Seller’s Stamp Duty.',
      links: [
        ['/insights/selling-hdb-after-mop-singapore.html', 'Selling an HDB flat after MOP', 'Check when you can sell and estimate your cash with the HDB sale proceeds calculator.'],
        ['/insights/hdb-intent-to-sell.html', 'HDB Intent to Sell', 'How to register, the 7-day wait, and what to do if it expires.'],
        ['/insights/seller-stamp-duty-singapore.html', 'Seller’s Stamp Duty: rates and rules', 'The holding period and rates for homes bought before and after 4 July 2025.'],
      ],
    },
    {
      title: 'Plan the timeline',
      intro: 'HDB’s eight weeks starts only when it accepts the resale application. The whole sale takes longer.',
      links: [
        ['/insights/how-long-to-sell-hdb-singapore-2026.html', 'How long it takes to sell an HDB flat', 'Work back from your move date. Check how long each step takes, from listing to HDB completion.'],
      ],
    },
    {
      title: 'Follow the steps and know the costs',
      intro: 'What to do in order, what each party pays, and how to estimate the cash and CPF you will receive.',
      links: [
        ['/insights/how-to-sell-hdb-flat-singapore.html', 'How to sell an HDB flat', 'Intent to Sell, Option to Purchase, resale application and completion, with a net-proceeds example.'],
        ['/insights/hdb-sale-proceeds-when-you-get-the-money.html', 'When you get the sale money', 'When the deposit, cash and CPF refund arrive, with an example by date.'],
        ['/insights/hdb-legal-fees-for-sellers.html', 'HDB legal fees for sellers', 'HDB’s fee at your price, and when you must appoint a private solicitor.'],
        ['/insights/how-to-sell-condo-singapore.html', 'How to sell a condo', 'Pricing from caveats, the option, lawyers, the CPF refund and completion.'],
        ['/insights/property-agent-commission-singapore.html', 'Property agent commission', 'Commission is negotiable. What to compare, when it is paid and how GST applies.'],
      ],
    },
    {
      title: 'Decide what happens next',
      intro: 'If you are buying again, the order of the two transactions affects stamp duty, loans and where you live in between.',
      links: [
        ['/insights/sell-hdb-first-or-buy-condo-first.html', 'Sell first or buy first?', 'The stamp duty, loan and timing consequences of each order.'],
        ['/insights/hdb-temporary-extension-of-stay-sellers.html', 'Staying on after completion', 'Who can stay for up to 3 months, what it costs and what the buyer must agree to.'],
        ['/insights/15-month-wait-out-removed-private-owners-hdb.html', 'The 15-month wait-out is gone', 'What changed for private owners buying a resale flat.'],
        ['/stamp-duty-calculator/', 'Stamp duty calculator', 'Buyer’s Stamp Duty and ABSD on your next home.'],
        ['/buy/', 'Buying a resale HDB flat or condo', 'See how a buyer’s agent can help you shortlist homes and compare asking prices.'],
        ['/rent/', 'Renting between homes', 'If your move-in date falls after completion, check how a tenant’s agent can help with the search and lease.'],
      ],
    },
    {
      title: 'Or keep it and rent it out',
      intro: 'Renting has its own rules, and they differ for HDB flats and private homes.',
      links: [
        ['/insights/renting-out-hdb-condo-singapore.html', 'Renting out an HDB flat or condo', 'Who may rent out, minimum periods, occupancy caps, stamp duty and tax.'],
        ['/insights/singapore-rental-market-3q-2026.html#gross-rental-yield-by-town', 'HDB rental yields in 3Q 2026', 'Compare estimated 4-room gross yields in 24 towns and see how many sales support each median price.'],
      ],
    },
  ],
};

export const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const SKIP_LINK_CSS = '.skip-link{position:absolute;left:-9999px;top:0;z-index:10050;background:#0b1e3f;color:#fff;padding:12px 20px;border-radius:0 0 10px 0;font-weight:700;text-decoration:none}.skip-link:focus{left:0;outline:2px solid #10b981;outline-offset:2px}';
export const AUTHOR = { '@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', name: 'Joe Tay', url: 'https://joetay.com/about-joe/', identifier: 'CEA R009618D' };
export const PUBLISHER = { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/', alternateName: 'Joe Tay' };
export const BYLINE = '<div class="article-byline"><picture><source type="image/webp" srcset="/joe-tay-propertysg-advisor-400.webp"><img src="/joe-tay-propertysg-advisor-400.jpg" alt="Joe Tay" width="40" height="40" loading="lazy" decoding="async"></picture><div>By <strong><a href="/about-joe/">Joe Tay</a></strong> · Division Director, ERA Realty Network · CEA R009618D</div></div>';
export const FOOTER = `<footer class="blog-footer">
${siteFooterHtml()}
<div class="blog-footer-inner"><p>&copy; 2026 PropertySG · <a href="/">Home</a> · <a href="/privacy-policy.html">Privacy Policy</a> · <a href="mailto:joe@joetay.com">joe@joetay.com</a></p><p class="creds">Joe Tay, Division Director · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · CEA Reg. No. R009618D</p></div>
</footer>`;
const ldJson = (schemas) => schemas.map((schema) => `<script type="application/ld+json">\n${JSON.stringify(schema, null, 2)}\n</script>`).join('\n');
export const whatsapp = (text) => `https://wa.me/6581881488?text=${encodeURIComponent(text)}`;

export function headHtml({ title, description, url, ogType, ogTitle, extraMeta = '', schemas, stylesheet, extraCss = '' }) {
  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="manifest" href="/site.webmanifest">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="en-SG" href="${url}">
<link rel="alternate" hreflang="x-default" href="${url}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(ogTitle)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="https://joetay.com/joetay-social-preview.jpg">
${extraMeta}${ldJson(schemas)}
${fontLinksHtml()}
<link rel="stylesheet" href="${stylesheet}">
<style>${SKIP_LINK_CSS}${extraCss}</style>
<link rel="alternate" type="application/atom+xml" title="PropertySG Insights" href="https://joetay.com/insights/feed.xml">
<link rel="alternate" type="application/feed+json" title="PropertySG Insights (JSON Feed)" href="https://joetay.com/insights/feed.json">
<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
${SITE_THEME_ASSETS_HTML}
${mobileHeaderAssetsHtml()}
</head>`;
}

// The consistency guard requires every insights article to link every sibling,
// so the list is the whole feed (which names each article once) minus this one.
const FEED_ITEMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'insights/feed.json'), 'utf8')).items
  .map((item) => [item.url.match(/\/insights\/([^/]+)\.html$/)[1], item.title]);

function relatedGuides(currentSlug) {
  const own = ARTICLES.map((article) => article.slug);
  const others = ARTICLES.filter((article) => article.slug !== currentSlug);
  return `<aside class="callout" aria-labelledby="related-guides-title"><strong id="related-guides-title">More for sellers and landlords</strong><ul style="margin-bottom:0">
    <li><a href="/sell/guide/">The seller’s guide: every selling guide in order</a></li>
    <li><a href="/faq/">Selling and renting out: common questions</a></li>
${others.map((article) => `    <li><a href="${article.slug}.html">${esc(article.headline)}</a></li>`).join('\n')}
${FEED_ITEMS.filter(([slug]) => slug !== currentSlug && !own.includes(slug)).map(([slug, title]) => `    <li><a href="${slug}.html">${esc(title)}</a></li>`).join('\n')}
  </ul></aside>`;
}

export function articlePage(article) {
  const url = `https://joetay.com/insights/${article.slug}.html`;
  // Reused by generate-price-changes.mjs, which sets its own date and notice.
  const publishedOn = article.published || published;
  const faqHtml = article.faqs.map(([question, answer]) => `<h3>${esc(question)}</h3>\n<p>${esc(answer)}</p>`).join('\n');
  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'Article', headline: article.headline,
      description: article.description, image: 'https://joetay.com/joetay-social-preview.jpg',
      datePublished: publishedOn, dateModified: article.modified || publishedOn, inLanguage: 'en-SG',
      ...(article.citations ? { citation: article.citations } : {}),
      author: AUTHOR, publisher: PUBLISHER, mainEntityOfPage: url,
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
        { '@type': 'ListItem', position: 2, name: 'Insights', item: 'https://joetay.com/insights/' },
        { '@type': 'ListItem', position: 3, name: article.breadcrumb || article.headline, item: url },
      ],
    },
    {
      '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: article.faqs.map(([name, text]) => ({
        '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text },
      })),
    },
    ...(article.extraSchemas || []),
  ];
  if (!guideEndCtaHtml(article.slug)) throw new Error(`${article.slug}: add its end-of-guide prompt to scripts/lib/guide-cta.mjs`);
  return `${headHtml({
    title: article.title, description: article.description, url, ogType: 'article', ogTitle: article.headline,
    extraMeta: `<meta property="article:author" content="Joe Tay">
<meta property="article:published_time" content="${publishedOn}">
<meta property="article:modified_time" content="${article.modified || publishedOn}">
<meta property="article:section" content="${esc(article.category)}">
${article.stabilizeAnswerLinks ? ANSWER_LINK_SCRIPT + '\n' : ''}${article.module ? '<link rel="stylesheet" href="/assets/decision-tools.css">\n' : ''}`,
    schemas, stylesheet: 'blog.css', extraCss: article.extraCss || '',
  })}
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath: `/insights/${article.slug}.html` })}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><a href="/insights/">Insights</a><span class="sep">›</span><span aria-current="page">${esc(article.breadcrumb || article.headline)}</span></div>
<header class="article-header"><div class="article-meta-top"><span class="cat">${esc(article.category)}</span><span class="dot" aria-hidden="true">·</span><span>${article.readTime}</span><span class="dot" aria-hidden="true">·</span><time datetime="${article.modified || publishedOn}">${article.modified ? `Updated ${visibleDate(article.modified)}` : visibleDate(publishedOn)}</time></div>
<h1 id="article-title">${esc(article.headline)}</h1><p class="article-lede">${esc(article.lede)}</p>${article.shortcuts ? `
<nav class="${article.shortcutClass}" aria-label="${esc(article.shortcutLabel)}">
${article.shortcuts.map(([href, label]) => `  <a href="${href}">${esc(label)}</a>`).join('\n')}
</nav>` : ''}
${BYLINE}</header>
<section class="article-body" aria-labelledby="article-title">
${article.body}
${relatedGuides(article.slug)}
<h2>Frequently asked questions</h2>
${faqHtml}
<div class="callout"><strong>Important</strong><p>${article.disclaimer || DISCLAIMER}</p></div>
${guideEndCtaHtml(article.slug)}
</section></article></main>
${FOOTER}
<script src="/assets/conversion-tracking.js" defer></script>${article.module ? `
<script type="module" src="${article.module}"></script>` : ''}
${consentBannerHtml()}
</body>
</html>
`;
}

export function hubPage() {
  const steps = HUB.steps.map((step, index) => `<h2 id="step-${index + 1}"><span class="sg-num">${index + 1}.</span> ${esc(step.title)}</h2>
<p>${esc(step.intro)}</p>
<ul class="sg-links">
${step.links.map(([href, label, note]) => `  <li><a href="${href}">${esc(label)}</a><span>${esc(note)}</span></li>`).join('\n')}
</ul>`).join('\n');
  const schemas = [
    {
      '@context': 'https://schema.org', '@type': 'CollectionPage', name: HUB.headline, description: HUB.description,
      url: HUB.url, dateModified: HUB.modified, inLanguage: 'en-SG', author: AUTHOR, publisher: PUBLISHER,
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
        { '@type': 'ListItem', position: 2, name: 'Seller’s guide', item: HUB.url },
      ],
    },
  ];
  return `${headHtml({
    title: HUB.title, description: HUB.description, url: HUB.url, ogType: 'website', ogTitle: HUB.headline,
    schemas, stylesheet: '/insights/blog.css',
    extraCss: `
.blog-main{padding-top:28px}
.article-breadcrumb{margin-bottom:16px}
.article-header{margin-bottom:24px;padding-bottom:0;border:0}
.article h1{margin-bottom:14px;text-wrap:balance}
.article-lede{margin-bottom:16px}
.sg-actions{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px}
.sg-actions a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:9px 16px;border:1px solid currentColor;border-radius:10px;font-size:.94rem;line-height:1.35;font-weight:700;text-align:center}
.sg-actions a:first-child{color:#fff;background:var(--emerald-aa);border-color:var(--emerald-aa)}
.sg-actions a:first-child:hover{background:var(--emerald-dark);border-color:var(--emerald-dark)}
.sg-actions a:focus-visible{outline:3px solid var(--navy);outline-offset:3px}
html.jt-theme-dark #main .article{background:transparent}
html.jt-theme-dark .sg-actions a:first-child{color:#fff;border-color:#6ee7c1}
html.jt-theme-dark .sg-actions a:focus-visible{outline-color:#fff}
@media(max-width:480px){.sg-actions a{flex:1 1 118px;padding:9px 7px}}
@media print{.sg-actions{display:none}}
.article-body ul.sg-links{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:12px}
.article-body ul.sg-links li{margin:0;padding:16px 18px;border:1px solid rgba(11,30,63,.14);border-radius:12px;background:#fff}
.article-body ul.sg-links a{display:inline-block;font-weight:700;margin-bottom:4px}
.article-body ul.sg-links span{display:block;font-size:.93rem;line-height:1.5;color:#4a5872}
@media(min-width:720px){.article-body ul.sg-links{grid-template-columns:1fr 1fr}}
.article-body h2[id]{scroll-margin-top:84px}
.article-body #hdb-valuation-request{scroll-margin-top:88px;margin-top:0;font-size:1rem}
.sg-request-links{display:flex;flex-wrap:wrap;gap:0 22px;margin:-8px 0 14px}
.article-body .sg-request-links a{display:flex;align-items:center;min-height:44px;padding:6px 0;border-bottom:0;text-decoration:underline;text-underline-offset:3px;line-height:1.45;font-weight:600}
.sg-request-links a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.article-body #valuation-deadlines{scroll-margin-top:max(88px,4.5rem);border-top:1px solid rgba(11,30,63,.18);margin-top:28px;padding-top:16px;overflow-wrap:anywhere}
.article-body #valuation-deadlines h3{font-size:1.125rem;line-height:1.4;margin:0 0 12px;text-wrap:balance}
#valuation-deadlines summary{cursor:pointer;font-weight:600;padding:10px 0;min-height:44px}
#valuation-deadlines summary:focus-visible{outline:2px solid currentColor;outline-offset:2px}
#valuation-deadlines .sg-request-links{margin-top:6px}
#hdb-option-tool label,#otp-dates span{display:block;font-weight:600}
@media (scripting:none){#hdb-option-tool{display:none}}
#otp-date{display:block;box-sizing:border-box;width:100%;max-width:22rem;min-width:0;min-height:48px;font:inherit;color:inherit;background:transparent;border:1px solid #65758b;border-radius:8px;padding:8px 10px;margin:6px 0}
#otp-date:focus-visible{outline:3px solid var(--emerald-aa);outline-offset:3px}
#otp-date:disabled{cursor:not-allowed;opacity:.55}
#otp-dates{display:block;line-height:1.5;margin-bottom:12px;font-variant-numeric:tabular-nums}
#otp-request:not(:empty){margin-bottom:6px}
html.jt-theme-dark .article-body #valuation-deadlines{border-color:rgba(255,255,255,.25)}
html.jt-theme-dark #otp-date{color-scheme:dark;border-color:#93a0b4;outline-color:#6ee7c1}
.article-body #valuation-request-details{scroll-margin-top:max(84px,4.25rem)}
.sg-request-facts{container-type:inline-size;margin:0 0 12px;line-height:1.5}
.sg-request-facts>div{display:grid;gap:3px 20px;padding:8px 0;border-top:1px solid rgba(11,30,63,.14);overflow-wrap:anywhere}
.sg-request-facts dt{font-weight:700}
.sg-request-facts dd{margin:0}
@container (min-width:30rem){.sg-request-facts>div{grid-template-columns:32% 1fr;padding:12px 0}}
html.jt-theme-dark .sg-request-facts>div{border-color:rgba(255,255,255,.18)}
.article-body #valuation-checklist{scroll-margin-top:100px;margin-top:32px}
.article-body #valuation-checklist-heading{margin-top:0;text-wrap:balance}
.article-body #valuation-checklist li{margin-bottom:12px}
.article-body #valuation-checklist .sg-actions{margin-bottom:0}
.article-body #request-heading{font-size:1.3rem;line-height:1.35;margin:0 0 10px}
.article-body .callout li::marker{color:var(--emerald-aa);font-weight:700}
.article-body .callout li{margin-bottom:14px}
.article-body .callout p:last-child{margin:0}
html.jt-theme-dark .article-body .callout li::marker{color:#6ee7c1}
html.jt-theme-dark .article-body ul.sg-links li{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.14)}
html.jt-theme-dark .article-body ul.sg-links span{color:#c3cede}`,
  })}
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath: '/sell/guide/' })}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><span aria-current="page">Seller’s guide</span></div>
<header class="article-header">
<h1 id="article-title">${esc(HUB.headline)}</h1>
<p class="article-lede">Buying a resale flat with CPF or a loan? The buyer pays HDB <b>$120 including GST</b> and must apply by the <b>next working day after the Option Date</b>.</p>
<nav class="sg-actions" aria-label="Buying or selling">
  <a href="#valuation-deadlines">OTP deadlines</a>
  <a href="#step-1">Selling steps</a>
</nav>
${BYLINE}</header>
<section class="article-body" aria-labelledby="article-title">
<aside class="callout" id="hdb-valuation-request" aria-labelledby="request-heading" tabindex="-1">
<h2 id="request-heading">How to submit an HDB valuation request</h2>
<p>The buyer or their appointed salesperson submits the Request for Value. Skip this step if you pay entirely in cash, without CPF or a loan.</p>
<nav class="sg-request-links" aria-label="Prepare and submit your request">
  <a href="#valuation-checklist">Check what to prepare</a>
  <a href="${SOURCES.hdbDashboard}" rel="noopener">My Flat Dashboard on HDB’s website</a>
</nav>
<ol>
  <li><b>Check the Option to Purchase (OTP).</b> Apply by the next working day after the Option Date. If it’s Friday and Monday is a working day, submit by Monday. HDB counts <a href="https://www.hdb.gov.sg/e-resale/resale-purchase-of-an-hdb-resale-flat" rel="noopener">weekdays except public holidays</a>.</li>
  <li><b>Choose “I am a resale flat buyer”.</b> Sign in with Singpass, confirm how you’ll pay and upload a scan of page 1 of the OTP. Pay HDB <a href="/insights/hdb-valuation-explained.html#hdb-valuation-fee">$120 including GST</a>. See <a href="https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase/request-for-value" rel="noopener">HDB’s submission instructions</a>.</li>
  <li><b>Wait for the result.</b> HDB emails the buyer when it’s ready, usually within 10 working days of submission. Check My Flat Dashboard before exercising the OTP. The 21 calendar days to exercise include weekends and holidays.</li>
</ol>
<section id="valuation-deadlines" aria-labelledby="deadline-heading" tabindex="-1">
<h3 id="deadline-heading">When is my HDB valuation request due?</h3>
<p>If you’re using CPF or a loan, apply by the next working day after the Option Date. You have 21 calendar days to exercise the OTP.</p>
<div id="hdb-option-tool" data-dates-only="true">
  <label for="otp-date">Option Date on your OTP</label>
  <input type="date" id="otp-date" autocomplete="off" aria-describedby="otp-dates" disabled>
  <output id="otp-dates" for="otp-date" aria-live="polite" aria-atomic="true"><span id="otp-request"></span><span id="otp-expiry">See the holiday example below.</span></output>
</div>
<details>
<summary>Example over a holiday weekend</summary>
<p>For an Option Date of Friday 5 February 2027, submit by <b>Tuesday 9 February</b>. Monday 8 February is a public holiday. The option expires at 4pm on Friday 26 February, Singapore time.</p>
<p>Check your signed OTP and Singapore’s public holidays for <a href="https://www.mom.gov.sg/newsroom/press-releases/2025/0616-public-holidays-for-2026" rel="noopener">2026</a> and <a href="https://www.mom.gov.sg/newsroom/press-releases/2026/0618-public-holidays-for-2027" rel="noopener">2027</a>.</p>
</details>
<nav class="sg-request-links" aria-label="After checking the deadlines">
  <a href="${SOURCES.hdbDashboard}" rel="noopener">Open My Flat Dashboard</a>
  <a href="/buy/#hdb-option-calculator">Check the exercise fee</a>
</nav>
</section>
<p><a href="#valuation-request-details">Fee, inspection and validity</a> · <a href="/insights/hdb-valuation-explained.html#cov-calculator">Calculate your COV</a></p>
</aside>
<script src="/assets/hdb-option.js" defer></script>
${steps}
<h2 id="valuation-request-details">HDB valuation request fee and deadlines</h2>
<dl class="sg-request-facts" aria-label="HDB valuation request facts">
  <div><dt>What is the HDB valuation fee?</dt><dd>The buyer pays HDB $120 including GST for the Request for Value.</dd></div>
  <div><dt>When is the Request for Value due?</dt><dd>Apply by the next working day after the Option Date on your OTP.</dd></div>
  <div><dt>How long does HDB take?</dt><dd>The valuation result is typically ready within 10 working days of submission. HDB emails the buyer.</dd></div>
  <div><dt>How long is the HDB valuation valid?</dt><dd>3 months from the day it appears in My Flat Dashboard. The buyer and seller must each submit their part of the resale application within that period.</dd></div>
  <div><dt>Who submits the request?</dt><dd>The buyer submits it through My Flat Dashboard. The buyer’s appointed salesperson can also submit it.</dd></div>
  <div><dt>What do I upload for the request?</dt><dd>A scan of page 1 of the Option to Purchase (OTP).</dd></div>
</dl>
<nav class="sg-request-links" aria-label="HDB valuation request steps">
  <a href="#valuation-deadlines">Calculate my OTP deadlines</a>
  <a href="#hdb-valuation-request">How to submit the request</a>
</nav>
<section id="valuation-checklist" aria-labelledby="valuation-checklist-heading" tabindex="-1">
<h3 id="valuation-checklist-heading">What do I need for an HDB valuation request?</h3>
<ul>
  <li><b>Flat details.</b> Have the flat address and your HDB Flat Eligibility (HFE) letter reference number ready.</li>
  <li><b>Purchase option.</b> Scan page 1 of the Option to Purchase (OTP). Check the serial number, date the seller granted the option, agreed resale price and option fee.</li>
  <li><b>Buyer and seller details.</b> HDB needs names and NRIC numbers for the seller and every buyer. Have contact details for the seller, one buyer and the person submitting the request.</li>
</ul>
<p>Use <a href="${SOURCES.hdbRequestChecklist}" rel="noopener">HDB’s checklist</a> before signing in. Keep the scan and NRIC numbers out of WhatsApp and this site’s enquiry forms.</p>
<nav class="sg-actions" aria-label="HDB valuation request">
  <a href="${SOURCES.hdbDashboard}" rel="noopener">Open My Flat Dashboard</a>
  <a href="#hdb-valuation-request">Back to submission steps</a>
</nav>
</section>
<h3>Do all buyers need an HDB valuation?</h3>
<p>No. A buyer paying entirely in cash, with no CPF and no housing loan, does not need to submit a Request for Value.</p>
<p>HDB’s valuation is a reference for the buyer’s CPF usage and housing loan. Sellers don’t submit a Request for Value before listing.</p>
<h3>When must the seller let the valuer in?</h3>
<p>If HDB requires an inspection, the appointed valuer contacts the seller. The seller must allow access within <b>3 working days after HDB notifies them of the assigned valuer</b> (HDB resale terms, clause 4.6). The buyer must wait for the outcome before exercising the option within the 21 calendar days.</p>
<h3>What do I do when the result is ready?</h3>
<p><a href="/insights/hdb-valuation-explained.html#hdb-valuation-result">Check the value in My Flat Dashboard</a> and compare it with the price on the OTP. If the price is higher, <a href="/insights/hdb-valuation-explained.html#a-worked-example">work out the cash difference</a> before deciding whether to exercise. Follow the <a href="/buy/#hdb-steps">resale buyer’s steps through completion</a>.</p>
<h3>What if the 3 months run out?</h3>
<p>Both sides must submit their parts of the resale application within the 3 months. If they don’t, the buyer has to submit a new Request for Value for the same sale.</p>
<p>Checked <time datetime="${HUB.modified}">${visibleDate(HUB.modified)}</time> against <a href="https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase/request-for-value" rel="noopener">HDB’s Request for Value page</a>.</p>
<h2 id="questions">Quick answers</h2>
<p>For short answers to the questions owners ask most, see <a href="/faq/">selling and renting out: common questions</a>. For terms such as OTP, MOP and COV, see the <a href="/glossary/">property glossary</a>.</p>
<div data-jt-checklist></div>
<div class="article-cta">
  <h3>What could you keep after the sale?</h3>
  <p>Start with a free price range based on nearby sales. If you’re planning your next move, ask Joe to walk through the costs and timing with you.</p>
  <div class="article-cta-actions">
    <a href="/valuation.html" data-cta-location="seller_guide_end" data-lead-type="valuation">Get my selling price range →</a>
    <a class="article-cta-secondary" href="${whatsapp('Hi Joe, I read your selling guide. Can we work out what I could keep after selling and when I could move?')}" target="_blank" rel="noopener" data-cta-location="seller_guide_end" data-lead-type="seller_consult">WhatsApp Joe about proceeds</a>
  </div>
</div>
</section></article></main>
${FOOTER}
<script src="/assets/conversion-tracking.js" defer></script>
<script src="/js/recaptcha-helper.js" defer></script>
<script src="/assets/checklist-offer.js" defer></script>
${consentBannerHtml()}
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputs = [
    ...ARTICLES.map((article) => [
      `insights/${article.slug}.html`,
      // Same post-processing as the other articles: TOC, then cover.
      injectCover(injectToc(articlePage(article)), loadCover(article.slug)),
    ]),
    [HUB.path, hubPage()],
  ];
  let changed = 0;
  for (const [rel, output] of outputs) {
    const file = path.join(ROOT, rel);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (current === output) continue;
    if (checkOnly) {
      console.error(`::error file=${rel}::generated seller guide is stale — run: node scripts/generate-seller-cluster.mjs`);
      process.exitCode = 1;
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, output);
      changed += 1;
    }
  }
  if (!process.exitCode) console.log(checkOnly ? `Seller cluster is current — ${outputs.length} pages` : `Seller cluster: ${changed} page(s) written`);
}
