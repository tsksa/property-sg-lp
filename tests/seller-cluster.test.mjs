import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ARTICLES, HUB, SOURCES, hubPage } from '../scripts/generate-seller-cluster.mjs';
import { EXAMPLE, workingDaysAfter } from '../scripts/content/hdb-sale-proceeds.mjs';
import { DISCHARGE_FEES, hdbTransferFee } from '../scripts/content/hdb-seller-questions.mjs';
import { INTENT_EXAMPLE, INTENT_SOURCES, daysAfter } from '../scripts/content/hdb-intent-to-sell.mjs';
import { rentalLimit } from '../assets/hdb-rental-limit.mjs';
import { condoProceeds } from '../assets/condo-proceeds.mjs';
import { findGuides } from '../assets/insight-search.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const slugs = ARTICLES.map((article) => article.slug);
const dashboard = 'https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard';
const requestChecklist = 'https://ask.gov.sg/hdb/questions/clos8228d007a5u0x23xzt0bh';
const quotaChecker = 'https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/';
const official = (url) => /^https:\/\/www\.(?:iras|hdb|ura|cea|cpf)\.gov\.sg\//.test(url) || [quotaChecker, dashboard, requestChecklist, INTENT_SOURCES.listingGuide].includes(url);

// AUDIT.md A4 / G3 / G4: Seller's Stamp Duty, selling a condo and renting out
// each get a sourced guide, and /sell/guide/ puts every selling guide in order.
test('each new guide is indexable, sourced from official pages and linked to a next step', () => {
  assert.deepEqual(slugs, ['seller-stamp-duty-singapore', 'how-to-sell-condo-singapore', 'renting-out-hdb-condo-singapore',
    'hdb-sale-proceeds-when-you-get-the-money', 'hdb-temporary-extension-of-stay-sellers', 'hdb-legal-fees-for-sellers', 'hdb-intent-to-sell']);
  for (const article of ARTICLES) {
    const html = read(`insights/${article.slug}.html`);
    assert.ok(article.title.length <= 60, `${article.slug}: title is ${article.title.length} characters`);
    assert.ok(article.description.length <= 160, `${article.slug}: description is ${article.description.length} characters`);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://joetay.com/insights/${article.slug}\\.html">`));
    assert.match(html, /<meta name="robots" content="index,follow/);
    assert.match(html, /<h2[^>]*>Official sources and review date<\/h2>/);
    const external = [...html.matchAll(/href="(https:\/\/[^"]+)" rel="noopener"/g)].map((m) => m[1]).filter((href) => !href.includes('wa.me'));
    assert.ok(external.length >= 2, `${article.slug}: cites fewer than two sources`);
    for (const href of external) {
      assert.ok(official(href), `${article.slug}: ${href} is not an official source`);
    }
    assert.match(html, /general education, not legal, tax or financial advice/);
    assert.match(html, /<div class="article-cta">/);
    assert.match(html, /href="https:\/\/wa\.me\/6581881488\?text=/);
    assert.match(html, /CEA R009618D/);
  }
});

test('condo sale proceeds include money already received exactly once', () => {
  const terms = { price: '1.6m', loan: '700,000', cpf: '300k', costs: 'S$40,000', duty: '0', received: '16000' };
  assert.deepEqual(condoProceeds(terms), { cash: 56000000n, remaining: 54400000n });
  assert.deepEqual(condoProceeds({ ...terms, received: '0' }), { cash: 56000000n, remaining: 56000000n });
  assert.deepEqual(condoProceeds({ ...terms, duty: '64k', costs: '40,000.01' }), { cash: 49599999n, remaining: 47999999n });
  assert.deepEqual(condoProceeds({ ...terms, cpf: '860,000' }), { cash: 0n, remaining: -1600000n });
  assert.deepEqual(condoProceeds({ ...terms, costs: '544000' }), { cash: 5600000n, remaining: 4000000n });
});

test('a condo loan or CPF shortfall stops the estimate before costs and receipts', () => {
  const terms = { price: '100000', loan: '75000', cpf: '25000', duty: '0', costs: '0', received: '10000' };
  assert.deepEqual(condoProceeds({ ...terms, loan: '100000.01' }), { review: 'loan' });
  assert.deepEqual(condoProceeds({ ...terms, loan: '100000' }), { review: 'cpf' });
  assert.deepEqual(condoProceeds({ ...terms, cpf: '25000.01' }), { review: 'cpf' });
  assert.deepEqual(condoProceeds({ ...terms, duty: '1570', costs: '0.01' }), { review: 'costs', gap: 157001n });
  assert.deepEqual(condoProceeds(terms), { cash: 0n, remaining: -1000000n });
  for (const key of Object.keys(terms)) {
    for (const value of [undefined, '', '1,00', '-3', '1.456', '1k2', '9007199254740992']) {
      assert.deepEqual(condoProceeds({ ...terms, [key]: value }), { invalid: key });
    }
  }
  assert.deepEqual(condoProceeds({ ...terms, price: '0' }), { invalid: 'price' });
  assert.deepEqual(condoProceeds({ ...terms, received: '100000.01' }), { invalid: 'received' });
});

test('the condo guide, example, source links, local search and feeds agree', () => {
  const slug = '/insights/how-to-sell-condo-singapore.html';
  const page = read(slug.slice(1));
  const calculator = page.split('id="condo-proceeds"')[1].split('</section>')[0];
  const example = Object.fromEntries([...calculator.matchAll(/<input id="proceeds-(\w+)"[^>]+data-example="([^"]+)"/g)].map(([, key, value]) => [key, value]));
  assert.deepEqual(condoProceeds(example), { cash: 56000000n, remaining: 54400000n });
  const visible = calculator.split('<form')[0];
  for (const amount of ['S$560,000', 'S$16,000', 'S$544,000']) assert.ok(visible.includes(amount));
  assert.match(calculator, /<form id="condo-proceeds-form" hidden novalidate autocomplete="off"/);
  assert.doesNotMatch(calculator, /<input[^>]+name=|<form[^>]+action=/);
  assert.ok(calculator.includes('1 September 2002') && calculator.includes(SOURCES.cpfOrder));
  for (const href of ['#condo-proceeds', '/valuation.html#condo-valuation', '/insights/seller-stamp-duty-singapore.html#ssd-calculator',
    '/insights/property-agent-commission-singapore.html#commissionToolTitle']) assert.ok(page.includes(`href="${href}"`), href);
  const item = JSON.parse(read('insights/feed.json')).items.find(row => row.url.endsWith(slug));
  const schema = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(row => row['@type'] === 'Article');
  assert.ok(schema.citation.includes(SOURCES.cpfOrder) && schema.citation.includes(SOURCES.ceaFees));
  assert.equal(item.summary, schema.description);
  assert.equal(item.date_modified.slice(0, 10), schema.dateModified);
  const feed = read('insights/feed.xml').split(`<id>${item.url}</id>`)[1].split('</entry>')[0];
  assert.ok(feed.includes(item.date_modified) && feed.includes(item.summary));
  const detail = read('assets/insight-search.mjs').split(`'${slug}': '`)[1].split("'")[0];
  const guide = { title: item.title, kind: 'Guide', detail };
  for (const query of ['condo sale proceeds calculator', 'condo cpf refund', 'condo net cash']) {
    assert.deepEqual(findGuides([guide], query), [guide], query);
  }
});

test('visible FAQs exactly mirror the FAQPage schema', () => {
  for (const article of ARTICLES) {
    const html = read(`insights/${article.slug}.html`);
    const schema = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
      .map((m) => JSON.parse(m[1])).find((node) => node['@type'] === 'FAQPage');
    assert.equal(schema.mainEntity.length, article.faqs.length);
    for (const [question, answer] of article.faqs) {
      assert.ok(html.includes(`<h3>${esc(question)}</h3>\n<p>${esc(answer)}</p>`), `${article.slug}: "${question}" not visible`);
      assert.equal(schema.mainEntity.find((item) => item.name === question)?.acceptedAnswer.text, answer);
    }
  }
});

test('the Seller’s Stamp Duty guide agrees with the stamp duty calculator and its own example', () => {
  const guide = read('insights/seller-stamp-duty-singapore.html');
  const calculator = read('stamp-duty-calculator/index.html');
  // The calculator page already states the post-4 July 2025 rates; the guide must not differ.
  assert.match(calculator, /16% if sold within one year, 12% in the second year, 8% in the third and 4% in the fourth/);
  const rates = guide.match(/<table [^>]*class="ssd-rates"[^>]*>[\s\S]*?<\/table>/)[0]
    .replace(/ role="(?:cell|rowheader)" data-label="[^"]+"/g, '');
  for (const row of ['<th scope="row">Up to 1 year</th><td>12%</td><td>16%</td>', '<th scope="row">More than 1 year, up to 2 years</th><td>8%</td><td>12%</td>', '<th scope="row">More than 2 years, up to 3 years</th><td>4%</td><td>8%</td>', '<th scope="row">More than 3 years, up to 4 years</th><td>No SSD</td><td>4%</td>']) {
    assert.ok(rates.includes(row), `rate row missing: ${row}`);
  }
  assert.ok(guide.includes('8% × $1,500,000 = <strong>$120,000</strong>'));
  assert.equal(0.08 * 1_500_000, 120_000);
});

test('the renting guide states the lease duty example correctly', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  assert.ok(guide.includes('A two-year lease at $3,400 a month has a total rent of $81,600'));
  assert.equal(24 * 3400, 81_600);
  assert.ok(guide.includes('0.4% × $81,600 = <strong>$326</strong>'));
  assert.equal(Math.floor(0.004 * 81_600), 326);
  assert.ok(Object.values(SOURCES).every(official));
});

test('landlords can check the block for the application month and see who is exempt', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  assert.equal(SOURCES.hdbQuota, quotaChecker);
  for (const id of ['renting-out-a-whole-hdb-flat', 'hdb-rental-application', 'hdb-rental-quota']) {
    assert.ok(guide.includes(`<h2 id="${id}">`), id);
    assert.ok(guide.includes(`href="#${id}"`), id);
  }
  const section = guide.split('<h2 id="hdb-rental-quota">')[1].split('<h2')[0];
  assert.ok(section.includes(`href="${quotaChecker}"`));
  assert.match(section, /postal code/);
  assert.match(section, /first day of each month/);
  assert.match(section, /December.{1,70}January.{1,40}January/);
  assert.match(section, /Ethnic Integration Policy/);
  const faq = ARTICLES.find((item) => item.category === 'Renting out').faqs
    .find(([q]) => q === 'What is the non-citizen quota for HDB rentals?')[1];
  for (const text of [section, faq]) {
    assert.match(text, /8% at the neighbourhood level and 11% at the block level/);
    assert.match(text, /at least one Singaporean/);
    assert.match(text, /unrelated tenants? (?:are|is) Singaporean or Malaysian/);
    assert.match(text, /bedroom/i);
  }
  const hub = read('faq/index.html');
  assert.ok(hub.includes('id="what-is-the-non-citizen-quota-for-hdb-rentals"'));
  assert.ok(hub.includes(`href="${quotaChecker}"`));
  assert.ok(hub.includes(esc(faq)));
});

// HDB pages read 23 Dec 2026: application process (24 Jul 2026), bedrooms
// eligibility (23 Jan 2026) and conditions after buying an EC.
test('the renting guide covers approval fees, bedrooms and ECs', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  assert.match(guide, /administrative fee is \$18 for each application/);
  assert.match(guide, /\$9 for each bedroom/);
  assert.match(guide, /<td role="cell" data-label="[^"]+">3-room<\/td><td role="cell" data-label="[^"]+">1<\/td><td role="cell" data-label="[^"]+">6<\/td>/);
  assert.match(guide, /<td role="cell" data-label="[^"]+">4-room and bigger<\/td><td role="cell" data-label="[^"]+">2<\/td><td role="cell" data-label="[^"]+">8, reverting to 6/);
  assert.match(guide, /10 years where the land tender closed on or after 8 May 2026/);
  assert.match(guide, /register the rental with HDB within 7 days/);
});

