import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { PAGES, SOURCES, servicePage } from '../scripts/generate-buy-rent-pages.mjs';
import { SITE_ENTRIES } from '../scripts/build-publish-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const OFFICIAL = /^https:\/\/(?:www\.(?:iras|hdb|ura|cea|cpf)\.gov\.sg\/|services2\.hdb\.gov\.sg\/webapp\/BR12AWNCQuota\/$)/;

// AUDIT.md G5: resale buyers and tenants each get a short service page.
test('both pages are current, indexable and within the title and description budgets', () => {
  assert.deepEqual(PAGES.map((page) => page.pagePath), ['/buy/', '/rent/']);
  for (const page of PAGES) {
    const html = read(page.path);
    assert.equal(html, servicePage(page), `${page.path} is stale`);
    assert.ok(page.title.length <= 60, `${page.path}: title is ${page.title.length} characters`);
    assert.ok(page.description.length <= 160, `${page.path}: description is ${page.description.length} characters`);
    assert.ok(html.includes(`<link rel="canonical" href="${page.url}">`));
    assert.match(html, /<meta name="robots" content="index,follow/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(html, /CEA R009618D/);
    assert.match(html, /Agency Lic\. No\. L3002382K/);
  }
});

test('every external citation is an official government page', () => {
  assert.ok(Object.values(SOURCES).every((href) => OFFICIAL.test(href)));
  for (const page of PAGES) {
    const html = read(page.path);
    const external = [...html.matchAll(/href="(https:\/\/[^"]+)" target="_blank" rel="noopener"/g)]
      .map((m) => m[1]).filter((href) => !href.includes('wa.me'));
    assert.ok(external.length >= 3, `${page.path}: cites ${external.length} sources`);
    for (const href of external) assert.match(href, OFFICIAL, `${page.path}: ${href} is not an official source`);
    assert.match(html, /<em>Reviewed \d{1,2} \w{3} 2026/);
    assert.match(html, /general information, not legal, tax or financial advice/);
  }
});

// Joe's standing rule: no fees, track-record numbers or testimonials without his say.
test('neither page states a fee rate, a track record or a testimonial', () => {
  for (const page of PAGES) {
    const text = read(page.path).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
    assert.doesNotMatch(text, /\b(?:2|1\.5|0\.5)% (?:commission|fee)|commission of \d|\d+\+? (?:clients|transactions|homes sold|years)|\$\d+M\+|review(?:s|ed by)? from/i, page.path);
  }
});

test('the HDB figures match HDB’s pages and the selling guide that already cites them', () => {
  const buy = read('buy/index.html');
  const sellGuide = read('insights/how-to-sell-hdb-flat-singapore.html');
  for (const fact of ['$1 to $1,000', 'cannot exceed $5,000', '21 calendar days', 'expires at 4pm on the 21st day', '$120 processing fee', 'valid for 9 months', 'about 8 weeks']) {
    assert.ok(buy.includes(fact), `buy page missing "${fact}"`);
  }
  for (const fact of ['Between $1 and $1,000', 'not more than $5,000', '21 calendar days', '$120']) {
    assert.ok(sellGuide.includes(fact), `selling guide no longer says "${fact}"; recheck the buy page`);
  }
});

test('the buyer guide distinguishes each deadline and links to the HDB buyer instructions', () => {
  const html = read('buy/index.html');
  const steps = html.split('<h2 id="hdb-steps">')[1].split('<h2 id="resale-listings">')[0];
  assert.match(steps, /next working day after the Option Date.*Request for Value.*page 1/);
  assert.match(steps, /wait for the .*result in My Flat Dashboard.*valid Letter of Offer/);
  assert.match(steps, /All buyers sign the Acceptance on page 8.*Deliver the signed OTP.*Option Exercise Fee/);
  assert.match(steps, /Clause 12.*within 7 calendar days/);
  assert.match(steps, /about 8 weeks after HDB accepts the application/);
  assert.doesNotMatch(steps, /14 days after signing/);
  assert.match(html, /href="#hdb-option-calculator"/);
  assert.match(steps, /6 May expires at 4pm on 27 May.*S\$800.*S\$4,200/);
  assert.match(steps, /id="hdb-option-tool" hidden/);
  assert.match(steps, /src="\/assets\/hdb-option\.js" defer/);
  const [, contact] = steps.match(/href="([^"]+)" target="_blank" rel="noopener" data-cta-location="buy_option_timeline" data-lead-type="hdb_buyer"/);
  assert.equal(new URL(contact).origin, 'https://wa.me');
  assert.match(new URL(contact).searchParams.get('text'), /timing of my sale and HDB resale purchase/);
  assert.doesNotMatch(read('rent/index.html'), /hdb-option\.js|id="hdb-option-tool"/);
  const page = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(node => node['@type'] === 'WebPage');
  assert.equal(page.dateModified, '2026-12-24');
  for (const source of ['hdbOtp', 'hdbRfv', 'hdbApplication', 'hdbApproval', 'hdbCompletion']) {
    assert.match(SOURCES[source], /\/buying-a-flat\/resale-flats\//);
    assert.ok(page.citation.includes(SOURCES[source]), source);
  }
  for (const url of page.citation) assert.ok(html.includes(`href="${esc(url)}"`), url);
});

function optionTool() {
  const input = () => ({
    value: '', validity: {}, type: 'date', valueAsNumber: NaN,
    addEventListener(name, fn) { this[name] = fn; },
    setAttribute(name, value) { this[name] = value; },
  });
  const fields = {
    'hdb-option-tool': { hidden: true }, 'otp-date': input(), 'otp-fee': input(),
    'otp-expiry': {}, 'otp-maximum': {},
  };
  vm.runInNewContext(read('assets/hdb-option.js'), { document: { getElementById: id => fields[id] } });
  assert.equal(fields['hdb-option-tool'].hidden, false);
  return fields;
}

test('the option deadline counts 21 calendar days across weekends, leap days and year ends', () => {
  const fields = optionTool();
  const input = fields['otp-date'];
  const result = fields['otp-expiry'];
  for (const [date, end] of [
    ['2026-05-06', '27 May 2026'], ['2026-12-24', '14 January 2027'],
    ['2028-02-08', '29 February 2028'], ['2027-02-08', '1 March 2027'],
  ]) {
    input.value = date;
    input.valueAsNumber = Date.parse(`${date}T00:00:00Z`);
    input.input();
    assert.equal(result.textContent, `Exercise by 4pm on ${end} (Singapore time).`);
    assert.equal(input['aria-invalid'], 'false');
  }
  input.value = '';
  input.valueAsNumber = NaN;
  input.validity.badInput = true;
  input.input();
  assert.equal(input['aria-invalid'], 'true');
  assert.doesNotMatch(result.textContent, /4pm/);
  input.validity.badInput = false;
  input.input();
  assert.equal(input['aria-invalid'], 'false');
  assert.match(result.textContent, /Select a date/);
});

test('option fee caps do not become quotes or persist when the input is invalid', () => {
  const fields = optionTool();
  const input = fields['otp-fee'];
  const result = fields['otp-maximum'];
  for (const [fee, limit] of [
    ['800', '4,200'], ['1', '4,999'], ['1000', '4,000'], [' 1,000.00 ', '4,000'],
    ['850.01', '4,149.99'], ['1.10', '4,998.90'],
  ]) {
    input.value = fee;
    input.input();
    assert.equal(result.textContent, `Maximum exercise fee S$${limit}.`);
    assert.equal(input['aria-invalid'], 'false');
  }
  for (const bad of ['0', '-1', '0.99', '1000.01', '1.001', '1,00', '1e3', 'S$800', '']) {
    input.value = bad;
    input.input();
    assert.equal(input['aria-invalid'], String(Boolean(bad)));
    assert.match(result.textContent, /^Enter an amount/);
  }
});

test('buyers can go from a listing to registered sales, CPF limits and a price check', () => {
  const section = read('buy/index.html').split('<h2 id="resale-listings">')[1].split('<h2 id="offer-budget">')[0];
  for (const url of [SOURCES.hdbListings, SOURCES.cpfLease, SOURCES.cpfUsage, '/neighbour-prices/', '/hdb-prices/jurong-west/#5-room', '/hdb-prices/queenstown/#4-room']) {
    assert.ok(section.includes('href="' + url + '"'));
  }
  assert.match(section, /youngest buyer is 30.*age 90.*age 100.*age 95/);
  const [, link] = section.match(/href="([^"]+)" target="_blank" rel="noopener" data-cta-location="buy_compare_listings" data-lead-type="hdb_buyer"/);
  assert.equal(new URL(link).origin, 'https://wa.me');
  assert.match(new URL(link).searchParams.get('text'), /compare two HDB resale listings/);
});

