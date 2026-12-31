import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareInstalments } from '../assets/hdb-loan-comparison.mjs';
import { incomeForFlat } from '../assets/hdb-income-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const slugs = [
  'hdb-loan-eligibility-singapore',
  'hfe-letter-singapore-guide',
  'msr-vs-tdsr-singapore',
  'hdb-loan-vs-bank-loan-singapore',
  'hdb-income-ceiling-2026-ndr-changes',
];

test('the HDB loan and policy guides are indexable, sourced and calculator-linked', () => {
  for (const slug of slugs) {
    const html = read(`insights/${slug}.html`);
    assert.match(html, /<link rel="canonical" href="https:\/\/joetay\.com\/insights\//);
    assert.match(html, /<meta name="robots" content="index,follow/);
    const reviews = {
      'hdb-loan-vs-bank-loan-singapore': /Loan rules reviewed 30 Oct 2026/,
      'msr-vs-tdsr-singapore': /Reviewed 30 Dec 2026/,
    };
    assert.match(html, reviews[slug] || /Reviewed (25|26) Aug 2026/);
    assert.match(html, /href="\/calculator\/">HDB loan calculator<\/a>/);
    assert.match(html, /https:\/\/(?:www\.)?(?:hdb\.gov\.sg|cpf\.gov\.sg)\//);
    assert.doesNotMatch(html, /guaranteed approval|financial advice tailored to you/i);
  }
});

test('the MSR guide distinguishes lenders in the answer, sources and no-script example', () => {
  const html = read('insights/msr-vs-tdsr-singapore.html');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(schema => schema['@type'] === 'Article');
  assert.equal(article.dateModified, '2026-12-30');
  assert.match(article.description, /loan from HDB uses the 30% MSR.*bank loan.*also uses the 55% TDSR/);
  assert.ok(article.citation.some(url => url.endsWith('/credit-to-finance-a-flat-purchase')));
  assert.ok(article.citation.some(url => url.endsWith('/msr-and-tdsr-rules')));
  for (const url of article.citation) assert.ok(html.includes('href="' + url + '"'));
  const faqs = schemas.find(schema => schema['@type'] === 'FAQPage').mainEntity;
  const answer = question => faqs.find(item => item.name === question).acceptedAnswer.text;
  assert.match(answer('Does TDSR apply to a housing loan from HDB?'), /^No\..*30% MSR.*55% TDSR.*bank/);
  assert.match(answer('Do both MSR and TDSR apply to an HDB bank loan?'), /^Yes\..*30% MSR.*55% TDSR/);
  assert.ok(read('llms.txt').includes(answer('What is the MSR limit in Singapore?')));
  assert.match(html, /<h2 id="income-for-a-bank-loan">[\s\S]*?\$2,400 ÷ 0\.30 = \$8,000[\s\S]*?\$8,910[\s\S]*?data-income-check hidden>/);
  assert.ok(html.includes('href="/calculator/#hdb-budget"'));
  assert.match(html, /<script type="module" src="\/assets\/hdb-income-check\.mjs"><\/script>/);
  assert.doesNotMatch(read('assets/hdb-income-check.mjs'), /\b(fetch|localStorage|sessionStorage|sendBeacon|gtag)\b/);
});

test('a first HDB bank loan needs enough income for both tests even at the one-cent boundary', () => {
  assert.deepEqual(incomeForFlat('2,400', '900'), { msr: 8000, tdsr: 6000, income: 8000 });
  assert.deepEqual(incomeForFlat('2.4k', '2,000'), { msr: 8000, tdsr: 8000, income: 8000 });
  assert.deepEqual(incomeForFlat('S$2,400', '2500'), { msr: 8000, tdsr: 8910, income: 8910 });
  assert.equal(incomeForFlat('2400', '2,000.01').income, 8001);
  assert.equal(incomeForFlat('2400.01', '0').income, 8001);
  assert.equal(incomeForFlat('2399.70', '0.00').income, 7999);
  for (const invalid of ['', '1,00', '-50', '0.001', '1e4', '9'.repeat(18)]) {
    assert.equal(incomeForFlat(invalid, '0').field, 'payment');
    assert.equal(incomeForFlat('2400', invalid).field, 'debt');
  }
  assert.equal(incomeForFlat('0', '0').field, 'payment');
  assert.equal(incomeForFlat('90071992547409.91', '0.01').field, 'debt');
});

test('visible FAQs exactly mirror FAQPage schema', () => {
  for (const slug of slugs) {
    const html = read(`insights/${slug}.html`);
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((match) => JSON.parse(match[1]));
    const faq = schemas.find((schema) => schema['@type'] === 'FAQPage');
    assert.ok(faq, `${slug} missing FAQPage`);
    for (const entry of faq.mainEntity) {
      assert.ok(html.includes(`<h3>${entry.name}</h3>`), `${slug} missing visible question: ${entry.name}`);
      assert.ok(html.includes(`<p>${entry.acceptedAnswer.text}</p>`), `${slug} missing visible answer: ${entry.name}`);
    }
  }
});

test('hub, calculator, sitemap and feeds discover the whole cluster', () => {
  const surfaces = [read('insights/index.html'), read('calculator/index.html'), read('sitemap.xml'), read('insights/feed.xml'), read('insights/feed.json')];
  for (const slug of slugs) {
    for (const surface of surfaces) assert.ok(surface.includes(slug), `${slug} missing from a discovery surface`);
  }
});

test('visible updated labels are derived from the datetime value', () => {
  const source = read('scripts/generate-hdb-loan-cluster.mjs');
  assert.doesNotMatch(source, /Updated Aug 26, 2026/);
  assert.match(source, /visibleDate\(modified\)/);
  const labelFor = (iso) => {
    const [year, month, day] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, month - 1, day)));
  };
  for (const slug of ['hdb-loan-eligibility-singapore', 'hfe-letter-singapore-guide', 'msr-vs-tdsr-singapore', 'hdb-loan-vs-bank-loan-singapore']) {
    const html = read(`insights/${slug}.html`);
    const time = html.match(/<time datetime="(\d{4}-\d{2}-\d{2})">([^<]+)<\/time>/);
    assert.ok(time, `${slug}: missing updated time`);
    assert.equal(time[2], `Updated ${labelFor(time[1])}`, slug);
  }
  const policy = read('insights/hdb-income-ceiling-2026-ndr-changes.html');
  const policyTime = policy.match(/<time datetime="(\d{4}-\d{2}-\d{2})">([^<]+)<\/time>/);
  assert.ok(policyTime, 'income ceiling: missing time');
  assert.equal(policyTime[2], labelFor(policyTime[1]), 'a published date that is also the modified date stays unprefixed');
});

