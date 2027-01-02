import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { servicePage } from '../scripts/generate-buy-rent-pages.mjs';
import { compareLease } from '../assets/industrial-comparison.mjs';
import { deliveryCost } from '../assets/industrial-delivery.mjs';
import { effectiveRent } from '../assets/industrial-rent.mjs';
import { rentalYield } from '../assets/commercial-yield.mjs';
import { calculatorValue, comparisonValues } from '../assets/calculator-input.mjs';
import { industrialHub, industrialPages, researchPages } from '../scripts/generate-industrial-pages.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

for (const page of industrialPages) {
  test(page.name + ' guide is current, discoverable and has distinct owner and occupier actions', () => {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.equal(html, servicePage(page));
    assert.ok(html.includes(`rel="canonical" href="${page.url}"`));
    for (const file of ['sitemap.xml', 'llms.txt', 'index.html', 'buy/index.html', 'rent/index.html', 'sell/index.html', 'about-joe/index.html']) {
      assert.ok(read(file).includes(page.pagePath), file);
    }
    assert.ok(html.includes('id="compare"'));
    assert.ok(html.includes('src="/assets/industrial-comparison.mjs"'));
    assert.equal(html.match(/type="number"/g)?.length, 3);
    assert.equal(html.match(/type="text" inputmode="decimal" data-sgd-min=/g)?.length, 4);
    assert.ok(html.includes('/assets/conversion-tracking.js'));
  });
}

test('HDB valuation answer offers a preselected form or direct contact before the detailed guide', () => {
  const html = read('insights/hdb-valuation-explained.html').split('<h2 id="the-three-numbers">')[0];
  assert.ok(html.includes('/valuation.html?propType=HDB'));
  assert.equal(html.match(/data-cta-location="hdb_valuation_answer"/g)?.length, 2);
  assert.ok(read('valuation.html').includes('name="propType" value="HDB"'));
});
function readComparison(body, entries) {
  const inputs = [...body.matchAll(/<input [^>]+>/g)].map(([tag]) => {
    const attr = name => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
    const id = attr('id');
    const value = entries[id] ?? attr('value');
    const dataset = { sgdMin: attr('data-sgd-min') };
    if (dataset.sgdMin !== undefined) {
      assert.equal(attr('type'), 'text');
      assert.equal(attr('inputmode'), 'decimal');
    } else assert.equal(attr('type'), 'number');
    return { id, value, dataset, valueAsNumber: attr('type') === 'number' ? Number(value) : NaN };
  });
  return comparisonValues({ querySelectorAll: () => inputs });
}

test('pasted dollar amounts keep the same cost, yield and lease winner as plain digits', () => {
  const delivery = readComparison(industrialHub.body, { hourly: 'S$30', premium: '1k' });
  assert.equal(deliveryCost(delivery).balance, -560);
  const yieldValues = readComparison(researchPages[1].body, { price: '1m', rent: '4k', expenses: 'SGD 8,000' });
  assert.equal(rentalYield(yieldValues).adjusted.toFixed(2), '3.60');
  for (const page of industrialPages) {
    const values = readComparison(page.body, {
      'lease-months': '36', 'a-area': '2000', 'b-area': '2000',
      'a-rent': 'S$4,000.00', 'a-works': '18k', 'b-rent': '4.35K', 'b-works': '0',
    });
    const quote = id => ({ area: values[id + '-area'], rent: values[id + '-rent'], works: values[id + '-works'] });
    assert.equal(compareLease(values['lease-months'], quote('a'), quote('b')).difference, 5400);
  }
});

test('zero is valid for expenses, but malformed charges and zero prices stop the comparison', () => {
  const input = {
    id: 'price', value: '0', dataset: { sgdMin: '0.01' },
    setCustomValidity(message) { this.message = message; },
    reportValidity() { this.reported = true; },
    addEventListener(event, handler) { this[event] = handler; },
  };
  const form = { querySelectorAll: () => [input] };
  for (const value of ['0', '-99', '2.009', '3k0', '4,00', ' ', '1e2']) {
    input.value = value;
    assert.equal(comparisonValues(form), null);
    assert.equal(input.reported, true);
    assert.match(input.message, /positive dollar amount/);
    input.input();
    assert.equal(input.message, '');
  }
  input.value = '0.01';
  assert.deepEqual(comparisonValues(form), { price: 0.01 });
  input.dataset.sgdMin = '0';
  input.value = '0';
  assert.equal(calculatorValue(input), 0);
  input.value = 'oops';
  assert.equal(comparisonValues(form), null);
  assert.match(input.message, /Enter 0/);
});

