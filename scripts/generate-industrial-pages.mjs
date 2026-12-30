#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { servicePage } from './generate-buy-rent-pages.mjs';
import { whatsapp } from './generate-seller-cluster.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const salesMap = 'https://stats.jtc.gov.sg/content/static/price-sub-page.html';
const rentalMap = 'https://stats.jtc.gov.sg/content/static/rental-sub-page.html';
const calculatorModified = '2026-12-29';
const tools = items => `<nav class="seller-jumps" aria-label="Industrial property tools">
${items.map(([href, label]) => `  <a href="${href}">${label}</a>`).join('\n')}
</nav>`;

function priceEvidence(b) {
  return `<h2 id="records">Where can I check ${b.name} sale prices and rents?</h2>
<p><strong>Sales.</strong> Search for ${b.name} in <a href="${salesMap}">JTC’s industrial sales map</a>. Compare caveats from the past 12 months by floor area, level and date. Some transactions have no caveat.</p>
<p><strong>Rents.</strong> Look up ${b.street} in <a href="${rentalMap}">JTC’s industrial rental map</a>. The middle figure is the street median. Check the loading route, lease term and fees before applying it to a ${b.name} unit.</p>
<p><a href="/industrial/transactions-rents/#rates">Work out the price or rent per square foot</a> and keep asking prices separate from completed deals. Ask Joe to confirm current availability.</p>`;
}

const comparisonCss = `
.article{overflow-wrap:anywhere;min-width:0}
.article-body .callout[id]{scroll-margin-top:96px}
.article-body .lease-compare :is(button,input){max-width:100%;scroll-margin-block:110px 100px}
.article-body .lease-compare input{font-size:max(1rem,16px)}
.article-body .lease-compare legend{max-width:100%}
.lease-compare .lease-controls{display:flex;gap:10px;flex-wrap:wrap}
.lease-compare .lease-controls [hidden]{display:none}
.lease-compare :is(.lease-example,.clear-example){background:transparent;color:inherit;border:1px solid #8296a5}
.lease-compare [role=status]:not(:empty){scroll-margin-block:100px}
.lease-compare .lease-controls button{padding-inline:14px;line-height:1.4}
.lease-case{margin:16px 0}
.lease-case summary{min-height:44px;cursor:pointer;padding:10px 0;font-weight:600;text-decoration:underline;text-underline-offset:4px}
.lease-case summary:focus-visible{outline:2px solid currentColor;outline-offset:3px}
.article .seller-jumps{grid-template-columns:repeat(4,minmax(0,1fr))}
.article .seller-jumps a{line-height:1.35;min-height:48px}
@media(max-width:720px){
  .article .seller-jumps{grid-template-columns:repeat(2,minmax(0,1fr))}
  .article .article-header{margin-bottom:24px;padding-bottom:22px}
  .article .article-lede{margin-bottom:16px}
  .article-body ul.industrial-actions{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .article-body ul.industrial-actions li a{display:flex;align-items:center;padding:12px;line-height:1.4;height:100%;text-wrap:balance;border-bottom:0}
}
@media(max-width:360px){
  .article .article-cta{padding:24px 14px}
  .article .article-cta a{padding-inline:12px}
}
.article-body ul.industrial-actions li{padding:0}
.article-body ul.industrial-actions a{display:block;margin:0;padding:14px 16px;min-height:46px}
.lease-compare{padding:clamp(14px,3vw,24px);border:1px solid #8296a5;border-radius:16px;background:rgba(16,185,129,.045)}
.lease-compare .lease-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:20px;margin:18px 0}
#compare{scroll-margin-top:88px}
.lease-compare .lease-review:not([hidden]){display:inline-block;min-height:44px;padding:12px 0;font-weight:700}
.lease-compare fieldset{border:0;padding:0;min-width:0;margin:0}
.lease-compare legend{font-size:1.12rem;font-weight:700;padding:0}
.lease-compare label{display:block;font-size:.94rem;line-height:1.4;font-weight:600;margin:10px 0 0}
.lease-compare input{box-sizing:border-box;display:block;width:100%;min-width:0;min-height:46px;border:1px solid #8296a5;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:1rem;margin-top:5px;padding:8px}
.lease-compare button{border:0;min-height:48px;border-radius:10px;background:#07654f;color:white;font:inherit;font-weight:700;padding:10px 20px;cursor:pointer}
.lease-compare :focus-visible{outline:3px solid currentColor;outline-offset:3px}
.lease-compare button:focus-visible{outline-color:#159a80}
.lease-compare [role=status]{white-space:pre-line;line-height:1.6;overflow-wrap:anywhere}
.lease-compare [role=status]:not(:empty){margin-top:18px;padding-top:12px;border-top:1px solid #8296a5}
.lease-compare [role=status]::first-line{font-weight:700}`;

const fields = id => `<fieldset>
<legend>Unit ${id.toUpperCase()}</legend>
<label>Floor area (sq ft)<input id="${id}-area" type="number" inputmode="decimal" min="0.01" step="0.01" required></label>
<label>Monthly rent and fees (S$)<input id="${id}-rent" type="text" inputmode="decimal" data-sgd-min="0.01" autocomplete="off" spellcheck="false" required></label>
<label>One-time fit-out (S$)<input id="${id}-works" type="text" inputmode="decimal" data-sgd-min="0" autocomplete="off" spellcheck="false" required></label>
</fieldset>`;