// 19 Oct 2026 report: the HFE guide became the top organic landing page (8
// sessions in 28 days) with no way to reach Joe inside the article. A WhatsApp
// CTA now sits in the body, after the processing-time section (JOE-345).
test('the HFE guide asks readers to contact Joe mid-article', () => {
  const html = read('insights/hfe-letter-singapore-guide.html');
  const body = html.slice(html.indexOf('<section class="article-body"'));
  const cta = body.indexOf('<div class="article-cta">');
  assert.ok(cta > body.indexOf('>HFE processing and waiting time</h2>'), 'CTA should follow the processing-time section');
  assert.ok(cta < body.indexOf('>How to view your HFE letter</h2>'), 'CTA should sit mid-article, not at the end');
  assert.match(body.slice(cta, cta + 800), /href="https:\/\/wa\.me\/6581881488\?text=[^"]+"/);
});

// 7 Sep 2026 audit: the cluster earned 103 impressions ("hdb mortgage loan",
// "hdb bank loan interest rate", "hdb bank loan singapore") at positions 73-87
// while every inbound link came from inside the cluster itself. These pin the
// outside-in links and the sections that answer those three queries.
test('the HDB-vs-bank guide answers the bank-rate and mortgage queries it ranks for', () => {
  const html = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  assert.match(html, /<h2[^>]*>HDB bank loan interest rate: how bank packages are priced<\/h2>/);
  assert.match(html, /<h2[^>]*>HDB mortgage loan: which loans an HDB flat can take<\/h2>/);
  assert.match(html, /<h2[^>]*>Bank loan for an HDB flat: what the bank will ask for<\/h2>/);
  assert.match(html, /<h3>Does the 30% MSR apply to a bank loan for an HDB flat\?<\/h3>/);
  assert.match(html, /<h3>What is the bank loan interest rate for an HDB flat\?<\/h3>/);
  assert.match(html, /"dateModified": "2027-01-01"/);
});

