#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareInstalments, dollars, loanExample } from '../assets/hdb-loan-comparison.mjs';
import { consentBannerHtml } from './lib/consent-banner.mjs';
import { siteFooterHtml } from './lib/site-footer.mjs';
import { mobileHeaderAssetsHtml } from './lib/mobile-header.mjs';
import { siteHeaderHtml, SITE_THEME_ASSETS_HTML } from './lib/site-header.mjs';
import { hdbPolicyArticle, policySources } from './content/hdb-policy-august-2026.mjs';
import { fontLinksHtml } from './lib/self-hosted-fonts.mjs';
import { injectToc } from './lib/article-toc.mjs';
import { injectCover, loadCover } from './lib/article-covers.mjs';
import { guideEndCtaHtml } from './lib/guide-cta.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'insights');
const checkOnly = process.argv.includes('--check');
const published = '2026-08-25';
const reviewed = '25 Aug 2026';

function visibleDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

const SOURCES = {
  loan: 'https://www.hdb.gov.sg/buying-a-flat/flat-grant-and-loan-eligibility/housing-loan/housing-loan-from-hdb',
  rate: 'https://www.hdb.gov.sg/managing-my-home/finances/loan-matters/interest-rate',
  hfe: 'https://www.hdb.gov.sg/buying-a-flat/flat-grant-and-loan-eligibility/application-for-an-hdb-flat-eligibility-hfe-letter',
  ratios: 'https://www.cpf.gov.sg/member/home-ownership/home-buying-guide-for-members-below-55',
  compare: 'https://www.cpf.gov.sg/member/infohub/educational-resources/3-differences-between-hdb-loan-and-bank-loan',
  hfeIncome: 'https://www.hdb.gov.sg/buying-a-flat/flat-grant-and-loan-eligibility/application-for-an-hdb-flat-eligibility-hfe-letter/income-guidelines-and-documents',
  hfeKeo: 'https://www.hdb.gov.sg/business-partners/estate-agents-and-salespersons/letters-to-keos/implementation-of-hdb-flat-eligibility-hfe-letter',
};

// Primary sources for the HDB-vs-bank comparison. Bank rates are quoted only
// from each bank's own HDB-loan page, never from comparison sites or brokers.
const LOAN_SOURCES = {
  hdbRate: SOURCES.rate,
  hdbFi: 'https://www.hdb.gov.sg/buying-a-flat/flat-grant-and-loan-eligibility/housing-loan/housing-loan-from-financial-institutions',
  cpfOa: 'https://www.cpf.gov.sg/member/growing-your-savings/earning-higher-returns/earning-attractive-interest',
  masLtv: 'https://www.mas.gov.sg/regulation/explainers/new-housing-loans/loan-tenure-and-loan-to-value-limits',
  masMsr: 'https://www.mas.gov.sg/regulation/explainers/new-housing-loans/msr-and-tdsr-rules',
  masTdsr: 'https://www.mas.gov.sg/regulation/explainers/tdsr-for-property-loans/calculating-tdsr',
  mas2022: 'https://www.mas.gov.sg/news/media-releases/2022/measures-to-promote-sustainable-conditions-in-the-property-market-by-ensuring-prudent-borrowing-and-moderating-demand',
  sora: 'https://eservices.mas.gov.sg/statistics/dir/DomesticInterestRates.aspx',
  dbs: 'https://www.dbs.com.sg/personal/loans/home-loans/hdb-loan',
  uob: 'https://www.uob.com.sg/personal/borrow/property-loans/hdb-home-loan.html',
  ocbc: 'https://www.ocbc.com/personal-banking/loans/new-purchase-of-hdb-private-property',
};

// Refresh the lender terms and FAQs against the pages above. Copy the 3M
// compounded SORA value and both dates from MAS, then regenerate. The tables
// use the remaining balance at each change of spread and round for display only.
const BANK_RATES_CHECKED = { iso: '2027-01-01', label: '1 Jan 2027' };
const SORA_LATEST = { percent: 1.5656, valueDate: '30 Dec 2026', published: '31 Dec 2026' };
const RATE_STALE_DAYS = 45;

const sora = SORA_LATEST.percent;
const soraRate = spread => (sora + spread).toFixed(4) + '%';
const packages = {
  HDB: { minimum: 0, rates: { 1: 2.60 } },
  DBS: { minimum: 100000, rates: { 1: 1.88, 4: 2.20, 6: 2.40 } },
  UOB: { minimum: 250000, rates: { 1: sora + 0.70, 3: sora + 0.80, 4: sora + 1.00 } },
};
const snapshot = compareInstalments(packages, 450000, 25);
const hdb = loanExample(packages.HDB.rates);
const dbs = loanExample(packages.DBS.rates);
const uob = loanExample(packages.UOB.rates);
const higherSora = loanExample({ ...packages.UOB.rates, 4: packages.UOB.rates[4] + 0.50 });
const firstSaving = loan => dollars((hdb.firstCents - loan.firstCents) / 100, 2);
const fiveYearSaving = loan => dollars(hdb.interestThroughYear[5] - loan.interestThroughYear[5]);