const comparison = (b, key) => `<h2 id="compare">Compare two ${b.name} rental quotes</h2>
<p>Use the same floor area basis and lease length. Include recurring fees in the monthly rent. Leave out refundable deposits. Enter 0 for fit-out if the unit is ready to use.</p>
<form class="lease-compare" data-industrial-compare hidden aria-labelledby="compare">
<p>For rent and fit-out, S$4,000 can be entered as 4,000 or 4k.</p>
<label>Lease length (months)<input id="lease-months" type="number" inputmode="numeric" min="1" max="1200" step="1" required></label>
<div class="lease-pair">${fields('a')}${fields('b')}</div>
<div class="lease-controls">
<button type="submit">Compare costs</button>
<button type="button" class="lease-example">Use example</button>
<button type="button" class="clear-example" hidden>Clear example</button>
</div>
<div role="status" aria-atomic="true"></div>
<a hidden class="lease-review" href="${whatsapp('Hi Joe, I compared two rental quotes at ' + b.name + '. Can we check ' + b.reviewQuestion + '?')}" target="_blank" rel="noopener" data-cta-location="${key}_quote_review" data-lead-type="consultation">Ask Joe about ${b.reviewLabel} on WhatsApp →</a>
</form>
<p>Your figures stay in this browser. The rent per sq ft includes recurring fees. The monthly cost also spreads the one-time fit-out over the lease.</p>
<details class="lease-case">
<summary>Example for two 2,000 sq ft units</summary>
<p>Over 36 months, S$4,000 a month plus S$18,000 of fit-out costs S$162,000 in total. A fitted unit at S$4,350 a month costs S$156,600. The fitted unit saves S$5,400, or S$150 a month.</p>
<p>These figures illustrate the calculation. Ask for a current quote for the actual unit.</p>
</details>
<script type="module" src="/assets/industrial-comparison.mjs"></script>`;

