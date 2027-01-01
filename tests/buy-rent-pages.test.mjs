import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { PAGES, SOURCES, servicePage } from '../scripts/generate-buy-rent-pages.mjs';
import { listingRates, priceDifference, areaThousandths, dollars } from '../assets/listing-comparison.mjs';
import { leaseStampDuty, leaseTermHint } from '../assets/lease-duty.mjs';
import { SITE_ENTRIES } from '../scripts/build-publish-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const OFFICIAL = /^https:\/\/(?:www\.(?:iras|hdb|ura|cea|cpf)\.gov\.sg\/|www\.mom\.gov\.sg\/newsroom\/press-releases\/|homes\.hdb\.gov\.sg\/home\/finding-a-flat$|file\.go\.gov\.sg\/hdb-rfl-buyer-guide\.pdf#page=38$|services2\.hdb\.gov\.sg\/(?:webapp\/BR12AWNCQuota\/|webapp\/BR12AWEnquireTenant\/BR12PEnquirer\.jsp|web\/bp28\/TimeLine\/my-flat-dashboard)$)/;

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
  assert.equal(SOURCES.hdbDashboard, 'https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard');
  assert.ok(steps.includes(`href="${SOURCES.hdbDashboard}"`));
  assert.match(steps, /Request for Value.*My Flat Dashboard.*I am a resale flat buyer.*page 1 of the OTP/);
  assert.match(steps, /wait for the .*result in My Flat Dashboard.*valid Letter of Offer/);
  assert.match(steps, /All buyers sign the Acceptance on page 8.*Deliver the signed OTP.*Option Exercise Fee/);
  assert.match(steps, /Clause 12.*within 7 calendar days/);
  assert.match(steps, /about 8 weeks after HDB accepts the application/);
  assert.doesNotMatch(steps, /14 days after signing/);
  assert.match(html, /href="#hdb-option-calculator"/);
  assert.match(steps, /31 December 2026.*Monday 4 January 2027.*expires at 4pm on 21 January 2027/);
  assert.match(steps, /S\$800.*S\$4,200/);
  assert.match(steps, /id="hdb-option-tool" hidden/);
  assert.match(steps, /src="\/assets\/hdb-option\.js" defer/);
  const [, contact] = steps.match(/href="([^"]+)" target="_blank" rel="noopener" data-cta-location="buy_option_timeline" data-lead-type="hdb_buyer"/);
  assert.equal(new URL(contact).origin, 'https://wa.me');
  assert.match(new URL(contact).searchParams.get('text'), /timing of my sale and HDB resale purchase/);
  assert.doesNotMatch(read('rent/index.html'), /hdb-option\.js|id="hdb-option-tool"/);
  const page = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(node => node['@type'] === 'WebPage');
  assert.equal(page.dateModified, '2027-01-01');
  for (const source of ['hdbOtp', 'hdbRfv', 'hdbApplication', 'hdbApproval', 'hdbCompletion']) {
    assert.match(SOURCES[source], /\/buying-a-flat\/resale-flats\//);
    assert.ok(page.citation.includes(SOURCES[source]), source);
  }
  for (const url of page.citation) assert.ok(html.includes(`href="${esc(url)}"`), url);
});

function optionTool(datesOnly = false) {
  const input = () => ({
    value: '', validity: {}, type: 'date', valueAsNumber: NaN,
    addEventListener(name, fn) { this[name] = fn; },
    setAttribute(name, value) { this[name] = value; },
  });
  const fields = {
    'hdb-option-tool': { hidden: true }, 'otp-date': input(), 'otp-fee': input(),
    'otp-request': {}, 'otp-expiry': {}, 'otp-maximum': {},
  };
  if (datesOnly) {
    fields['hdb-option-tool'] = { hidden: false, dataset: { datesOnly: 'true' } };
    fields['otp-date'].disabled = true;
    fields['otp-expiry'].textContent = 'See the holiday example below.';
    delete fields['otp-fee'];
    delete fields['otp-maximum'];
  }
  vm.runInNewContext(read('assets/hdb-option.js'), { document: { getElementById: id => fields[id] } });
  assert.equal(fields['hdb-option-tool'].hidden, false);
  return fields;
}