test('the refinancing example compares interest and fees for the same 24 months on both pages', async () => {
  const { repaymentEstimate } = await import('../assets/decision-calculations.mjs');
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const calculator = read('calculator/index.html');
  const section = guide.split('<h2 id="hdb-refinancing-costs">')[1].split('<h2')[0];
  assert.match(section, /hypothetical rates/);
  const description = calculator.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.match(description, /Compare monthly repayments and fees/);
  assert.ok(calculator.includes(`property="og:description" content="${description}"`));
  assert.ok(calculator.includes(`name="twitter:description" content="${description}"`));
  assert.ok(calculator.includes(`"description": "${description}"`));
  assert.match(section, /\$300,000 with 20 years left/);
  assert.match(section, /href="https:\/\/www\.moneysense\.gov\.sg\/how-home-loans-work\/"/);
  assert.match(section, /href="\/calculator\/#repaymentPanel"/);
  assert.ok(guide.includes('href="#hdb-refinancing-costs"'));
  assert.ok(calculator.includes('href="/insights/hdb-loan-vs-bank-loan-singapore.html#hdb-refinancing-costs"'));
  assert.match(calculator, /<select id="compareYears" aria-describedby="feeComparisonHelp">/);
  assert.match(section, /<strong>Compare fees<\/strong>/);
  assert.match(calculator, /id="showQuoteFees"[^>]+>Compare fees<\/button>/);
  const fields = calculator.split('<details id="feeComparison" hidden>')[1].split('</details>')[0];
  for (const id of ['firstFees', 'secondFees']) {
    assert.ok(fields.includes(`for="${id}"`));
    assert.ok(fields.includes(`id="${id}" type="text" inputmode="decimal" autocomplete="off"`));
    assert.ok(!calculator.split('<form id="repaymentForm"')[1].split('</form>')[0].includes(id));
  }
  assert.match(fields, /id="quoteCosts" hidden/);
  assert.ok(section.includes(calculator.match(/<details id="feeComparison" hidden>\s*<summary>(.*?)<\/summary>/)[1]));
  const money = cents => '$' + (cents / 100).toLocaleString('en-SG', { minimumFractionDigits: 2 });
  for (const [rate, interest, fees] of [[3, 1735779, 0], [2.5, 1443673, 500], [2.25, 1298008, 2200]]) {
    const loan = repaymentEstimate({ principal: 300000, years: 20, annualRatePercent: rate });
    assert.equal(loan.paymentCents * 24 + loan.schedule[1].balanceCents - loan.principalCents, interest);
    assert.ok(section.includes(`${rate}%</th><td>${money(interest + fees * 100)}</td><td>${money(interest)}</td><td>$${fees.toLocaleString('en-SG')}</td>`));
  }
  const saving = 1443673 - 1298008;
  const [first, second] = [2.5, 2.25].map(annualRatePercent => repaymentEstimate({
    principal: 300000, years: 20, annualRatePercent,
  }).cumulativeInterestCents);
  const savings = first.map((interest, i) => interest - second[i]);
  assert.equal(savings.findIndex(value => value >= 100000) + 1, 17);
  assert.ok(savings.slice(0, 24).every(value => value < 170000));
  assert.match(section, /\$500 repricing fee.*refinancing costs \$1,500.*17 months to recover/);
  for (const value of [savings[15], savings[16], savings[23] - 100000]) assert.ok(section.includes(money(value)));
  for (const value of [money(saving), '$1,700', money((2200 - 500) * 100 - saving)]) {
    assert.ok(section.includes(value));
    assert.ok(calculator.includes('S' + value));
  }
});

