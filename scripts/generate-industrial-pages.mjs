#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { servicePage } from './generate-buy-rent-pages.mjs';
import { whatsapp } from './generate-seller-cluster.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const buildings = [
  {
    slug: 'tradehub-21', name: 'Tradehub 21',
    title: 'Tradehub 21 Sale & Rent Guide | Boon Lay Way | PropertySG',
    description: 'Compare Tradehub 21 units by block, loading access and usable space. Ask Joe Tay for a sale or rental estimate, or a shortlist on Boon Lay Way.',
    lede: 'Tradehub 21 spans several blocks on Boon Lay Way. I’ve worked with owners and occupiers here for over ten years. My first question is which block and how goods get from the vehicle to the unit.',
    source: 'https://www.estate.sg/tradehub-21.html',
    ownerInfo: 'block, approximate size, floor and whether the space is tenanted',
    searchInfo: 'space requirements, vehicle height, delivery frequency and target move date',
    content: `<h2>How should I price my Tradehub 21 unit?</h2>
<p>Start with the same block. A nearby sale can look like a perfect match on paper until you walk the delivery route. For each comparison, make a note of the following.</p>
<ol>
<li><strong>Block and access.</strong> At blocks 16, 18, 20, 22, 24, 26 and 28, record the actual unloading point, distance to the door and any shared lift.</li>
<li><strong>Space you can use.</strong> Mark columns and doors on a floor plan. Measure the narrowest turn on the route in. Check whether a pallet can clear it.</li>
<li><strong>Price evidence.</strong> Compare completed sales separately from asking prices. For rentals, check which charges the quoted rent includes and when possession is available.</li>
</ol>
<h2>One large unit or two adjoining units?</h2>
<p>Suppose you need 4,000 sq ft. Two adjoining 2,000 sq ft units may work if your packing and storage teams can operate separately. If you need one continuous production line, first confirm whether a connecting opening is allowed and feasible. Ask for written confirmation before relying on it.</p>
<p>Visit at your usual delivery time. Time one trip from unloading to storage, then multiply the extra minutes by the number of trips each day. That tells you how much working time a cheaper unit could cost.</p>
<p>Also considering the east? See the <a href="/industrial/vertex/">Vertex guide to ramp and lift access in Ubi</a>.</p>`,
    faqs: [
      ['Can I get a Tradehub 21 estimate without sending my full unit number?', 'Yes. Start with the block, approximate floor area, floor level and access details. Joe can explain which comparisons fit and what still needs checking.'],
      ['How do I compare two rental quotes at Tradehub 21?', 'Put both on the same monthly basis, including recurring charges. Divide each total by the floor area in square feet and compare the cost per square foot alongside the delivery route and usable layout.'],
    ],
  },
  {
    slug: 'vertex', name: 'Vertex',
    title: 'Vertex Sale & Rent Guide | 33 Ubi Avenue 3 | PropertySG',
    description: 'Compare ramp and lift access, fit-out costs and move-in dates at Vertex, 33 Ubi Avenue 3. Ask Joe Tay for a sale or rental estimate or a shortlist.',
    lede: 'Vertex is an industrial development at 33 Ubi Avenue 3 in Singapore. Having closed a deal here, I recommend checking the route from the vehicle to the unit before comparing rents.',
    source: 'https://www.estate.sg/about-vertex.html',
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
<h2>Preparing a Vertex unit for sale or lease</h2>
<p>Prepare a floor plan, photos of the access route and a list of fittings that will stay. If the unit is tenanted, separate the lease expiry date from the earliest possible handover. This helps a buyer decide whether the unit fits their move.</p>
<p>Need more space in the west? Compare <a href="/industrial/tradehub-21/">adjoining units at Tradehub 21 on Boon Lay Way</a>.</p>`,
    faqs: [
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
    ...b, pagePath, url: 'https://joetay.com' + pagePath, crumb: b.name,
    headline: `${b.name} industrial units for sale or rent — a guide`,
    serviceType: 'Industrial property sales and leasing advice',
    body: `<p>This guide covers how to compare units. Ask Joe to confirm current availability and prices.</p>
<ul class="sg-links">
${contact('owner', 'Ask for a price estimate on WhatsApp', 'I own a unit at ' + b.name + '. Can we compare recent sales or rents?')}
${contact('occupier', 'Request a shortlist on WhatsApp', 'I am looking to buy or rent at ' + b.name + '. Can you help me shortlist units?')}
</ul>
${b.content}
<h2>Can my business operate here?</h2>
<p>Check the specific unit’s <a href="https://eservice.ura.gov.sg/EnquiryOnApprovedUse/">approved use with URA</a> before committing. Describe your actual activities, equipment and storage needs. Check <a href="https://www.ura.gov.sg/guidelines/property-and-business-owners/business-owners/change-use-of-property-for-business/">URA’s change of use guidance</a> and confirm building rules with management.</p>
<p>Building reference — <a href="${b.source}">${b.name} development profile</a>.</p>`,
    reviewLine: 'Building information checked on 15 December 2026.',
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