const buildings = [
  {
    slug: 'tradehub-21', name: 'Tradehub 21', street: 'Boon Lay Way',
    title: 'Tradehub 21 for Sale & Rent | Boon Lay Way | PropertySG',
    description: 'Compare Tradehub 21 units on Boon Lay Way by block, loading access and monthly cost. Calculate fit-out costs or ask Joe Tay for a sale or rental estimate.',
    lede: 'Tradehub 21 spans several blocks on Boon Lay Way. I’ve worked with owners and occupiers here for over ten years. My first question is which block and how goods get from the vehicle to the unit.',
    source: 'https://www.estate.sg/tradehub-21.html',
    reviewQuestion: 'the unloading route and the fees included in each quote',
    reviewLabel: 'loading access and fees',
    ownerInfo: 'block, approximate size, floor and whether the space is tenanted',
    searchInfo: 'space requirements, vehicle height, delivery frequency and target move date',
    content: `<h2 id="access">How does loading access affect a Tradehub 21 price?</h2>
<p>Start with the same block. A nearby sale can look like a perfect match on paper until you walk the delivery route. For each comparison, make a note of the following.</p>
<ol>
<li><strong>Block and access.</strong> At blocks 16, 18, 20, 22, 24, 26 and 28, record the actual unloading point, distance to the door and any shared lift.</li>
<li><strong>Space you can use.</strong> Mark columns and doors on a floor plan. Measure the narrowest turn on the route in. Check whether a pallet can clear it.</li>
<li><strong>Price evidence.</strong> Compare completed sales separately from asking prices. For rentals, check which charges the quoted rent includes and when possession is available.</li>
</ol>
<h3>How much does the loading route matter?</h3>
<p>Take two units with the same rent. If one route adds five minutes per delivery, eight deliveries a day add 40 minutes. Over 22 working days that comes to 14 hours and 40 minutes. Time the route with a loaded trolley and include the wait for the lift.</p>
<p><a href="/industrial/#delivery-cost">Calculate the monthly cost of extra unloading time</a> using your own delivery schedule.</p>
<h2>Tradehub 21 or a warehouse on Toh Guan Road East?</h2>
<p>If your drivers make several drops around Jurong East, start a trial run at the same customer stop for both buildings. Record the time to reach the gate, queue, unload and get back on the road. A shorter drive can still mean a longer round trip.</p>
<p>For a different layout, <a href="https://www.capitaland-ascendasreit.com/en/our-portfolio/singapore/logistics/5-toh-guan-road-east.html">CapitaLand Ascendas REIT describes 5 Toh Guan Road East</a> as a ramp-up warehouse with dedicated loading bays. Check which bay you could use and whether the space can be divided to suit your needs. A whole warehouse floor makes a poor price comparison for a small Tradehub unit.</p>
<h2>One large unit or two adjoining units?</h2>
<p>Suppose you need 4,000 sq ft. Two adjoining 2,000 sq ft units may work if your packing and storage teams can operate separately. If you need one continuous production line, first confirm whether a connecting opening is allowed and feasible. Ask for written confirmation before relying on it.</p>
<p>Also considering the east? See the <a href="/industrial/vertex/">Vertex guide to ramp and lift access in Ubi</a>.</p>`,
    faqs: [
      ['How do I compare sale and rental prices per square foot at Tradehub 21?', 'For a sale, divide the completed sale price by the floor area in square feet. For a rental, divide monthly rent by the same area and note any separate fees. Compare like-sized units in the same block and keep sale and monthly rental figures separate.'],
      ['Can I get a Tradehub 21 estimate without sending my full unit number?', 'Yes. Start with the block, approximate floor area, floor level and access details. Joe can explain which comparisons fit and what still needs checking.'],
      ['How do I compare two rental quotes at Tradehub 21?', 'Put both on the same monthly basis, including recurring charges. Divide each total by the floor area in square feet and compare the cost per square foot alongside the delivery route and usable layout.'],
    ],
  },
  {
    slug: 'vertex', name: 'Vertex', street: 'Ubi Avenue 3',
    title: 'Vertex Ubi for Sale & Rent | 33 Ubi Ave 3 | PropertySG',
    description: 'Compare ramp and lift access at Vertex, 33 Ubi Avenue 3. Check which rental quote costs less after fit-out or ask Joe Tay for a sale or rental estimate.',
    lede: 'Vertex is an industrial development at 33 Ubi Avenue 3 in Singapore. Having closed a deal here, I recommend checking the route from the vehicle to the unit before comparing rents.',
    source: 'https://www.estate.sg/vertex.html',
    reviewQuestion: 'which fittings can stay and how goods will reach each unit',
    reviewLabel: 'fittings and access',
    ownerInfo: 'approximate size, floor, access type and current lease end date if applicable',
    searchInfo: 'intended activity, equipment dimensions, budget and move-in date',
    content: `<h2 id="access">Vertex ramp access or a lift-served unit?</h2>
<p>Bring the dimensions and weight of the largest item you move. Ask the agent to walk the full route with you, including the final turn into the unit.</p>
<ul>
<li><strong>Ramp access.</strong> Confirm the vehicle height and weight limits with management. Check where the driver can stop and whether the loading space is shared.</li>
<li><strong>Lift access.</strong> Measure the clear door opening as well as the cabin. Ask about booking times, load limits and what happens when a lift is under maintenance.</li>
<li><strong>Inside the unit.</strong> Check the power supply against your equipment, who owns the existing fittings and which items must be removed when the lease ends.</li>
</ul>
<h2>Comparing Vertex with Kaki Bukit and other Ubi units</h2>
<p>Check the width of the goods lift door before you measure the cabin. At <a href="https://www.jtc.gov.sg/find-space/kb-1">KB-1 on Kaki Bukit Avenue 3</a>, JTC lists a 2.2 m door and a 2.6 m wide cabin. A rigid crate that must enter straight ahead with its 2.3 m side across the door would be too wide. Measure the same points at Vertex, including the trolley and protective wrapping.</p>
<p>For workshop space, check the exact block. JTC lists both workshops and warehouses at <a href="https://www.jtc.gov.sg/find-space/kampong-ubi-industrial-estate">Kampong Ubi Industrial Estate</a> and identifies blocks 3016 to 3019 for warehouse use only. Confirm your activity before arranging a viewing.</p>
<p>Expect queues at a shared bay? <a href="/industrial/#delivery-cost">Compare the cost of the extra time with the rent saved</a>.</p>
<h2>When can a higher rent cost less?</h2>
<p>Imagine two Vertex units on a 36-month lease. The cheaper one needs S$18,000 more work before you can move in. That adds S$500 a month over the lease. If the fitted unit costs S$350 more per month, it saves S$5,400 over three years, assuming all other costs are equal. These are example figures, not asking rents.</p>
<h3>How long would you need to stay for the cheaper rent to pay off?</h3>
<p>Divide the extra S$18,000 of work by S$350 in monthly savings. It takes just over 51 months to recover the cost, so the lower rent only puts you ahead in month 52. Check what you can reuse and the cost of reinstatement before applying this example to a real unit.</p>
<h2>Preparing a Vertex unit for sale or lease</h2>
<p>Prepare a floor plan, photos of the access route and a list of fittings that will stay. If the unit is tenanted, separate the lease expiry date from the earliest possible handover. This helps a buyer decide whether the unit fits their move.</p>
<p>Need more space in the west? Compare <a href="/industrial/tradehub-21/">adjoining units at Tradehub 21 on Boon Lay Way</a>.</p>`,
    faqs: [
      ['Is an existing fit-out worth paying extra rent for at Vertex?', 'List the fittings you can reuse and get a quote for the work they save. Divide those savings by the lease months. If the monthly rent premium exceeds that amount, the fit-out alone will not cover the extra rent. Check removal costs at handover too.'],
      ['Do all Vertex units have the same loading access?', 'No. Confirm the route for the specific unit. Ask whether your vehicle can reach the floor or whether goods must travel by lift.'],
      ['What should I share for a Vertex sale or rental estimate?', 'Start with the floor, approximate size, access type and whether the unit is vacant or leased. Leave tenant names and private documents out of the first message.'],
    ],
  },
];

