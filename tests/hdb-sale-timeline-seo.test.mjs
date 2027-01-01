import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const ARTICLE = 'insights/how-long-to-sell-hdb-singapore-2026.html';
const URL = `https://joetay.com/${ARTICLE}`;
const html = read(ARTICLE);
const visible = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
  .map(match => JSON.parse(match[1]));

test('selling timeline keeps its canonical URL and separates marketing from HDB completion', () => {
  assert.ok(html.includes(`<link rel="canonical" href="${URL}">`));
  assert.equal((visible.match(/<h1\b/g) || []).length, 1);
  assert.match(visible, /about 8 weeks after acceptance of the resale application/);
  assert.match(visible, /variable marketing period, not an HDB processing deadline/);
  assert.match(visible, /Submission is not acceptance, and acceptance is not final approval/);
  assert.doesNotMatch(visible, /4–8 weeks from listing|3–4 months from|21st day|bank pays|10 working days|resets the algorithm|2–3× longer/);
});

test('OTP guidance distinguishes the fee cap, option deadline and application window', () => {
  assert.match(visible, /Option Fee is S\$1–S\$1,000/);
  assert.match(visible, /no more than S\$5,000/);
  assert.match(visible, /Neither fee can be zero/);
  assert.match(visible, /21 calendar days after the Option Date/);
  assert.match(visible, /expires at <strong>4pm<\/strong>/);
  assert.match(visible, /Request for Value by the next working day after the Option Date/);
  assert.match(visible, /Once one party submits, the other must submit within <strong>7 calendar days/);
  assert.match(visible, /not a blanket seven-day deadline measured from exercising the option/);
  assert.match(visible, /buyer's agreement and HDB's approval/);
});

test('FAQ schema has exactly matching visible native disclosure answers', () => {
  const faqs = schemas.filter(schema => schema['@type'] === 'FAQPage');
  assert.equal(faqs.length, 1);
  assert.equal(faqs[0].mainEntity.length, 4);
  for (const item of faqs[0].mainEntity) {
    assert.ok(visible.includes(`<summary>${item.name}</summary><p>${item.acceptedAnswer.text}</p>`), item.name);
  }
  assert.equal((visible.match(/<details class="timeline-faq">/g) || []).length, 4);
  assert.match(html, /\.timeline-faq summary:focus-visible/);
});

test('guide has working section anchors, official sources and relevant internal links', () => {
  for (const id of ['sale-stages', 'hdb-option-fee', 'resale-application', 'moving-checklist', 'timeline-faq']) {
    assert.ok(visible.includes(`href="#${id}"`));
    assert.equal((visible.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1);
  }
  for (const suffix of ['resale-flat-completion', 'resale-flat-application/application-process', 'resale-flat-application/approval-of-application', 'resale-flat-application/request-for-temporary-extension-of-stay']) {
    assert.ok(visible.includes(`https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/${suffix}`));
  }
  assert.ok(visible.includes('https://www.hdb.gov.sg/e-resale/valuation-request'));
  for (const target of ['/calculator/', '/stamp-duty-calculator/', '/neighbour-prices/', '/insights/property-agent-commission-singapore.html']) {
    assert.ok(visible.includes(`href="${target}"`));
  }
});

test('article, discovery card and feeds agree without changing the original publication date', () => {
  const article = schemas.find(schema => schema['@type'] === 'Article');
  const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.equal(article.datePublished, '2026-04-21');
  assert.equal(article.dateModified, '2026-11-16');
  assert.equal(article.description, description);
  assert.ok(visible.includes('<time datetime="2026-11-16">Updated Nov 16, 2026</time>'));
  for (const key of ['og:description', 'twitter:description']) assert.ok(html.includes(`="${key}" content="${description}"`));
  assert.ok(read('insights/index.html').includes(description));
  const item = JSON.parse(read('insights/feed.json')).items.find(item => item.url === URL);
  assert.equal(item.summary, description);
  assert.equal(item.content_text, description);
  assert.equal(item.date_published, '2026-04-21T00:00:00+08:00');
  assert.equal(item.date_modified, '2026-11-16T00:00:00+08:00');
  const entry = [...read('insights/feed.xml').matchAll(/<entry>([\s\S]*?)<\/entry>/g)].find(match => match[1].includes(URL))[1];
  assert.ok(entry.includes(`<summary type="text">${description}</summary>`));
  assert.ok(entry.includes('<updated>2026-11-16T00:00:00+08:00</updated>'));
});

test('glossary OTP definition matches its schema and links to the fee explanation', () => {
  const glossary = read('glossary/index.html');
  const term = JSON.parse(glossary.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/)[1]);
  const otp = term.hasDefinedTerm.find(item => item.name === 'OTP');
  const definition = glossary.match(/<div class="g-term" id="otp">([\s\S]*?)<\/div>/)[1];
  assert.ok(definition.includes(otp.description));
  assert.ok(definition.includes(`href="/${ARTICLE}#hdb-option-fee"`));
});