// 30 Oct 2026 rewrite (JOE-470): the top query is "hdb bank loan interest
// rate", so the page quotes dated rates. Only figures a bank publishes on
// its own site may appear, each next to that bank's URL and a check date, and
// the SORA level must carry its MAS value date. No aggregator or broker rates.
test('the HDB-vs-bank guide quotes dated, primary-source rates and worked numbers', () => {
  const html = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /HDB Loan vs Bank Loan Interest Rate/);
  assert.match(html, /<h1 id="article-title">HDB loan vs bank loan for a resale flat<\/h1>/);
  assert.match(html, /<h2[^>]*>HDB bank loan interest rates \(checked 1 Jan 2027\)<\/h2>/);

  assert.doesNotMatch(html, /bank loan interest rates today|now advertise|1.97% today|SORA is 1.27% now/i);
  // Figures from the 30 Oct 2026 check must not survive a refresh.
  assert.doesNotMatch(html, /1\.2748%|1\.9748%|\$1,901\.83|\$25,850|\$43,742|\$136,568|\$10,492|about 1\.97%|October 2026 rates/);
  assert.match(html, /The bank examples use terms checked on 1 Jan 2027/);
  assert.match(html, /HDB charges 2\.6% a year from 1 January to 31 March 2027/);
  assert.doesNotMatch(html, /HDB loan vs bank loan in 2026|in December 2026|1\.5525%|2\.2525%|\$1,963\.15|\$2,024\.12/);
  const rates = html.match(/<table aria-label="HDB loan rate and bank-published HDB flat loan rates, checked 1 Jan 2027"[\s\S]*?<\/table>/)?.[0];
  assert.ok(rates, 'missing the dated rates table');
  assert.match(rates, /href="https:\/\/www\.hdb\.gov\.sg\/managing-my-home\/finances\/loan-matters\/interest-rate"[^>]*>HDB housing loan<\/a><\/td><td>2\.60%/);
  assert.match(rates, /href="https:\/\/www\.dbs\.com\.sg\/[^"]+"[^>]*>DBS[^<]*<\/a><\/td><td>1\.88% in years 1 to 3/);
  assert.match(rates, /href="https:\/\/www\.uob\.com\.sg\/[^"]+"[^>]*>UOB[^<]*<\/a><\/td><td>SORA \+ 0\.70%/);
  for (const link of rates.matchAll(/href="https:\/\/([^/"]+)\//g)) {
    assert.match(link[1], /^www\.(?:hdb\.gov\.sg|dbs\.com\.sg|uob\.com\.sg)$/, `rates table cites a non-primary source: ${link[1]}`);
  }
  assert.doesNotMatch(html, /moneysmart|singsaver|roshi|propertyguru|dollarback|smartcalculator/i, 'no aggregator rates');
  assert.match(html, /1\.5656%<\/strong> for 30 Dec 2026, published by the <a href="https:\/\/eservices\.mas\.gov\.sg\/statistics\/dir\/DomesticInterestRates\.aspx"/);

  // Worked example: $450,000 over 25 years, standard amortisation.
  for (const figure of ['$2,041.51', '$1,881.16', '$1,966.07', '$1,986.83', '$2,027.10', '$2,133.95', '$2,375.27', 'About $7,114', 'About $7,918']) {
    assert.ok(html.includes(figure), `missing worked figure ${figure}`);
  }
  const pmt = (loan, pct, years) => { const r = pct / 1200; return loan * r / (1 - (1 + r) ** -(years * 12)); };
  assert.equal(pmt(450000, 2.6, 25).toFixed(2), '2041.51');
  assert.equal(pmt(450000, 1.88, 25).toFixed(2), '1881.16');
  assert.equal(pmt(450000, 1.5656 + 0.7, 25).toFixed(2), '1966.07');
  assert.equal(pmt(450000, 3, 25).toFixed(2), '2133.95');
  assert.equal(pmt(450000, 4, 25).toFixed(2), '2375.27');
  // Income needed is rounded up: the smallest whole-dollar income whose 30% covers the instalment.
  assert.equal(Math.ceil(pmt(450000, 3, 25) / 0.3), 7114);
  assert.equal(Math.ceil(pmt(450000, 4, 25) / 0.3), 7918);
  assert.match(html, /once SORA is above 1\.60%/);
  assert.match(html, /75% if the tenure is 25 years or less and the loan ends by age 65\. Otherwise 55%/);
});