const ARTICLES = [
  {
    slug: 'hdb-loan-eligibility-singapore',
    title: 'HDB Loan Eligibility Singapore (2026) | PropertySG',
    headline: 'HDB loan eligibility in Singapore: the 2026 requirements',
    description: 'Check HDB loan eligibility, income ceilings, LTV, tenure, MSR and HFE requirements using current official HDB rules, then estimate affordability.',
    category: 'Home financing',
    readTime: '9 min read',
    lede: 'Eligibility is only the first gate. Your HFE letter, age, income, debts, flat lease and credit assessment determine the actual HDB loan amount.',
    body: `
<div class="callout"><strong>Quick answer</strong><p>You generally need at least one Singapore Citizen applicant, no more than one previous HDB housing loan, income within the applicable ceiling, and no disqualifying private-property interest. HDB still performs a credit assessment, so meeting the headline rules does not guarantee the maximum loan.</p></div>

<h2>Who can qualify for an HDB housing loan?</h2>
<div class="guide-data cols-2">
<table aria-label="HDB housing loan eligibility requirements" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Requirement</th><th scope="col" role="columnheader">Current rule</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Requirement">Citizenship</td><td role="cell" data-label="Current rule">At least one applicant must be a Singapore Citizen.</td></tr>
  <tr role="row"><td role="cell" data-label="Requirement">Previous HDB loans</td><td role="cell" data-label="Current rule">Core household members must not have taken two or more HDB housing loans.</td></tr>
  <tr role="row"><td role="cell" data-label="Requirement">Average gross monthly household income</td><td role="cell" data-label="Current rule">Up to $16,000 for families, $24,000 for extended families, or $8,000 for singles under the Single Singapore Citizen Scheme.</td></tr>
  <tr role="row"><td role="cell" data-label="Requirement">Private residential property</td><td role="cell" data-label="Current rule">Applicants and occupiers must not own one locally or overseas, and generally must not have disposed of one within the previous 30 months.</td></tr>
  <tr role="row"><td role="cell" data-label="Requirement">Flat lease</td><td role="cell" data-label="Current rule">The remaining lease affects both CPF use and the maximum loan. A lease that does not cover the youngest applicant to age 95 can reduce the LTV limit.</td></tr>
  </tbody>
</table>
</div>
<p>These are summaries, not a substitute for an HFE outcome. Read the <a href="${SOURCES.loan}" rel="noopener">full HDB eligibility conditions</a> before committing to a purchase.</p>
<p><strong>Income-ceiling update checked 26 Aug 2026:</strong> these revised limits apply to HFE applications from <strong>24 August 2026</strong>. For an extended family, each family nucleus must also stay within $16,000. Existing HFE holders should check the <a href="/insights/hdb-income-ceiling-2026-ndr-changes.html">August policy changes and transition rules</a>; $18,000 is the qualifying new-EC ceiling, not the general HDB loan ceiling.</p>

<h2>How much can HDB lend?</h2>
<p>For applications covered by the current rules, the HDB LTV limit is up to <strong>75% of the purchase price</strong> for a new flat, or up to 75% of the lower of the resale price and HDB value for a resale flat. That is a ceiling, not an entitlement.</p>
<p>The loan period is capped at the shortest of 25 years, 65 years minus the applicants' average age, or the remaining flat lease minus 20 years. HDB also considers income, job stability, existing debts, repayment records and cash savings.</p>
<p>Use the <a href="/calculator/">HDB loan calculator</a> to model the 25-year ceiling, the 30% MSR constraint and the current assessment assumptions before you shortlist flats. Buying at a launch instead of resale? The <a href="/bto-calculator/">BTO calculator</a> applies the same MSR and tenure rules to a new flat.</p>

<h2>Why your approved amount can be lower than 75%</h2>
<ul>
  <li><strong>MSR:</strong> monthly instalments for HDB and applicable EC loans are capped at 30% of gross monthly income.</li>
  <li><strong>Existing debts:</strong> car, education, credit-card and other commitments affect affordability and credit assessment.</li>
  <li><strong>Age and lease:</strong> a shorter permitted tenure raises the monthly instalment; a short remaining lease may reduce LTV.</li>
  <li><strong>Income stability:</strong> HDB assesses whether applicants can sustain repayments, not only the current payslip total.</li>
</ul>

<h2>The practical sequence</h2>
<ol>
  <li>Estimate a conservative property budget with the <a href="/calculator/">calculator</a>.</li>
  <li>Apply for an <a href="/insights/hfe-letter-singapore-guide.html">HFE letter</a> before applying for a new flat or taking a resale OTP.</li>
  <li>Compare the HDB result with any bank IPA, including cash downpayment and rate risk.</li>
  <li>Keep a buffer for stamp duty, legal fees, renovation and income changes.</li>
</ol>

<h2>Official sources and review date</h2>
<p>Reviewed ${reviewed} against HDB's <a href="${SOURCES.loan}" rel="noopener">Housing Loan from HDB</a>, <a href="${SOURCES.hfe}" rel="noopener">HFE application guide</a> and <a href="${SOURCES.rate}" rel="noopener">concessionary interest-rate page</a>.</p>`,
    faqs: [
      ['What is the HDB loan income ceiling in 2026?', 'For HFE applications from 24 August 2026, the average gross monthly household income ceiling is $16,000 for families, $24,000 for extended families with each family nucleus within $16,000, and $8,000 for singles under the Single Singapore Citizen Scheme, subject to the full HDB conditions.'],
      ['Can I borrow 75% from HDB automatically?', 'No. Seventy-five per cent is the maximum LTV under the current rules. Your approved amount can be lower after MSR, age, remaining lease, income, debts and credit assessment are considered.'],
      ['Do I need an HFE letter for a resale HDB flat?', 'Yes. A buyer must have a valid HFE letter before obtaining an Option to Purchase from a resale-flat seller and when submitting the resale application.'],
    ],
  },
  {
    slug: 'hfe-letter-singapore-guide',
    title: 'HFE Letter Application: Documents & Validity | PropertySG',
    modified: '2026-10-09',
    headline: 'HFE letter application: documents, validity and how to apply',
    description: 'How to apply for an HFE letter: the two steps, documents HDB may request, processing time, how to view your letter and its nine-month validity.',
    category: 'HFE letter',
    readTime: '10 min read',
    lede: 'The HFE letter brings flat eligibility, CPF housing grants and HDB loan eligibility into one outcome. Apply before you start making binding purchase decisions.',
    body: `
<div class="callout"><strong>Timing matters</strong><p>For a new flat, you need a valid HFE letter when you apply. For a resale flat, you need it before the seller grants you an Option to Purchase and again when the resale application is submitted.</p></div>

<aside class="key-facts" aria-labelledby="key-facts-title">
<p class="key-facts-title" id="key-facts-title">Key facts</p>
<ul>
  <li>One HFE letter covers three checks: whether you can buy a new or resale flat, which CPF housing grants you may get, and your HDB loan eligibility. It replaced the HLE letter from 9 May 2023.</li>
  <li>Apply free on the HDB Flat Portal with Singpass, in two steps completed within 30 calendar days of each other.</li>
  <li>Income is assessed over 12 months, ending two months before the month you apply.</li>
  <li>Processing takes up to one month after HDB has the full set of documents, and can take longer around a sales exercise.</li>
  <li>The letter is valid for nine months from the date of issue.</li>
</ul>
</aside>

<h2>August 2026 income-ceiling transition</h2>
<p>HFE applications from 24 August 2026 use the revised ceilings. Already-eligible holders of valid letters need no action solely for this change. If your valid letter excluded you because of the old income ceiling and you have not submitted a flat application, HDB allows cancellation and reapplication. Applications submitted before 24 August and still processing use the old ceilings unless replaced with a fresh application.</p>
<p>A fresh application uses a new income-assessment period. Do not cancel without checking your circumstances, especially if a flat application is underway. For the November 2026 BTO exercise, HDB advises submitting all HFE documents by 25 September 2026. Transition guidance checked 26 Aug 2026 against <a href="${policySources.annexB}" rel="noopener">HDB Annex B</a>; see the <a href="/insights/hdb-income-ceiling-2026-ndr-changes.html">full income-ceiling and BTO update</a>.</p>

<h2>What an HFE letter tells you</h2>
<ul>
  <li>Your eligibility to buy a new or resale HDB flat.</li>
  <li>The CPF housing grants you may qualify for and their indicative amounts.</li>
  <li>Whether you qualify for an HDB housing loan and the eligible loan amount.</li>
  <li>For second-timers, applicable resale levy or premium information.</li>
</ul>
<p>The letter does not replace your own affordability planning. Compare the HFE result with a cash-flow estimate from the <a href="/calculator/">HDB loan calculator</a>.</p>

<h2>HFE letter vs HLE letter: what changed</h2>
<p>The HFE letter replaced the HDB Loan Eligibility (HLE) letter, and the Intent to Buy used by resale buyers, from <strong>9 May 2023</strong>. The HLE letter only assessed whether you could take an HDB housing loan. The HFE letter combines three checks in one application: whether you can buy the flat, which CPF housing grants you qualify for, and your HDB loan eligibility. If an older guide mentions an HLE letter, the HFE letter is what you apply for today.</p>

<h2>HFE application: how to apply in two steps</h2>
<p>You apply online through the HDB Flat Portal using Singpass, and every applicant and required occupier needs a valid Singpass account. The application is free. You can only be listed in one HFE application at a time, as either an applicant or an occupier.</p>
<ol>
  <li><strong>Step 1: Check Preliminary HDB Flat Eligibility.</strong> Enter your household, employment and income details to get a preliminary outcome.</li>
  <li><strong>Step 2: Apply for the HDB Flat Eligibility letter.</strong> Submit the full application, retrieving your details through Myinfo, and upload any documents HDB asks for.</li>
</ol>
<p>Complete both steps within 30 calendar days of each other, and ideally in the same calendar month. Otherwise you will need to update the employment and income details of everyone in the application. Check everything before you submit Step 2: after that the application cannot be edited, only cancelled and made afresh.</p>

<h2>HFE application documents required</h2>
<p>HDB does not publish a fixed list of documents to prepare upfront. When you apply, your details are retrieved through <strong>Myinfo</strong> to keep paperwork to a minimum. HDB then tells you by SMS and email if it needs supporting documents, usually because Myinfo does not hold everything it needs. Get those from your employer or the relevant agency, or a letter from them if they cannot provide the information.</p>
<p>What HDB assesses decides what it may ask you for:</p>
<ul>
  <li><strong>Income period:</strong> 12 months, ending two months before the month you apply. An application made in May 2024, for example, is assessed on April 2023 to March 2024.</li>
  <li><strong>What counts:</strong> all income from employment or trade, including your own CPF deductions and allowances such as overtime, transport and shift pay. Employer CPF contributions, bonuses, the Annual Wage Supplement, rental income and dividends are not counted.</li>
  <li><strong>Average monthly income:</strong> total income divided by the months actually worked. Employees exclude months on no-pay leave; self-employed persons are assessed over 12 months, or from when the business started.</li>
  <li><strong>More than one job:</strong> if documents are requested, you must provide them for each job or trade.</li>
  <li><strong>Still working:</strong> you must be working when you apply to be considered for the Enhanced CPF Housing Grant and an HDB housing loan.</li>
</ul>
<p>Uploads must be PDF, JPG or PNG files that are not encrypted, up to 5 MB each and 40 MB in total. Documents that are not in English, Chinese, Malay or Tamil need an official English translation that is notarised, certified by a local commissioner, or endorsed by an embassy or high commission. To upload, log in to the HDB Flat Portal and select <em>My Flat Dashboard, Applying an HDB Flat Eligibility (HFE) letter, Step 2, Upload Documents</em>. HDB may not process the application until it has the complete set.</p>

<h2>HFE processing and waiting time</h2>
<p>HDB says processing takes <strong>up to one month</strong> after it receives the full set of required documents. It can take longer before and during the month of a sales exercise, when application volumes are high. You get an SMS and email once the outcome is ready, so apply early if you plan to buy.</p>

<div class="article-cta">
  <h3>Waiting for your HFE letter?</h3>
  <p>Use the month to shortlist flats your letter is likely to cover. Joe can go through your expected loan, CPF and cash with you, so you are ready to view and make an offer once the letter arrives.</p>
  <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20am%20applying%20for%20my%20HFE%20letter%20and%20would%20like%20help%20planning%20my%20flat%20budget." target="_blank" rel="noopener" data-cta-location="insights_hfe_guide_mid" data-lead-type="hdb_buyer">WhatsApp Joe about your budget →</a>
</div>

<h2>How to view your HFE letter</h2>
<p>Log in to the HDB Flat Portal and select <em>My Flat Dashboard, Applying an HDB Flat Eligibility (HFE) letter, Step 2, View Letter</em>. The same screen shows the status of an application that is still being processed.</p>

<p>Letter approved? Follow the <a href="/buy/#hdb-steps">resale buying steps from setting a budget to collecting the keys</a> before you commit to a flat.</p>
<h2>HFE letter validity and expiry</h2>
<p>An HFE letter is valid for <strong>nine months from the date of issue</strong>. For a new flat you need a valid letter when you apply. For a resale flat you need one before the seller grants you an Option to Purchase, and again when you submit the resale application.</p>
<p>Once you have submitted a flat application with the letter, you can continue with that purchase even after the letter expires. An expired letter that was never used for a flat application can no longer be viewed.</p>
<p>If your letter expires within the next 30 days and you need more time, apply for a fresh one. If nothing has changed except employment or income, the first applicant can re-apply through <em>View/ Re-apply HFE Letter</em> on the same dashboard. You can keep using the unexpired letter until the new one is issued.</p>

<h2>When HDB reviews your HFE letter</h2>
<p>HDB reviews the outcome if information given was untrue or incorrect, if anyone listed does not meet the conditions to buy a flat, receive grants or take an HDB loan, or if your family circumstances or HDB's policies change. Adding or removing a household member, or a change in marital status, citizenship or private-property ownership, needs a fresh application if you have not yet applied for a flat. A change in household income alone needs no action once the letter is approved.</p>
<p>If you book an uncompleted flat, HDB reviews your finances again nearer completion, and the loan amount may be reduced if your ability to service it has worsened.</p>

<h2>Can you compare bank loans during the HFE process?</h2>
<p>Yes. HDB's integrated loan application service lets buyers request an In-Principle Approval from participating financial institutions while applying for the HFE letter. An IPA is indicative; the confirmed Letter of Offer comes later after a flat is secured.</p>
<p>Before choosing, compare the current differences in <a href="/insights/hdb-loan-vs-bank-loan-singapore.html">HDB loans versus bank loans</a>, including cash downpayment, rate variability, lock-ins and refinancing options.</p>

<div class="article-cta">
  <h3>Got your HFE letter?</h3>
  <p>The letter shows the HDB loan you qualify for, not what the monthly instalment will feel like. Check the instalment in the calculator, then compare it with a bank offer before you take an OTP.</p>
  <div class="article-cta-actions">
    <a href="/calculator/" data-calculator="repayment" data-entry-point="hfe_guide" data-cta-location="insights_hfe_guide_end" data-lead-type="hdb_buyer">Check your monthly instalment →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20have%20my%20HFE%20letter%20and%20would%20like%20help%20choosing%20between%20an%20HDB%20loan%20and%20a%20bank%20loan." target="_blank" rel="noopener" data-cta-location="insights_hfe_guide_end" data-lead-type="hdb_buyer">WhatsApp Joe about your loan</a>
  </div>
</div>

<h2>Official source and review date</h2>
<p>Reviewed ${reviewed} against HDB's <a href="${SOURCES.hfe}" rel="noopener">Application for an HFE Letter</a> and <a href="${SOURCES.loan}" rel="noopener">Housing Loan from HDB</a> pages. The application steps, documents, validity and HLE sections were checked on 9 October 2026 against HDB's <a href="${SOURCES.hfeIncome}" rel="noopener">Income Guidelines and Documents</a> page and its <a href="${SOURCES.hfeKeo}" rel="noopener">notice introducing the HFE letter</a>.</p>`,
    faqs: [
      ['How long does an HFE letter application take?', 'HDB says processing can take up to one month after it receives all required documents, and may take longer before or during a sales exercise.'],
      ['How long is an HFE letter valid?', 'An HFE letter is valid for nine months from its issue date. A used letter can continue supporting the submitted flat application after it expires.'],
      ['Is an HFE letter free?', 'Yes. HDB states that the online HFE application is free of charge.'],
      ['What documents are required for an HFE application?', 'HDB retrieves most details through Myinfo when you apply, and tells you by SMS and email if it needs supporting documents. It assesses 12 months of income ending two months before the month you apply, so any documents it requests relate to that period and to each job you hold.'],
      ['How do I view or download my HFE letter?', 'Log in to the HDB Flat Portal and select My Flat Dashboard, then Applying an HDB Flat Eligibility (HFE) letter, Step 2, and View Letter. The same screen shows the status of an application that is still being processed.'],
      ['What is an HLE letter?', 'The HDB Loan Eligibility (HLE) letter assessed only whether you could take an HDB housing loan. From 9 May 2023 it was replaced by the HFE letter, which combines flat eligibility, CPF housing grants and HDB loan eligibility in one application.'],
    ],
  },
  {
    slug: 'msr-vs-tdsr-singapore',
    title: 'MSR vs TDSR Singapore: HDB Loan Limits | PropertySG',
    modified: '2026-12-30',
    headline: 'MSR vs TDSR in Singapore for HDB and bank loans',
    citation: ['https://www.hdb.gov.sg/buying-a-flat/financial-planning-for-a-flat-purchase/credit-to-finance-a-flat-purchase', LOAN_SOURCES.masMsr, LOAN_SOURCES.masTdsr, SOURCES.ratios],
    description: 'A loan from HDB uses the 30% MSR. A bank loan for the same flat also uses the 55% TDSR. Check the monthly income needed to meet both ratios.',
    category: 'Affordability',
    readTime: '8 min read',
    lede: 'A loan from HDB uses the 30% Mortgage Servicing Ratio (MSR). A bank loan for the same flat must also meet the 55% Total Debt Servicing Ratio (TDSR). The first measures housing payments. The second includes your other monthly repayments.',
    body: `
<div class="guide-data cols-3">
<table aria-label="Difference between MSR and TDSR" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Ratio</th><th scope="col" role="columnheader">What it measures</th><th scope="col" role="columnheader">Current ceiling</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Ratio">MSR</td><td role="cell" data-label="What it measures">Monthly property loan instalments. For an HDB flat, this applies with either lender.</td><td role="cell" data-label="Current ceiling">30% of gross monthly income</td></tr>
  <tr role="row"><td role="cell" data-label="Ratio">TDSR</td><td role="cell" data-label="What it measures">All assessed monthly repayments, including the new mortgage. For an HDB flat, this applies to a bank loan.</td><td role="cell" data-label="Current ceiling">55% of gross monthly income</td></tr>
  </tbody>
</table>
</div>

<p><strong>Does the 55% TDSR apply to a loan from HDB?</strong> No. <a href="https://www.hdb.gov.sg/buying-a-flat/financial-planning-for-a-flat-purchase/credit-to-finance-a-flat-purchase">HDB’s comparison of lenders</a> lists TDSR for financial institutions only. For a loan from HDB, check your <a href="/insights/hfe-letter-singapore-guide.html">HDB Flat Eligibility (HFE) letter</a> for the amount HDB can lend you.</p>

<h2>A worked example</h2>
<p>Suppose you apply for your first bank loan on an HDB flat. You earn $8,000 a month before CPF deductions and pay $900 a month on a car loan. You have no other debts.</p>
<ul>
  <li><strong>MSR ceiling:</strong> $8,000 × 30% = $2,400 for the housing instalment.</li>
  <li><strong>TDSR ceiling:</strong> $8,000 × 55% = $4,400 for all debts. After the $900 car loan, $3,500 remains.</li>
</ul>
<p>The bank uses the lower figure, so the assessed home loan instalment can be at most <strong>$2,400 a month</strong> under these two tests. The bank also checks your credit and how much of the flat price it can finance.</p>

<h2>When TDSR becomes the tighter limit</h2>
<p>With the same $8,000 income but $2,500 of existing monthly debt, TDSR leaves only $1,900 for the new home loan. That is below the $2,400 MSR ceiling, so TDSR becomes the practical constraint.</p>
<p>In this example, the two limits meet at $2,000 of other monthly repayments. That is $4,400 minus $2,400. When those repayments exceed $2,000, TDSR leaves less room for the mortgage.</p>

<h2 id="income-for-a-bank-loan">How much income does a bank loan for an HDB flat require?</h2>
<p>For a <strong>$2,400 assessed instalment</strong> and <strong>$900 in other monthly debt</strong>, the two ratios require at least <strong>$8,000 in gross monthly income</strong>. This example assumes a first housing loan, fixed pay and no other property loans or guarantees.</p>
<ul>
  <li>Divide the instalment by 30% for MSR. $2,400 ÷ 0.30 = $8,000.</li>
  <li>Divide all monthly repayments by 55% for TDSR. ($2,400 + $900) ÷ 0.55 = $6,000.</li>
  <li>Use the higher income to meet both tests. If other repayments rise to $2,500, TDSR requires $8,910 a month, rounded up to the next dollar.</li>
</ul>
<p>Use the instalment the bank assesses. For a new residential purchase, the bank uses the higher of 4% a year or the rate after the initial period under <a href="${LOAN_SOURCES.masTdsr}" rel="noopener">MAS assessment rules</a>. A promotional instalment can be lower.</p>
<details id="loan-options" data-income-check hidden>
  <summary>Check the income for a different instalment</summary>
  <form novalidate autocomplete="off" aria-label="Income for a bank loan on an HDB flat">
    <p>Use monthly figures for your first housing loan. Include other debt payments such as a car loan. Enter 0 if you have none. Your figures stay in this browser.</p>
    <label>Assessed instalment (S$)<input id="assessed-payment" type="text" inputmode="decimal" value="2,400" required></label>
    <label>Other repayments (S$)<input id="monthly-debts" type="text" inputmode="decimal" value="900" required></label>
    <p id="loan-error" role="alert" hidden></p>
    <button type="submit">Check monthly income</button>
    <p id="income-result" tabindex="-1" hidden><strong></strong> <span></span></p>
  </form>
</details>
<script type="module" src="/assets/hdb-income-check.mjs"></script>
<p>To start with your income instead, choose Bank loan in the <a href="/calculator/#hdb-budget">HDB flat budget calculator</a>. Ask the bank how it treats variable pay, other property loans or any guarantees.</p>

<h2>Why a ratio-compliant loan can still be uncomfortable</h2>
<p>The regulatory ceilings are not a recommended household budget. They do not know your childcare costs, renovation plan, variable income or retirement targets. CPF recommends prudent planning and notes that a lower housing ratio can leave more room for other commitments.</p>
<p>Use the <a href="/calculator/">HDB loan calculator</a> to test a lower monthly budget, then compare it with your <a href="/insights/hdb-loan-eligibility-singapore.html">HDB loan eligibility</a> and eventual HFE result.</p>

<h2>Three useful stress tests</h2>
<ol>
  <li>Run the budget using stable base income rather than bonuses.</li>
  <li>Check whether the payment still works if one income falls temporarily.</li>
  <li>Keep cash and CPF buffers after downpayment, duties and renovation.</li>
</ol>

<h2>Official source and review date</h2>
<p>Reviewed 30 Dec 2026 against <a href="https://www.hdb.gov.sg/buying-a-flat/financial-planning-for-a-flat-purchase/credit-to-finance-a-flat-purchase" rel="noopener">HDB’s loan comparison</a>, the <a href="${LOAN_SOURCES.masMsr}" rel="noopener">MAS rules for MSR and TDSR</a>, <a href="${LOAN_SOURCES.masTdsr}" rel="noopener">MAS guidance on calculating TDSR</a> and <a href="${SOURCES.ratios}" rel="noopener">CPF Board’s home-buying guide</a>.</p>`,
    faqs: [
      ['What is the MSR limit in Singapore?', 'The Mortgage Servicing Ratio caps monthly property loan repayments at 30% of gross monthly income when buying an HDB flat or an executive condominium still within its minimum occupation period.'],
      ['What is the TDSR limit in Singapore?', 'For a new bank loan to buy a home, the Total Debt Servicing Ratio generally caps assessed monthly debt repayments at 55% of gross monthly income. This includes the new loan.'],
      ['Do both MSR and TDSR apply to an HDB bank loan?', 'Yes. For a bank loan to buy an HDB flat, the property loan payments must fit the 30% MSR and all debt payments must fit the 55% TDSR. The lower monthly allowance limits the instalment.'],
      ['Does TDSR apply to a housing loan from HDB?', 'No. HDB uses the 30% MSR for its own housing loans. The 55% TDSR applies when a bank finances the flat. Check your HFE letter for your HDB loan amount.'],
    ],
  },
  {
    slug: 'hdb-loan-vs-bank-loan-singapore',
    title: 'HDB Loan vs Bank Loan Interest Rates for Resale | PropertySG',
    modified: BANK_RATES_CHECKED.iso,
    headline: 'HDB loan vs bank loan for a resale flat',
    description: 'Compare HDB, DBS and UOB loan rates for a resale flat. Enter your loan amount and term to see payments in months 1 and 37 and compare five years of interest.',
    category: 'Loan comparison',
    readTime: '15 min read',
    lede: `For a $450,000 loan over 25 years, the first instalment is ${hdb.payments[0]} with HDB, ${dbs.payments[0]} in the DBS example and ${uob.payments[0]} in the UOB example. The bank examples use terms checked on ${BANK_RATES_CHECKED.label}.`,
    body: `
<div class="callout"><strong>How do the interest rates compare?</strong><p>HDB charges 2.6% a year from 1 January to 31 March 2027. DBS lists 1.88% for the first three years. UOB’s first two years work out to ${soraRate(0.70)} using 3-month compounded SORA of ${soraRate(0)} on ${SORA_LATEST.valueDate} plus 0.70 percentage point. Both bank rates can change.</p>
<p><a href="#bank-loan-rates-today">Compare payments in months 1 and 37</a> or <a href="#bank-loan-for-hdb-resale">check the cash needed for a lower valuation</a>.</p></div>

<h2 id="bank-loan-rates-today">HDB bank loan interest rates (checked ${BANK_RATES_CHECKED.label})</h2>
<details id="loan-options" data-packages='${JSON.stringify(packages)}' hidden>
  <summary>Change amount or term</summary>
  <form aria-label="Compare HDB and bank payments" novalidate autocomplete="off">
    <label>Loan amount (S$)
      <input type="text" inputmode="decimal" required value="450,000" aria-describedby="loan-hint loan-error">
    </label>
    <label>Term
      <select>${Array.from({ length: 21 }, (_, i) => `<option value="${25 - i}"${i === 0 ? ' selected' : ''}>${25 - i} years</option>`).join('')}</select>
    </label>
    <p id="loan-hint">Enter the amount you plan to borrow, such as 300k. Choose a term of 5 to 25 years.</p>
    <p id="loan-error" role="alert" hidden>Enter a loan amount between S$1 and S$100,000,000.</p>
    <button type="submit">Compare payments</button>
  </form>
</details>
<div id="loan-payments" aria-live="polite" aria-atomic="true">
<div class="guide-data cols-3">
<table class="loan-snapshot resale-compare" role="table">
  <caption>${snapshot.caption}</caption>
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Lender</th><th scope="col" role="columnheader">Month 1</th><th scope="col" role="columnheader">Month 37</th></tr></thead>
  <tbody role="rowgroup">
${Object.entries(snapshot.rows).map(([name, [first, later]]) => {
  const { rates } = packages[name];
  const url = { HDB: LOAN_SOURCES.hdbRate, DBS: LOAN_SOURCES.dbs, UOB: LOAN_SOURCES.uob }[name];
  const rate = value => value.toFixed(name === 'UOB' ? 4 : 2) + '% p.a.';
  return `    <tr role="row">
      <th scope="row" role="rowheader" data-label="Lender"><a href="${url}" data-lender="${name}">${name}</a></th>
      <td role="cell" data-label="Month 1"><span><b data-first>${first}</b><small>${rate(rates[1])}</small></span></td>
      <td role="cell" data-label="Month 37"><span><b data-later>${later}</b><small>${rate(rates[4] ?? rates[1])}</small></span></td>
    </tr>`;
}).join('\n')}
  </tbody>
</table>
</div>
<p data-interest>${snapshot.interest}</p>
<p data-excluded></p>
</div>
<script type="module" src="/assets/hdb-loan-form.mjs"></script>
<p>Month 37 starts year four. The estimates apply each rate change to the remaining balance and assume CPF OA stays at 2.5% and <a href="${LOAN_SOURCES.sora}">3-month compounded SORA stays at ${soraRate(0)} (${SORA_LATEST.valueDate})</a>. Actual rates and payments can change.</p>
<p>DBS sets a $100,000 minimum loan. UOB’s limited offer requires at least $250,000 and a completed flat. Only “New Direct-to-Bank” customers qualify. Check the terms in your bank’s written offer.</p>
<div class="article-cta">
  <h3>Comparing a bank quote for a resale flat?</h3>
  <p>Use the home loan calculator for your own rates and fees. Enter both quotes for the same loan amount and term.</p>
  <div class="article-cta-actions">
    <a href="/calculator/#repaymentPanel" data-calculator="repayment" data-entry-point="hdb_vs_bank_guide" data-cta-location="insights_hdb_vs_bank_mid" data-lead-type="hdb_buyer">Compare two home loan rates →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%E2%80%99m%20buying%20an%20HDB%20resale%20flat.%20Can%20we%20compare%20the%20monthly%20payments%20and%20upfront%20cash%20for%20an%20HDB%20loan%20and%20a%20bank%20loan%3F" target="_blank" rel="noopener" data-cta-location="insights_hdb_vs_bank_mid" data-lead-type="hdb_buyer">WhatsApp Joe about your loan</a>
  </div>
</div>

<p><strong>After the introductory period</strong></p>
<p>Compare the later rates, minimum loan and lock-in. Swipe across the wider tables or focus a table and use the left and right arrow keys.</p>
<div class="loan-terms" role="region" aria-label="Scrollable table of dated HDB and bank loan rates" tabindex="0" style="overflow-x:auto">
<table aria-label="HDB loan rate and bank-published HDB flat loan rates, checked ${BANK_RATES_CHECKED.label}" style="min-width:640px">
  <tr><th scope="col">Lender and package</th><th scope="col">Early years</th><th scope="col">After that</th><th scope="col">How the rate moves</th><th scope="col">Lock-in and conditions</th></tr>
  <tr><td><a href="${LOAN_SOURCES.hdbRate}" rel="noopener">HDB housing loan</a></td><td>2.60% through 31 March 2027</td><td>Reviewed quarterly</td><td>CPF OA rate (2.5%) plus 0.10 point. HDB can revise it in January, April, July and October.</td><td>No lock-in and no early repayment penalty</td></tr>
  <tr><td><a href="${LOAN_SOURCES.dbs}" rel="noopener">DBS 3-Year CPF-OA HDB Loan</a></td><td>1.88% in years 1 to 3</td><td>2.20% in years 4 and 5, then 2.40%</td><td>CPF OA rate minus 0.62 percentage point, then 0.30, then 0.10</td><td>3-year commitment. Minimum loan $100,000.</td></tr>
  <tr><td><a href="${LOAN_SOURCES.uob}" rel="noopener">UOB HDB Home Loan, SORA package</a></td><td>SORA + 0.70% in years 1 and 2 (${soraRate(0.70)} here), SORA + 0.80% in year 3 (${soraRate(0.80)})</td><td>SORA + 1.00% (${soraRate(1.00)} here)</td><td>3-month compounded SORA plus a fixed spread, so it rises and falls with SORA</td><td>2-year lock-in. Minimum loan $250,000. Limited offer for new direct customers buying or refinancing completed flats.</td></tr>
</table>
</div>
<p>The UOB example uses 3-month compounded SORA of <strong>${soraRate(0)}</strong> for ${SORA_LATEST.valueDate}, published by the <a href="${LOAN_SOURCES.sora}" rel="noopener">Monetary Authority of Singapore</a> on ${SORA_LATEST.published}. The UOB figures will move as SORA moves. OCBC's <a href="${LOAN_SOURCES.ocbc}" rel="noopener">home loan page</a> lists 3-month SORA and fixed packages. Ask OCBC for the rate and lock-in for your flat.</p>

<h2 id="bank-loan-for-hdb-resale">How much cash do I need for a bank loan on an HDB resale flat?</h2>
<p>For a $600,000 flat valued at $600,000, you need at least <strong>$30,000 in cash</strong> if you qualify for a 75% bank loan. If the valuation is $580,000, the minimum rises to <strong>$49,000</strong> before fees and duties.</p>
<ul>
  <li>The bank can lend up to 75% of $580,000, or $435,000.</li>
  <li>You pay <a href="https://www.hdb.gov.sg/buying-a-flat/financial-planning-for-a-flat-purchase/credit-to-finance-a-flat-purchase">5% of the lower value</a> ($29,000) plus the $20,000 difference between the price and valuation in cash.</li>
  <li>That leaves $116,000 to pay with eligible CPF Ordinary Account savings or cash.</li>
</ul>
<p>The resale deposit counts towards the price. An HDB loan has no minimum cash percentage, but you still pay the deposit and any amount above valuation in cash.</p>
<p><a href="/calculator/#resaleCashPanel">Check your cash and CPF shortfall</a>. For this example, enter $116,000 as usable CPF if you can apply that amount to the price. Keep enough cash for the lender’s minimum payment.</p>

<h2>HDB bank loan interest rate: how bank packages are priced</h2>
<p>Banks price loans for HDB flats in three ways:</p>
<ul>
  <li><strong>Fixed, then floating.</strong> The rate is fixed for one to three years, then moves to a floating formula. The formula after the fixed years matters more than the fixed rate, because it applies for most of the loan.</li>
  <li><strong>Pegged to SORA.</strong> The rate is 3-month compounded SORA plus the bank's spread. SORA is the Singapore Overnight Rate Average, published daily by MAS. The 3-month compounded figure averages the past three months, so it moves slowly. Ask how often the bank resets your rate.</li>
  <li><strong>Pegged to the CPF OA rate.</strong> The rate is a fixed margin below the CPF Ordinary Account rate, the same rate HDB adds 0.1 point to. DBS's package works this way. If the CPF OA rate changes, HDB's rate and the package rate move by the same amount, so the gap stays. At a 2.50% CPF OA rate, the initial 0.62 percentage point discount gives 1.88%.</li>
</ul>
<p>The rate after the promotional years is called the thereafter rate. It is 2.40% on the DBS package and SORA + 1.00% on the UOB package. That is the rate you pay for most of a 25-year loan, so compare it with HDB's 2.6% before the year-one rate.</p>
<p>Under the <a href="${LOAN_SOURCES.masTdsr}" rel="noopener">MAS debt servicing rules</a>, the bank uses the higher of 4% or the package's thereafter rate to test affordability. The Mortgage Servicing Ratio is capped at 30% and the Total Debt Servicing Ratio at 55%. <a href="msr-vs-tdsr-singapore.html">MSR vs TDSR</a> explains both ratios.</p>

<h2 id="3-month-sora-since-2024-and-when-a-sora-loan-costs-more-than">When does a SORA rate exceed the HDB loan rate?</h2>
<p>At a spread of 1.00 percentage point, the bank rate exceeds 2.60% once SORA is above 1.60%. The UOB example reaches this spread in year four. Compare the rate for each period.</p>
<ul>
  <li><strong>Years 1 and 2.</strong> A spread of 0.70 point matches 2.60% when SORA is 1.90%.</li>
  <li><strong>Year 3.</strong> A spread of 0.80 point matches 2.60% when SORA is 1.80%.</li>
  <li><strong>Year 4 onwards.</strong> A spread of 1.00 point matches 2.60% when SORA is 1.60%.</li>
</ul>
<p>These thresholds assume the HDB rate stays at 2.60%. The total cost also depends on earlier payments, fees and how long you keep the loan.</p>
<p>To compare with HDB, add the bank’s spread to the SORA benchmark. The table uses MAS figures for the first business day of each month shown, plus the dated observation used in the loan comparison.</p>
<div class="guide-data cols-2">
<table aria-label="3-month compounded SORA, January 2024 to December 2026" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Date</th><th scope="col" role="columnheader">3M compounded SORA</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="Date">January 2024</td><td role="cell" data-label="3M compounded SORA">3.7012%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">October 2024</td><td role="cell" data-label="3M compounded SORA">3.4966%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">January 2025</td><td role="cell" data-label="3M compounded SORA">3.0227%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">April 2025</td><td role="cell" data-label="3M compounded SORA">2.5496%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">July 2025</td><td role="cell" data-label="3M compounded SORA">2.0470%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">October 2025</td><td role="cell" data-label="3M compounded SORA">1.4489%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">January 2026</td><td role="cell" data-label="3M compounded SORA">1.1797%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">May 2026 (lowest of the dates shown)</td><td role="cell" data-label="3M compounded SORA">1.0356%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">July 2026</td><td role="cell" data-label="3M compounded SORA">1.0871%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">September 2026</td><td role="cell" data-label="3M compounded SORA">1.1905%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">October 2026</td><td role="cell" data-label="3M compounded SORA">1.2337%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">November 2026</td><td role="cell" data-label="3M compounded SORA">1.3034%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">1 Dec 2026</td><td role="cell" data-label="3M compounded SORA">1.3928%</td></tr>
  <tr role="row"><td role="cell" data-label="Date">${SORA_LATEST.valueDate} (example date)</td><td role="cell" data-label="3M compounded SORA">${soraRate(0)}</td></tr>
  </tbody>
</table>
</div>
<p>A CPF-OA-pegged package such as DBS's carries no SORA risk, because every stage of the published package is pegged below the CPF OA rate. Its risks are the commitment period and giving up the HDB loan for good.</p>

<h2>HDB loan vs bank loan: side-by-side</h2>
<div class="loan-terms" role="region" aria-label="Scrollable HDB and bank loan comparison" tabindex="0" style="overflow-x:auto">
<table aria-label="HDB housing loan and bank loan comparison" style="min-width:600px">
  <tr><th scope="col">Feature</th><th scope="col">HDB housing loan</th><th scope="col">Bank loan for an HDB flat</th></tr>
  <tr><td>Interest rate</td><td>2.6% a year for 1 January to 31 March 2027; 0.1 point above the CPF OA rate, reviewed quarterly</td><td>Set by each bank: fixed, SORA-pegged or CPF-OA-pegged (see the table above)</td></tr>
  <tr><td>Who can borrow</td><td>At least one Singapore Citizen; household income up to $16,000 a month for families, $24,000 for extended families, $8,000 for singles; fewer than two previous HDB loans</td><td>No HDB income ceiling; the bank's credit assessment and MAS limits apply</td></tr>
  <tr><td>Maximum loan-to-value</td><td>75% of the price, or of the lower of price and valuation for resale</td><td>With no outstanding home loan, 75% if the tenure is 25 years or less and the loan ends by age 65. Otherwise 55%.</td></tr>
  <tr><td>Minimum cash downpayment</td><td>No minimum percentage. Allow cash for the resale deposit.</td><td>5% of the lower of price and valuation (10% when the 55% limit applies)</td></tr>
  <tr><td>Longest tenure</td><td>25 years, or less if 65 minus your average age, or the remaining lease minus 20 years, is shorter</td><td>30 years, but over 25 years the limit drops to 55%</td></tr>
  <tr><td>Rate used to test affordability</td><td>Higher of 3% or the HDB rate: 3% now</td><td>Higher of 4% or the package's thereafter rate: 4% for the packages above</td></tr>
  <tr><td>Debt limits</td><td>30% MSR; HDB also looks at existing debts</td><td>30% MSR and 55% TDSR covering all debts</td></tr>
  <tr><td>CPF savings</td><td>You must use your OA savings first, keeping up to $20,000 in each OA</td><td>HDB's OA rule does not apply</td></tr>
  <tr><td>Lock-in and early repayment</td><td>No lock-in, no penalty</td><td>Usually 1 to 3 years; CPF Board says the penalty could be around 1.5% of the outstanding loan</td></tr>
  <tr><td>Cash-over-valuation</td><td>Paid in cash</td><td>Paid in cash</td></tr>
  <tr><td>Switching later</td><td>Can refinance to a bank at any time</td><td>Can never switch that flat back to an HDB loan</td></tr>
</table>
</div>

<h2>Worked example: $600,000 resale flat, $450,000 loan over 25 years</h2>
<p>This is the same flat as the worked example in the <a href="/calculator/#worked-example-title">home loan calculator</a>, with two bank packages added. Assume a resale flat has both a $600,000 purchase price and a $600,000 valuation, the buyers qualify for 75% LTV, and a 25-year loan ends before they turn 65. The loan is $450,000 and the minimum downpayment is $150,000.</p>
<ul>
  <li><strong>HDB loan.</strong> CPF OA savings can cover the downpayment, subject to CPF rules. For resale, the <a href="https://www.cpf.gov.sg/service/article/can-i-use-my-cpf-savings-for-the-down-payment-of-my-property">option fee and exercise fee are paid in cash</a>. Together they form the <a href="https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase">deposit of up to $5,000</a>, which counts towards the price.</li>
  <li><strong>Bank loan.</strong> With no other housing loans, the <a href="https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-application/approval-of-application">minimum cash payment at 75% LTV</a> is 5% of the lower of purchase price and valuation. Here that is $30,000. The remaining $120,000 can come from cash or eligible CPF OA savings.</li>
  <li><strong>Either loan:</strong> stamp duty, legal fees and any cash-over-valuation come on top. If the price is above valuation, the difference is paid in cash and the loan is still capped at 75% of the valuation.</li>
</ul>
<div class="loan-terms" role="region" aria-label="Scrollable worked instalment comparison" tabindex="0" style="overflow-x:auto">
<table aria-label="Monthly instalments and interest on a $450,000 loan over 25 years" style="min-width:600px">
  <tr><th scope="col">Loan</th><th scope="col">Rate</th><th scope="col">Monthly instalment</th><th scope="col">Interest, first 3 years</th><th scope="col">Interest, first 5 years</th></tr>
  <tr><td>HDB</td><td>2.6%</td><td>${hdb.payments[0]}</td><td>${dollars(hdb.interestThroughYear[3])}</td><td>${dollars(hdb.interestThroughYear[5])}</td></tr>
  <tr><td>DBS CPF-OA package</td><td>1.88%, then 2.20% (years 4 to 5), then 2.40%</td><td>${dbs.payments[0]}, then ${dbs.payments[1]}, then ${dbs.payments[2]}</td><td>${dollars(dbs.interestThroughYear[3])}</td><td>${dollars(dbs.interestThroughYear[5])}</td></tr>
  <tr><td>UOB SORA package</td><td>${soraRate(0.70)} (SORA ${soraRate(0)} + 0.70%), then ${soraRate(0.80)} (+ 0.80%, year 3), then ${soraRate(1.00)} (+ 1.00%)</td><td>${uob.payments[0]}, then ${uob.payments[1]}, then ${uob.payments[2]}</td><td>${dollars(uob.interestThroughYear[3])}</td><td>${dollars(uob.interestThroughYear[5])}</td></tr>
</table>
</div>
<p>On this $450,000 loan, the first payment is ${firstSaving(dbs)} lower with DBS and ${firstSaving(uob)} lower with UOB than with HDB.</p>
<p><strong>Five-year comparison.</strong> Before fees, the examples save about ${fiveYearSaving(dbs)} in interest with DBS and ${fiveYearSaving(uob)} with UOB compared with HDB. These differences use unrounded figures. The calculation assumes the CPF OA rate stays at 2.5% and 3-month compounded SORA stays at ${soraRate(0)}. At each change in the package spread, the monthly payment is recalculated on the remaining balance over the remaining term. Extending these assumptions to 25 years gives about ${dollars(hdb.interestThroughYear[25])} in interest with HDB, ${dollars(dbs.interestThroughYear[25])} with DBS and ${dollars(uob.interestThroughYear[25])} with UOB. Your actual cost will depend on future rates and fees.</p>
<p><strong>What if SORA rises in year four?</strong> With 3-month compounded SORA at ${soraRate(0)}, the UOB spread of 1.00 percentage point gives a rate of ${soraRate(1)}. That works out to ${uob.payments[2]} a month. If SORA rose by half a percentage point to ${soraRate(0.5)} at the start of year four, the rate would be ${soraRate(1.5)} and the payment would be <strong>${higherSora.payments[2]} a month</strong>. Both examples use the same balance after three years, with 22 years left. Future rates are uncertain.</p>
<p>Check the cash payment and lock-in before switching. You cannot move the same flat back to an HDB loan.</p>

<h2>Stress test: why a bank may lend you less than HDB</h2>
<p>Neither lender approves a loan on today's rate. <a href="${SOURCES.loan}" rel="noopener">HDB</a> checks the 30% MSR at the higher of 3% or its own rate, which is 3% now. Banks use the higher of 4% or the package's thereafter rate, which is 4% for every package above. <a href="${LOAN_SOURCES.mas2022}" rel="noopener">MAS raised its floor to 4% and HDB brought in its 3% floor</a> from 30 September 2022.</p>
<div class="guide-data cols-3">
<table class="loan-assessment" aria-label="Income needed for a $450,000 loan over 25 years under the HDB and bank stress tests" role="table">
  <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">$450,000 over 25 years</th><th scope="col" role="columnheader">HDB loan</th><th scope="col" role="columnheader">Bank loan</th></tr></thead>
  <tbody role="rowgroup">
  <tr role="row"><td role="cell" data-label="$450,000 over 25 years">Rate used for the test</td><td role="cell" data-label="HDB loan">3%</td><td role="cell" data-label="Bank loan">4%</td></tr>
  <tr role="row"><td role="cell" data-label="$450,000 over 25 years">Test instalment</td><td role="cell" data-label="HDB loan">$2,133.95</td><td role="cell" data-label="Bank loan">$2,375.27</td></tr>
  <tr role="row"><td role="cell" data-label="$450,000 over 25 years">Gross monthly income needed at 30% MSR</td><td role="cell" data-label="HDB loan">About $7,114</td><td role="cell" data-label="Bank loan">About $7,918</td></tr>
  <tr role="row"><td role="cell" data-label="$450,000 over 25 years">Largest 25-year loan on $7,000 a month</td><td role="cell" data-label="HDB loan">About $442,800</td><td role="cell" data-label="Bank loan">About $397,900</td></tr>
  </tbody>
</table>
</div>
<p>So a household earning $7,000 a month could borrow about $45,000 less from a bank than from HDB, before LTV, other debts and credit checks. A lower bank rate does not help if the bank will not lend enough. Banks also apply the 55% TDSR across all your debts, including car and personal loans.</p>

<h2>Can you switch? HDB to bank yes, bank to HDB never</h2>
<p>You can refinance an HDB loan to a bank at any time, subject to the bank's approval. You cannot go the other way: once a flat's loan is with a bank, <a href="${SOURCES.compare}" rel="noopener">CPF Board</a> and <a href="${LOAN_SOURCES.hdbFi}" rel="noopener">HDB</a> say it cannot be refinanced to an HDB loan. After a bank's lock-in ends, you can reprice with the same bank or refinance to another bank.</p>
<p>Check your lock-in end date before switching. CPF Board gives an example of an early repayment penalty of around 1.5% of the outstanding loan. That would be $6,750 on $450,000. Your contract sets the actual charge.</p>

<h2 id="hdb-refinancing-costs">How do I compare refinancing costs for a bank loan on an HDB flat?</h2>
<p>Ask your bank for a repricing quote and another bank for a refinancing quote. <strong>Compare interest plus fees over the same period</strong> for both offers and your existing loan. Use the same outstanding balance and remaining term. Part of each instalment pays down the loan, so a lower monthly payment alone can give the wrong answer.</p>
<p>Suppose you owe $300,000 with 20 years left. Your current lock-in has ended. These hypothetical rates stay fixed for two years, and you pay the fees separately.</p>
<p><strong>Repricing costs $243.35 less over two years.</strong> Switching banks saves $1,456.65 in interest compared with repricing, but costs $1,700 more in fees. The result can change after month 24.</p>
<p>On a phone, scroll across the table to see how interest and fees add up.</p>
<div class="table-scroll loan-terms" role="region" aria-label="Compare two years of interest and fees" tabindex="0" style="overflow-x:auto">
<table aria-label="Illustrative costs over 24 months on a $300,000 bank loan" style="min-width:510px">
  <tr><th scope="col" style="width:31%">Option</th><th scope="col">2-year cost</th><th scope="col">Interest</th><th scope="col">Fees</th></tr>
  <tr><th scope="row">Keep 3%</th><td>$17,357.79</td><td>$17,357.79</td><td>$0</td></tr>
  <tr><th scope="row">Reprice at 2.5%</th><td>$14,936.73</td><td>$14,436.73</td><td>$500</td></tr>
  <tr><th scope="row">Refinance at 2.25%</th><td>$15,180.08</td><td>$12,980.08</td><td>$2,200</td></tr>
</table>
</div>
<p><strong>When would refinancing break even?</strong> Keep the same rates and $500 repricing fee, but suppose refinancing costs $1,500. The extra $1,000 takes 17 months to recover. The interest saved reaches $981.38 after 16 payments and $1,041.37 after 17. By month 24, refinancing costs $456.65 less than repricing.</p>
<p>To check your quotes in the <a href="/calculator/#repaymentPanel">home loan calculator</a>, enter the balance, remaining years and both rates. Choose <strong>Compare fees</strong> to open “Will the interest savings cover my fees?” Select a period before either rate changes and enter both fees, or 0 for none. The calculator rounds monthly interest and payments to cents. It counts only fees paid separately.</p>
<p>Use each bank’s repayment schedule if the rates change sooner. <a href="https://www.moneysense.gov.sg/how-home-loans-work/" rel="noopener">MoneySense</a> and <a href="${SOURCES.compare}" rel="noopener">CPF Board</a> explain which charges to check. Ask about repricing, legal and valuation fees, early repayment penalties and any subsidies you must repay.</p>

<h2>When an HDB loan may fit better</h2>
<ul>
  <li><strong>You have little cash.</strong> HDB sets no minimum cash percentage. Allow cash for the resale deposit and any cash over valuation. For a 75% bank loan, check the 5% cash minimum and ask how your deposit is credited.</li>
  <li><strong>Your income is close to the limit.</strong> HDB's 3% test lets you borrow more than a bank's 4% test on the same income.</li>
  <li><strong>You may sell or repay early.</strong> There is no lock-in and no early repayment penalty.</li>
  <li><strong>You want to keep the choice open.</strong> You can move to a bank later when the rate suits you, but not back.</li>
  <li><strong>You want a rate that is not tied to market rates.</strong> The HDB rate follows the CPF OA rate, which has a legislated minimum of 2.5%, not SORA.</li>
</ul>

<h2>When a bank loan may fit better</h2>
<ul>
  <li><strong>You do not qualify for an HDB loan</strong>, for example because household income is above $16,000 for a family or no applicant is a Singapore Citizen.</li>
  <li><strong>You have the 5% cash and pass the 4% test with room to spare.</strong></li>
  <li><strong>You plan to keep the loan past the lock-in.</strong> Compare the later rates too. In the December example, the DBS rate stays below 2.6% at each stage.</li>
  <li><strong>You accept SORA risk.</strong> The UOB example starts at SORA + 0.70% and moves to SORA + 1.00% in year four. Your payment can rise even if SORA stays flat.</li>
  <li><strong>You need a longer tenure than HDB allows</strong> and accept that a bank loan over 25 years on an HDB flat is capped at 55% with 10% cash.</li>
</ul>

<h2>Compare the total package, not only year-one interest</h2>
<p>Ask each bank for the fixed-period rate, subsequent pricing formula, lock-in period, partial-prepayment terms, full-redemption charge, repricing fee and estimated effective cost. Model a higher future rate before choosing a floating or short fixed package.</p>
<p>Use the bank’s <a href="https://www.moneysense.gov.sg/how-home-loans-work/" rel="noopener">property loan fact sheet</a> to compare offers on the same loan amount and tenure. Check these three points before deciding:</p>
<ol>
  <li><strong>Monthly budget:</strong> compare the initial instalment and the bank’s illustration of payments if rates rise.</li>
  <li><strong>After the initial rate:</strong> record the next pricing formula and reset frequency. Ask for the fixed-rate end date and lock-in end date separately.</li>
  <li><strong>Your likely exit:</strong> if you sell, repay early or refinance, ask for the charges and any subsidy clawback in writing.</li>
</ol>
<p>Start with your HFE outcome and the <a href="/calculator/">HDB loan calculator</a>. Then compare the same property price, loan amount and tenure across offers.</p>

<h2>HDB mortgage loan: which loans an HDB flat can take</h2>
<p>Both options are mortgage loans secured on the flat. With an HDB housing loan the flat is mortgaged to HDB at the concessionary rate. With a bank loan it is mortgaged to the bank at the package rate. A flat carries one or the other, never both, and a flat already financed by a bank cannot move back to an HDB housing loan. An executive condominium bought from the developer and any private property cannot take an HDB housing loan at all, so for those the bank route is the only route.</p>

<h2>Bank loan for an HDB flat: what the bank will ask for</h2>
<ul>
  <li>For a resale flat at 75% LTV, at least 5% of the lower of purchase price and valuation in cash, with the remaining 20% in cash or CPF Ordinary Account savings. Cash-over-valuation is additional; lower LTV limits require a larger downpayment.</li>
  <li>Income documents to assess the 30% MSR and 55% TDSR at the stress-test rate, counting existing car, renovation and personal loans.</li>
</ul>
<p>The steps, in order:</p>
<ol>
  <li><strong>Get your HFE letter.</strong> It confirms you can buy the flat and whether you qualify for an HDB loan. Read the <a href="hfe-letter-singapore-guide.html">HFE letter guide</a> for timing.</li>
  <li><strong>Get an In-Principle Approval.</strong> The HDB Flat Portal's integrated loan application lets you request one from DBS, Hong Leong Finance, Maybank, OCBC and UOB while you apply for the HFE letter. You can also go to a bank directly.</li>
  <li><strong>Get a Letter of Offer before you commit.</strong> <a href="${LOAN_SOURCES.hdbFi}" rel="noopener">HDB</a> requires a valid Letter of Offer before you sign the Agreement for Lease for a new flat or exercise the Option to Purchase for a resale flat.</li>
  <li><strong>Check the valuation.</strong> The loan is capped at 75% of the lower of price and valuation, so any cash-over-valuation is paid in cash on top of the downpayment.</li>
</ol>

<h2>What changed in 2024 to 2026</h2>
<ul>
  <li><strong>20 August 2024:</strong> HDB cut its loan limit from 80% to 75% for complete resale applications from that date, and for new flats from the October 2024 sales exercise.</li>
  <li><strong>SORA fell, then turned up:</strong> from 3.7012% in January 2024 to 1.0356% in May 2026, the lowest of the dates in the table above. It has risen since, to ${soraRate(0)} on ${SORA_LATEST.valueDate}.</li>
  <li><strong>Bank rates went below HDB's:</strong> the packages above start under 2.6%. CPF Board notes some bank rates went above 4% in 2022 and 2023, when HDB was the cheaper loan.</li>
  <li><strong>24 August 2026:</strong> HDB loan income ceilings rose to $16,000 for families, $24,000 for extended families and $8,000 for singles, for HFE applications from that date. See the <a href="hdb-income-ceiling-2026-ndr-changes.html">income-ceiling changes</a>.</li>
  <li><strong>Unchanged:</strong> MAS's 4% stress-test floor and HDB's 3% floor, both in place since 30 September 2022, and the 2.5% legislated minimum for the CPF OA rate.</li>
</ul>

<div class="article-cta">
  <h3>Choosing between an HDB loan and a bank offer?</h3>
  <p>Send Joe the flat you are considering. He can lay out the HDB loan and the bank offer on the same price, loan and tenure, including the cash each one needs before you take an OTP.</p>
  <div class="article-cta-actions">
    <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20would%20like%20to%20compare%20an%20HDB%20loan%20with%20a%20bank%20loan%20for%20an%20HDB%20flat." target="_blank" rel="noopener" data-cta-location="insights_hdb_vs_bank_end" data-lead-type="hdb_buyer">WhatsApp Joe to compare your loans →</a>
    <a class="article-cta-secondary" href="/#book" data-cta-location="insights_hdb_vs_bank_end" data-lead-type="hdb_buyer">Book a 30-minute call</a>
  </div>
</div>

<h2>Official sources and review date</h2>
<p>Loan rules reviewed 30 Oct 2026. Bank package rates were checked on the banks' own pages, and 3-month compounded SORA on MAS's domestic interest rates page, on ${BANK_RATES_CHECKED.label}. The loan rules on this page come from these official sources:</p>
<ul>
  <li>HDB: <a href="${SOURCES.rate}" rel="noopener">concessionary interest rate</a>, <a href="${SOURCES.loan}" rel="noopener">housing loan from HDB</a>, <a href="${LOAN_SOURCES.hdbFi}" rel="noopener">housing loan from financial institutions</a> and <a href="https://www.hdb.gov.sg/buying-a-flat/financial-planning-for-a-flat-purchase/credit-to-finance-a-flat-purchase" rel="noopener">credit to finance a flat purchase</a>.</li>
  <li>CPF Board: <a href="https://www.cpf.gov.sg/member/infohub/news/news-releases/cpf-interest-rates-from-1-january-to-31-march-2027-and-basic-healthcare-sum-for-2027" rel="noopener">January to March 2027 rates</a>, <a href="${LOAN_SOURCES.cpfOa}" rel="noopener">CPF interest rates</a>, <a href="${SOURCES.compare}" rel="noopener">3 differences between an HDB loan and a bank loan</a> and the <a href="${SOURCES.ratios}" rel="noopener">home-buying guide</a>.</li>
  <li>MAS: <a href="${LOAN_SOURCES.masLtv}" rel="noopener">loan tenure and LTV limits</a>, <a href="${LOAN_SOURCES.masMsr}" rel="noopener">MSR and TDSR rules</a>, <a href="${LOAN_SOURCES.masTdsr}" rel="noopener">calculating TDSR</a>, the <a href="${LOAN_SOURCES.mas2022}" rel="noopener">29 September 2022 media release</a> and <a href="${LOAN_SOURCES.sora}" rel="noopener">domestic interest rates (SORA)</a>.</li>
  <li>Banks' own pages: <a href="${LOAN_SOURCES.dbs}" rel="noopener">DBS HDB Loan</a>, <a href="${LOAN_SOURCES.uob}" rel="noopener">UOB HDB Home Loan</a> and <a href="${LOAN_SOURCES.ocbc}" rel="noopener">OCBC home loans</a>.</li>
</ul>
<script data-jt-loan-tables>
for (const region of document.querySelectorAll('.loan-terms')) {
  region.addEventListener('keydown', event => {
    if (event.target !== region || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (region.scrollWidth <= region.clientWidth) return;
    event.preventDefault();
    region.scrollLeft += (event.key === 'ArrowRight' ? 1 : -1) * Math.round(region.clientWidth / 2);
  });
}
</script>
<p>We calculated the instalments and interest using the rates shown in each example. The refinancing rates and fees are hypothetical. Bank packages change often. Only a Letter of Offer confirms your rate.</p>`,
    faqs: [
      ['What is the current HDB housing loan interest rate?', 'HDB’s concessionary housing loan rate is 2.6% a year from 1 January to 31 March 2027. HDB reviews it quarterly and sets it 0.1 percentage point above the CPF Ordinary Account rate.'],
      ['Is a bank loan cheaper than an HDB loan now?', `On a $450,000 loan over 25 years, the examples checked on ${BANK_RATES_CHECKED.label} start at ${dbs.payments[0]} a month with DBS and ${uob.payments[0]} with UOB, compared with ${hdb.payments[0]} for HDB. Check the later rate, lock-in, fees and minimum cash payment before deciding. You cannot switch the same flat from a bank loan back to HDB.`],
      ['What is the bank loan interest rate for an HDB flat?', `On ${BANK_RATES_CHECKED.label}, DBS listed 1.88% for the first three years of its CPF OA package. UOB listed 3-month compounded SORA plus 0.70 percentage point for the first two years. That gives ${soraRate(0.70)} using the ${SORA_LATEST.valueDate} SORA of ${soraRate(0)}. Your Letter of Offer sets your rate.`],
      ['What is the stress test rate for an HDB bank loan?', 'Banks must work out your instalment at the higher of 4% or the thereafter rate of your package, under MAS rules in place since 30 September 2022. HDB uses the higher of 3% or its own loan rate. On a $450,000 loan over 25 years, that means about $7,918 of monthly income for a bank loan against about $7,114 for an HDB loan under the 30% MSR.'],
      ['What is the maximum bank loan tenure for an HDB flat?', 'MAS allows up to 30 years. But for an HDB flat, a tenure over 25 years, or a loan that runs past age 65, cuts the bank loan limit from 75% to 55% and raises the minimum cash downpayment from 5% to 10%. An HDB loan is capped at 25 years.'],
      ['Can I switch from a bank loan back to an HDB loan?', 'No. CPF Board states that a flat already financed with a bank loan cannot switch back to an HDB housing loan for that property.'],
      ['Where can I compare the cost of refinancing my HDB bank loan?', 'Start with the repayment schedules and fee quotes from your current bank and the new bank. In the home loan calculator, enter both rates against the same balance and remaining term. Select Compare fees. Enter the same fixed-rate period for both offers and each set of fees paid separately. Compare the cost of interest plus fees before either rate changes.'],
      ['How much cash is required for an HDB flat with a bank loan?', 'For a 75% bank loan, pay at least 5% of the lower of the resale price and valuation in cash, plus any amount above valuation. A $600,000 flat valued at $580,000 requires at least $49,000 in cash before fees and duties. That covers $29,000 of the downpayment and the $20,000 valuation gap. The deposit counts towards the price.'],
      ['Does the 30% MSR apply to a bank loan for an HDB flat?', 'Yes. The Mortgage Servicing Ratio applies to housing loans for HDB flats and executive condominiums whether the lender is HDB or a bank, and a bank loan must also pass the 55% Total Debt Servicing Ratio at the stress-test rate.'],
    ],
  },
  hdbPolicyArticle,
];