// The step-by-step selling guide (JOE-469) covers process and costs; the
// timeline article keeps the week-by-week detail. Each links the other.
const GUIDE = 'insights/how-to-sell-hdb-flat-singapore.html';
const GUIDE_URL = `https://joetay.com/${GUIDE}`;

test('how-to-sell guide exists with breadcrumb, FAQ parity and Joe as author', () => {
  const guide = read(GUIDE);
  const guideVisible = guide.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const guideSchemas = [...guide.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.ok(guide.includes(`<link rel="canonical" href="${GUIDE_URL}">`));
  assert.equal((guideVisible.match(/<h1\b/g) || []).length, 1);
  const article = guideSchemas.find(schema => schema['@type'] === 'Article');
  assert.equal(article.author['@id'], 'https://joetay.com/about-joe/#joe-tay');
  assert.equal(article.publisher['@id'], 'https://joetay.com/#agent');
  assert.equal(article.author.jobTitle, undefined);
  assert.equal(article.mainEntityOfPage, GUIDE_URL);
  const crumbs = guideSchemas.find(schema => schema['@type'] === 'BreadcrumbList');
  assert.equal(crumbs.itemListElement.at(-1).item, GUIDE_URL);
  const faqs = guideSchemas.filter(schema => schema['@type'] === 'FAQPage');
  assert.equal(faqs.length, 1);
  for (const item of faqs[0].mainEntity) {
    assert.ok(guideVisible.includes(`<summary>${item.name}</summary><p>${item.acceptedAnswer.text}</p>`), item.name);
  }
  assert.match(guideVisible, /Joe Tay<\/a><\/strong> · CEA R009618D<\/div>/);
  assert.doesNotMatch(guide, /500\+|16\+ y|\$200M|\$8M|jobTitle/);
});

test('how-to-sell guide cites official sources and reconciles its worked example', () => {
  const guide = read(GUIDE);
  for (const source of [
    'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/eligibility',
    'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/intent-to-sell',
    'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/option-to-purchase',
    'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-application/application-process',
    'https://www.hdb.gov.sg/e-resale/valuation-request',
    'https://www.cpf.gov.sg/member/infohub/educational-resources/sales-proceeds-after-selling-your-home',
    'https://www.cea.gov.sg/consumers/engaging-a-property-agent/buying-or-selling/',
  ]) assert.ok(guide.includes(`href="${source}"`), source);
  assert.match(guide, /Illustrative figures only, not a quote, a valuation or a client result/);
  // HDB's conveyancing scale on $600,000, rounded up to the dollar.
  const legal = Math.ceil((300 * 6.75 + 300 * 5.4 + 5400 * 4.5) / 100);
  assert.equal(legal, 280);
  // Same inputs as the worked example on the MOP guide ($200,000 CPF refund).
  const cash = 600000 - 150000 - 200000;
  assert.ok(guide.includes(`<td>$${cash.toLocaleString('en-SG')}</td>`));
  const left = cash - 12000 - 1080 - legal - 59.95 - 80;
  assert.ok(guide.includes(`<td>$${left.toLocaleString('en-SG', { minimumFractionDigits: 2 })}</td>`));
  const afterDeposit = left - 5000;
  assert.ok(guide.includes(`<td>$${afterDeposit.toLocaleString('en-SG', { minimumFractionDigits: 2 })}</td>`));
  // Swapping HDB's fees for the MOP guide's $2,500 private-solicitor budget
  // reproduces that guide's total, so the two pages do not contradict.
  const mop = read('insights/selling-hdb-after-mop-singapore.html');
  const privateFirm = cash - 12000 - 1080 - 2500 - 80;
  assert.equal(privateFirm, 234340);
  assert.ok(mop.includes(`$${privateFirm.toLocaleString('en-SG')}`));
  assert.ok(guide.includes(`leaves $${privateFirm.toLocaleString('en-SG')}, the figure that guide shows`));
  assert.ok(mop.includes('combined required CPF refund is $200,000'));
  assert.doesNotMatch(guide, /\$220,000|\$216,500/);
  // SSD is cited to IRAS (4-year holding period from 4 July 2025), not HDB.
  assert.match(guide, /<th scope="row">Seller's Stamp Duty<\/th><td>Not normally payable on an HDB resale after MOP[^<]*<a href="https:\/\/www\.iras\.gov\.sg\/[^"]*seller's-stamp-duty/);
  // CEA is cited only for "no fixed rate"; 2% is presented as Joe's quote.
  assert.match(guide, /CEA publishes no fixed rates or guidelines on commission amounts/);
  assert.doesNotMatch(guide, /CEA[^.]{0,80}2%/);
});

test('how-to-sell guide and the related seller pages link to each other', () => {
  const guide = read(GUIDE);
  for (const target of [
    `/${ARTICLE}`,
    '/insights/hdb-valuation-explained.html',
    '/insights/property-agent-commission-singapore.html',
    '/insights/selling-hdb-after-mop-singapore.html',
    '/insights/hfe-letter-singapore-guide.html',
    '/hdb-prices/',
    '/sell-hdb/singapore/',
  ]) assert.ok(guide.includes(`href="${target}"`), target);
  assert.ok(visible.includes(`<a href="/${GUIDE}">how to sell your HDB flat, step by step</a>`));
  for (const file of ['insights/hdb-valuation-explained.html', 'insights/property-agent-commission-singapore.html', 'sell-hdb/singapore/index.html']) {
    assert.ok(read(file).includes(`href="/${GUIDE}`), file);
  }
  for (const file of ['insights/index.html', 'insights/feed.xml', 'insights/feed.json', 'sitemap.xml', 'llms.txt']) {
    assert.ok(read(file).includes(GUIDE_URL.replace('https://joetay.com/insights/', '')), file);
  }
});

test('sellers can reach the applicable deadlines, fees, prices and cash estimate before the cover', () => {
  const mop = 'insights/selling-hdb-after-mop-singapore.html';
  for (const [file, targets, reviewed] of [
    [GUIDE, ['#intent-to-sell', '#grant-otp', '#selling-costs', `/${mop}#hdb-sale-proceeds-calculator`], '2026-12-27'],
    [mop, ['#hdb-sale-proceeds-calculator', '#step-1-confirm-mop-has-actually-cleared', '#step-2-work-out-your-net-proceeds-especially-cpf-refund', '/neighbour-prices/#block-search'], '2027-01-01'],
  ]) {
    const guide = read(file);
    const header = guide.split('<figure class="article-cover"')[0];
    const nav = header.match(/<nav class="seller-jumps" aria-label="[^"]+">([\s\S]*?)<\/nav>/)?.[1];
    assert.ok(nav, file);
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]), targets);
    for (const href of [...targets, '/buy/#hdb-option-calculator']) {
      const [page, id] = href.split('#');
      assert.ok(guide.includes(`href="${href}"`));
      const target = page ? read(page.slice(1) + (page.endsWith('/') ? 'index.html' : '')) : guide;
      assert.ok(target.includes(`id="${id}"`), href);
    }
    assert.ok(header.includes(reviewed));
    assert.ok(guide.includes(`"dateModified": "${reviewed}"`));
  }
  const guide = read(GUIDE);
  const registration = guide.split('<h2 id="intent-to-sell">')[1].split('<h2')[0];
  for (const fact of ['Singpass', 'free', '12 months', 'at least 7 days', 'preliminary', 'when you submit']) {
    assert.ok(registration.includes(fact), fact);
  }
  const application = guide.split('<h2 id="resale-application">')[1].split('<h2')[0];
  for (const fact of ['Clause 12', '7 calendar days of the first submission', '28 working days']) {
    assert.ok(application.includes(fact), fact);
  }
  assert.match(read(mop), /Fresh Start Housing Scheme it is 20 years/);
});