test('the dated quick answer and SORA thresholds match the calculator for each loan period', () => {
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const { HDB, UOB } = JSON.parse(guide.match(/id="loan-options" data-packages='([^']+)'/)[1]);
  const anchor = '3-month-sora-since-2024-and-when-a-sora-loan-costs-more-than';
  const heading = 'When does a SORA rate exceed the HDB loan rate?';
  assert.ok(guide.includes(`href="#${anchor}">${heading}</a>`));
  const section = guide.split(`<h2 id="${anchor}">${heading}</h2>`)[1].split('<h2')[0];
  const answer = guide.split('<strong>How do the interest rates compare?</strong>')[1].split('</div>')[0];
  const sora = 1.5656;
  assert.ok(answer.includes(`${UOB.rates[1]}% using 3-month compounded SORA of ${sora}% on 30 Dec 2026`));
  assert.ok(answer.includes('href="#bank-loan-rates-today"'));
  const rate = HDB.rates[1];
  for (const [year, period, spread] of [[1, 'Years 1 and 2', 0.7], [3, 'Year 3', 0.8], [4, 'Year 4 onwards', 1]]) {
    assert.equal(UOB.rates[year], Number((sora + spread).toFixed(4)));
    assert.ok(section.includes(`<strong>${period}.</strong> A spread of ${spread.toFixed(2)} point matches ${rate.toFixed(2)}% when SORA is ${(rate - spread).toFixed(2)}%.`));
  }
  assert.match(section, /assume the HDB rate stays at 2\.60%/);
  assert.match(section, /total cost also depends on earlier payments, fees and how long you keep the loan/);
});