const EXISTING_GUIDES = [
  ['sell-hdb-first-or-buy-condo-first', 'Sell HDB first or buy condo first?'],
  ['q3-2026-ura-private-home-prices', 'Q3 2026 URA prices: buyer and seller guide'],
  ['hdb-resale-prices-3q-2026-by-town', 'HDB Resale Prices 3Q 2026 by Town'],
  ['hdb-resale-prices-2q-2026-by-town', 'HDB Resale Prices 2Q 2026 by Town'],
  ['15-month-wait-out-removed-private-owners-hdb', '15-Month Wait-Out Removed: What Owners Do Now'],
  ['cheapest-4-room-5-room-hdb-resale-flats', 'Cheapest 4-Room and 5-Room HDB Resale Towns'],
  ['singapore-rental-market-3q-2026', 'Singapore Rental Market 3Q 2026: Landlord Guide'],
  ['singapore-rental-market-2q-2026', 'Singapore Rental Market 2Q 2026: Landlord Guide'],
  ['new-condo-launches-2026-2027-calendar', 'New Condo Launches 2026–2027: Launch Calendar'],
  ['ec-vs-private-condo-2027', 'EC vs private condo in 2027: which to buy'],
  ['singapore-mega-launches-2027', 'Singapore’s 2027 mega launches: Hougang Central Residences and the pipeline'],
  ['hdb-valuation-explained', 'HDB valuation explained'],
  ['how-long-to-sell-hdb-singapore-2026', 'How long it takes to sell an HDB flat'],
  ['how-to-sell-hdb-flat-singapore', 'How to sell an HDB flat: steps, fees and proceeds'],
  ['property-agent-commission-singapore', 'Property agent commission in Singapore'],
  ['selling-hdb-after-mop-singapore', 'Selling an HDB flat after MOP'],  ['seller-stamp-duty-singapore', 'Seller’s Stamp Duty in Singapore'],
  ['hdb-resale-price-changes-by-town-2026', 'HDB price changes by town in 2026'],
  ['how-to-sell-condo-singapore', 'How to sell a condo in Singapore'],
  ['hdb-sale-proceeds-when-you-get-the-money', 'When HDB sale proceeds are paid'],
  ['hdb-temporary-extension-of-stay-sellers', 'HDB temporary extension of stay'],
  ['hdb-legal-fees-for-sellers', 'HDB legal fees for sellers'],
  ['hdb-intent-to-sell', 'HDB Intent to Sell'],
  ['renting-out-hdb-condo-singapore', 'Renting out an HDB flat or condo'],
];