test('owners have separate instructions for eligibility, approval and proof of registration', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  const section = (id) => guide.split(`<h2 id="${id}">`)[1].split('<h2')[0];
  const flat = section('hdb-rental-application');
  const rooms = section('renting-out-hdb-rooms');
  for (const part of [flat, rooms]) {
    assert.ok(part.includes('href="https://www.hdb.gov.sg/myhdb-page"'));
    assert.ok(part.includes('My Flat → Purchased Flat → Renting Out'));
  }
  assert.match(flat, /written approval.*eligibility letter alone does not authorise a tenancy/);
  assert.match(flat, /Enquiry on Tenants.*print HDB’s letter listing the registered tenants/);
  assert.match(rooms, /href="https:\/\/www\.hdb\.gov\.sg\/[^"]+\/renting-out-bedrooms\/application-process"/);
});

test('whole-flat rental eligibility distinguishes ownership changes and links to the application steps', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  const eligibility = guide.split('<h2 id="renting-out-a-whole-hdb-flat">')[1].split('<h2')[0];
  assert.ok(eligibility.includes('href="' + SOURCES.hdbRentEligibility + '"'));
  assert.match(eligibility, /5 years from purchase.*3 years.*without a housing grant before 30 August 2010/);
  assert.match(eligibility, /effective transfer date or the date you became an authorised occupier/);
  assert.match(eligibility, /new MOP.*effective date of the part-share resale/);
  assert.match(eligibility, /cannot rent out a whole Plus or Prime flat/);
  assert.ok(eligibility.includes('href="#hdb-rental-application"'));
  assert.ok(eligibility.includes('href="#renting-out-hdb-rooms"'));
});

