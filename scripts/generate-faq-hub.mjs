#!/usr/bin/env node
// Generates /faq/ — one page that answers the questions sellers and landlords
// ask most, grouped by topic (audit A3 / G6).
//
// Every question and answer is read from the FAQ structured data of the guide
// it links to, so the hub cannot say something its source page does not, and a
// correction to a guide reaches the hub on the next run. Nothing is written
// here. Run with --check in CI to fail on staleness.
//
//   node scripts/generate-faq-hub.mjs          # write faq/index.html
//   node scripts/generate-faq-hub.mjs --check  # verify it is current
//
// The hub carries no FAQPage markup of its own: the same questions are already
// marked up on their source pages, and Google asks for one marked-up instance
// of a repeated FAQ per site.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { consentBannerHtml } from './lib/consent-banner.mjs';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { mobileHeaderAssetsHtml } from './lib/mobile-header.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { ANSWER_LINK_SCRIPT } from './lib/article-toc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'faq', 'index.html');
const URL = 'https://joetay.com/faq/';
const checkOnly = process.argv.includes('--check');

export const FAQ_TITLE = 'Singapore Property FAQ for Sellers & Landlords | PropertySG';
export const FAQ_HEADLINE = 'Singapore property FAQ';
export const FAQ_DESCRIPTION = 'Who pays the HDB valuation fee? When can you sell after MOP? Check Singapore rules on CPF refunds, agent commission, stamp duty and renting out your home.';

// Record an actual link review, never the build date.
const linksChecked = '2027-01-01';