test('quotes use the lease total for savings and the quoted monthly cost for PSF', () => {
  const a = { area: 2000, rent: 4000, works: 18000 };
  const b = { area: 2000, rent: 4350, works: 0 };
  const result = compareLease(36, a, b);
  assert.equal(result.first.psf, 2);
  assert.equal(result.first.monthly, 4500);
  assert.equal(result.second.monthly, 4350);
  assert.equal(result.difference, 5400);
  assert.equal(compareLease(36, b, a).difference, -5400);
  assert.equal(compareLease(36, b, b).difference, 0);
  assert.equal(compareLease(3, b, { ...b, works: 0.01 }).difference, -0.01);
  for (const months of [NaN, 0, 0.5, 1201]) assert.equal(compareLease(months, a, b), null);
  for (const invalid of [{ area: 0 }, { rent: NaN }, { works: -1 }, { rent: 0 }]) {
    assert.equal(compareLease(36, a, { ...b, ...invalid }), null);
  }
});

test('each quote review links to Joe without including private quote inputs', () => {
  for (const page of industrialPages) {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.ok(read('valuation.html').includes('href="' + page.pagePath + '"'));
    const review = html.match(/<a hidden class="lease-review" href="([^"]+)"[^>]*data-cta-location="(\w+_quote_review)"/);
    assert.ok(review);
    const url = new URL(review[1]);
    assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
    assert.ok(url.searchParams.get('text').includes(page.name));
    assert.equal(review[2], page.slug.replaceAll('-', '_') + '_quote_review');
  }
  assert.doesNotMatch(read('assets/industrial-comparison.mjs'), /href|fetch\(|sendBeacon|localStorage/);
});

test('the area guide connects both building guides, pricing tools and tracked enquiries', () => {
  const html = read('industrial/index.html');
  assert.equal(html, servicePage(industrialHub));
  assert.ok(html.includes(`rel="canonical" href="${industrialHub.url}"`));
  for (const file of ['sitemap.xml', 'llms.txt']) assert.ok(read(file).includes(industrialHub.url + (file === 'llms.txt' ? ')' : '<')));
  for (const file of ['index.html', ...industrialPages.map(page => page.pagePath.slice(1) + 'index.html')]) {
    assert.ok(read(file).includes('href="/industrial/"'), file);
  }
  for (const page of industrialPages) {
    assert.ok(html.includes(`href="${page.pagePath}"`));
    assert.ok(html.includes(`href="${page.pagePath}#compare"`));
  }
  assert.match(html, /id="delivery-cost"/);
  assert.match(html, /src="\/assets\/industrial-delivery.mjs"/);
  const inputs = [...html.matchAll(/<input type="(?:number|text)" id="(\w+)"[^>]*value="([^"]+)"/g)];
  const example = Object.fromEntries(inputs.map(([, key, value]) => [key, Number(value)]));
  assert.deepEqual(deliveryCost(example), { hours: 44 / 3, timeValue: 440, balance: 90 });
  assert.doesNotMatch(read('assets/industrial-delivery.mjs'), /href|fetch\(|sendBeacon|localStorage/);
});

test('delivery comparison handles ties, extra rent, rounding and invalid inputs', () => {
  const example = { minutes: 5, trips: 8, days: 22, hourly: 30, premium: 440 };
  assert.equal(deliveryCost(example).balance, 0);
  assert.equal(deliveryCost({ ...example, premium: 450.01 }).balance, -10.01);
  assert.equal(deliveryCost({ ...example, minutes: 0 }).balance, -440);
  assert.equal(deliveryCost({ ...example, minutes: 0.1, hourly: 10 }).timeValue, 2.93);
  for (const invalid of [{ hourly: -1 }, { trips: 1.5 }, { trips: 0 }, { days: 32 }, { days: 0 },
    { minutes: -1 }, { minutes: 1441 }, { premium: -1 }, { premium: NaN }, { hourly: 1e20 }]) {
    assert.equal(deliveryCost({ ...example, ...invalid }), null);
  }
});

test('industrial pages split seller, landlord, buyer and tenant drafts and preselect the right form', () => {
  for (const page of [industrialHub, ...industrialPages]) {
    const html = read(page.pagePath.slice(1) + 'index.html');
    const key = page.slug?.replaceAll('-', '_') || 'industrial';
    const form = html.match(/href="([^"]+)" data-cta-location="\w+_estimate" data-lead-type="valuation"/);
    const link = new URL(form[1].replaceAll('&amp;', '&'), page.url);
    assert.equal(link.pathname + link.hash, '/valuation.html#valForm');
    assert.equal(link.searchParams.get('propType'), 'Industrial');
    assert.equal(link.searchParams.get('building'), page.name || null);
    const actions = [...html.matchAll(/<a href="([^"]+)"[^>]*data-cta-location="(\w+)_(seller|landlord|buyer|tenant)" data-lead-type="([^"]+)"/g)];
    assert.deepEqual(actions.map(a => a[3]), ['seller', 'landlord', 'buyer', 'tenant']);
    assert.deepEqual(actions.map(a => a[4]), ['seller_consult', 'landlord_consult', 'buyer', 'tenant']);
    for (const [,href,source,role] of actions) {
      const url = new URL(href);
      assert.equal(source,key);
      assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
      const message = url.searchParams.get('text');
      assert.ok(message.includes(page.name || 'industrial unit'));
      assert.ok(message.includes({seller:'want to sell',landlord:'lease it out',buyer:'want to buy',tenant:'want to rent'}[role]));
    }
  }
});