test('the rent page agrees with the landlord guide and its lease duty example adds up', () => {
  const rent = read('rent/index.html');
  const landlord = read('insights/renting-out-hdb-condo-singapore.html');
  for (const fact of ['8% for the neighbourhood and 11% for the block', 'at least three consecutive months', '0.4% of the total rent', 'within 14 days of signing']) {
    assert.ok(rent.includes(fact), `rent page missing "${fact}"`);
  }
  for (const fact of ['8% at the neighbourhood level and 11% at the block level', 'at least three consecutive months','0.4% of the total rent']) {
    assert.ok(landlord.includes(fact), `landlord guide no longer says "${fact}"; recheck the rent page`);
  }
  assert.ok(rent.includes('0.4% × $81,600 = $326'));
  assert.equal(24 * 3400, 81_600);
  assert.equal(Math.floor(0.004 * 81_600), 326);
});

test('tenants can check HDB eligibility, the family exception and the correct quota month', () => {
  const rent = read('rent/index.html');
  const hdb = rent.split('<h2 id="hdb">')[1].split('<h2')[0];
  assert.ok(hdb.includes('href="https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/"'));
  assert.ok(hdb.includes(`href="${SOURCES.hdbTenantEligibility}"`));
  assert.match(hdb, /at least one Singaporean/);
  assert.match(hdb, /unrelated tenants? (?:are|is) Singaporean or Malaysian/);
  assert.match(hdb, /month the owner applies to HDB/);
  assert.doesNotMatch(hdb, /month you apply/i);
  assert.match(hdb, /construction, manufacturing, marine and process/);
  assert.match(hdb, /6 months.{1,30}application/);
  assert.match(rent, /href="\/insights\/renting-out-hdb-condo-singapore.html#hdb-rental-quota"/);
});

