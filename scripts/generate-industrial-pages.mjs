#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { servicePage } from './generate-buy-rent-pages.mjs';
import { whatsapp } from './generate-seller-cluster.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const comparisonCss = `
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
<label>Monthly rent and fees (S$)<input id="${id}-rent" type="number" inputmode="decimal" min="0.01" step="0.01" required></label>
<label>One-time fit-out (S$)<input id="${id}-works" type="number" inputmode="decimal" min="0" step="0.01" required></label>
</fieldset>`;

const comparison = (b, key) => `<h2 id="compare">Compare two ${b.name} rental quotes</h2>
<p>Use the same lease length and floor area basis for both units. Add recurring fees to the average monthly rent. Divide the one-time fit-out cost by the lease months and add that to get the monthly cost. Leave out refundable deposits. Enter 0 if no work is needed.</p>
<div class="lease-compare" data-industrial-compare hidden>
<label>Lease length (months)<input id="lease-months" type="number" inputmode="numeric" min="1" max="1200" step="1" required></label>
<div class="lease-pair">${fields('a')}${fields('b')}</div>
<button type="button">Compare costs</button>
<div role="status" aria-atomic="true"></div>
<a hidden class="lease-review" href="${whatsapp('Hi Joe, I compared two rental quotes at ' + b.name + '. Can we check ' + b.reviewQuestion + '?')}" target="_blank" rel="noopener" data-cta-location="${key}_quote_review" data-lead-type="consultation">Ask Joe about ${b.reviewLabel} on WhatsApp →</a>
</div>
<p>The comparison uses only the costs you enter. Your figures stay in this browser.</p>
<script type="module" src="/assets/industrial-comparison.mjs"></script>`;

const buildings = [
  {
    slug: 'tradehub-21', name: 'Tradehub 21',
    title: 'Tradehub 21 for Sale & Rent | Boon Lay Way | PropertySG',
    description: 'Compare Tradehub 21 units on Boon Lay Way by block, loading access and monthly cost. Calculate fit-out costs or ask Joe Tay for a sale or rental estimate.',
    lede: 'Tradehub 21 spans several blocks on Boon Lay Way. I’ve worked with owners and occupiers here for over ten years. My first question is which block and how goods get from the vehicle to the unit.',
    source: 'https://www.estate.sg/tradehub-21.html',
    reviewQuestion: 'the unloading route and the fees included in each quote',
    reviewLabel: 'loading access and fees',
    ownerInfo: 'block, approximate size, floor and whether the space is tenanted',
    searchInfo: 'space requirements, vehicle height, delivery frequency and target move date',
    content: `<h2>How should I price my Tradehub 21 unit?</h2>
<p>Start with the same block. A nearby sale can look like a perfect match on paper until you walk the delivery route. For each comparison, make a note of the following.</p>
<ol>
<li><strong>Block and access.</strong> At blocks 16, 18, 20, 22, 24, 26 and 28, record the actual unloading point, distance to the door and any shared lift.</li>
<li><strong>Space you can use.</strong> Mark columns and doors on a floor plan. Measure the narrowest turn on the route in. Check whether a pallet can clear it.</li>
<li><strong>Price evidence.</strong> Compare completed sales separately from asking prices. For rentals, check which charges the quoted rent includes and when possession is available.</li>
</ol>
<h3>How much does the loading route matter?</h3>
<p>Take two units with the same rent. If one route adds five minutes per delivery, eight deliveries a day add 40 minutes. Over 22 working days that comes to 14 hours and 40 minutes. Time the route with a loaded trolley and include the wait for the lift.</p>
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
    slug: 'vertex', name: 'Vertex',
    title: 'Vertex Ubi for Sale & Rent | 33 Ubi Ave 3 | PropertySG',
    description: 'Compare ramp and lift access at Vertex, 33 Ubi Avenue 3. Check which rental quote costs less after fit-out or ask Joe Tay for a sale or rental estimate.',
    lede: 'Vertex is an industrial development at 33 Ubi Avenue 3 in Singapore. Having closed a deal here, I recommend checking the route from the vehicle to the unit before comparing rents.',
    source: 'https://www.estate.sg/vertex.html',
    reviewQuestion: 'which fittings can stay and how goods will reach each unit',
    reviewLabel: 'fittings and access',
    ownerInfo: 'approximate size, floor, access type and current lease end date if applicable',
    searchInfo: 'intended activity, equipment dimensions, budget and move-in date',
    content: `<h2>Vertex ramp access or a lift-served unit?</h2>
<p>Bring the dimensions and weight of the largest item you move. Ask the agent to walk the full route with you, including the final turn into the unit.</p>
<ul>
<li><strong>Ramp access.</strong> Confirm the vehicle height and weight limits with management. Check where the driver can stop and whether the loading space is shared.</li>
<li><strong>Lift access.</strong> Measure the clear door opening as well as the cabin. Ask about booking times, load limits and what happens when a lift is under maintenance.</li>
<li><strong>Inside the unit.</strong> Check the power supply against your equipment, who owns the existing fittings and which items must be removed when the lease ends.</li>
</ul>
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

export const industrialPages = buildings.map(b => {
  const pagePath = `/industrial/${b.slug}/`;
  const key = b.slug.replaceAll('-', '_');
  const contact = (intent, label, message) =>
    `<li><a href="${whatsapp('Hi Joe, ' + message)}" target="_blank" rel="noopener" data-cta-location="${key}_${intent}" data-lead-type="${intent === 'owner' ? 'seller_consult' : 'consultation'}">${label} →</a><span>${intent === 'owner' ? 'Share the ' + b.ownerInfo : 'Share your ' + b.searchInfo}.</span></li>`;
  return {
    ...b, extraCss: comparisonCss, pagePath, url: 'https://joetay.com' + pagePath, crumb: b.name,
    headline: `${b.name} industrial units for sale or rent — a guide`,
    serviceType: 'Industrial property sales and leasing advice',
    body: `<p>Have two quotes? <a href="#compare">Compare monthly costs after fit-out</a>. Ask Joe to confirm current availability and prices.</p>
<ul class="sg-links">
${contact('owner', 'Ask for a price estimate on WhatsApp', 'I own a unit at ' + b.name + '. Can we compare recent sales or rents? I can share the ' + b.ownerInfo + '.')}
${contact('occupier', 'Request a shortlist on WhatsApp', 'I am looking to buy or rent at ' + b.name + '. Can you help me shortlist units? I can share my ' + b.searchInfo + '.')}
</ul>
${b.content}
${comparison(b, key)}
<h2>Can my business operate here?</h2>
<p>Check the specific unit’s <a href="https://eservice.ura.gov.sg/EnquiryOnApprovedUse/">approved use with URA</a> before committing. Describe your actual activities, equipment and storage needs. Check <a href="https://www.ura.gov.sg/guidelines/property-and-business-owners/business-owners/change-use-of-property-for-business/">URA’s change of use guidance</a> and confirm building rules with management.</p>
<p>Building reference — <a href="${b.source}">${b.name} development profile</a>.</p>`,
    reviewLine: 'Building information checked on 16 December 2026.',
    disclaimer: 'Any initial price range is indicative. Verify access, use, availability and terms for the exact unit before signing.',
    contactTitle: `Planning a move at ${b.name}?`,
    contactIntro: 'Tell Joe what you want to do and when. He can help you decide what to check at a viewing.',
    whatsappText: `Hi Joe, I have a question about a unit at ${b.name}.`,
    ctaLocation: key + '_guide', leadType: 'consultation',
  };
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const page of industrialPages) {
    const dir = path.join(root, page.pagePath);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'index.html'), servicePage(page));
  }
}