test('sellers can register with HDB and read the conditions without the date tool', () => {
  const dashboard = 'https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard';
  for (const file of [GUIDE, ARTICLE, 'insights/selling-hdb-after-mop-singapore.html']) {
    const html = read(file).split('<body')[1].replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    assert.ok(html.includes('href="' + dashboard + '"'), file);
    assert.match(html, /My Flat Dashboard<\/a>, choose <strong>I am a seller<\/strong> and sign in with Singpass/);
    if (file !== GUIDE) assert.ok(html.includes('href="/' + GUIDE + '#intent-to-sell"'));
  }
  const step = read(GUIDE).split('<h2 id="intent-to-sell">')[1].split('<h2')[0];
  assert.match(step, /An owner must register personally.*One owner can register for all co-owners/);
  assert.match(step, /at least 7 days.*HDB tells you the first date/);
  assert.match(step, /12 months.*grant the OTP and when you submit/);
  assert.match(step, /id="intent-dates"[^>]* hidden>/);
  assert.match(step, /src="\/assets\/intent-dates\.js" defer/);
  assert.match(step, /role="status" id="intent-result"/);
  assert.doesNotMatch(step, /<form\b/);
});

test('the seller date check counts forwards and backwards and never predicts HDB approval', () => {
  const input = () => ({
    type: 'date', value: '', validity: {},
    get valueAsNumber() { return Date.parse(this.value); },
    set valueAsNumber(n) {
      assert.ok(Number.isNaN(n));
      this.value = '';
      this.validity.badInput = false;
    },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, fn) { this[name] = fn; },
    focus() { this.focused = true; },
  });
  const start = input();
  const plan = input();
  const clear = input();
  const result = { dataset: {} };
  const fields = {
    'intent-dates': { hidden: true }, 'intent-registered': start, 'intent-option': plan,
    'intent-result': result, 'intent-clear': clear,
  };
  const source = read('assets/intent-dates.js');
  const run = () => vm.runInNewContext(source, { document: { getElementById: id => fields[id] } });
  plan.type = 'text';
  run();
  assert.equal(fields['intent-dates'].hidden, true);
  plan.type = 'date';
  run();
  assert.equal(fields['intent-dates'].hidden, false);
  assert.equal(clear.disabled, true);
  plan.value = '2027-01-05';
  plan.input();
  assert.match(result.textContent, /Register by 29 December 2026/);
  start.value = '2026-12-30';
  start.input();
  assert.match(result.textContent, /6 days.*too soon.*6 January 2027/);
  assert.equal(result.dataset.warning, 'true');
  plan.value = '2027-01-06';
  plan.input();
  assert.match(result.textContent, /7 days.*minimum.*resale application/);
  assert.equal(result.dataset.warning, 'false');
  plan.value = start.value;
  plan.input();
  assert.match(result.textContent, /0 days.*too soon/);
  plan.value = '2027-12-30';
  plan.input();
  assert.match(result.textContent, /365 days.*12 months.*Ask HDB/);
  start.value = '2028-02-23';
  start.input();
  assert.match(result.textContent, /before registration/);
  plan.value = '';
  plan.input();
  assert.match(result.textContent, /1 March 2028/);
  start.value = '';
  start.validity.badInput = true;
  start.keyup();
  assert.equal(start['aria-invalid'], 'true');
  assert.match(result.textContent, /complete date/);
  assert.equal(clear.disabled, false);
  clear.click();
  assert.equal(start['aria-invalid'], 'false');
  assert.equal(clear.disabled, true);
  plan.validity.badInput = true;
  plan.blur();
  assert.equal(plan['aria-invalid'], 'true');
  clear.click();
  assert.equal(plan['aria-invalid'], 'false');
  start.value = '2028-02-29';
  start.input();
  assert.equal(start['aria-invalid'], 'false');
  assert.match(result.textContent, /7 March 2028/);
  clear.click();
  assert.ok(clear.disabled && start.focused);
  assert.equal(start.value + plan.value, '');
  assert.match(result.textContent, /Enter either date/);
});