test('research guides link to each other and publish their visible answers and canonical URLs', () => {
  for (const page of researchPages) {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.equal(html, servicePage(page));
    assert.ok(read('sitemap.xml').includes('<loc>' + page.url + '</loc>'));
    assert.ok(read('llms.txt').includes(page.faqs[0][1]));
    assert.ok(read('llms.txt').includes('](' + page.url + ')'));
    assert.ok(html.includes('rel="canonical" href="' + page.url + '"'));
    for (const other of [industrialHub,...researchPages].filter(p => p !== page)) {
      assert.ok(other.body.includes('href="' + page.pagePath + '"'));
    }
  }
  assert.match(researchPages[0].body, /REALIS/);
  assert.match(researchPages[1].body, /pmiCommercialRentalStatsByStreet/);
});

test('yield example, fractional vacancy, full vacancy and invalid figures', () => {
  const fields = [...researchPages[1].body.matchAll(/<input id="(\w+)" type="(?:number|text)"[^>]*value="([^"]+)"/g)];
  const example = Object.fromEntries(fields.map(([,key,value]) => [key,Number(value)]));
  const result = rentalYield(example);
  assert.equal(result.income,36000);
  assert.equal(result.gross.toFixed(2),'4.80');
  assert.equal(result.adjusted.toFixed(2),'3.60');
  assert.equal(rentalYield({...example,unpaid:2}).adjusted,3.2);
  assert.equal(rentalYield({...example,unpaid:1.5}).income,34000);
  assert.equal(rentalYield({...example,unpaid:12}).income,-8000);
  assert.equal(rentalYield({...example,unpaid:0,expenses:0}).adjusted,result.gross);
  for(const invalid of [{price:0},{unpaid:-1},{unpaid:12.5},{unpaid:0.1},{expenses:-5},{rent:Infinity},{rent:1e19}]) {
    assert.equal(rentalYield({...example,...invalid}),null);
  }
  assert.doesNotMatch(read('assets/commercial-yield.mjs'), /href|fetch\(|sendBeacon|localStorage/);
});

test('industrial guides offer four direct links, dated pages and matching FAQ answers', () => {
  const pages = [industrialHub, ...industrialPages, ...researchPages];
  for (const page of pages) {
    const html = servicePage(page);
    assert.equal(html, read(page.pagePath.slice(1) + 'index.html'));
    const menu = html.match(/<nav class="seller-jumps"[^>]*>([\s\S]*?)<\/nav>/)[1];
    const hrefs = [...menu.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(hrefs).size, 4);
    for (const href of hrefs) {
      const target = new URL(href, page.url);
      assert.equal(target.origin, 'https://joetay.com');
      assert.ok(pages.some(other => other.pagePath === target.pathname));
      if (target.hash) {
        const body = read(target.pathname.slice(1) + 'index.html');
        assert.equal(body.split('id="' + target.hash.slice(1) + '"').length, 2, href);
      }
    }
    const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const web = nodes.find(node => node['@type'] === 'WebPage');
    assert.equal(web.dateModified, page.modified);
    assert.match(page.modified, /^\d{4}-\d{2}-\d{2}$/);
    const faq = nodes.find(node => node['@type'] === 'FAQPage');
    assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), page.faqs);
    if (page.citations) {
      for (const link of web.citation) assert.ok(page.body.includes('href="' + link + '"'), link);
    }
  }
});