test('the phone-sized comparison and later instalments follow each dated rate change', () => {
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const initial = guide.match(/<table class="loan-snapshot resale-compare" role="table">[\s\S]*?<\/table>/)?.[0];
  assert.ok(initial?.includes('Monthly payments on a $450,000 loan over 25 years'));
  assert.match(initial, /Month 1<\/th>.*Month 37<\/th>/);
  assert.ok(guide.indexOf(initial) < guide.indexOf('Compare two home loan rates'));
  assert.ok(guide.indexOf('Compare two home loan rates') < guide.indexOf('HDB loan rate and bank-published'));
  assert.match(guide, /href="\/calculator\/#resaleCashPanel"/);
  assert.match(guide, /option fee and exercise fee are paid in cash/);
  assert.match(guide, /Monetary Authority of Singapore<\/a> on 31 Dec 2026/);
  assert.doesNotMatch(guide, /1\.78%|1\.4982%|2\.1982%|\$1,859\.52|\$1,951\.06|\$14,088|\$5,746|\$138,106|\$151,602/);
  assert.doesNotMatch(guide, /1\.5105%|2\.2105%|\$1,953\.80|\$1,974\.48|\$2,014\.59|\$5,484|\$152,436|0\.0895 percentage/);
  const money = (n, cents = false) => '$' + n.toLocaleString('en-SG', {
    minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
  });
  const worked = guide.match(/<table aria-label="Monthly instalments and interest[^]*?<\/table>/)?.[0];
  const rows = [...worked.matchAll(/<tr><td>(.*?)<\/tr>/g)].map(m => m[1]);
  assert.equal(rows.length, 3);
  const sora = 1.5656;
  const cases = [
    ['HDB', [[1, 2.60]]],
    ['DBS', [[1, 1.88], [37, 2.20], [61, 2.40]]],
    ['UOB', [[1, sora + 0.70], [25, sora + 0.80], [37, sora + 1.00]]],
  ];
  const starts = [...initial.matchAll(/<tr role="row">\s*<th scope="row" role="rowheader" data-label="Lender">([\s\S]*?)<\/tr>/g)].map(m => m[1]);
  assert.equal(starts.length, cases.length);
  let basePayment, baseInterest;
  for (const [index, [name, stages]] of cases.entries()) {
    let balance = 450000, interest = 0, monthly, rate;
    assert.ok(starts[index].includes('>' + name + '</a>'));
    assert.ok(rows[index].startsWith(name));
    for (let month = 1; month <= 300; month++) {
      const reset = stages.find(([first]) => month === first);
      if (reset) {
        rate = reset[1] / 1200;
        const discount = Array.from({length: 301 - month}, (_, i) => (1 + rate) ** -(i + 1));
        monthly = balance / discount.reduce((a, b) => a + b, 0);
        assert.ok(rows[index].includes(money(monthly, true)), name + ' month ' + month);
        if (name === 'UOB' && month === 37) {
          // A half-point increase in the benchmark starts after three full years.
          const scenario = guide.match(/<p><strong>What if SORA rises in year four\?<\/strong>(.*?)<\/p>/)?.[1];
          const newRate = (reset[1] + 0.5) / 1200;
          const factor = discount.reduce((sum, _, i) => sum + (1 + newRate) ** -(i + 1), 0);
          for (const value of [money(monthly, true), money(balance / factor, true), '2.0656%', '3.0656%', '22 years left']) {
            assert.ok(scenario?.includes(value), value);
          }
        }
        if (month === 1) {
          assert.ok(starts[index].includes(reset[1].toFixed(name === 'UOB' ? 4 : 2) + '%'));
          assert.ok(starts[index].includes(money(monthly, true)));
          // Compare the displayed first instalments to the cent. Interest below uses full precision.
          const cents = Math.round(monthly * 100);
          if (index === 0) basePayment = cents;
          else assert.ok(guide.includes(money((basePayment - cents) / 100, true)));
        }
      }
      if (month === 37) {
        assert.ok(starts[index].includes('<b data-later>' + money(monthly, true) + '</b>'));
        assert.ok(starts[index].includes((rate * 1200).toFixed(name === 'UOB' ? 4 : 2) + '% p.a.'));
      }
      interest += balance * rate;
      balance += balance * rate - monthly;
      if (month === 36 || month === 60) assert.ok(rows[index].includes(money(interest)));
      if (month === 60) {
        if (index === 0) baseInterest = interest;
        else assert.ok(guide.includes(money(baseInterest - interest)));
      }
    }
    assert.ok(Math.abs(balance) < 0.01);
    assert.ok(guide.includes(money(interest)));
  }
});

test('the guide compares the same balance and term and respects each published minimum', () => {
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const packages = JSON.parse(guide.match(/id="loan-options" data-packages='([^']+)' hidden/)[1]);
  const compare = (amount, years) => compareInstalments(packages, amount, years);
  const example = compare(300000, 20);
  assert.deepEqual(example.rows, {
    HDB: ['$1,604.36', '$1,604.36'],
    DBS: ['$1,500.66', '$1,539.76'],
    UOB: ['$1,555.67', '$1,593.89'],
  });
  assert.match(example.interest, /\$8,319 less with DBS and \$2,830 less with UOB before fees/);
  assert.deepEqual(compare(250000, 5).rows.UOB, ['$4,411.05', '$4,426.89']);
  const below = compare(249999.99, 25);
  assert.ok(below.caption.includes('$249,999.99'));
  assert.deepEqual(Object.keys(below.rows), ['HDB', 'DBS']);
  assert.ok(!below.interest.includes('UOB'));
  assert.equal(below.excluded, 'UOB requires at least $250,000.');
  assert.ok(compare(100000, 25).rows.DBS);
  const hdb = compare(99999.99, 12);
  assert.deepEqual(hdb.rows, { HDB: ['$809.15', '$809.15'] });
  assert.equal(hdb.interest, '');
  assert.equal(hdb.excluded, 'DBS requires at least $100,000. UOB requires at least $250,000.');
  for (const amount of [NaN, null, -1, 0, 0.99, 100000000.01, Infinity]) assert.equal(compare(amount, 25), null);
  for (const term of [NaN, 0, 4, 24.5, 26]) assert.equal(compare(300000, term), null);
});

test('resale cash answer covers a lower valuation and the full price before fees', () => {
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  const section = guide.split('<h2 id="bank-loan-for-hdb-resale">')[1]?.split('<h2')[0];
  assert.equal(guide.match(/href="#bank-loan-for-hdb-resale"/g)?.length, 2, 'quick answer and contents both link to the cash example');
  assert.ok(section);
  const price = 600000, value = 580000;
  const gap = price - value, loan = value * 0.75, cash = value * 0.05 + gap;
  for (const amount of [price, value, price * 0.05, loan, gap, value * 0.05, cash, price - loan - cash]) {
    assert.ok(section.includes('$' + amount.toLocaleString('en-SG')), String(amount));
  }
  assert.match(section, /before fees and duties/);
  assert.match(section, /deposit counts towards the price/);
  assert.match(section, /href="\/calculator\/#resaleCashPanel"/);
  assert.match(section, /href="https:\/\/www\.hdb\.gov\.sg\/[^"]+credit-to-finance-a-flat-purchase"/);
  const faq = [...guide.matchAll(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/g)]
    .map(match => JSON.parse(match[1])).find(item => item['@type'] === 'FAQPage');
  const answer = faq.mainEntity.find(item => item.name.startsWith('How much cash is required')).acceptedAnswer.text;
  assert.ok(answer.includes('$49,000') && answer.includes('$580,000') && guide.includes(answer));
});

test('wide loan comparisons accept arrow keys without intercepting links or browser shortcuts', () => {
  const guide = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  assert.equal((guide.match(/class="[^"]*loan-terms" role="region" aria-label="[^"]+" tabindex="0"/g) || []).length, 4);
  const source = guide.match(/<script data-jt-loan-tables>([\s\S]*?)<\/script>/)[1];
  const region = new EventTarget();
  Object.assign(region, {scrollLeft: 0, clientWidth: 300, scrollWidth: 650});
  runInNewContext(source, {document: {querySelectorAll: selector => {
    assert.equal(selector, '.loan-terms');
    return [region];
  }}});
  function dispatch(key, options) {
    const e = Object.assign(new Event('keydown', {cancelable: true}), {key, ...options});
    region.dispatchEvent(e);
    return e.defaultPrevented;
  }
  assert.equal(dispatch('ArrowRight'), true);
  assert.equal(region.scrollLeft, 150);
  for (const option of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) assert.equal(dispatch('ArrowLeft', {[option]: true}), false);
  assert.equal(dispatch('ArrowUp'), false);
  assert.equal(dispatch('ArrowLeft'), true);
  assert.equal(region.scrollLeft, 0);
  region.clientWidth = 650;
  assert.equal(dispatch('ArrowRight'), false);
});

test('loan guides carry at most two tracked CTAs', () => {
  for (const slug of ['hdb-loan-vs-bank-loan-singapore', 'hfe-letter-singapore-guide']) {
    const html = read(`insights/${slug}.html`);
    const body = html.slice(html.indexOf('<section class="article-body"'), html.indexOf('</article>'));
    const ctas = body.split('<div class="article-cta">').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('\n</div>')));
    assert.equal(ctas.length, 2, `${slug}: expected 2 CTAs`);
    for (const cta of ctas) {
      for (const link of cta.matchAll(/<a [^>]*>/g)) {
        assert.match(link[0], /data-cta-location="insights_[a-z0-9_]+"/, `${slug}: untracked CTA link ${link[0]}`);
        assert.match(link[0], /data-lead-type="hdb_buyer"/);
        if (/wa\.me/.test(link[0])) assert.doesNotMatch(decodeURIComponent(link[0].match(/\?text=([^"]+)/)[1]), /[\d$]/, 'WhatsApp text must carry no figures');
      }
    }
  }
  const hfe = read('scripts/generate-hdb-loan-cluster.mjs').match(/slug: 'hfe-letter-singapore-guide',\n[^\n]*\n\s*modified: '([^']+)'/)[1];
  assert.equal(hfe, '2026-10-09', 'adding CTAs must not bump the HFE guide date');
});

test('every calculator and the hub link into the financing cluster from outside it', () => {
  for (const page of ['bto-calculator', 'renovation-loan-calculator', 'stamp-duty-calculator']) {
    const html = read(`${page}/index.html`);
    assert.match(html, /<section class="calc-faq" aria-labelledby="calc-questions">\s*<h2 id="calc-questions">Common questions<\/h2>/, page);
    if (page !== 'bto-calculator') {
      assert.match(html, /<section class="calc-disclaimer" aria-label="[^"]+">/, page);
    }
    const block = html.match(/<section class="calc-faq calc-plan" aria-labelledby="plan-financing-title">[\s\S]*?<\/section>/)?.[0];
    assert.ok(block, `${page}: missing "Plan the financing" block`);
    assert.match(block, /<h2 id="plan-financing-title">Plan the financing<\/h2>/);
    const links = [...block.matchAll(/href="\/insights\/([a-z0-9-]+)\.html"/g)].map((m) => m[1]);
    assert.ok(links.length >= 4, `${page}: only ${links.length} cluster links`);
    assert.ok(links.includes('hdb-loan-vs-bank-loan-singapore'), `${page}: must link the HDB-vs-bank guide`);
  }
  const hub = read('insights/index.html');
  const guide = hub.match(/<section class="blog-guide" id="hdb-financing"[\s\S]*?<\/section>/)?.[0];
  assert.ok(guide, 'hub missing the #hdb-financing reading path');
  assert.equal((guide.match(/<li>/g) || []).length, 8);
  for (const slug of [...slugs.filter((s) => s !== 'hdb-income-ceiling-2026-ndr-changes'), 'hdb-downpayment-cash-cpf-grants', 'use-cpf-buy-hdb-flat-singapore', 'enhanced-cpf-housing-grant-singapore', 'hdb-resale-grants-singapore']) {
    assert.ok(guide.includes(`href="/insights/${slug}.html"`), `reading path missing ${slug}`);
  }
});

// Condo district pages went live 1 Sep 2026 with a single inbound path (the
// /condo-prices/ hub). This mirrors the financing reading path: every live
// district page is linked from the insights hub, grouped by region.
test('the insights hub links every live condo district page', () => {
  const hub = read('insights/index.html');
  const section = hub.match(/<section class="blog-guide blog-districts" id="condo-districts"[\s\S]*?<\/section>/)?.[0];
  assert.ok(section, 'hub missing the #condo-districts cluster');
  const live = fs.readdirSync(path.join(ROOT, 'condo-prices')).filter((name) => /^d\d\d$/.test(name));
  assert.ok(live.length >= 20, `only ${live.length} district pages found`);
  for (const dir of live) assert.ok(section.includes(`href="/condo-prices/${dir}/"`), `hub cluster missing ${dir}`);
  const linked = [...section.matchAll(/href="\/condo-prices\/(d\d\d)\/"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(linked)].sort(), live.sort(), 'hub links a district that has no page');
  assert.match(section, /href="\/condo-prices\/"/);
});


test('loan comparison gives a dated rate answer and qualifies its cash example', () => {
  const html = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  assert.match(html, /1 January to 31 March 2027/);
  assert.doesNotMatch(html, /Jul–Sep 2026|1 July to 30 September 2026|1 October to 31 December 2026/);
  assert.match(html, /both a \$600,000 purchase price and a \$600,000 valuation/);
  assert.match(html, /5% of the lower of purchase price and valuation/);
  assert.match(html, /role="region" aria-label="Scrollable HDB and bank loan comparison" tabindex="0"/);
  assert.match(html, /fixed-rate end date and lock-in end date separately/);
  assert.ok(html.indexOf('>HDB bank loan interest rate:') < html.indexOf('>When an HDB loan may fit better<'));
});

test('calculator and bank-loan guide state the MAS stress-test rate the same way (JOE-470)', () => {
  // MAS, Calculating TDSR (checked 30 Oct 2026): "The higher of a 4% floor or
  // the thereafter interest rate." Both pages cite that page, so both must
  // use the thereafter rate, not the package's highest rate.
  const calculator = read('calculator/index.html');
  const article = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  assert.match(calculator, /4% or the package(?:'|&#39;)s thereafter rate, whichever is higher/);
  assert.match(article, /higher of 4% or (?:the package|your package)(?:'|&#39;)s thereafter rate/i);
  for (const [name, html] of [['calculator', calculator], ['article', article]]) {
    assert.doesNotMatch(html, /highest rate in (?:the|your) package|package(?:'|&#39;)s highest rate/i, `${name} uses non-MAS stress-test wording`);
  }
});

test('the bank rates table has a stable anchor the calculator links to (JOE-470)', () => {
  const article = read('insights/hdb-loan-vs-bank-loan-singapore.html');
  assert.match(article, /<h2 id="bank-loan-rates-today">HDB bank loan interest rates/);
  assert.match(read('calculator/index.html'), /href="\/insights\/hdb-loan-vs-bank-loan-singapore\.html#bank-loan-rates-today"/);
});

test('the calculator and loan guide quote the same HDB rate quarter from the matching CPF release', () => {
  const quarter = /2\.6%[^<.]{0,40}?(?:for|from) (\d{1,2} [A-Z][a-z]+(?: \d{4})?(?: to |–)\d{1,2} [A-Z][a-z]+ \d{4})/g;
  const periods = (html) => new Set([...html.matchAll(quarter)].map((m) => m[1].replace('–', ' to ')));
  const article = periods(read('insights/hdb-loan-vs-bank-loan-singapore.html'));
  const calculator = periods(read('calculator/index.html'));
  assert.equal(article.size, 1, `loan guide quotes several HDB rate periods: ${[...article]}`);
  assert.deepEqual([...calculator], [...article], 'calculator and loan guide disagree on the HDB rate period');
  const calc = read('calculator/index.html');
  assert.doesNotMatch(calc, /government-extends-4-per-cent-interest-rate-floor/, 'calculator still cites the superseded CPF release');
  assert.match(calc, /cpf-interest-rates-from-1-january-to-31-march-2027/);
});
