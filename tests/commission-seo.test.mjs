import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findGuides } from '../assets/insight-search.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const ARTICLE_TITLE = 'HDB &amp; Property Agent Commission Singapore | PropertySG';
// Feeds carry the title without the brand suffix.
const FEED_TITLE = 'HDB & Property Agent Commission Singapore';
const HUB_TITLE = 'Property agent commission in Singapore: HDB and condo fees';

test('commission article answers the Search Console query intent with sourced visible guidance', () => {
  const html = read('insights/property-agent-commission-singapore.html');

  assert.ok(html.includes(`<title>${ARTICLE_TITLE}</title>`));
  assert.match(html, /<h1[^>]*>Property agent commission in Singapore: HDB and condo fees<\/h1>/);
  assert.match(html, /<h2[^>]*>Are property agent commission rates fixed in Singapore\?<\/h2>/);
  assert.match(html, /<h2[^>]*>HDB, condo and buyer-agent fees at a glance<\/h2>/);
  assert.match(html, /<h2 id="hdb-seller-commission">What is the property agent commission for selling an HDB flat in Singapore\?<\/h2>/);
  assert.match(html, /<h3>Is condo seller agent commission fixed in Singapore\?<\/h3>/);
  assert.match(html, /<h3 id="buyer-agent-fees">Who pays a dedicated buyer's agent in Singapore\?<\/h3>/);
  assert.match(html, /<h3>When is property agent commission paid, and is GST added\?<\/h3>/);
  assert.match(html, /<h2 id="portal-agent-fees">Do you pay an agent fee if you found the property on 99\.co\?<\/h2>/);
  assert.match(html, /<h2 id="buyers-agent-commission">Buyer's agent commission in Singapore<\/h2>/);
  assert.match(html, /https:\/\/www\.cea\.gov\.sg\/consumers\/engaging-a-property-agent\//);
  assert.match(html, /https:\/\/www\.hdb\.gov\.sg\/managing-my-home\/selling-a-flat\//);
  assert.match(html, /https:\/\/intercom\.help\/99faq\/en\/articles\/117729-do-i-need-to-pay-commission/);
  assert.doesNotMatch(html, /The Singapore commission standard|2% is industry-standard/);
  // The HDB seller's answer comes before the calculator and the general sections.
  const at = (id) => html.indexOf(`<h2 id="${id}">`);
  assert.ok(at('hdb-seller-commission') > 0 && at('hdb-seller-commission') < at('commissionToolTitle'));
  // Joe confirmed on 28 Dec 2026 that his 2% covers all three and includes boosts.
  assert.match(html, /My 2% plus GST is the same whether you sell an HDB flat, a condo or a landed home\. Paid portal boosts are included\./);
  // HDB's own steps and fees, without unsourced legal-fee, staging or endorsement figures.
  assert.match(html, /\$80 for a 3-room or larger flat, or \$40 for a 1- or 2-room flat/);
  assert.doesNotMatch(html, /\$1,800|\$2,000–|within 6 days|First Appointment/);
});

test('fixed fee searches lead to the commission comparison and worked examples', () => {
  const path = '/insights/property-agent-commission-singapore.html';
  const article = read(path.slice(1));
  const example = article.split('<h2 id="the-discount-agent-question">')[1].split('<ul>')[0];
  assert.ok(example.includes('S$6,000 equals 1% of S$600,000 or 2% of S$300,000'));
  for (const fee of ['S$5,450', 'S$6,540', 'S$7,630']) assert.ok(example.includes(fee));
  assert.match(example, /Section 4.*www\.cea\.gov\.sg.*href="#commissionToolTitle"/);
  assert.doesNotMatch(example, /The fee is lower\./);
  const card = read('insights/index.html').split(`href="${path}" class="blog-card"`)[1].split('</a>')[0];
  const title = card.match(/<h2>([^<]+)<\/h2>/)[1];
  const detail = read('assets/insight-search.mjs').split(`'${path}': '`)[1].split("'")[0];
  const guide = { title, kind: 'Guide', detail };
  for (const query of ['flat fee commission', 'fixed fee agent', 'agent commission calculator', '99.co agent fee']) {
    assert.deepEqual(findGuides([guide], query), [guide], query);
  }
});

test('commission FAQ schema mirrors the new HDB, condo, buyer-agent and payment answers', () => {
  const html = read('insights/property-agent-commission-singapore.html');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const faq = schemas.find((schema) => schema['@type'] === 'FAQPage');

  assert.ok(faq, 'missing FAQPage structured data');
  assert.deepEqual(
    faq.mainEntity.map((entry) => entry.name),
    [
      'What is the property agent commission for selling an HDB flat in Singapore?',
      'Is condo seller agent commission fixed in Singapore?',
      "Who pays a dedicated buyer's agent in Singapore?",
      'When is property agent commission paid, and is GST added?',
      'Do you pay an agent fee if you found the property on 99.co?',
      'Do I pay commission if I find the buyer myself?',
      'How long can an exclusive agreement with a property agent last?',
    ],
  );
  assert.match(faq.mainEntity[0].acceptedAnswer.text, /no fixed HDB seller agent fee/i);
  assert.match(faq.mainEntity[1].acceptedAnswer.text, /no official condo seller rate is fixed/i);
  assert.match(faq.mainEntity[2].acceptedAnswer.text, /cannot also represent or collect commission from the seller/i);
  assert.match(faq.mainEntity[2].acceptedAnswer.text, /CEA does not prescribe a separate fee structure/i);
  assert.match(faq.mainEntity[3].acceptedAnswer.text, /paid after the property transaction is completed/i);
  assert.ok(html.includes(faq.mainEntity[4].acceptedAnswer.text), '99.co FAQ answer must be visible');
  assert.match(faq.mainEntity[4].acceptedAnswer.text, /no universal 99\.co agent commission rate/);
  for (const id of ['commissionToolTitle', 'buyer-agent-fees', 'portal-agent-fees']) {
    assert.ok(html.includes(`href="#${id}"`));
    assert.ok(html.includes(`id="${id}"`));
  }
});

test('homepage commission claims match CEA guidance and the article', () => {
  const homepage = read('index.html');

  assert.match(homepage, /Commission rates are negotiable in Singapore/);
  assert.match(homepage, /No single commission rate is fixed in Singapore/);
  assert.doesNotMatch(homepage, /standard for Singapore property|Singapore's industry standard/i);
  assert.doesNotMatch(homepage, /typically closes? 5(?:-|–)10% higher/i);
});

test('commission article connects Joe to independently verifiable profiles', () => {
  const html = read('insights/property-agent-commission-singapore.html');
  for (const url of [
    'https://www.era.com.sg/agent/R009618D-joe-tay',
    'https://www.propertyguru.com.sg/agent/joe-tay-80979',
    'https://www.srx.com.sg/joetay',
  ]) {
    assert.ok(html.includes(url), `missing independent profile: ${url}`);
  }

  const articleSchema = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map((match) => JSON.parse(match[1]))
    .find((schema) => schema['@type'] === 'Article');
  assert.ok(articleSchema, 'missing Article structured data');
  assert.deepEqual(articleSchema.author.sameAs, [
    'https://www.era.com.sg/agent/R009618D-joe-tay',
    'https://www.propertyguru.com.sg/agent/joe-tay-80979',
    'https://www.srx.com.sg/joetay',
  ]);
});

test('insights hub and feeds use the same search-focused title', () => {
  const hub = read('insights/index.html');
  const atom = read('insights/feed.xml');
  const jsonFeed = JSON.parse(read('insights/feed.json'));
  const item = jsonFeed.items.find(
    (entry) => entry.url === 'https://joetay.com/insights/property-agent-commission-singapore.html',
  );

  assert.ok(hub.includes(HUB_TITLE));
  assert.match(hub, /<span>10 min read<\/span>[\s\S]*?<h2>Property agent commission in Singapore: HDB and condo fees<\/h2>/);
  assert.ok(atom.includes(`<title>${FEED_TITLE.replace('&', '&amp;')}</title>`));
  assert.equal(item?.title, FEED_TITLE);
});

// The ad landers carried "2% is the Singapore industry standard" after the
// homepage and article had been corrected. CEA does not fix commission rates,
// so no page may present one as a standard (JOE-396).
test('no seller or landlord page presents a commission rate as the industry standard', () => {
  for (const file of ['index.html', 'sell/index.html', 'sell-hdb/singapore/index.html', 'zh/sell-hdb/index.html', 'rent-out/index.html']) {
    const html = read(file);
    assert.doesNotMatch(html, /industry[ -]standard|standard (commission|rate|fee)|行业标准|标准收费|标准费率/i, `${file} presents a commission rate as a standard`);
  }
  for (const file of ['sell/index.html', 'sell-hdb/singapore/index.html']) {
    assert.match(read(file), /No commission rate is fixed in Singapore/, `${file} lost the negotiable-commission wording`);
  }
  assert.match(read('zh/sell-hdb/index.html'), /中介佣金没有固定费率/);
});

test('both HDB seller pages show the same conditional quote totals and sources', () => {
  const fee = 600000 * 2 / 100;
  const gst = fee * 9 / 100;
  const formatted = amount => amount.toLocaleString('en-SG');
  const tool = 'insights/property-agent-commission-singapore.html';
  assert.ok(read(tool).includes('id="commissionToolTitle"'));
  for (const file of ['sell-hdb/singapore/index.html', 'zh/sell-hdb/index.html']) {
    const html = read(file);
    const hero = html.match(/<h1>[\s\S]+?<\/h1>\s*<p class="lp-hero-desc">.*?<\/p>/)[0];
    assert.doesNotMatch(hero, /above valuation|高出估价/i);
    assert.match(hero, /href="#sect-why"/);
    assert.ok(html.includes('<h2 id="sect-why">'));
    const example = html.split('<section class="lp-fee-example"')[1].split('</section>')[0];
    assert.match(example, /S\$600,000|60 万新元/);
    const rows = [...example.matchAll(/<dt>(.*?)<\/dt>\s*<dd><strong>(.*?)<\/strong>(.*?)<\/dd>/g)];
    assert.equal(rows.length, 2);
    assert.match(rows[0][1], /2% includes GST|2% 已含消费税/);
    assert.match(rows[1][1], /9% GST is added|另加 9% 消费税/);
    const amounts = text => text.match(/[\d,]+/g);
    assert.deepEqual(rows.map(row => amounts(row[2])).flat(), [fee, fee + gst].map(formatted));
    assert.deepEqual(amounts(rows[1][3]), [fee, gst].map(formatted));
    assert.ok(example.includes(`href="/${tool}#commissionToolTitle"`));
    assert.ok(example.includes('href="https://www.cea.gov.sg/consumers/engaging-a-property-agent/buying-or-selling/"'));
    assert.ok(example.includes('href="https://www.iras.gov.sg/taxes/goods-services-tax-'));
    const answer = html.match(/<h3>[^<]*2%[^<]*<\/h3>\s*<p>(.*?)<\/p>/)[1];
    for (const total of [fee, fee + gst]) assert.ok(answer.includes(formatted(total)));
  }
});

// Joe's rental commission is paid by the landlord. /rent-out/ used to tell
// landlords it "comes from the tenant, not you" (corrected 2026-09-19). The
// page states the amounts and who pays, and stays off the question of whether
// the rate is negotiable (Joe, 2026-09-21).
test('the landlord page says the landlord pays the rental commission', () => {
  const html = read('rent-out/index.html');
  assert.doesNotMatch(html, /from the (<em>)?tenant|tenant pays|paid by the tenant/i);
  assert.equal((html.match(/paid by you as the landlord/g) || []).length, 2);
  // Joe's rental rate is fixed (confirmed 2026-09-19), so the page must not
  // promise landlords room to negotiate it.
  // Joe asked for the page to stay silent on whether the rate can be haggled,
  // so it says neither "negotiable" nor "non-negotiable" (2026-09-21).
  assert.doesNotMatch(html, /negotiable/i, 'the landlord page should not discuss whether commission is negotiable');
  assert.match(html, /The same rate for every landlord, every lease\./);
});

// The transaction-type table and worked examples may only use the article's
// own 2% quote and 9% GST; CEA publishes no rate (JOE-469).
test('commission table and worked examples stay sourced and reconcile', () => {
  const html = read('insights/property-agent-commission-singapore.html');
  assert.match(html, /Commission by transaction type \(negotiable, not fixed\)/);
  assert.match(html, /no fixed commission rates nor prescribed guidelines on commission amounts/);
  const table = html.split('id="commission-worked-examples"')[1].split('</table>')[0];
  const rows = [...table.matchAll(/<tr><th scope="row">\$([\d,]+)<\/th><td>\$([\d,]+)<\/td><td>\$([\d,]+)<\/td><td>\$([\d,]+)<\/td><\/tr>/g)]
    .map((m) => m.slice(1).map((v) => Number(v.replaceAll(',', ''))));
  assert.deepEqual(rows.map((r) => r[0]), [400000, 500000, 600000, 700000, 800000, 1500000]);
  for (const [price, fee, gst, total] of rows) {
    assert.equal(fee, price * 0.02);
    assert.equal(gst, Math.round(fee * 0.09));
    assert.equal(total, fee + gst);
  }
  assert.match(html, /Illustrative arithmetic only/);
  assert.ok(html.includes('href="/insights/how-to-sell-hdb-flat-singapore.html'));
  assert.ok(html.includes('href="/sell-hdb/singapore/"'));
  assert.doesNotMatch(html, /SEAA|co-broking guide/i);
});

// CEA Forms 1 and 5, read 23 Dec 2026: clause 3 (3-month limit), clause 6
// (commission, 3-month tail, sale falls through), clause 8 (co-broking) and
// Schedule 2(b) (marketing at the estate agent's cost).
test('commission article explains exclusive agreements and rental commission from CEA sources', () => {
  const html = read('insights/property-agent-commission-singapore.html');
  const section = html.split('id="exclusive-agreement"').at(-1).split('id="what-the-2-actually-buys"')[0];
  assert.match(section, /3 months at most, renewable for up to 3 months each time/);
  assert.match(section, /no commission is due when that is not your fault/);
  assert.match(section, /agency pays for marketing unless you agree otherwise in writing/);
  assert.match(section, /Form%205/);
  assert.match(section, /Form%201/);
  assert.match(section, /collecting from more than one is an offence/);
  const faq = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map((m) => JSON.parse(m[1])).find((x) => x['@type'] === 'FAQPage');
  for (const entry of faq.mainEntity.slice(-2)) {
    assert.ok(section.includes(`<h3>${entry.name}</h3>`) && section.includes(entry.acceptedAnswer.text), entry.name);
  }
});