test('how-to-sell guide tables and FAQ stay legible on phones and in dark mode', () => {
  const guide = read(GUIDE);
  // The amount and its source share a cell. Labels can wrap on small screens.
  const tables = [...guide.matchAll(/<table aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 4);
  for (const [, label, table] of tables) {
    assert.equal(table.match(/<th scope="col">/g).length, 2, label);
    for (const [, row] of table.matchAll(/<tr><th scope="row">([\s\S]*?)<\/tr>/g)) {
      assert.equal(row.match(/<td>/g).length, 1, label);
      if (label === 'Costs of selling an HDB flat') assert.match(row, /href="https:\/\/www\.(hdb|cea|iras)\.gov\.sg\//);
    }
  }
  assert.equal(guide.match(/class="seller-fees"/g).length, 2);
  assert.match(guide, /table:not\(\.seller-fees\) td\{white-space:nowrap\}/);
  assert.doesNotMatch(guide, /\.table-wrap [^{}]*\{[^}]*min-width:/);
  assert.match(guide, /html\.jt-theme-dark \.sell-faq summary\{color:#f8fafc\}/);
  const css = read('insights/blog.css');
  assert.match(css, /html\.jt-theme-dark \.article-body :is\(th,td\)\{color:#e8ecf3/);
  assert.match(css, /html\.jt-theme-dark \.article-body th\{color:#a3adba;background:#0b1e3f\}/);
});

for (const [file, language] of [['sell-hdb/singapore/index.html', 'en-SG'], ['zh/sell-hdb/index.html', 'zh-Hans']]) {
  const seller = read(file);
  const body = seller.split('<body')[1].split('<!-- Final CTA')[0];
  const data = [...seller.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));

  test(`${language} seller guidance separates owner registration, option expiry and the two submission deadlines`, () => {
    const service = data.find(item => item['@type'] === 'Service');
    assert.match(service.description, /owner registers|屋主本人登记/);
    assert.doesNotMatch(body, /We register your Intent|我们会在建屋局转售平台|全程代办/);
    for (const pattern of [/owner must register personally|屋主也须亲自登记/, /12 months|12 个月/,
      /at least 7 days after registering|登记后至少要等 7 天/, /4pm, 21 calendar days|21 个日历日下午 4 点/,
      /Clause 12|第 12 条/, /7 calendar days of the first submission|一方提交后，另一方须在 7 个日历日内/,
      /8 weeks from acceptance|受理转售申请后，通常还需约 8 周/]) assert.match(body, pattern);
    for (const suffix of ['intent-to-sell', 'option-to-purchase', 'resale-flat-application/application-process-for-sale-of-flat', 'resale-flat-completion']) {
      assert.ok(body.includes(`href="https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/${suffix}"`));
    }
    for (const [url, target] of [['/buy/', 'hdb-option-calculator'], ['/insights/selling-hdb-after-mop-singapore.html', 'hdb-sale-proceeds-calculator']]) {
      assert.ok(body.includes(`href="${url}#${target}"`));
      assert.ok(read(url.slice(1) + (url.endsWith('/') ? 'index.html' : '')).includes(`id="${target}"`));
    }
  });

  test(`${language} seller FAQ matches all four visible answers and the source check date`, () => {
    const faq = data.filter(item => item['@type'] === 'FAQPage');
    assert.equal(faq.length, 1);
    assert.equal(faq[0].inLanguage, language);
    assert.ok(body.includes(`<time datetime="${faq[0].dateModified}">`));
    const cards = [...body.matchAll(/<div class="lp-objection" id="([^"]+)">\s*<h3>(.*?)<\/h3>\s*<p>(.*?)<\/p>/g)];
    assert.equal(cards.length, 4);
    assert.equal(new Set(cards.map(card => card[1])).size, 4);
    assert.deepEqual(faq[0].mainEntity, cards.map(([, , name, answer]) => ({
      '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text: answer.replace(/<[^>]+>/g, '') },
    })));
  });
}