function enquiryOptions(key, building) {
  const query = building ? '&amp;building=' + encodeURIComponent(building) : '';
  const unit = building ? 'a unit at ' + building : 'an industrial unit in Singapore';
  const actions = [
    ['seller', 'Sell my unit', 'seller_consult', 'I own ' + unit + ' and want to sell. Could we check recent sales?'],
    ['landlord', 'Lease out my unit', 'landlord_consult', 'I own ' + unit + ' and want to lease it out. Could we compare monthly rents?'],
    ['buyer', 'Buy a unit', 'buyer', 'I want to buy ' + unit + '. Can we shortlist options for my budget and business activity?'],
    ['tenant', 'Rent a unit', 'tenant', 'I want to rent ' + unit + '. Can we check access, rent and move-in dates?'],
  ];
  return `<div id="estimate" class="callout"><strong>What could ${building ? 'my ' + building + ' unit' : 'my industrial unit'} sell or rent for?</strong>
<p><a href="/valuation.html?propType=Industrial${query}#valForm" data-cta-location="${key}_estimate" data-lead-type="valuation">Request a sale price or monthly rent estimate →</a> Start with your postal code. Your unit number is optional.</p></div>
<p>Prefer WhatsApp? Choose a goal to open a draft for Joe. You can edit it before sending.</p>
<ul class="sg-links industrial-actions">
${actions.map(([role,label,type,message]) => `<li><a href="${whatsapp('Hi Joe, ' + message)}" target="_blank" rel="noopener" data-cta-location="${key}_${role}" data-lead-type="${type}">${label}&nbsp;→</a></li>`).join('\n')}
</ul>`;
}

export const industrialPages = buildings.map(b => {
  const pagePath = `/industrial/${b.slug}/`;
  const key = b.slug.replaceAll('-', '_');
  return {
    ...b, modified: calculatorModified, extraCss: comparisonCss, pagePath, url: 'https://joetay.com' + pagePath, crumb: b.name,
    headline: `${b.name} sale and rental guide`,
    citations: [salesMap, rentalMap, b.source],
    jumps: tools([['#records', 'Sales and rents'], ['#compare', 'Compare quotes'], ['#access', 'Loading access'], ['#estimate', 'Get an estimate']]),
    serviceType: 'Industrial property sales and leasing advice',
    body: `${priceEvidence(b)}
${enquiryOptions(key, b.name)}
<p>Owners can share the ${b.ownerInfo}. Looking for space? Include your ${b.searchInfo}.</p>
<p>Still deciding on a location? <a href="/industrial/">Compare industrial space in Jurong East and Ubi</a> or <a href="/industrial/commercial-yield/">check the effect of a vacant month on rental yield</a>.</p>
${b.content}
${comparison(b, key)}
<h2>Can my business operate here?</h2>
<p>Check the specific unit’s <a href="https://eservice.ura.gov.sg/EnquiryOnApprovedUse/">approved use with URA</a> before committing. Describe your actual activities, equipment and storage needs. Check <a href="https://www.ura.gov.sg/guidelines/property-and-business-owners/business-owners/change-use-of-property-for-business/">URA’s change of use guidance</a> and confirm building rules with management.</p>
<p>Building reference — <a href="${b.source}">${b.name} development profile</a>.</p>`,
    reviewLine: 'Building information checked on 16 December 2026. Nearby property examples checked on 19 December 2026. JTC links checked on 27 December 2026. Quote comparison checked on 29 December 2026.',
    disclaimer: 'Any initial price range is indicative. Verify access, use, availability and terms for the exact unit before signing.',
    contactTitle: `Planning a move at ${b.name}?`,
    contactIntro: 'Tell Joe what you want to do and when. He can help you decide what to check at a viewing.',
    whatsappText: `Hi Joe, I have a question about a unit at ${b.name}.`,
    ctaLocation: key + '_guide', leadType: 'consultation',
  };
});