const GRANT_GUIDES = [
  ['enhanced-cpf-housing-grant-singapore', 'Enhanced CPF Housing Grant'],
  ['hdb-resale-grants-singapore', 'HDB resale grants'],
  ['use-cpf-buy-hdb-flat-singapore', 'Using CPF to buy an HDB flat'],
  ['hdb-downpayment-cash-cpf-grants', 'HDB downpayment: cash, CPF and grants'],
];

const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function schemas(article) {
  const url = `https://joetay.com/insights/${article.slug}.html`;
  return [
    {
      '@context': 'https://schema.org', '@type': 'Article', headline: article.headline,
      description: article.description, image: 'https://joetay.com/joetay-social-preview.jpg',
      datePublished: article.published || published, dateModified: article.modified || '2026-08-26', inLanguage: 'en-SG',
      author: { '@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', name: 'Joe Tay', url: 'https://joetay.com/about-joe/', identifier: 'CEA R009618D' },
      publisher: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/', alternateName: 'Joe Tay' },
      mainEntityOfPage: url, citation: article.citation,
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://joetay.com/' },
        { '@type': 'ListItem', position: 2, name: 'Insights', item: 'https://joetay.com/insights/' },
        { '@type': 'ListItem', position: 3, name: article.headline, item: url },
      ],
    },
    {
      '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: article.faqs.map(([name, text]) => ({
        '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text },
      })),
    },
  ].map((schema) => `<script type="application/ld+json">\n${JSON.stringify(schema, null, 2)}\n</script>`).join('\n');
}