test('project-specific sales and street-level rental evidence are kept separate', () => {
  for (const page of [...industrialPages, researchPages[0]]) {
    assert.ok(page.body.includes('https://stats.jtc.gov.sg/content/static/price-sub-page.html'));
    assert.ok(page.body.includes('https://stats.jtc.gov.sg/content/static/rental-sub-page.html'));
    assert.match(page.body, /12 months/);
    assert.match(page.body, /caveat/i);
    assert.match(page.body, /street/i);
    assert.match(page.body, /median/i);
  }
  for (const page of industrialPages) {
    assert.ok(page.body.includes('Look up ' + page.street));
    assert.ok(page.body.includes('Search for ' + page.name));
    assert.ok(page.body.includes('href="/industrial/transactions-rents/#rates"'));
    assert.match(page.body, /<form class="lease-compare" data-industrial-compare hidden aria-labelledby="compare">/);
    assert.match(page.body, /<button type="submit">Compare costs<\/button>/);
    assert.match(page.body, /<button type="button" class="lease-example">Use example<\/button>/);
    assert.match(page.body, /<button type="button" class="clear-example" hidden>Clear example<\/button>/);
    assert.match(page.body, /<summary>Example for two 2,000 sq ft units<\/summary>/);
    assert.match(page.body, /S\$162,000 in total.*S\$156,600.*S\$5,400/);
  }
});

test('industrial rent example matches the form, the visible answer and the two lease tools', () => {
  const html = read('industrial/transactions-rents/index.html');
  assert.match(html, /href="#effective-rent"/);
  assert.equal(html.split('id="effective-rent"').length, 2);
  assert.ok(html.includes('href="https://stats.jtc.gov.sg/content/static/rental-sub-page.html"'));
  const form = html.split('data-industrial-rent hidden')[1].split('</form>')[0];
  const example = readComparison(form, {});
  const unit = html.match(/<select name="unit"><option value="(\w+)"/)[1];
  const result = effectiveRent({ ...example, unit });
  const shorthand = readComparison(form, { rent: '4k', charge: 'SGD 200' });
  assert.deepEqual(effectiveRent({ ...shorthand, unit }), result);
  assert.deepEqual(readComparison(form, { rent: 'S$4,000.00', charge: '0' }), { ...example, charge: 0 });
  assert.equal(result.total, 92800);
  assert.equal(result.savings, 8000);
  assert.equal(result.monthly.toFixed(2), '3866.67');
  assert.equal(result.psf.toFixed(2), '1.93');
  assert.match(html, /S\$92,800.*S\$3,866\.67.*S\$1\.93/);
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, body]) => JSON.parse(body)).find(data => data['@type'] === 'FAQPage');
  const answer = faq.mainEntity.find(q => q.name.includes('service charge'));
  assert.ok(html.includes('<h3>' + answer.name + '</h3>\n<p>' + answer.acceptedAnswer.text + '</p>'));
  for (const page of industrialPages) {
    assert.ok(html.includes('href="' + page.pagePath + '#compare"'));
    assert.match(page.body, /id="compare"/);
  }
  assert.doesNotMatch(read('assets/industrial-rent.mjs'), /fetch\(|sendBeacon|localStorage|location\./);
});

test('rent-free periods waive only rent and monthly rates use the full term', () => {
  const quote = { area: 2000, unit: 'sqft', months: 24, free: 2, rent: 4000, charge: 0 };
  assert.equal(effectiveRent(quote).total, 88000);
  assert.equal(effectiveRent({ ...quote, free: 0 }).psf, 2);
  assert.equal(effectiveRent({ ...quote, free: 24, charge: 100.25 }).monthly, 100.25);
  assert.equal(effectiveRent({ ...quote, area: 100, unit: 'sqm' }).psf.toFixed(2), '3.41');
  assert.equal(effectiveRent({ ...quote, rent: 0.29, charge: 0.01 }).total, 6.62);
  for (const invalid of [{ free: 25 }, { free: -1 }, { free: 0.5 }, { months: 0 },
    { months: 1.5 }, { area: 0 }, { unit: 'acres' }, { rent: 1.001 }, { rent: Infinity },
    { charge: -1 }, { charge: NaN }, { rent: Number.MAX_SAFE_INTEGER }]) {
    assert.equal(effectiveRent({ ...quote, ...invalid }), null);
  }
});