test('overseas owners and EC landlords can check distinct steps with the relevant authority', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  const application = guide.split('<h2 id="hdb-rental-application">')[1].split('<h2')[0];
  const ec = guide.split('<h2 id="renting-out-an-ec">')[1].split('<h2')[0];
  assert.match(application, /renewal.*before your approval expires.*new application/);
  assert.ok(application.includes('href="#hdb-rental-overseas"') && application.includes('id="hdb-rental-overseas"'));
  assert.match(application, /Payment of administrative fee.*only if.*in-principle approval/);
  assert.match(application, /solicitor.*Power of Attorney.*certified true copy.*High Court.*with your application/);
  assert.ok(application.includes('href="' + SOURCES.hdbRentApply + '"'));
  assert.doesNotMatch(application, /immediate/i);
  assert.match(ec, /without prior HDB approval.*within 7 days.*renew or end the tenancy.*tenants’ details change/);
  assert.ok(ec.includes('href="' + SOURCES.hdbEcConditions + '"'));
  const { faqs } = ARTICLES.find(({ slug }) => slug === 'renting-out-hdb-condo-singapore');
  assert.match(faqs.find(([q]) => q.includes('overseas'))[1], /Power of Attorney.*High Court/);
  assert.match(faqs.find(([q]) => q.includes('my EC'))[1], /7 days.*renewals, terminations and changes/);
});