test('rental sources in structured data are also available to readers', () => {
  for (const [file, type] of [
    ['rent/index.html', 'WebPage'],
    ['insights/renting-out-hdb-condo-singapore.html', 'Article'],
    ['faq/index.html', 'WebPage'],
  ]) {
    const html = read(file);
    const page = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
      .map((m) => JSON.parse(m[1])).find((node) => node['@type'] === type);
    assert.match(html, /month the owner applies to HDB/, file);
    assert.ok(page.citation.includes(SOURCES.hdbQuota), file);
    assert.ok(page.dateModified && html.includes(`href="${SOURCES.hdbQuota}"`), file);
    for (const url of page.citation) assert.ok(html.includes(`href="${esc(url)}"`), `${file} missing ${url}`);
  }
});

test('visible FAQs mirror the FAQPage schema', () => {
  for (const page of PAGES) {
    const html = read(page.path);
    const schema = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
      .map((m) => JSON.parse(m[1])).find((node) => node['@type'] === 'FAQPage');
    assert.equal(schema.mainEntity.length, page.faqs.length);
    for (const [question, answer] of page.faqs) {
      assert.ok(html.includes(`<h3>${esc(question)}</h3>\n<p>${esc(answer)}</p>`), `${page.path}: "${question}" not visible`);
      assert.equal(schema.mainEntity.find((item) => item.name === question)?.acceptedAnswer.text, answer);
    }
  }
});

test('each page ends in a tracked WhatsApp and call CTA, and every internal link resolves', () => {
  for (const page of PAGES) {
    const html = read(page.path);
    const tracked = `data-cta-location="${page.ctaLocation}" data-lead-type="${page.leadType}"`;
    assert.ok(html.includes(`href="https://wa.me/6581881488?text=${encodeURIComponent(page.whatsappText)}" target="_blank" rel="noopener" ${tracked}`));
    assert.ok(html.includes(`href="tel:+6581881488" ${tracked}`));
    const body = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    for (const [, href] of body.matchAll(/href="(\/[^"#?]*)/g)) {
      const file = href.endsWith('/') ? `${href.slice(1)}index.html` : href.slice(1);
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${page.path} links to missing ${href}`);
    }
  }
});

test('the pages are published, in the sitemap and llms.txt, and linked from the shared footer', () => {
  const sitemap = read('sitemap.xml');
  const llms = read('llms.txt');
  const sellGuide = read('sell/guide/index.html');
  for (const page of PAGES) {
    assert.ok(SITE_ENTRIES.includes(page.pagePath.slice(1, -1)), `${page.pagePath} not in the publish allowlist`);
    assert.ok(sitemap.includes(`<loc>${page.url}</loc>`));
    assert.ok(llms.includes(`(${page.url})`));
    assert.ok(sellGuide.includes(`<li><a href="${page.pagePath}">`), `${page.pagePath} missing from the shared footer`);
  }
});