export const industrialHub = {
  modified: calculatorModified,
  jumps: tools([['#locations', 'Compare areas'], ['#delivery-cost', 'Delivery costs'], ['#selling', 'Selling or leasing'], ['#estimate', 'Get an estimate']]),
  pagePath: '/industrial/', url: 'https://joetay.com/industrial/', crumb: 'Industrial property',
  title: 'Jurong East vs Ubi Industrial Space for Rent | PropertySG',
  description: 'Compare Tradehub 21 and Vertex with nearby Toh Guan and Kaki Bukit options. Calculate delivery time costs or ask Joe Tay about industrial sales and rentals.',
  headline: 'Industrial space in Jurong East or Ubi?',
  lede: 'Start with the delivery your team makes most often. How long does it take to get from your customer to the unit door? Five extra minutes per trip can wipe out a saving on rent.',
  serviceType: 'Industrial property sales and leasing advice',
  extraCss: comparisonCss + `
[data-delivery-cost]{margin-bottom:20px}
[data-delivery-cost] button{margin-top:18px}`,
  body: `<ul class="sg-links">
<li><a href="/industrial/tradehub-21/">Tradehub 21 on Boon Lay Way →</a><span>Compare blocks, adjoining units and warehouse access near Toh Guan Road East.</span></li>
<li><a href="/industrial/vertex/">Vertex at 33 Ubi Avenue 3 →</a><span>Check vehicle ramps, lift doors and workshop options around Ubi and Kaki Bukit.</span></li>
</ul>
<p>Checking prices? Read the <a href="/industrial/transactions-rents/">industrial transactions and rental guide</a> or <a href="/industrial/commercial-yield/">calculate yield after vacancy and expenses</a>.</p>
<h2 id="locations">How to compare the two locations</h2>
<p>Pick one regular delivery and one awkward load, such as your widest machine. Visit both sites at the hour your driver normally arrives. Record these three things at each stop.</p>
<ol>
<li><strong>Customer to gate.</strong> Time the same round trip from each unit. Include the return leg once. If your buyers are split between east and west, repeat this for each route and count how often you use it.</li>
<li><strong>Gate to unit.</strong> Include registration, the queue for a bay and any second lift trip. Ask who else can book the bay at your busiest hour.</li>
<li><strong>Space left to work.</strong> Mark the path for a loaded trolley on each floor plan. Can staff pack orders while goods come in? A larger unit can leave less room for racks if the route cuts through the middle.</li>
</ol>
<p>Confirm your activity against the unit’s <a href="https://eservice.ura.gov.sg/EnquiryOnApprovedUse/">approved use with URA</a> and check building rules before committing.</p>
<h2 id="delivery-cost">How much is faster loading worth each month?</h2>
<p>Multiply the extra minutes per round trip by trips per day and working days per month. Divide by 60, then multiply by the hourly cost of everyone delayed.</p>
<p>For example, five extra minutes across eight trips a day for 22 days adds 14 hours and 40 minutes. At S$30 an hour, that time is worth S$440. If the faster unit costs S$350 more a month, the time saved exceeds the premium by S$90.</p>
<form class="lease-compare" data-delivery-cost hidden aria-label="Monthly delivery cost comparison">
<p>For dollar amounts, you can enter S$1,000 as 1,000 or 1k.</p>
<fieldset>
<legend>Try your own figures</legend>
<div class="lease-pair">
<label>Extra minutes per round trip<input type="number" id="minutes" min="0" max="1440" step="0.1" inputmode="decimal" value="5" required></label>
<label>Trips per working day<input type="number" id="trips" min="1" step="1" inputmode="numeric" value="8" required></label>
<label>Working days per month<input type="number" id="days" min="1" max="31" step="1" inputmode="numeric" value="22" required></label>
<label>Team cost per hour (S$)<input type="text" id="hourly" data-sgd-min="0" autocomplete="off" spellcheck="false" inputmode="decimal" value="30" required></label>
</div>
<label>Extra monthly rent for faster access (S$)<input type="text" id="premium" data-sgd-min="0" autocomplete="off" spellcheck="false" inputmode="decimal" value="350" required></label>
</fieldset>
<button type="submit">Compare time and rent</button>
<div role="status" aria-atomic="true"></div>
</form>
<script type="module" src="/assets/industrial-delivery.mjs"></script>
<p>Your numbers stay in this browser. Time saved may free up staff without cutting payroll. Check fuel, tolls and vehicle charges separately. To include fit-out in the rent difference, compare quotes for <a href="/industrial/tradehub-21/#compare">Tradehub 21</a> or <a href="/industrial/vertex/#compare">Vertex</a>.</p>
<h2 id="selling">Selling or leasing out an industrial unit?</h2>
<p>Give buyers a way to check your asking price. Start with a completed deal in the same development and record the date, floor area, remaining tenure, floor level and access. Keep sale prices separate from monthly rents.</p>
<p>If the closest sale had direct vehicle access and your unit uses a shared lift, show the difference with photos and a timed delivery. Look for a second sale with similar access before settling on a price. For a tenanted unit, have the lease expiry and earliest handover date ready.</p>
${enquiryOptions('industrial')}`,
  faqs: [
    ['Which industrial area is cheaper to rent, Jurong East or Ubi?', 'Compare current quotes for units that fit your activity and vehicle. Add recurring fees and spread fit-out costs over the same lease term. Then compare the difference with the cost of the extra trips your team would make.'],
    ['Can I use a Kaki Bukit rental listing to price a Vertex unit?', 'It can show what a tenant might view next. For pricing, look for recent agreed rents at Vertex with similar floor area, fittings and loading access. An advertised rent may differ from the signed rent.'],
    ['What should I check before viewing a 4,000 sq ft unit near Jurong East?', 'Ask for a floor plan showing columns, doors and the loading point. If the space is split into two units, confirm whether your equipment can move between them and whether any opening you need is allowed.'],
  ],
  reviewLine: 'Guide reviewed on 19 December 2026. Enquiry links checked on 27 December 2026. Delivery cost calculator checked on 29 December 2026.',
  disclaimer: 'The figures illustrate a comparison. Confirm prices, availability, access and permitted activities for the specific unit.',
  contactTitle: 'Have two units in mind?',
  contactIntro: 'Tell Joe which buildings you are comparing and what needs to fit through the door.',
  whatsappText: 'Hi Joe, can you help me compare two industrial units?',
  ctaLocation: 'industrial_guide', leadType: 'consultation',
};