test('the rental comparison separates whole-flat tenants from bedroom occupants', () => {
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  const links = guide.match(/<nav class="rent-jumps"[\s\S]*?<\/nav>/)[0];
  assert.ok(guide.indexOf(links) < guide.indexOf('data-jt-article-cover'));
  assert.ok(links.includes('href="/rent/#hdb">Tenant eligibility</a>'));
  const apply = guide.split('<h2 id="hdb-rental-application">')[1].split('<h2')[0];
  assert.ok(apply.includes('href="/rent/#hdb">Check the tenants’ eligibility</a>'));
  assert.ok(read('rent/index.html').includes('<h2 id="hdb">HDB rental eligibility for tenants</h2>'));
  for (const id of ['hdb-rental-limits', 'hdb-rental-quota', 'hdb-rental-application', 'renting-out-a-whole-hdb-flat',
    'renting-out-hdb-rooms', 'renting-out-an-ec', 'renting-out-a-private-condo-or-house']) {
    assert.ok(links.includes(`href="#${id}"`), id);
    assert.equal(guide.split(`<h2 id="${id}"`).length, 2, id);
  }
  const comparison = guide.split('<h2 id="hdb-rental-limits">')[1].split('<h2')[0];
  assert.match(comparison, /\$18 per whole-flat application/);
  assert.match(comparison, /\$9 per bedroom/);
  assert.ok(comparison.includes('href="#hdb-rental-application"') && comparison.includes('href="/rent-out/"'));
  const options = [...comparison.matchAll(/<details>([\s\S]*?)<\/details>/g)].map(m => m[1]);
  assert.equal(options.length, 3);
  assert.match(options[0], /four tenants.*does not allow separate bedroom rentals/);
  assert.match(options[1], /one bedroom for a \$9 application fee.*six-person limit includes the owners, authorised occupiers and tenants/);
  assert.match(options[2], /31 December 2028.*eight.*2029.*six/);
  assert.match(options[2], /two bedrooms, for \$9 each/);
  assert.match(options[2], /seven people.*December 2028.*exceeds.*January 2029/);
  assert.match(comparison, /whole flat belong to one family.*limit does not apply\.?<\/p>/);
  assert.match(comparison, /When renting out bedrooms, the owners and authorised occupiers must continue living in the flat.*occupancy limit applies even if the tenants are all in one family/);
  const item = JSON.parse(read('insights/feed.json')).items.find(i => i.url.endsWith('/renting-out-hdb-condo-singapore.html'));
  const date = ARTICLES.find(a => a.category === 'Renting out').modified;
  assert.equal(item.date_modified.slice(0, 10), date);
  const entry = read('insights/feed.xml').split(`<id>${item.url}</id>`)[1].split('</entry>')[0];
  assert.ok(entry.includes(`<updated>${item.date_modified}</updated>`));
});

test('the occupancy check enhances the linked rental guide without collecting tenant details', () => {
  const path = 'insights/renting-out-hdb-condo-singapore.html';
  const guide = read(path);
  assert.ok(read('rent-out/index.html').includes(`href="/${path}#hdb-rental-limits">Check how many people can stay`));
  const section = guide.split('<h2 id="hdb-rental-limits">')[1].split('<div class="rent-choice">')[0];
  assert.match(section, /<details class="rent-count" id="rent-count" hidden>/);
  assert.match(section, /type="module" src="\/assets\/hdb-rental-limit\.mjs"/);
  assert.match(section, /HDB must approve the rental/);
  assert.doesNotMatch(section, /<form|<textarea|<input(?! type="radio")/);
  assert.deepEqual([...section.matchAll(/name="(\w+)" value="(\w+)"/g)].map(m => m.slice(1)), [
    ['rental', 'flat'], ['rental', 'rooms'], ['size', 'small'], ['size', 'three'], ['size', 'large'],
    ['end', 'through'], ['end', 'later'],
  ]);
  assert.match(section, /By 31 Dec 2028[\s\S]*In 2029 or later/);
  assert.match(section, /aria-describedby="rent-includes"/);
  assert.match(section, /role="status" aria-atomic="true"/);
  assert.match(section, /<button type="button">Start again/);
});

test('only whole-flat rentals have a single-family exception and count tenants alone', () => {
  for (const [size, end, cap] of [['small', '', 4], ['three', '', 6], ['large', 'through', 8], ['large', 'later', 6]]) {
    const [title, exception, rules] = rentalLimit({ rental: 'flat', size, end, staying: '5' });
    assert.equal(title, `Usual limit of ${cap} tenants`);
    assert.match(exception, /same family unit/);
    assert.match(rules, /Minimum Occupation Period.*Plus or Prime/);
  }
  assert.match(rentalLimit({ rental: 'rooms', size: 'small' })[0], /No separate bedroom/);
});

test('bedroom rentals count everyone and use the lower cap for leases ending from 2029', () => {
  for (const [size, end, cap] of [['three', 'through', 6], ['large', 'through', 8], ['large', 'later', 6]]) {
    const count = staying => rentalLimit({ rental: 'rooms', size, end, staying });
    for (const invalid of [undefined, '', '0', '-1', '1.5', 'more']) {
      assert.equal(count(invalid)[0], `${cap} people in total`);
    }
    for (let i = 1; i <= 8; i++) {
      const [title, detail, rule] = count(String(i));
      if (i > cap) assert.equal(title, `Above the ${cap}-person limit`);
      else {
        const places = cap - i;
        if (places === 0) assert.match(title, /^No places left/);
        else if (places === 1) assert.match(title, /^1 more person fits/);
        else assert.ok(title.startsWith(`${places} more people fit`));
        assert.ok(detail.includes(`${cap} people in total − ${i} staying = ${places} `));
      }
      assert.match(rule, /authorised occupiers.*built by HDB.*even if all tenants are family/);
      assert.match(rule, size === 'three' ? /one bedroom/ : /up to two bedrooms/);
    }
    assert.equal(count('9+')[0], `Above the ${cap}-person limit`);
  }
  assert.match(rentalLimit({})[0], /Choose what/);
  assert.match(rentalLimit({ rental: 'flat', size: 'unknown' })[0], /Choose the flat size/);
  for (const rental of ['rooms', 'flat']) {
    assert.match(rentalLimit({ rental, size: 'large', end: 'unknown', staying: '3' })[0], /Choose when/);
  }
});