test('the valuation guide shows weekdays without an option fee and clears outdated deadlines', () => {
  const fields = optionTool(true);
  const date = fields['otp-date'];
  assert.equal(date.disabled, false);
  const request = fields['otp-request'];
  const expiry = fields['otp-expiry'];
  const choose = value => {
    date.value = value;
    date.valueAsNumber = Date.parse(value);
    date.input();
  };
  assert.match(expiry.textContent, /Select a date/);
  for (const [start, due, end] of [
    ['2026-12-31', 'Monday, 4 January 2027', 'Thursday, 21 January 2027'],
    ['2027-02-05', 'Tuesday, 9 February 2027', 'Friday, 26 February 2027'],
    ['2027-04-01', 'Friday, 2 April 2027', 'Thursday, 22 April 2027'],
  ]) {
    choose(start);
    assert.equal(request.textContent, `Using CPF or a loan? Submit the Request for Value by ${due}.`);
    assert.equal(expiry.textContent, `Exercise by 4pm on ${end} (Singapore time).`);
  }
  choose('2027-12-31');
  assert.match(request.textContent, /date unavailable/);
  assert.match(expiry.textContent, /Friday, 21 January 2028/);
  choose('');
  assert.equal(request.textContent, '');
  assert.match(expiry.textContent, /Select a date/);
  date.validity.badInput = true;
  choose('');
  assert.equal(request.textContent, '');
  assert.match(expiry.textContent, /complete Option Date/);
  assert.equal(date['aria-invalid'], 'true');
});