// Topic order follows a sale: can I sell, how, how long, at what price, what it
// costs. `skip` drops a question that another topic already answers.
export const FAQ_TOPICS = [
  {
    id: 'selling-hdb',
    references: [
      ['HDB eligibility to sell', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/eligibility'],
      ['CPF refunds after a sale', 'https://www.cpf.gov.sg/member/infohub/educational-resources/sales-proceeds-after-selling-your-home'],
    ],
    title: 'Selling an HDB flat',
    source: 'insights/how-to-sell-hdb-flat-singapore.html',
    guide: 'How to sell an HDB flat: steps, fees and proceeds',
    skip: ['Can I get an HDB valuation before listing my flat?'],
  },
  {
    id: 'mop',
    references: [
      ['HDB flat types and occupation periods', 'https://www.mynicehome.gov.sg/get-started/hdb-flat-types-classification-guide/'],
    ],
    title: 'MOP and your next home',
    source: 'insights/selling-hdb-after-mop-singapore.html',
    guide: 'Selling an HDB flat after MOP',
  },
  {
    id: 'intent-to-sell',
    references: [
      ['HDB Intent to Sell', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/intent-to-sell'],
      ['HDB notes for the OTP (PDF)', 'https://www.hdb.gov.sg/-/media/managing-my-home/selling-a-flat/process-for-selling-a-flat/option-to-purchase/OTP-Important-Notes.pdf'],
    ],
    title: 'Intent to Sell',
    source: 'insights/hdb-intent-to-sell.html',
    guide: 'HDB Intent to Sell: how to register and how long it lasts',
  },
  {
    id: 'timeline',
    references: [
      ['HDB resale completion', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-completion'],
      ['HDB extension of stay', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/request-for-temporary-extension-of-stay'],
    ],
    title: 'How long a sale takes',
    source: 'insights/how-long-to-sell-hdb-singapore-2026.html',
    guide: 'How long it takes to sell an HDB flat',
  },
  {
    id: 'sale-money',
    references: [
      ['HDB application process', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/application-process'],
      ['HDB computation of sale proceeds', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/intent-to-sell'],
    ],
    title: 'When you get the sale money',
    source: 'insights/hdb-sale-proceeds-when-you-get-the-money.html',
    guide: 'When you get the money after selling your HDB flat',
  },
  {
    id: 'extension-of-stay',
    references: [
      ['HDB extension of stay terms (PDF)', 'https://www.hdb.gov.sg/-/media/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/request-for-temporary-extension-of-stay/Terms--Conditions-for-Temporary-Extension-of-Stay-19-Feb-2026.pdf'],
    ],
    title: 'Staying on after completion',
    source: 'insights/hdb-temporary-extension-of-stay-sellers.html',
    guide: 'HDB temporary extension of stay for sellers',
  },
  {
    id: 'legal-fees',
    references: [
      ['HDB fees and approval of application', 'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/approval-of-application'],
    ],
    title: 'HDB legal fees',
    source: 'insights/hdb-legal-fees-for-sellers.html',
    guide: 'HDB legal fees when you sell',
  },
  {
    id: 'valuation',
    references: [
      ['HDB Request for Value', 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase/request-for-value'],
    ],
    title: 'Valuation and price',
    source: 'insights/hdb-valuation-explained.html',
    guide: 'HDB valuation explained',
  },
  {
    id: 'commission',
    references: [
      ['CEA guide to commissions and agreements', 'https://www.cea.gov.sg/consumers/engaging-a-property-agent/buying-or-selling/'],
    ],
    title: 'Agent commission',
    source: 'insights/property-agent-commission-singapore.html',
    guide: 'Property agent commission in Singapore',
  },
  {
    id: 'selling-condo',
    references: [
      ['CEA private property sale checklist', 'https://www.cea.gov.sg/consumers/transacting-on-your-own/buying-or-selling-a-private-residential-property/'],
      ['CPF Board order of payment', 'https://www.cpf.gov.sg/service/article/what-will-happen-to-my-sales-proceeds-after-the-sale-of-my-property'],
    ],
    title: 'Selling a condo',
    source: 'insights/how-to-sell-condo-singapore.html',
    guide: 'How to sell a condo in Singapore',
  },
  {
    id: 'seller-stamp-duty',
    references: [
      ['IRAS Seller’s Stamp Duty', "https://www.iras.gov.sg/taxes/stamp-duty/for-property/selling-or-disposing-property/seller's-stamp-duty-(ssd)-for-residential-property"],
    ],
    title: 'Seller’s Stamp Duty',
    source: 'insights/seller-stamp-duty-singapore.html',
    guide: 'Seller’s Stamp Duty explained',
  },
  {
    id: 'stamp-duty',
    references: [
      ['IRAS Buyer’s Stamp Duty', "https://www.iras.gov.sg/taxes/stamp-duty/for-property/buying-or-acquiring-property/buyer's-stamp-duty-(bsd)"],
      ['IRAS Additional Buyer’s Stamp Duty', "https://www.iras.gov.sg/taxes/stamp-duty/for-property/buying-or-acquiring-property/additional-buyer's-stamp-duty-(absd)"],
    ],
    title: 'Buyer’s stamp duties',
    source: 'stamp-duty-calculator/index.html',
    guide: 'Stamp duty calculator and rates',
    skip: ['What is Seller\'s Stamp Duty (SSD)?'],
  },
  {
    id: 'renting-out',
    references: [
      ['HDB rental rules', 'https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/regulations'],
      ['HDB rental quota checker', 'https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/'],
      ['URA rules for private rentals', 'https://www.ura.gov.sg/guidelines/property-and-business-owners/property/renting-property/'],
    ],
    title: 'Renting out your home',
    source: 'insights/renting-out-hdb-condo-singapore.html',
    guide: 'Renting out an HDB flat or condo',
  },
  {
    id: 'rental-market',
    references: [
      ['HDB rental records', 'https://data.gov.sg/datasets/d_c9f57187485a850908655db0e8cfe651/view'],
      ['HDB median rents by town', 'https://data.gov.sg/datasets/d_23000a00c52996c55106084ed0339566/view'],
      ['URA private rents and vacancy', 'https://www.ura.gov.sg/news/media/pr26-73/'],
    ],
    title: 'Rents and yields',
    source: 'insights/singapore-rental-market-3q-2026.html',
    guide: 'Singapore rental market 3Q 2026: landlord guide',
  },
];

const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function hrefFor(source) {
  return `/${source.replace(/index\.html$/, '')}`;
}

/** The FAQPage questions a page publishes, in page order. */
export function faqsOf(source, root = ROOT) {
  const file = path.join(root, source);
  if (!fs.existsSync(file)) return [];
  const html = fs.readFileSync(file, 'utf8');
  const out = [];
  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data;
    try { data = JSON.parse(match[1]); } catch { continue; }
    const nodes = Array.isArray(data) ? data : data['@graph'] || [data];
    for (const node of nodes) {
      if (node['@type'] !== 'FAQPage') continue;
      for (const item of node.mainEntity || []) out.push([item.name, item.acceptedAnswer.text]);
    }
  }
  return out;
}

/** Topics whose source page exists and publishes questions. */
export function loadTopics(root = ROOT) {
  return FAQ_TOPICS.map((topic) => ({
    ...topic,
    href: hrefFor(topic.source),
    faqs: faqsOf(topic.source, root).filter(([question]) => !(topic.skip || []).includes(question)),
  })).filter((topic) => topic.faqs.length);
}

function schemas(topics) {
  return [
    {
      '@context': 'https://schema.org', '@type': 'WebPage', name: FAQ_HEADLINE, description: FAQ_DESCRIPTION,
      url: URL, inLanguage: 'en-SG', dateModified: linksChecked,
      citation: topics.flatMap((topic) => topic.references.map(([, href]) => href)),
      author: { '@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', name: 'Joe Tay', url: 'https://joetay.com/about-joe/', identifier: 'CEA R009618D' },
      publisher: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/', alternateName: 'Joe Tay' },
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
        { '@type': 'ListItem', position: 2, name: 'FAQ', item: URL },
      ],
    },
  ].map((schema) => `<script type="application/ld+json">\n${JSON.stringify(schema, null, 2)}\n</script>`).join('\n');
}

// Retain the whole question. The article TOC truncates at 60 characters,
// which cuts off the property type on several stamp duty questions.
export function questionId(question) {
  return question.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const nextSteps = {
  'how-much-does-it-cost-to-sell-an-hdb-flat': ['HDB selling costs and fees', '/insights/how-to-sell-hdb-flat-singapore.html#selling-costs'],
  'how-much-cpf-do-i-need-to-refund-when-i-sell-my-hdb-flat': ['Calculate sale proceeds after your CPF refund', '/insights/selling-hdb-after-mop-singapore.html#hdb-sale-proceeds-calculator'],
  'can-i-buy-a-condo-before-selling-my-hdb-flat': ['Home loan calculator for HDB and bank loans', '/calculator/#repaymentPanel'],
  'how-much-is-the-hdb-option-fee': ['Check HDB valuation and OTP deadlines', '/buy/#hdb-option-calculator'],
  'when-does-hdb-valuation-happen': ['How to submit an HDB valuation request', '/sell/guide/#hdb-valuation-request'],
  'how-much-does-an-hdb-valuation-cost-and-who-pays': ['Check the HDB valuation fee', '/insights/hdb-valuation-explained.html#hdb-valuation-fee'],
  'where-can-i-check-my-hdb-valuation-result-and-how-long-does-it-take': ['HDB valuation result and report rules', '/insights/hdb-valuation-explained.html#hdb-valuation-result'],
  'can-a-seller-get-an-official-hdb-valuation-before-listing': ['Check your home valuation against recent property sales', '/insights/hdb-valuation-explained.html#home-valuation'],
  'what-is-cash-over-valuation-cov': ['Cash over valuation (COV) calculator', '/insights/hdb-valuation-explained.html#cov-calculator'],
  'why-is-my-flats-valuation-lower-than-recent-sales-nearby': ['Can an HDB valuation calculator guide my offer?', '/insights/hdb-valuation-explained.html#hdb-valuation-calculator'],
  'what-is-the-property-agent-commission-for-selling-an-hdb-flat-in-singapore': ['Compare two agent commission quotes', '/insights/property-agent-commission-singapore.html#commissionToolTitle'],
  'does-the-option-fee-increase-my-condo-sale-proceeds': ['Estimate cash proceeds when you sell a condo', '/insights/how-to-sell-condo-singapore.html#condo-proceeds'],
  'how-much-is-sellers-stamp-duty-in-singapore': ['Seller’s Stamp Duty (SSD) calculator', '/insights/seller-stamp-duty-singapore.html#ssd-calculator'],
  'how-much-is-absd-for-a-singapore-citizen-buying-a-second-property': ['BSD and ABSD calculator', '/stamp-duty-calculator/#purchase-title'],
  'can-i-rent-out-my-whole-hdb-flat': ['Check HDB rental eligibility after an ownership change', '/insights/renting-out-hdb-condo-singapore.html#renting-out-a-whole-hdb-flat'],
  'can-i-apply-to-rent-out-my-hdb-flat-if-ill-be-overseas': ['Power of Attorney for overseas HDB landlords', '/insights/renting-out-hdb-condo-singapore.html#hdb-rental-overseas'],
  'can-i-rent-out-a-room-in-my-hdb-flat': ['Check HDB bedroom rental rules and limits', '/insights/renting-out-hdb-condo-singapore.html#renting-out-hdb-rooms'],
  'can-i-rent-out-my-ec-before-the-mop': ['Renting out an EC before or after the MOP', '/insights/renting-out-hdb-condo-singapore.html#renting-out-an-ec'],
  'how-much-does-hdb-rental-approval-cost': ['HDB rental approval and application steps', '/insights/renting-out-hdb-condo-singapore.html#hdb-rental-application'],
  'what-is-the-minimum-rental-period-in-singapore': ['Check your lease term and stamp duty', '/rent/#lease-duty'],
  'what-is-the-average-rent-for-a-4-room-hdb-flat': ['Compare HDB rents by town', '/insights/singapore-rental-market-3q-2026.html#hdb-median-rents-by-town'],
};

function questionHtml([question, answer]) {
  const id = questionId(question);
  const [label, href] = nextSteps[id] ?? [];
  const next = href ? `\n<a class="faq-next" href="${esc(href)}">${esc(label)}</a>` : '';
  return `<h3 id="${id}"><a class="faq-question" href="#${id}">${esc(question)}<svg width="18" height="18" aria-hidden="true"><use href="#faq-link"></use></svg></a></h3>\n<p>${esc(answer)}</p>${next}`;
}

export function faqHubHtml(topics = loadTopics()) {
  const toc = topics.map((topic) => `    <li><a href="#${topic.id}">${esc(topic.title)}</a></li>`).join('\n');
  const sections = topics.map((topic) => `<h2 id="${topic.id}">${esc(topic.title)}</h2>
${topic.faqs.map(questionHtml).join('\n')}
<p class="faq-more">Full guide: <a href="${topic.href}">${esc(topic.guide)}</a> <a class="faq-back" href="#faq-lookup">Back to questions</a></p>
<ul class="faq-sources" aria-label="Official sources for ${esc(topic.title)}">
${topic.references.map(([label, href]) => `  <li><a href="${esc(href)}" rel="noopener">${esc(label)}</a></li>`).join('\n')}
</ul>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(FAQ_TITLE)}</title>
<meta name="description" content="${esc(FAQ_DESCRIPTION)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="manifest" href="/site.webmanifest">
<link rel="canonical" href="${URL}">
<link rel="alternate" hreflang="en-SG" href="${URL}">
<link rel="alternate" hreflang="x-default" href="${URL}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${esc(FAQ_HEADLINE)}">
<meta property="og:description" content="${esc(FAQ_DESCRIPTION)}">
<meta property="og:url" content="${URL}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(FAQ_HEADLINE)}">
<meta name="twitter:description" content="${esc(FAQ_DESCRIPTION)}">
<meta name="twitter:image" content="https://joetay.com/joetay-social-preview.jpg">
${schemas(topics)}
${fontLinksHtml()}
<link rel="stylesheet" href="/insights/blog.css">
<style>.skip-link{position:absolute;left:-9999px;top:0;z-index:10050;background:#0b1e3f;color:#fff;padding:12px 20px;border-radius:0 0 10px 0;font-weight:700;text-decoration:none}.skip-link:focus{left:0;outline:2px solid #10b981;outline-offset:2px}
#faq-lookup,#faq-topics-title,.faq-question,.faq-back,.faq-next{scroll-margin-block:88px}
#faq-lookup .guide-find{max-width:none;margin:20px 0}
#faq-lookup .guide-browse{color:var(--emerald-aa)}
#faq-lookup .guide-input{color:var(--navy)}
#faq-lookup .guide-input input{width:100%}
#faq-lookup #guide-results a{overflow-wrap:anywhere}
.article-body #faq-topics-title{margin-bottom:12px}
.article-body .faq-topics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:8px;margin:0;padding:0;list-style:none}
.article-body .faq-topics li{min-width:0;margin:0}
.article-body .faq-topics a{display:flex;align-items:center;min-height:48px;height:100%;padding:10px 12px;line-height:1.4;font-size:.9375rem;font-weight:600;border:1px solid #ccd4df;border-radius:10px;overflow-wrap:anywhere}
.article-body .faq-topics a:hover{border-color:currentColor;text-decoration:underline}
.article-body :is(.faq-next,.faq-back){display:inline-block;min-height:44px;padding-block:10px;font-size:.9375rem;line-height:1.5;font-weight:600;border:0;text-decoration:underline;text-underline-offset:.17em}
.article-body .faq-next{margin-top:-14px}
.article-body .faq-back{margin-left:auto}
.article-body p.faq-more{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 6px}
.article-body a:focus-visible{outline:2px solid var(--emerald-aa);outline-offset:3px}
html.jt-theme-dark #faq-lookup :is(.guide-input,.guide-browse){color:#f8fafc}
html.jt-theme-dark .faq-topics a{border-color:#51708d}
html.jt-theme-dark .article-body a:focus-visible{outline-color:#6ee7c1}
.article-body :is(h2,h3)[id]{scroll-margin-top:88px}
.article-body a.faq-question{display:flex;align-items:baseline;justify-content:space-between;gap:14px;color:inherit;border:0;line-height:1.4}
.faq-question svg{flex:none;align-self:flex-start;margin-top:5px;color:var(--emerald-aa)}
.faq-question:hover,.faq-question:focus-visible,h3:target .faq-question{text-decoration:underline;text-underline-offset:4px}
.article-body p.faq-more{margin:20px 0 8px;font-weight:600}
.article-body ul.faq-sources{display:flex;flex-wrap:wrap;gap:6px 22px;margin:0;padding:0;list-style:none;font-size:.94rem}
.faq-sources li{margin:0}
html.jt-theme-dark .faq-question svg{color:#6ee7c1}
</style>
<script type="module" src="/assets/insight-search.mjs"></script>
${ANSWER_LINK_SCRIPT}
<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
${SITE_THEME_ASSETS_HTML}
${mobileHeaderAssetsHtml()}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath: '/faq/' })}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><span aria-current="page">FAQ</span></div>
<header class="article-header">
<div class="article-meta-top">Source links checked <time datetime="${linksChecked}">${new Date(linksChecked).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</time></div>
<h1 id="article-title">${esc(FAQ_HEADLINE)}</h1><p class="article-lede">${topics.reduce((count, topic) => count + topic.faqs.length, 0)} answers for sellers and landlords, with links to calculators, guides and official sources.</p>
<div class="guide-index" id="faq-lookup" tabindex="-1">
  <div class="guide-find" data-faq-search>
    <a class="guide-browse" href="#faq-topics-title">Browse all topics <span aria-hidden="true">↓</span></a>
    <div role="search" aria-label="Property questions" hidden>
      <div class="guide-input">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"></circle><path d="m15 15 6 6"></path></svg>
        <input id="guide-search" type="search" aria-label="Search questions, answers and tools" aria-controls="guide-results" placeholder="Search, e.g. valuation fee" autocomplete="off" maxlength="100" enterkeyhint="search">
        <button type="button" aria-label="Clear search" hidden>Clear</button>
      </div>
      <p role="status"></p>
      <ul id="guide-results" aria-label="Search results" hidden></ul>
      <button class="guide-more" type="button" hidden></button>
    </div>
  </div>
</div>
<div class="article-byline"><picture><source type="image/webp" srcset="/joe-tay-propertysg-advisor-400.webp"><img src="/joe-tay-propertysg-advisor-400.jpg" alt="Joe Tay" width="40" height="40" loading="lazy" decoding="async"></picture><div>By <strong><a href="/about-joe/">Joe Tay</a></strong> · Division Director, ERA Realty Network · CEA R009618D</div></div></header>
<section class="article-body" aria-labelledby="article-title">
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="faq-link" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></symbol></svg>
<nav aria-labelledby="faq-topics-title"><p id="faq-topics-title"><strong>Topics</strong></p>
  <ul class="faq-topics">
${toc}
  </ul>
</nav>
${sections}
<div class="callout"><strong>Important</strong><p>These answers are general education, not legal, tax or financial advice. Rules and rates change; the linked guides name the official source for each figure, and the agency concerned applies the prevailing rules to your own case.</p></div>
<div class="article-cta">
  <h3>Have a question about your own home?</h3>
  <p>Ask Joe directly, or start with an indicative valuation built from registered sales near you. Free, no obligation.</p>
  <div class="article-cta-actions">
    <a href="/valuation.html">Get a free valuation →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=${encodeURIComponent('Hi Joe, I have a question about selling or renting out my property.')}" target="_blank" rel="noopener">WhatsApp Joe</a>
  </div>
</div>
</section></article></main>
<footer class="blog-footer">
${siteFooterHtml()}
<div class="blog-footer-inner"><p>&copy; 2026 PropertySG · <a href="/">Home</a> · <a href="/privacy-policy.html">Privacy Policy</a> · <a href="mailto:joe@joetay.com">joe@joetay.com</a></p><p class="creds">Joe Tay, Division Director · ERA Realty Network Pte Ltd · Agency Lic. No. L3002382K · CEA Reg. No. R009618D</p></div>
</footer>
<script src="/assets/conversion-tracking.js" defer></script>
${consentBannerHtml()}
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const topics = loadTopics();
  const output = faqHubHtml(topics);
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  const count = topics.reduce((sum, topic) => sum + topic.faqs.length, 0);
  if (current === output) {
    console.log(`FAQ hub is current — ${count} questions in ${topics.length} topics`);
  } else if (checkOnly) {
    console.error('::error file=faq/index.html::FAQ hub is stale — run: node scripts/generate-faq-hub.mjs');
    process.exitCode = 1;
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, output);
    console.log(`FAQ hub written — ${count} questions in ${topics.length} topics`);
  }
}