export const researchPages = [
  {
    slug: 'transactions-rents', crumb: 'Industrial sales and rents',
    title: 'Singapore Industrial Transactions & Rent PSF | PropertySG',
    headline: 'How to compare industrial sales and rents in Singapore',
    description: 'Calculate industrial rent per sq ft after rent-free months and service charges. Compare sale prices and rents at Tradehub 21 and Vertex in Singapore.',
    lede: 'Divide the recorded sale price by the floor area to get the sale price per square foot. For rent, divide one month’s rent by the area. Keep the two numbers in separate columns.',
    modified: '2026-12-30',
    extraCss: comparisonCss + `
#effective-rent{scroll-margin-top:96px}
[data-industrial-rent] select{display:block;box-sizing:border-box;width:100%;min-height:46px;border:1px solid #8296a5;border-radius:8px;font:inherit;font-size:max(1rem,16px);margin-top:5px;padding:8px;scroll-margin-block:110px 100px}`,
    citations: [salesMap, rentalMap, 'https://eservice.ura.gov.sg/reis/', 'https://www.jtc.gov.sg/find-space/jtc-food-hub-senoko'],
    jumps: tools([['#records', 'JTC records'], ['#rates', 'Rent per sq ft'], ['#tradehub', 'Tradehub 21'], ['#vertex', 'Vertex']]),
    body: `<h2 id="records">Where can I check industrial sales and rents in Singapore?</h2>
<p><strong>Sales in a building.</strong> Search by project, property type or location in <a href="${salesMap}">JTC’s industrial sales map</a>. Check the last 12 months of caveats. Compare similar units by date, floor level, tenure and size. Some sales have no caveat and JTC may exclude unusual prices.</p>
<p><strong>Rent on a street.</strong> In <a href="${rentalMap}">JTC’s industrial rental map</a>, select a property type and street. The 50th percentile is the median. The 25th to 75th percentiles cover the middle half of reported rents. A street can include buildings with different loading access.</p>
<p><strong>Older sales.</strong> Check <a href="https://eservice.ura.gov.sg/reis/">URA’s REALIS subscription service</a>. The <a href="https://ura.gov.sg/-/media/Corporate/Property/REALIS/User%20Guide/REALIS_eBrochure.pdf">REALIS guide</a> explains which industrial data URA and JTC publish.</p>
<p>For rent, ask for recent signed terms for comparable units, with personal details removed. Label each figure as an asking rent or an agreed rent. A listing on <a href="https://www.jtc.gov.sg/find-space">JTC Find Space</a> can help you check competing premises. Record its quoted rate separately from agreed rents.</p>
<h2 id="rates">How to compare two units on the same basis</h2>
<p>Comparing lease offers? <a href="#effective-rent">Calculate monthly rent per sq ft after rent-free months and service charges</a>.</p>
<p>Start with the same block, similar remaining tenure and a similar floor area. Record the transaction month and whether a tenant is in place. Then compare how the buyer or tenant can use the space.</p>
<div class="callout"><strong>Worked example for a 2,000 sq ft unit</strong>
<p>These figures are invented for the calculation. A S$1,000,000 sale works out to S$500 per sq ft. A monthly rent of S$4,000 works out to S$2 per sq ft per month.</p>
<p>Suppose the first two months of a 24-month lease are rent-free. The tenant pays S$88,000 over the full term. That averages S$3,666.67 a month, or about S$1.83 per sq ft per month, before separate charges.</p></div>
<p>If the second offer includes a service charge, put that charge on the same basis for both offers. When the area is in square metres, multiply it by 10.764 to estimate square feet. Divide a rate per square metre by 10.764 to get a rate per square foot.</p>
<h2 id="effective-rent">What do two rent-free months save?</h2>
<p>At S$4,000 a month, two free months save S$8,000 in base rent. If a separate S$200 monthly service charge still applies for all 24 months, add S$4,800 to the S$88,000 above. That brings the total to <strong>S$92,800</strong>, or <strong>S$3,866.67 a month</strong> and <strong>S$1.93 per sq ft per month</strong> for 2,000 sq ft.</p>
<p>Check the quote first. For example, <a href="https://www.jtc.gov.sg/find-space/jtc-food-hub-senoko">JTC’s Food Hub listing</a> shows rent and service charge separately and a monthly gross rent that includes both. Adding the charge again would count it twice.</p>
<form class="lease-compare" data-industrial-rent hidden aria-label="Effective industrial rent calculator">
<fieldset><legend>Calculate effective rent per sq ft</legend>
<p>Enter monthly totals for the whole unit on the same GST basis. Use a fixed base rent and a service charge payable every month. Enter zero if there is no separate charge. For the example below, 4000, S$4,000 and 4k all mean the same monthly rent.</p>
<div class="lease-pair">
<label>Floor area<input id="area" type="number" min="0.01" max="100000000" step="0.01" inputmode="decimal" value="2000" required></label>
<label>Area unit<select name="unit"><option value="sqft">Square feet</option><option value="sqm">Square metres</option></select></label>
<label>Monthly base rent (S$)<input id="rent" type="text" data-sgd-min="0.01" data-sgd-max="100000000" autocomplete="off" spellcheck="false" inputmode="decimal" value="4000" required></label>
<label>Monthly service charge (S$)<input id="charge" type="text" data-sgd-min="0" data-sgd-max="100000000" autocomplete="off" spellcheck="false" inputmode="decimal" value="200" required></label>
<label>Lease length (months)<input id="months" type="number" min="1" max="1200" step="1" inputmode="numeric" value="24" required></label>
<label>Rent-free months<input id="free" type="number" min="0" max="1200" step="1" inputmode="numeric" value="2" required></label>
</div></fieldset>
<button type="submit">Calculate rent</button>
<div role="status" aria-atomic="true"></div>
</form>
<script type="module" src="/assets/industrial-rent.mjs"></script>
<p>For stepped rent or a partial waiver, add up the rent and charges actually due each month, then divide by the lease length in months. Use that monthly average to compare fit-out costs at <a href="/industrial/tradehub-21/#compare">Tradehub 21</a> or <a href="/industrial/vertex/#compare">Vertex</a>. Leave out charges you already included.</p>
<h2 id="tradehub">Tradehub 21 buyer brief — more than 4,000 sq ft</h2>
<p>I worked with buyers looking for more than 4,000 sq ft at Tradehub 21. That was the search requirement. The first question I would ask another buyer with that brief is whether all the space has to be connected.</p>
<p>For example, a 4,200 sq ft unit and two 2,100 sq ft units have the same total area. Sketch the travel path between packing, storage and dispatch. If goods must pass through a shared corridor, check whether that route works throughout your operating hours. Compare <a href="/industrial/tradehub-21/">Tradehub 21 blocks and loading routes</a> before using either layout as a pricing benchmark.</p>
<h2 id="vertex">Vertex sale — an offer before a viewing</h2>
<p>In one Vertex sale I handled, the buyer made an offer before seeing the unit. A viewing was arranged and the Option to Purchase was signed. I keep the offer and the signed paperwork separate when reviewing a deal.</p>
<p>For another owner, I would first ask what the buyer had seen when making the offer. A floor plan can show the space inside. It cannot tell you how long the lift queue takes or whether the last turn works for a loaded trolley. See the <a href="/industrial/vertex/">Vertex viewing checklist</a>.</p>
<h2>What would the rent mean for a buyer?</h2>
<p>Use the <a href="/industrial/commercial-yield/">commercial rental yield calculator</a> to test a vacant month. For an owner estimate, <a href="/valuation.html?propType=Industrial#valForm" data-cta-location="industrial_sales_estimate" data-lead-type="valuation">request a sale price, monthly rent or both</a>.</p>`,
    faqs: [
      ['How do I calculate effective monthly industrial rent?', 'Multiply the monthly rent by the number of paid months and divide by the full lease months. For stepped rents, add the payments across the lease first. Include separate charges on the same basis for both units.'],
      ['Where can I check Singapore industrial sale prices and rents?', 'Use JTC’s sales map for recent industrial caveats by project and its rental map for street-level rents by property type. The median is the middle rent on that street. Compare floor area, access and lease terms before using it for a particular unit.'],
      ['How do I include a service charge during rent-free months?', 'Check which charges the landlord waives. If only base rent is waived, multiply base rent by the paid months, add the service charge for every month and divide the total by the full lease term in months. Divide that monthly average by the floor area in square feet to get the monthly cost per sq ft.'],
      ['Can I use an advertised industrial price as evidence of a sale?', 'An advertised price tells you what an owner hopes to get. Look for recorded sales in the same building and check transaction dates, floor area, remaining tenure and access.'],
      ['How do I compare monthly rents quoted in different units?', 'Divide the monthly rate per square metre by 10.764 to get the approximate monthly rate per square foot. Check whether both quotes include the same fees.'],
    ],
    contactTitle: 'Which sale or lease fits your unit?',
    contactIntro: 'Share the building, approximate size and loading access. Leave out tenant details and confidential documents.',
    whatsappText: 'Hi Joe, I would like to compare industrial transactions and rents for my unit.',
  },
  {
    modified: calculatorModified,
    jumps: tools([['#yield', 'Rental yield'], ['#example', 'Worked example'], ['#rent-evidence', 'Check rent'], ['#questions', 'Yield questions']]),
    slug: 'commercial-yield', crumb: 'Commercial rental yield',
    title: 'Commercial Rental Yield Calculator Singapore | PropertySG',
    headline: 'Commercial rental yield after vacancy and expenses',
    description: 'Test the rent, vacancy and annual owner expenses for an office, shop or industrial unit in Singapore. Compare gross yield with income after costs.',
    lede: 'Monthly rent of S$4,000 on a S$1 million purchase gives 4.8% gross yield at full occupancy. One unpaid month and S$8,000 of owner costs bring the income yield down to 3.6% in this example.',
    extraCss: comparisonCss + `
[data-yield] button{margin-top:18px}
[data-yield]{margin-bottom:20px}`,
    body: `<h2 id="yield">Commercial rental yield calculator</h2>
<p>Use the headline rent for a full month. Count both vacancy and rent-free periods as unpaid months, without counting any month twice. Enter only expenses the owner bears, including maintenance, insurance, property tax and repairs. Leave out loan payments.</p>
<form class="lease-compare" data-yield hidden aria-label="Commercial rental yield">
<p>You can enter S$1 million as 1,000,000 or 1m.</p>
<fieldset><legend>Try your own figures</legend>
<div class="lease-pair">
<label>Purchase price (S$)<input id="price" type="text" data-sgd-min="0.01" autocomplete="off" spellcheck="false" inputmode="decimal" value="1000000" required></label>
<label>Monthly rent (S$)<input id="rent" type="text" data-sgd-min="0" autocomplete="off" spellcheck="false" inputmode="decimal" value="4000" required></label>
<label>Unpaid months this year<input id="unpaid" type="number" min="0" max="12" step="0.5" inputmode="decimal" value="1" required></label>
<label>Annual owner expenses (S$)<input id="expenses" type="text" data-sgd-min="0" autocomplete="off" spellcheck="false" inputmode="decimal" value="8000" required></label>
</div></fieldset>
<button type="submit">Calculate rental yield</button>
<div role="status" aria-atomic="true"></div>
</form>
<script type="module" src="/assets/commercial-yield.mjs"></script>
<p>Your figures stay in this browser. The sample inputs are illustrative. Both yields use purchase price alone as the denominator. They exclude acquisition costs, financing, income tax and changes in property value.</p>
<h2 id="example">How to check the calculation</h2>
<ol>
<li><strong>Full occupancy.</strong> S$4,000 × 12 gives S$48,000. Divide by S$1 million and multiply by 100 to get 4.8%.</li>
<li><strong>One unpaid month.</strong> Eleven paid months bring in S$44,000. After S$8,000 of expenses the owner has S$36,000, or 3.6% of the price.</li>
<li><strong>One more month empty.</strong> The same expenses leave S$32,000. The yield falls to 3.2%. Check whether that gap would change your offer.</li>
</ol>
<h2 id="rent-evidence">Which rent should I use?</h2>
<p><strong>Office or shop.</strong> Check <a href="https://eservice.ura.gov.sg/property-market-information/pmiCommercialRentalStatsByStreet">URA’s office and retail rents by street</a>. URA publishes a median when a street has at least two buildings and three relevant contracts in the quarter. A missing figure may reflect too little data. Compare the floor, frontage and unit size before relying on a street figure.</p>
<p><strong>Industrial unit.</strong> Check the lease, next rent change, expiry date and who covers repairs. Use the <a href="/industrial/transactions-rents/">industrial transaction and rent guide</a> to compare offers. For a vacant unit, test a slower move-in and a lower rent separately.</p>
<p><strong>Buying with a tenant.</strong> Ask for the rent schedule and any incentives. A headline figure of S$4,000 with a free month yields less first-year income than S$3,800 paid for all 12 months. The second lease brings in S$1,600 more before expenses.</p>
<p>For a wider discussion of ownership costs and price changes, see <a href="https://www.dbs.com.sg/personal/articles/nav/my-home/calculating-the-returns-on-your-property-investments">DBS on property investment returns</a>. Confirm the costs and terms for your own purchase.</p>`,
    faqs: [
      ['How do I calculate rental yield after vacancy?', 'Multiply monthly rent by the paid months in a year, subtract annual owner expenses, then divide by the purchase price and multiply by 100. This estimates the income yield before financing and income tax.'],
      ['Why can rental yield be negative?', 'When owner expenses exceed rent collected, the property produces a loss for that period. A vacant unit can still incur maintenance charges and other costs.'],
      ['Does the calculator include my loan payments?', 'No. It compares property income on the same basis across different financing arrangements. Review loan payments and cash needed for the purchase separately.'],
    ],
    contactTitle: 'Comparing two commercial units?',
    contactIntro: 'Tell Joe the area and property type. Ask which rent and vacancy assumptions need checking.',
    whatsappText: 'Hi Joe, I am comparing commercial properties. Can we review rent and vacancy assumptions?',
  },
].map(page => ({
  ...page,
  pagePath: '/industrial/' + page.slug + '/',
  url: 'https://joetay.com/industrial/' + page.slug + '/',
  serviceType: 'Commercial and industrial property comparisons',
  body: page.body + `<p><a href="/industrial/">Compare Jurong East and Ubi industrial space</a>.</p>`,
  ctaLocation: page.slug.replaceAll('-', '_') + '_guide',
  leadType: 'consultation',
  reviewLine: page.slug === 'commercial-yield'
    ? 'Reviewed on 19 December 2026. Yield example and calculator checked on 29 December 2026.'
    : 'Reviewed on 19 December 2026. JTC sales and rental sources checked on 27 December 2026. Rent calculator and service charge example checked on 30 December 2026.',
  disclaimer: 'Examples illustrate the calculations. Actual transactions, expenses and achievable rents vary. Seek independent advice before committing.',
}));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const page of [industrialHub, ...industrialPages, ...researchPages]) {
    const dir = path.join(root, page.pagePath);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'index.html'), servicePage(page));
  }
}