test('the index, feeds, sitemap and FAQ hub discover every new guide', () => {
  const surfaces = {
    'insights/index.html': read('insights/index.html'),
    'sitemap.xml': read('sitemap.xml'),
    'insights/feed.xml': read('insights/feed.xml'),
    'insights/feed.json': read('insights/feed.json'),
    'faq/index.html': read('faq/index.html'),
    'sell/guide/index.html': read('sell/guide/index.html'),
  };
  for (const slug of slugs) {
    for (const [name, text] of Object.entries(surfaces)) assert.ok(text.includes(slug), `${slug} missing from ${name}`);
  }
});

test('the seller’s guide hub is current and every link on it resolves', () => {
  const html = read(HUB.path);
  assert.equal(html, hubPage());
  assert.ok(HUB.title.length <= 60 && HUB.description.length <= 160);
  assert.match(html, /<link rel="canonical" href="https:\/\/joetay\.com\/sell\/guide\/">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  for (const step of HUB.steps) {
    assert.ok(step.links.length >= 1);
    for (const [href] of step.links) {
      const [url, anchor] = href.split('#');
      const file = url.endsWith('/') ? `${url.slice(1)}index.html` : url.slice(1);
      if (anchor) assert.ok(read(file).includes(`id="${anchor}"`), `missing target for ${href}`);
      assert.ok(fs.existsSync(path.join(ROOT, file)), `hub links to missing page ${href}`);
      assert.ok(html.includes(`<a href="${href}">`), `${href} missing from hub`);
    }
  }
  assert.ok(read('sitemap.xml').includes('<loc>https://joetay.com/sell/guide/</loc>'));
  // The hub carries the checklist form, so it needs the honeypot and token helper.
  assert.ok(html.includes('<div data-jt-checklist></div>') && html.includes('/js/recaptcha-helper.js'));
});

test('seller guide links to buying and rental help from the next-move step', () => {
  const step = HUB.steps.find(step => step.title === 'Decide what happens next');
  const links = step.links.map(([href]) => href);
  for (const href of ['/buy/', '/rent/']) assert.ok(links.includes(href));
});

test('the seller guide opens with the request fee, deadline and distinct buyer and seller routes', () => {
  const html = read(HUB.path);
  const intro = html.split('<header class="article-header">')[1].split('</header>')[0];
  assert.match(HUB.headline, /^HDB valuation request.*selling steps/);
  assert.ok(intro.includes(`<h1 id="article-title">${HUB.headline}</h1>`));
  assert.ok(html.includes(`<meta property="og:title" content="${HUB.headline}">`));
  assert.match(intro, /CPF or a loan.*buyer pays HDB.*\$120 including GST.*next working day after the Option Date/);
  assert.ok(intro.includes('<a href="#valuation-deadlines">OTP deadlines</a>'));
  assert.ok(intro.includes('<a href="#step-1">Selling steps</a>'));
  assert.match(html, /<h2 id="step-1">.*Know what your home is worth/);
});

test('the request guide keeps the dates and public holiday example beside the submission steps', () => {
  const html = read(HUB.path);
  const panel = html.split('<section id="valuation-deadlines"')[1].split('</section>')[0];
  assert.match(panel, /aria-labelledby="deadline-heading" tabindex="-1"/);
  assert.match(panel, /<div id="hdb-option-tool" data-dates-only="true">/);
  assert.match(html, /@media \(scripting:none\)\{#hdb-option-tool\{display:none\}\}/);
  assert.match(panel, /<label for="otp-date">Option Date on your OTP<\/label>/);
  assert.match(panel, /<input type="date" id="otp-date" autocomplete="off" aria-describedby="otp-dates" disabled>/);
  assert.match(panel, /<span id="otp-expiry">See the holiday example below\.<\/span>/);
  assert.match(panel, /<output id="otp-dates" for="otp-date" aria-live="polite" aria-atomic="true">.*id="otp-request".*id="otp-expiry"/);
  assert.doesNotMatch(panel, /<form|<input[^>]*name=|otp-fee|otp-maximum/);
  const text = panel.split('</div>')[1];
  assert.match(panel.split('<div')[0], /next working day.*21 calendar days/);
  assert.match(text, /<details>\s*<summary>Example over a holiday weekend<\/summary>\s*<p>.*Friday 5 February 2027.*Tuesday 9 February.*8 February is a public holiday.*4pm on Friday 26 February/);
  for (const url of [dashboard, '/buy/#hdb-option-calculator',
    'https://www.mom.gov.sg/newsroom/press-releases/2025/0616-public-holidays-for-2026',
    'https://www.mom.gov.sg/newsroom/press-releases/2026/0618-public-holidays-for-2027']) {
    assert.ok(text.includes(`href="${url}"`));
  }
  assert.equal(html.split('<script src="/assets/hdb-option.js" defer></script>').length, 2);
});

test('the seller guide routes buyer valuation requests to HDB before the selling steps', () => {
  const html = read(HUB.path);
  const answer = html.split('id="hdb-valuation-request"')[1].split('</aside>')[0];
  assert.match(HUB.title, /HDB Valuation Request/);
  assert.match(answer, /buyer or their appointed salesperson/);
  assert.match(answer, /pay entirely in cash, without CPF or a loan/);
  assert.match(answer, /next working day after the Option Date/);
  assert.ok(answer.includes('$120 including GST'));
  assert.ok(answer.includes('https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/option-to-purchase/request-for-value'));
  assert.match(answer, /My Flat Dashboard[\s\S]*page 1 of the OTP/);
  assert.ok(html.indexOf('id="hdb-valuation-request"') < html.indexOf('id="step-1"'));
  // HDB, Request for Value and resale terms, clause 4.6 (6 Feb 2026), checked 1 Jan 2027.
  const details = html.split('id="valuation-request-details"')[1].split('id="questions"')[0];
  assert.match(details, /typically ready within 10 working days/);
  assert.match(details, /3 months from the day it appears in My Flat Dashboard/);
  assert.match(details, /paying entirely in cash.*does not need to submit/);
  assert.match(details, /seller must allow access within .*3 working days after HDB notifies them of the assigned valuer.*clause 4\.6/);
  assert.match(details, /21 calendar days/);
  assert.ok(answer.includes('href="#valuation-request-details"'));
  assert.match(answer, /<h2 id="request-heading">How to submit an HDB valuation request/);
  assert.match(answer, /Friday and Monday is a working day, submit by Monday/);
  assert.ok(details.includes('href="/insights/hdb-valuation-explained.html#hdb-valuation-result"'));
  assert.ok(details.includes('href="/buy/#hdb-steps"'));
});

test('valuation facts pair each question with its answer in reading order without a scrolling table', () => {
  const html = read(HUB.path);
  const details = html.split('id="valuation-request-details"')[1].split('id="valuation-checklist"')[0];
  assert.match(details, /HDB valuation request fee and deadlines<\/h2>\s*<dl/);
  assert.match(html, /Sellers don’t submit a Request for Value before listing/);
  assert.doesNotMatch(details, /<table|overflow-x|tabindex="0"/);
  const list = details.split('<dl class="sg-request-facts"')[1].split('</dl>')[0];
  const rows = [...list.matchAll(/<div><dt>([^<]+)<\/dt><dd>([^<]+)<\/dd><\/div>/g)];
  const expected = [
    [/valuation fee/, /buyer pays HDB \$120 including GST/],
    [/due/, /next working day after the Option Date/],
    [/take/, /10 working days of submission/],
    [/valuation valid/, /3 months.*My Flat Dashboard.*buyer and seller.*resale application/],
    [/submits/, /buyer.*My Flat Dashboard.*appointed salesperson/],
    [/upload/, /page 1 of the Option to Purchase/],
  ];
  assert.equal(rows.length, expected.length);
  for (const [i, [, question, answer]] of rows.entries()) {
    assert.match(question, expected[i][0]);
    assert.match(answer, expected[i][1]);
  }
  assert.ok(details.includes('href="#valuation-deadlines"'));
  assert.ok(details.includes('href="#hdb-valuation-request"'));
});

test('the fee and deadline links return to the same Option Date field', () => {
  const html = read(HUB.path);
  const calculator = html.split('id="valuation-deadlines"')[1].split('</aside>')[0];
  const facts = html.split('id="valuation-request-details"')[1].split('id="valuation-checklist"')[0];
  assert.equal(html.match(/id="otp-date"/g).length, 1);
  assert.ok(calculator.includes('id="otp-date"'));
  assert.ok(calculator.includes('href="#valuation-request-details">Fee, inspection and validity</a>'));
  assert.ok(facts.includes('href="#valuation-deadlines">Calculate my OTP deadlines</a>'));
  assert.ok(calculator.includes('href="/buy/#hdb-option-calculator">Check the exercise fee</a>'));
});

test('the request answer connects the HDB buyer dashboard, the two deadlines and the result', () => {
  const html = read(HUB.path);
  const answer = html.split('id="hdb-valuation-request"')[1].split('</aside>')[0];
  assert.equal(answer.split('<ol>')[1].split('</ol>')[0].match(/<li>/g).length, 3);
  assert.equal(SOURCES.hdbDashboard, dashboard);
  assert.ok(answer.includes(`href="${dashboard}" rel="noopener">My Flat Dashboard on HDB’s website</a>`));
  assert.match(answer, /I am a resale flat buyer.*Sign in with Singpass.*page 1 of the OTP/);
  assert.doesNotMatch(answer, /hdb-rfl-buyer-guide/);
  assert.ok(answer.includes('href="/buy/#hdb-option-calculator"'));
  assert.ok(read('buy/index.html').includes('id="hdb-option-calculator"'));
  assert.match(answer, /HDB emails the buyer.*10 working days.*My Flat Dashboard.*before exercising the OTP/);
  const hub = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(node => node['@type'] === 'CollectionPage');
  assert.equal(hub.name, HUB.headline);
  assert.equal(hub.dateModified, '2027-01-01');
  assert.ok(html.includes(`<time datetime="${hub.dateModified}">Jan 1, 2027</time>`));
});

test('buyers can check the HDB valuation requirements before signing in without entering any details here', () => {
  const html = read(HUB.path);
  const intro = html.split('id="hdb-valuation-request"')[1].split('</aside>')[0];
  const jump = intro.indexOf('href="#valuation-checklist"');
  assert.ok(jump >= 0 && jump < intro.indexOf(dashboard));
  assert.equal(html.split('id="valuation-checklist"').length, 2);
  const panel = html.split('<section id="valuation-checklist"')[1].split('</section>')[0];
  assert.ok(panel.includes('aria-labelledby="valuation-checklist-heading"'));
  assert.match(panel, /id="valuation-checklist-heading">What do I need for an HDB valuation request\?/);
  assert.match(panel, /flat address.*HDB Flat Eligibility \(HFE\).*reference number/);
  assert.match(panel, /page 1.*Option to Purchase.*serial number.*date.*resale price.*option fee/);
  assert.match(panel, /names and NRIC numbers for the seller and every buyer/);
  assert.match(panel, /contact details.*seller.*one buyer.*submitting/);
  assert.match(panel, /Keep.*NRIC.*WhatsApp.*enquiry forms/);
  assert.doesNotMatch(panel, /<(?:form|input|button|textarea|select|script)\b|wa\.me|data-jt-checklist|\d+ MB/i);
  assert.equal(SOURCES.hdbRequestChecklist, requestChecklist);
  for (const href of [dashboard, requestChecklist, '#hdb-valuation-request']) assert.ok(panel.includes(`href="${href}"`));
  assert.match(HUB.description, /HDB valuation request.*next working day.*HFE.*OTP.*\$120/);
  for (const key of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
    assert.ok(html.includes(`<meta ${key} content="${esc(HUB.description)}">`));
  }
});

test('seller guide distinguishes a price estimate from a proceeds conversation', () => {
  const actions = [...hubPage().matchAll(/<a [^>]*href="([^"]+)"[^>]*data-cta-location="seller_guide_end"/g)];
  assert.equal(actions.length, 2);
  assert.equal(actions[0][1], '/valuation.html');
  const message = new URL(actions[1][1]);
  assert.equal(message.origin + message.pathname, 'https://wa.me/6581881488');
  assert.match(message.searchParams.get('text'), /keep after selling/);
});

test('the sale-proceeds example adds up to the price and follows HDB’s payment dates', () => {
  const { price, optionFee, exerciseFee, loan, cpf, cash, option, exercise, accepted, completion } = EXAMPLE;
  assert.equal(optionFee + exerciseFee + loan + cpf + cash, price);
  assert.equal(cash, 245_000);
  assert.ok(optionFee <= 1_000 && optionFee + exerciseFee <= 5_000);
  const days = (from, to) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
  assert.ok(days(option, exercise) <= 21, 'exercised within the option period');
  assert.equal(days(accepted, completion), 56, 'about 8 weeks from acceptance');
  assert.deepEqual([1, 7, 14].map((n) => workingDaysAfter(completion, n)), ['2027-04-07', '2027-04-15', '2027-04-26']);
  assert.equal(workingDaysAfter('2027-04-09', 1), '2027-04-12', 'a Friday completion pays on Monday');
  const html = read('insights/hdb-sale-proceeds-when-you-get-the-money.html');
  for (const text of ['Tue 6 Apr 2027', 'By Wed 7 Apr 2027', 'Thu 15 Apr 2027 to Mon 26 Apr 2027', 'DBS/POSB, OCBC and UOB', 'within 3 calendar days']) assert.ok(html.includes(text), text);
  assert.match(html, /cannot be used for stamp duty or legal fees/);
});

test('the payment guide keeps the conditions that could cost a seller money', () => {
  const html = read('insights/hdb-sale-proceeds-when-you-get-the-money.html');
  // CPF Board: option money received in cash goes back to CPF before the sale can complete.
  assert.match(html, /you must pay the cash deposit you received into CPF before the sale can be completed/);
  // HDB, Terms and Conditions of the Enhanced Contra Facility, clauses 1.1, 1.3 and 4.1.
  assert.match(html, /HDB can refuse, for example if either flat has a bank loan/);
  assert.match(html, /only 10 days to pay the money yourself/);
  assert.match(html, /deposit on a private home is usually due long before your flat completes/);
  assert.match(html, /does not say whether the next-working-day timing for cash also applies/);
});

// HDB, Approval of Application (updated 7 Sep 2026), read 28 Dec 2026.
test('the legal-fee guide charges HDB’s scale at every price it lists', () => {
  for (const [price, fee] of [[1_000, 21.8], [30_000, 21.8], [60_000, 37], [60_001, 37], [400_000, 190], [500_000, 235], [600_000, 280], [1_000_000, 460]]) {
    assert.equal(hdbTransferFee(price), fee, `fee at ${price}`);
  }
  const html = read('insights/hdb-legal-fees-for-sellers.html');
  const rows = [...html.matchAll(/data-label="Resale price">\$([\d,]+)<\/th><td role="cell" data-label="HDB’s transfer fee">\$([\d,.]+)</g)];
  assert.equal(rows.length, 7);
  for (const [, price, fee] of rows) assert.equal(Number(fee.replace(/,/g, '')), hdbTransferFee(Number(price.replace(/,/g, ''))));
  assert.deepEqual(DISCHARGE_FEES.map(([, fee]) => fee), [23.95, 35.95, 47.95, 59.95, 71.9, 83.9]);
  // $280 + $59.95 + $32 + $5.45, plus $38.30 if the lease has been issued, or without the loan.
  assert.match(html, /come to <b>\$377\.40<\/b>, or <b>\$415\.70<\/b> if the flat’s lease has been issued/);
  assert.match(html, /comes to <strong>\$377\.40<\/strong>.*adds \$38\.30 and the total is \$415\.70\. With no loan to discharge, it would be \$317\.45/);
  assert.match(html, /\$38\.30<\/td><td role="cell" data-label="When it applies">HDB acts for you, you have an HDB loan to discharge and the flat’s lease has been issued/);
  assert.match(html, /bank or other financial institution holds your home loan/);
  assert.match(html, /paying late can delay the sale or get it cancelled/);
  // The older guide quotes the same scale; the two must not drift apart.
  assert.match(read('insights/how-to-sell-hdb-flat-singapore.html'), /6\.75 cents on the first \$30,000, 5\.40 cents on the next \$30,000 and 4\.50 cents on the rest/);
});

// HDB, Terms and Conditions for Temporary Extension of Stay (19 Feb 2026).
test('the extension-of-stay guide keeps HDB’s conditions and labels its own advice', () => {
  const html = read('insights/hdb-temporary-extension-of-stay-sellers.html');
  assert.match(html, /up to 3 months after completion/);
  assert.match(html, /data-label="Your next home">BTO flat or condo still being built<\/th><td role="cell" data-label="Can you ask\?">No/);
  assert.match(html, /\$20 administrative fee, including GST<\/th><td role="cell" data-label="Who pays">The buyer/);
  assert.match(html, /buyer’s agreement before you grant the option/);
  // Clause 4.1: the contra party alone may ask, so a contra buyer rules the seller out.
  assert.match(html, /only the contra party can ask.*If your buyer is the one using it to buy your flat, you cannot ask/);
  assert.match(html, /undertake to indemnify HDB/);
  assert.match(html, /resale price cannot include any compensation for the extension/);
  // The buyer owes the loan either way, so it is not a cost of the stay.
  assert.match(html, /would owe the loan instalments whether you stayed or not/);
  assert.match(html, /The buyer must then move in immediately, so you would have to leave at once/);
  assert.match(html, /without giving reasons/);
  assert.match(html, /are planning advice, not HDB rules/);
});

// HDB, Intent to Sell (updated 16 Nov 2026) and Important Notes for the OTP (1 Dec 2026), read 29 Dec 2026.
test('the Intent to Sell guide keeps HDB’s dates, limits and warnings', () => {
  const html = read('insights/hdb-intent-to-sell.html');
  assert.match(html, /valid for <b>12 months<\/b>.*it is <b>free<\/b>.*<b>at least 7 days<\/b> before granting/);
  assert.match(html, /still be valid when you grant the OTP and when you submit the resale application/);
  assert.match(html, /It is not HDB’s approval of the sale/);
  assert.match(html, /An owner must register personally, even if an agent is handling the sale/);
  assert.match(html, /will not accept the resale application if the Intent to Sell timeline was not followed/);
  assert.match(html, /You cannot edit an Intent to Sell\. To correct a mistake, cancel it and register a new one/);
  assert.match(html, /is our advice, not an HDB rule/);
  // 4 Jan + 7 days, and 1 Mar + 21 days.
  assert.equal(daysAfter(INTENT_EXAMPLE.registered, INTENT_EXAMPLE.wait), '2027-01-11');
  assert.equal(daysAfter('2028-02-28', 2), '2028-03-01');
  assert.match(html, /data-label="Example date">11 Jan 2027, or a later date if HDB shows one</);
  assert.match(html, /data-label="Example date">4pm on 22 Mar 2027</);
  assert.match(html, /data-label="Example date">Jan 2028\. Use the exact date HDB shows you</);
});

test('the older seller guides point to the single-question guides', () => {
  for (const [page, slug] of [
    ['how-to-sell-hdb-flat-singapore', 'hdb-sale-proceeds-when-you-get-the-money'],
    ['how-to-sell-hdb-flat-singapore', 'hdb-temporary-extension-of-stay-sellers'],
    ['how-to-sell-hdb-flat-singapore', 'hdb-legal-fees-for-sellers'],
    ['how-long-to-sell-hdb-singapore-2026', 'hdb-temporary-extension-of-stay-sellers'],
    ['sell-hdb-first-or-buy-condo-first', 'hdb-temporary-extension-of-stay-sellers'],
    ['selling-hdb-after-mop-singapore', 'hdb-sale-proceeds-when-you-get-the-money'],
    ['property-agent-commission-singapore', 'hdb-legal-fees-for-sellers'],
    ['how-to-sell-hdb-flat-singapore', 'hdb-intent-to-sell'],
    ['selling-hdb-after-mop-singapore', 'hdb-intent-to-sell'],
  ]) assert.ok(read(`insights/${page}.html`).includes(`<a href="/insights/${slug}.html">`), `${page} → ${slug}`);
});