function relatedGuides(currentSlug) {
  return `<aside class="callout" aria-labelledby="related-guides-title"><strong id="related-guides-title">HDB loan planning guides</strong><ul style="margin-bottom:0">
    <li><a href="/calculator/">HDB loan calculator</a></li>
${ARTICLES.filter((article) => article.slug !== currentSlug).map((article) => `    <li><a href="${article.slug}.html">${esc(article.headline)}</a></li>`).join('\n')}
${GRANT_GUIDES.map(([slug, title]) => `    <li><a href="${slug}.html">${esc(title)}</a></li>`).join('\n')}
${EXISTING_GUIDES.map(([slug, title]) => `    <li><a href="${slug}.html">${esc(title)}</a></li>`).join('\n')}
  </ul></aside>`;
}

function page(article) {
  const url = `https://joetay.com/insights/${article.slug}.html`;
  const modified = article.modified || '2026-08-26';
  const dateLabel = `${article.published && article.published === modified ? '' : 'Updated '}${visibleDate(modified)}`;
  const faqHtml = article.faqs.map(([question, answer]) => `<h3>${esc(question)}</h3>\n<p>${esc(answer)}</p>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(article.title)}</title>
<meta name="description" content="${esc(article.description)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="manifest" href="/site.webmanifest">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="en-SG" href="${url}">
<link rel="alternate" hreflang="x-default" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="${esc(article.headline)}">
<meta property="og:description" content="${esc(article.description)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(article.headline)}">
<meta name="twitter:description" content="${esc(article.description)}">
<meta name="twitter:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta property="article:author" content="Joe Tay">
<meta property="article:published_time" content="${article.published || published}">
<meta property="article:modified_time" content="${modified}">
<meta property="article:section" content="${esc(article.category)}">
${schemas(article)}
${fontLinksHtml()}
<link rel="stylesheet" href="blog.css">${['hdb-loan-vs-bank-loan-singapore', 'msr-vs-tdsr-singapore'].includes(article.slug) ? '\n<link rel="stylesheet" href="/assets/hdb-loan-comparison.css">' : ''}
<style>.skip-link{position:absolute;left:-9999px;top:0;z-index:10050;background:#0b1e3f;color:#fff;padding:12px 20px;border-radius:0 0 10px 0;font-weight:700;text-decoration:none}.skip-link:focus{left:0;outline:2px solid #10b981;outline-offset:2px}</style>
<link rel="alternate" type="application/atom+xml" title="PropertySG Insights" href="https://joetay.com/insights/feed.xml">
<link rel="alternate" type="application/feed+json" title="PropertySG Insights (JSON Feed)" href="https://joetay.com/insights/feed.json">
<script src="/assets/analytics-loader.js" defer data-meta="false"></script>
${SITE_THEME_ASSETS_HTML}
${mobileHeaderAssetsHtml()}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${siteHeaderHtml({ pagePath: `/insights/${article.slug}.html` })}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><a href="/insights/">Insights</a><span class="sep">›</span><span aria-current="page">${esc(article.headline)}</span></div>
<header class="article-header"><div class="article-meta-top"><span class="cat">${esc(article.category)}</span><span class="dot" aria-hidden="true">·</span><span>${article.readTime}</span><span class="dot" aria-hidden="true">·</span><time datetime="${modified}">${dateLabel}</time></div>
<h1 id="article-title">${esc(article.headline)}</h1><p class="article-lede">${esc(article.lede)}</p>
<div class="article-byline"><picture><source type="image/webp" srcset="/joe-tay-propertysg-advisor-400.webp"><img src="/joe-tay-propertysg-advisor-400.jpg" alt="Joe Tay" width="40" height="40" loading="lazy" decoding="async"></picture><div>By <strong><a href="/about-joe/">Joe Tay</a></strong> · Division Director, ERA Realty Network · CEA R009618D</div></div></header>
<section class="article-body" aria-labelledby="article-title">
${article.body}
${relatedGuides(article.slug)}
<h2>Frequently asked questions</h2>
${faqHtml}
<div class="callout"><strong>Important</strong><p>This guide is general education, not a loan offer or personal financial advice. HDB and financial institutions decide eligibility and loan amounts using the prevailing rules and your application details.</p></div>
${guideEndCtaHtml(article.slug) ? `${guideEndCtaHtml(article.slug)}\n` : ''}</section></article></main>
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

// Warn (never fail: the build must stay deterministic) when the quoted bank
// rates are older than RATE_STALE_DAYS, so the refresh step above is not missed.
const rateAgeDays = Math.floor((Date.now() - Date.parse(`${BANK_RATES_CHECKED.iso}T00:00:00+08:00`)) / 86400000);
if (rateAgeDays > RATE_STALE_DAYS) {
  console.warn(`::warning file=scripts/generate-hdb-loan-cluster.mjs::bank rates on hdb-loan-vs-bank-loan-singapore were checked ${rateAgeDays} days ago (${BANK_RATES_CHECKED.label}); re-check the bank and MAS sources`);
}

let changed = 0;
for (const article of ARTICLES) {
  const file = path.join(OUT_DIR, `${article.slug}.html`);
  // Same post-processing as the hand-built articles: TOC, then cover.
  const output = injectCover(injectToc(page(article)), loadCover(article.slug));
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (current === output) continue;
  if (checkOnly) {
    console.error(`::error file=insights/${article.slug}.html::generated HDB loan article is stale`);
    process.exitCode = 1;
  } else {
    fs.writeFileSync(file, output);
    changed += 1;
  }
}

if (!process.exitCode) console.log(checkOnly ? `HDB loan cluster is current — ${ARTICLES.length} articles` : `HDB loan cluster: ${changed} article(s) written`);