test('the option deadline counts 21 calendar days across weekends, leap days and year ends', () => {
  const fields = optionTool();
  const input = fields['otp-date'];
  const result = fields['otp-expiry'];
  for (const [date, end] of [
    ['2026-05-06', '27 May 2026'], ['2026-12-24', '14 January 2027'],
    ['2026-12-31', '21 January 2027'],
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
  assert.equal(fields['otp-request'].textContent, '');
  input.validity.badInput = false;
  input.input();
  assert.equal(input['aria-invalid'], 'false');
  assert.match(result.textContent, /Select a date/);
  assert.equal(fields['otp-request'].textContent, '');
});

test('buyers can read both rules without scripts and verify the holiday calendars', () => {
  const html = read('buy/index.html');
  const section = html.split('id="hdb-option-calculator"')[1].split('<h2 id="resale-listings">')[0];
  const intro = section.split('id="hdb-option-tool"')[0];
  assert.match(intro, /CPF or a housing loan.*Request for Value.*next working day.*Option Date.*expires at 4pm on the 21st day.*Singapore time/);
  assert.equal((intro.match(/<p>/g) || []).length, 1, 'one short answer before the date field');
  const rules = section.split('<script src="/assets/hdb-option.js" defer></script>')[1];
  assert.match(rules, /Skip weekends and Singapore public holidays.*valuation request/);
  assert.match(rules, /21 calendar days.*including weekends and public holidays.*does not restart/);
  assert.ok(!intro.includes('href='), 'let keyboard users tab directly from the section link to the date');
  assert.ok(section.includes('href="/sell/guide/#hdb-valuation-request"'));
  assert.match(section, /id="otp-date"[^>]*aria-describedby="otp-dates"/);
  assert.match(section, /<output id="otp-dates" for="otp-date" aria-live="polite" aria-atomic="true">.*id="otp-request".*id="otp-expiry".*<\/output>/);
  for (const year of [2026, 2027]) {
    const link = SOURCES[`holidays${year}`];
    assert.equal(new URL(link).origin, 'https://www.mom.gov.sg');
    assert.ok(link.endsWith(`public-holidays-for-${year}`));
    assert.ok(section.includes(`href="${link}"`));
    assert.ok(PAGES[0].citations.includes(link));
  }
});

test('the HDB valuation request skips weekends and gazetted holidays, including replacement Mondays', () => {
  const fields = optionTool();
  const date = fields['otp-date'];
  const request = fields['otp-request'];
  for (const [start, due] of [
    ['2026-02-16', '19 February 2026'], ['2026-05-06', '7 May 2026'],
    ['2026-05-26', '28 May 2026'], ['2026-05-29', '2 June 2026'],
    ['2026-08-07', '11 August 2026'], ['2026-11-06', '10 November 2026'],
    ['2026-12-24', '28 December 2026'], ['2026-12-31', '4 January 2027'],
    ['2027-02-05', '9 February 2027'], ['2027-03-09', '11 March 2027'],
    ['2027-03-25', '29 March 2027'], ['2027-04-30', '3 May 2027'],
    ['2027-05-14', '18 May 2027'], ['2027-05-19', '21 May 2027'],
    ['2027-08-06', '10 August 2027'], ['2027-10-27', '29 October 2027'],
    ['2027-12-24', '27 December 2027'], ['2027-12-30', '31 December 2027'],
  ]) {
    date.value = start;
    date.valueAsNumber = Date.parse(start);
    date.input();
    assert.equal(request.textContent, `Using CPF or a loan? Submit the Request for Value by ${due}.`, start);
  }
  for (const dateOutsideCalendar of ['2027-12-31', '2028-02-08', '2025-04-01']) {
    date.value = dateOutsideCalendar;
    date.valueAsNumber = Date.parse(date.value);
    date.input();
    assert.match(request.textContent, /date unavailable.*confirm the next working day with HDB/);
    assert.doesNotMatch(request.textContent, /\d/);
    assert.match(fields['otp-expiry'].textContent, /Exercise by 4pm/);
  }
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

test('the dated two-town example distinguishes price, lease and floor area', () => {
  const html = read('buy/index.html');
  assert.equal(html.split('id="three-room-budget"').length, 2);
  assert.ok(html.includes('href="#three-room-budget"'));
  const example = html.split('<h3 id="three-room-budget">')[1].split('</details>')[0];
  const answer = example.split('<details')[0];
  assert.match(answer, /S\$400,000.*3-room HDB.*70 m²/);
  assert.match(answer, /In 2026, .*17 sales in Jurong West and five in Bukit Batok.*60-year minimum for the remaining lease/);
  assert.match(answer, /under 70 m².*Bukit Batok had 36 sales and Jurong West had none/);
  assert.match(example, /<caption>3-room HDB sales, January to December 2026<\/caption>/);
  assert.match(example, /size and lease limits, 5 of 14 in Bukit Batok and 17 of 25 in Jurong West sold within budget/);
  assert.match(example, /All 17 Jurong West flats measured 73 m².*Eleven.*Street 91 and six.*Street 92/);
  assert.match(example, /five in Bukit Batok, three were on Street 34 and one each on Streets 33 and 52/);
  const counts = [...example.matchAll(/data-town="([^"]+)">(\d+)</g)].map(([, town, n]) => [town, Number(n)]);
  assert.deepEqual(counts, [
    ['Bukit Batok', 118], ['Jurong West', 194],
    ['Bukit Batok', 41], ['Jurong West', 17],
    ['Bukit Batok', 5], ['Jurong West', 17],
  ]);
  assert.ok(example.includes('https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view'));
  assert.ok(example.includes('href="/hdb-prices/bukit-batok/2-room/">Compare 2-room and 3-room flats in Bukit Batok'));
  const heading = read('hdb-prices/bukit-batok/2-room/index.html').match(/<h2 id="budget-heading">(.+?)<\/h2>/)[1];
  assert.equal(heading.replace(/<\/?span[^>]*>/g, ''), '2-room or 3-room for $400,000 or less?');
  for (const town of ['jurong-west', 'bukit-batok']) {
    const dir = 'hdb-prices/' + town + '/3-room/';
    assert.ok(example.includes('href="/' + dir + '#by-size"'));
    const guide = read(dir + 'index.html');
    for (const id of ['by-size', 'sale-size', 'sale-lease', 'sale-price']) assert.ok(guide.includes('id="' + id + '"'));
  }
});

test('the HDB listing guide separates browsing, booking and buying', () => {
  const html = read('buy/index.html');
  const body = html.split('<section class="article-body"')[1];
  assert.match(body, /browse listings<\/a> before your HDB Flat Eligibility \(HFE\) letter arrives.*valid letter before the seller grants/);
  const question = 'Can I browse HDB resale listings without an HFE letter?';
  const answer = PAGES[0].faqs.find(([q]) => q === question)?.[1];
  assert.match(answer, /^Yes\..*HDB Flat Portal without an HFE letter.*valid letter.*contact details, book a viewing or appoint an agent/);
  assert.ok(body.includes(`<h3>${question}</h3>\n<p>${answer}</p>`));
  assert.match(body, /valid HFE letter before you obtain an Option to Purchase.*when you submit the resale application/);
  assert.equal(SOURCES.hdbListingGuide, 'https://file.go.gov.sg/hdb-rfl-buyer-guide.pdf#page=38');
  assert.ok(PAGES[0].citations.includes(SOURCES.hdbListingGuide));
  assert.ok(body.includes(`href="${SOURCES.hdbListingGuide}" target="_blank" rel="noopener">HDB’s buyer guide (PDF, page 38)`));
});

test('the listing fallback offers saved price comparisons and registered sales without leaving the site', () => {
  const html = read('buy/index.html');
  const section = html.split('<h2 id="resale-listings">')[1].split('<ol>')[0];
  // Target the answer inside the closed disclosure. Targeting its summary
  // scrolls to the question but does not expand it in a browser.
  const help = section.match(/<details class="listing-method">\s*<summary>([^<]*<\/summary>\s*<p id="listing-help">[\s\S]*?)<\/details>/)[1];
  assert.equal(html.split('id="listing-help"').length, 2);
  assert.ok(html.includes('#listing-help{scroll-margin-block-start:max(160px,9rem)}'));
  assert.match(help, /Find a Flat won’t open/);
  assert.match(help, /block number and street.*Leave out the unit number/);
  const links = [...help.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.equal(links.length, 4);
  assert.deepEqual(links.slice(0, 3), [
    '/neighbour-prices/#block-search', '#compare-listings', '/hdb-prices/#resale-budgets',
  ]);
  assert.ok(read('neighbour-prices/index.html').includes('id="block-search"'));
  assert.ok(html.includes('<h2 id="compare-listings">'));
  assert.ok(read('hdb-prices/index.html').includes('id="resale-budgets"'));
  assert.match(help, /past sales.*availability with the seller/);
  assert.doesNotMatch(read('rent/index.html'), /listing-help|hdb-rfl-buyer-guide/);
});

test('buyers can go from a listing to registered sales, CPF limits and a price check', () => {
  const section = read('buy/index.html').split('<h2 id="resale-listings">')[1].split('<h2 id="offer-budget">')[0];
  for (const url of [SOURCES.hdbFindFlat, SOURCES.hdbListings, SOURCES.cpfLease, SOURCES.cpfUsage, '/neighbour-prices/', '/hdb-prices/jurong-west/5-room/', '/hdb-prices/queenstown/#4-room']) {
    assert.ok(section.includes('href="' + url + '"'));
  }
  assert.ok(section.includes('Jurong West 5-room sales</a> at S$600,000 or less'));
  assert.ok(read('hdb-prices/jurong-west/5-room/index.html').includes('data-sale-budget="600000"'));
  assert.ok(section.includes('href="/hdb-prices/bukit-panjang/4-room/">Bukit Panjang 4-room sales by LRT station</a>'));
  assert.match(section, /500 m in a straight line.*actual route/);
  assert.equal(SOURCES.hdbFindFlat, 'https://homes.hdb.gov.sg/home/finding-a-flat');
  assert.match(section, /Mode of sale.*Resale.*More filters.*remaining lease and floor range/);
  assert.match(section, /asking price.*valid HFE letter.*contact the seller or their agent through HDB/);
  assert.match(section, /youngest buyer is 30.*age 90.*age 100.*age 95/);
  const [, link] = section.match(/href="([^"]+)" target="_blank" rel="noopener" data-cta-location="buy_compare_listings" data-lead-type="hdb_buyer"/);
  assert.equal(new URL(link).origin, 'https://wa.me');
  assert.match(new URL(link).searchParams.get('text'), /compare two HDB resale listings/);
});

test('buyers without a listing can ask about a shortlist after checking past sales', () => {
  const help = read('buy/index.html').split('id="listing-help"')[1].split('</details>')[0];
  const [, link] = help.match(/href="([^"]+)" target="_blank" rel="noopener" data-cta-location="buy_hdb_shortlist" data-lead-type="hdb_buyer"/);
  assert.ok(help.indexOf('/hdb-prices/#resale-budgets') < help.indexOf(link));
  assert.match(help, /shortlist on WhatsApp.*preferred towns, flat type, budget and move-in month/);
  const url = new URL(link);
  assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
  assert.deepEqual([...url.searchParams], [['text', 'Hi Joe, could you help me shortlist HDB resale flats?']]);
  assert.doesNotMatch(read('rent/index.html'), /buy_hdb_shortlist/);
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

test('residential lease lengths distinguish the private minimum from HDB approval limits', () => {
  for (const s of ['', '2 years', '3.5', '-6', '1e3', '0', '9007199254740992']) {
    assert.match(leaseTermHint(s), /Enter whole months/);
    assert.deepEqual(leaseStampDuty({ months: s, rent: '3400' }), { invalid: 'months' });
  }
  assert.match(leaseTermHint('2'), /Too short/);
  assert.deepEqual(leaseStampDuty({ months: '2', rent: '3400' }), { invalid: 'months' });
  for (const months of ['3', '5']) assert.match(leaseTermHint(months), /private home minimum.*6 months/);
  for (const months of ['6', '24']) assert.match(leaseTermHint(months), /HDB duration limits.*approval/);
  for (const months of ['25', '36']) assert.match(leaseTermHint(months), /Singaporean or Malaysian.*24 months/);
  assert.match(leaseTermHint('37'), /exceeds.*single HDB approval/);
});

test('lease duty uses the higher monthly rent and truncates only once at the end', () => {
  const quote = (rent, months = '24', market) => leaseStampDuty({ rent, months, market });
  const example = { basis: 8_160_000n, duty: 326n, capped: false, higherMarket: false };
  for (const market of [undefined, ' ', '3200.99', '3.4k']) assert.deepEqual(quote('S$3,400', '24', market), example);
  assert.deepEqual(quote('3400', '24', 'SGD 3,600'), { ...example, basis: 8_640_000n, duty: 345n, higherMarket: true });
  assert.equal(quote('83.33', '3').duty, 0n);
  assert.equal(quote('83.34', '3').duty, 1n);
  assert.equal(quote('80', '6', '300').duty, 7n);
  assert.equal(quote('999.99', '12').duty, 47n);
  assert.equal(quote('1000', '12').duty, 48n);
  assert.equal(quote('1000', '47').duty, 188n);
  const four = { basis: 4_800_000n, duty: 192n, capped: false, higherMarket: false };
  assert.deepEqual(quote('1000', '48'), four);
  for (const months of ['49', '60']) assert.deepEqual(quote('1000', months), { ...four, capped: true });
  for (const invalid of ['3,60', '0', '1e3', '-2', '5.005', '3.4kk', '90071992547409.92']) {
    assert.deepEqual(quote(invalid), { invalid: 'rent' });
    assert.deepEqual(quote('3400', '12', invalid), { invalid: 'market' });
  }
});

test('tenant, landlord and FAQ answers lead to the same calculator with a fallback for unavailable scripts', () => {
  const rent = read('rent/index.html');
  const owners = read('insights/renting-out-hdb-condo-singapore.html');
  for (const page of [rent, owners]) {
    assert.ok(page.includes(SOURCES.irasLease) && page.includes(SOURCES.irasPayer));
    assert.match(page, /higher of.*market rent/);
    assert.match(page, /\$3,600.*\$86,400.*<strong>\$345<\/strong>/);
    assert.match(page, /30 days of receiving/);
    assert.match(page, /non-Malaysian Singapore permanent resident/);
    assert.match(page, /four times the average annual rent/);
    const schemas = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const source = schemas.find(s => s['@type'] === 'WebPage' || s['@type'] === 'Article');
    assert.ok(source.citation.includes(SOURCES.irasLease) && source.citation.includes(SOURCES.irasPayer));
  }
  for (const html of [owners, read('faq/index.html')]) assert.ok(html.includes('href="/rent/#lease-duty"'));
  assert.ok(rent.includes('href="#hdb-lease-term"') && rent.includes('id="hdb-lease-term"'));
  assert.match(rent, /<h3 id="lease-duty">Lease stamp duty calculator<\/h3>/);
  const form = rent.split('<form id="lease-form"')[1].split('</form>')[0];
  assert.match(form, /^ hidden novalidate autocomplete="off"/);
  assert.doesNotMatch(form, /\s(?:action|name)=/);
  assert.equal((form.match(/<input /g) || []).length, 3);
  assert.match(rent, /src="\/assets\/lease-duty\.mjs"/);
  assert.doesNotMatch(read('assets/lease-duty.mjs'), /localStorage|sessionStorage|gtag\(|fetch\(|XMLHttpRequest|\.innerHTML/);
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

test('tenant shortcuts lead to distinct, sourced checks for the flat, bedroom and existing home', () => {
  const rent = read('rent/index.html');
  const nav = rent.match(/<nav class="seller-jumps" aria-label="Tenant checks">([\s\S]*?)<\/nav>/)[1];
  for (const id of ['hdb', 'hdb-tenant-check', 'private', 'agreement']) {
    assert.ok(nav.includes(`href="#${id}"`));
    assert.equal(rent.split(`<h2 id="${id}"`).length, 2);
  }
  const rules = rent.split('<h2 id="hdb">')[1].split('<h2')[0];
  const parts = ['hdb-whole-flat', 'hdb-bedroom', 'hdb-ownership'].map((id) => {
    assert.ok(rules.includes(`href="#${id}"`));
    const sections = rules.split(`<h3 id="${id}">`);
    assert.equal(sections.length, 2);
    return sections[1].split('<h3')[0];
  });
  const [flat, room, home] = parts;
  assert.match(flat, /non-Malaysian permanent resident.*quota checker/);
  assert.match(flat, /manufacturing.*only Malaysian Work Permit holders/);
  assert.match(flat, /4 tenants in a 1-room or 2-room flat, 6 in a 3-room flat and 8 in a larger flat through 31 December 2028.*one family/);
  assert.match(room, /quota does not apply to bedrooms.*authorised occupiers must continue living/);
  assert.match(room, /Construction, marine and process.*must be Malaysian.*manufacturing.*only to a whole flat/);
  assert.match(room, /3-room flats \(6 people\) and larger flats \(8 people through 31 December 2028\).*Count everyone/);
  assert.match(rules, /31 December 2028.*8 drops to 6.*#hdb-rental-limits/);
  assert.match(home, /public rental tenant or own another HDB flat/);
  assert.match(home, /divorce or legal separation.*only one party/);
  assert.match(home, /qualify to rent out your entire HDB flat.*within one month/);
  assert.match(home, /executive condominium.*five-year minimum occupation/);
  for (const key of ['hdbTenantRules', 'hdbRoomEligibility', 'hdbBedrooms', 'ceaTenant']) {
    assert.ok(rules.includes(`href="${SOURCES[key]}"`), key);
  }
  const lease = rent.split('<h2 id="agreement">')[1].split('<h2')[0];
  assert.ok(lease.includes(`href="${SOURCES.ceaTenant}"`));
  assert.match(lease, /sample tenancy agreement.*optional.*conditional.*approval/);
  assert.match(rent, /Can I rent an HDB bedroom if the owner lives elsewhere\?/);
});

test('tenants can verify their own registration and reach the owner’s separate proof of tenancy', () => {
  const rent = read('rent/index.html');
  const guide = read('insights/renting-out-hdb-condo-singapore.html');
  const check = rent.split('<h2 id="hdb-tenant-check">')[1].split('<h2')[0];
  assert.ok(rent.includes('href="#hdb-tenant-check"'));
  assert.match(rent, /#hdb-tenant-check\{scroll-margin-top:112px/);
  assert.ok(check.includes('href="https://services2.hdb.gov.sg/webapp/BR12AWEnquireTenant/BR12PEnquirer.jsp"'));
  assert.ok(check.includes('href="https://www.hdb.gov.sg/renting-a-flat/renting-from-open-market/eligibility"'));
  assert.match(check, /Singpass.*within 2 days of rental approval.*whole flats and bedrooms/);
  assert.match(check, /Before moving in.*approval letter for your tenancy/);
  assert.ok(check.includes('href="/insights/renting-out-hdb-condo-singapore.html#hdb-tenant-list"'));
  assert.match(guide, /id="hdb-tenant-list"[\s\S]*?Enquiry on Tenants.*registered tenants.*href="\/rent\/#hdb-tenant-check"/);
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
    assert.ok(page.citation.includes('https://www.ura.gov.sg/guidelines/property-and-business-owners/property/renting-property/'), file);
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

test('buyers can go directly to asking prices, registered sales, listings and the OTP dates', () => {
  const html = read('buy/index.html');
  const header = html.split('<header class="article-header">')[1].split('</header>')[0];
  for (const href of ['#compare-listings', '/hdb-prices/#resale-budgets', '#resale-listings', '#hdb-option-calculator']) {
    assert.ok(header.includes('href="' + href + '"'));
    const [path, id] = href.split('#');
    assert.ok(read((path || '/buy/').slice(1) + 'index.html').includes('id="' + id + '"'));
  }
  assert.ok(html.includes('href="/neighbour-prices/#block-search"'));
  assert.ok(html.includes('href="/condo-prices/"'));
  assert.ok(html.includes('src="/assets/listing-comparison.mjs"'));
  assert.match(html, /<form class="listing-check"[^>]+ hidden>/);
  assert.ok(html.includes('id="listing-answer" role="status"'));
  assert.ok(html.includes('id="listing-error" role="alert"'));
  assert.match(html, /<summary>Example and calculation<\/summary>[\s\S]+S\$585\.29 compared with S\$619\.35/);
  for (const letter of ['A', 'B']) {
    for (const name of ['price', 'area', 'unit']) {
      const id = 'home-' + letter + '-' + name;
      assert.ok(html.includes('for="' + id + '"') && html.includes('id="' + id + '"'));
    }
  }
  assert.doesNotMatch(read('rent/index.html'), /listing-comparison|listing-check|id="compare-listings"/);
});

test('the listing example separates total asking price from price per square foot', () => {
  const a = listingRates({ price: 'S$600,000', area: '90', unit: 'sqm' });
  const b = listingRates({ price: '630k', area: '100', unit: 'sqm' });
  assert.deepEqual(a, { cents: 60000000n, perSqft: 61935n, perSqm: 666667n });
  assert.deepEqual(b, { cents: 63000000n, perSqft: 58529n, perSqm: 630000n });
  assert.equal(priceDifference(a, b), 'Home A costs S$30,000 less overall. Home B costs less per square foot.');
  assert.equal(priceDifference(b, a), 'Home B costs S$30,000 less overall. Home A costs less per square foot.');
  assert.match(priceDifference(a, a), /same asking price.*equal to the nearest cent/);
  assert.equal(dollars(b.perSqft), 'S$585.29');
  assert.equal(dollars(48000105n), 'S$480,001.05');
});

test('listing rates use each stated unit and round only after conversion', () => {
  assert.equal(areaThousandths('1,000.505'), 1000505);
  const a = listingRates({ price: '1.2m', area: '102.5', unit: 'sqm' });
  const b = listingRates({ price: '850,000.05', area: '960.5', unit: 'sqft' });
  assert.deepEqual(a, { cents: 120000000n, perSqft: 108765n, perSqm: 1170732n });
  assert.deepEqual(b, { cents: 85000005n, perSqft: 88496n, perSqm: 952558n });
  assert.match(priceDifference(a, b), /Home B costs S\$349,999\.95 less overall\. Home B/);
  const half = listingRates({ price: '500000.50', area: '100', unit: 'sqm' });
  assert.equal(half.perSqm, 500001n);
  for (const area of ['', '0', '-32', '1e3', '12,34', '120.1251', '99km', '9'.repeat(17)]) {
    assert.equal(listingRates({ price: '500000', area, unit: 'sqft' }), null);
  }
  for (const price of ['', '0', '-980', '100,00', '1.1023', '8e6']) {
    assert.equal(listingRates({ price, area: '93', unit: 'sqm' }), null);
  }
  assert.equal(listingRates({ price: '1m', area: '0.5', unit: 'acre' }), null);
});
