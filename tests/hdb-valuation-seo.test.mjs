import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { ANSWER_LINK_SCRIPT } from '../scripts/lib/article-toc.mjs';
import { summarise } from '../assets/block-estimate-core.mjs';
import { dollarCents } from '../assets/property-amount.mjs';

const ROOT = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, ROOT), 'utf8');
const ARTICLE = 'insights/hdb-valuation-explained.html';
const ARTICLE_URL = `https://joetay.com/${ARTICLE}`;
const html = read(ARTICLE);
const visible = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
  .map(match => JSON.parse(match[1]));
const text = value => value.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

test('valuation costs reflow at large text sizes without losing the table headers', () => {
  const page = read('valuation.html');
  const table = page.split('<div class="val-comparison">')[1]?.split('</div>')[0] || '';
  assert.match(table, /<table role="table" aria-labelledby="valuation-types-title">/);
  assert.match(table, /<thead role="rowgroup">/);
  assert.match(table, /<tbody role="rowgroup">/);
  assert.equal((table.match(/<tr role="row">/g) || []).length, 4);
  assert.equal((table.match(/<th scope="col" role="columnheader">/g) || []).length, 2);
  assert.equal((table.match(/<th scope="row" role="rowheader">/g) || []).length, 3);
  assert.equal((table.match(/<td role="cell">/g) || []).length, 3);
  assert.match(page, /@container valuation \(width < 21rem\)[\s\S]*?\.val-comparison :is\(tbody,tr,th,td\)\{display:block\}/);
  assert.match(page, /\.val-comparison thead\{[^}]*clip-path:inset\(50%\)/);
});

test('the valuation comparison distinguishes the seller estimate from the official buyer fee', () => {
  const page = read('valuation.html');
  const guide = page.split('id="valuation-types"')[1].split('</section>')[0];
  const rows = [...guide.matchAll(/<tr role="row"><th scope="row" role="rowheader">([\s\S]*?)<\/tr>/g)].map(row => text(row[1]));
  assert.equal(rows.length,3);
  assert.match(rows[0],/^Agent’s estimateFree here/);
  assert.match(rows[1],/^HDB Request for Value\$120 including GST.*buyer using CPF savings or a housing loan.*next working day after the Option Date/);
  assert.match(rows[2],/^Bank valuationCheck the fee with your bank/);
  assert.match(guide,/href="https:\/\/www.hdb.gov.sg\/[^"]+\/request-for-value"/);
  assert.match(guide,/href="https:\/\/www.cpf.gov.sg\/[^"]+resale-flat-buyers"/);
  assert.match(guide,/href="https:\/\/eservice.ura.gov.sg\/[^"]+TransactionSearch"/);
  assert.match(guide,/href="https:\/\/data.gov.sg\/datasets\/d_8b84c4ee58e3cfc0ece0d773c8ca6abc\/view"/);
  // Landed owners search for a "house valuation", so the page says how to check one.
  const house = guide.split('id="house-value"')[1].split('<h3>')[0];
  for (const target of ['/neighbour-prices/#block-search', '#condo-valuation', 'https://eservice.ura.gov.sg/', '#valForm']) assert.ok(house.includes(`href="${target}`), target);
  assert.match(guide, /purchase price or the market value, whichever is higher/);
  assert.match(guide, /href="https:\/\/www\.iras\.gov\.sg\/taxes\/stamp-duty\//);
  const date = guide.match(/<time datetime="([^"]+)"/)[1];
  assert.ok(page.includes('"dateModified": "' + date + '"'));
});

test('the valuation example reproduces the calculator range from all six linked block sales', () => {
  const example = read('neighbour-prices/index.html').split('id="block-example"')[1].split('</table>')[0];
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const blockRecords = [...example.matchAll(/<tr><td>(\w+) (\d{4})<\/td>.*?<td class="price">\$([\d,]+)<\/td>/g)]
    .map(([,m,y,price]) => ({
      month:y+'-'+String(months.indexOf(m)+1).padStart(2,'0'), resale_price:price.replaceAll(',',''), flat_type:'4 ROOM',
    }));
  const {range} = summarise({blockRecords, streetRecords:[], flatType:'4 ROOM', now:new Date('2026-11-30T04:00:00Z')});
  assert.equal(range.count,6);
  const prices = blockRecords.map(record=>Number(record.resale_price));
  const price = n => '$'+n.toLocaleString('en-SG');
  const guide = read('valuation.html').split('id="valuation-types"')[1].split('</section>')[0];
  assert.ok(guide.includes('href="/neighbour-prices/#block-example"'));
  assert.ok(text(guide).includes(price(Math.min(...prices))+' to '+price(Math.max(...prices))));
  assert.ok(text(guide).includes('median was '+price(range.median)));
  assert.ok(text(guide).includes('middle 50% was '+price(range.low)+' to '+price(range.high)));
});

test('Chinese valuation guidance and FAQ preserve the corrected financing rules', () => {
  const zh = read('zh/insights/hdb-valuation-explained.html');
  const zhSchemas = [...zh.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map(match => JSON.parse(match[1]));
  const section = zh.split('<h2 id="faq">')[1].split('<h2 id="sources">')[0];
  const pairs = [...section.matchAll(/<h3>([^<]+)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map(([, question, answer]) => ({ question, answer: text(answer) }));
  assert.equal(pairs.length, 6);
  assert.deepEqual(zhSchemas.find(schema => schema['@type'] === 'FAQPage').mainEntity.map(item => ({ question: item.name, answer: item.acceptedAnswer.text })), pairs);
  assert.match(zh, /使用公积金或房屋贷款的买家最迟须在购买选择权（OTP）日期后的下一个工作日提交估价申请/);
  assert.match(zh, /建屋局会决定是否需要进行估价/);
  assert.match(zh, /并非每宗申请都会有估价师到访/);
  assert.match(zh, /议定成交价与估价两者中的较低者/);
  assert.match(zh, /不能使用公积金或房屋贷款/);
  assert.match(zh, /通常在 1 小时内回复/);
  assert.doesNotMatch(zh, /通常 10 分钟|建屋局派持牌估价师上门|估价 \+ COV|滞后 2 到 4 周|损失两三万元|交易在 4 到 6 周内完成/);
  for (const source of [...visible.matchAll(/href="(https:\/\/(?:www\.hdb|www\.cpf)\.gov\.sg\/[^"#]+)"/g)].map(match => match[1])) {
    assert.ok(zh.includes(`href="${source}"`), `Chinese guide is missing ${source}`);
  }
});

test('Chinese worked amounts match the English examples and reconcile', () => {
  const zh = read('zh/insights/hdb-valuation-explained.html');
  const example = zh.split('<h2 id="worked-example">')[1].split('<h2 id="common-mistakes">')[0];
  assert.match(example, /仅作计算示例，并非真实交易/);
  const rows = [...example.matchAll(/<tr role="row"><th scope="row" role="rowheader" data-label="[^"]+">[^<]+<\/th>([\s\S]*?)<\/tr>/g)]
    .map(([, cells]) => [...cells.matchAll(/<td role="cell" data-label="[^"]+">([\d,]+) 元<\/td>/g)].map(match => Number(match[1].replaceAll(',', ''))));
  const enTable = visible.match(/<table aria-label="Illustrative HDB price and valuation examples" role="table">([\s\S]*?)<\/table>/)[1];
  const enRows = [...enTable.matchAll(/<tr role="row"><th scope="row" role="rowheader" data-label="[^"]+">[^<]+<\/th>([\s\S]*?)<\/tr>/g)]
    .map(([, cells]) => [...cells.matchAll(/<td role="cell" data-label="[^"]+">\$([\d,]+)<\/td>/g)].map(match => Number(match[1].replaceAll(',', ''))));
  assert.deepEqual(rows, enRows);
  const [prices, values, bases, cash] = rows;
  for (let i = 0; i < 2; i++) {
    assert.equal(bases[i], Math.min(prices[i], values[i]));
    assert.equal(cash[i], Math.max(0, prices[i] - values[i]));
  }
});

test('Chinese article keeps publication history, locale links and current metadata', () => {
  const zh = read('zh/insights/hdb-valuation-explained.html');
  const article = [...zh.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map(match => JSON.parse(match[1])).find(schema => schema['@type'] === 'Article');
  const description = zh.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.equal(article.description, description);
  assert.equal(article.datePublished, '2026-04-21');
  assert.equal(article.dateModified, '2027-01-01');
  assert.match(zh, /2027 年 1 月 1 日更新/);
  for (const key of ['og:description', 'twitter:description']) assert.ok(zh.includes(`="${key}" content="${description}"`));
  const languageLinks = [...zh.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)];
  assert.deepEqual(languageLinks.map(match => match[1]).sort(), ['en-SG', 'x-default', 'zh-Hans']);
  assert.ok(zh.includes(`href="${ARTICLE_URL}"`));
  assert.ok(zh.includes('href="/zh/sell-hdb/"'));
  assert.ok(zh.includes('<link rel="canonical" href="https://joetay.com/zh/insights/hdb-valuation-explained.html">'));
  const headings = [...zh.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)].map(match => [match[1], match[2]]);
  const toc = zh.split('<nav class="article-toc"')[1].split('</nav>')[0];
  for (const [id, heading] of headings) assert.ok(toc.includes(`<a href="#${id}">${heading}</a>`));
});

test('valuation guidance distinguishes a conditional valuation from financing limits', () => {
  assert.match(visible, /HDB decides whether a valuation is required/);
  assert.match(visible, /a visit is not automatic/);
  assert.match(visible, /lower of the agreed purchase price or valuation/);
  assert.match(visible, /CPF usage also has limits/);
  assert.match(visible, /Neither figure means the whole purchase can be funded/);
  assert.match(visible, /next working day after the Option Date/);
  assert.match(visible, /three months from availability in the HDB Flat Portal/);
  assert.doesNotMatch(visible, /HDB sends a licensed valuer|how much loan\/CPF can cover|valuation \+ any COV/);
  for (const source of [
    'https://www.hdb.gov.sg/e-resale/valuation-request',
    'https://www.hdb.gov.sg/e-resale/resale-purchase-of-an-hdb-resale-flat',
    'https://www.cpf.gov.sg/member/infohub/educational-resources/3-differences-between-hdb-loan-and-bank-loan',
    'https://www.cpf.gov.sg/member/infohub/educational-resources/how-much-cpf-savings-you-can-use-for-your-home-purchase',
    'https://www.hdb.gov.sg/managing-my-home/selling-a-flat/process-for-selling-a-flat/resale-flat-completion',
  ]) assert.ok(visible.includes(`href="${source}"`), source);
});

test('published illustrative amounts reconcile for purchases above and below valuation', () => {
  const example = visible.split('<h2 id="a-worked-example">')[1].split('<h2 id="the-common-mistakes">')[0];
  assert.match(example, /Illustrative figures only, not actual transactions/);
  assert.match(example, /Loan approval and CPF usage limits are separate checks/);
  const table = example.match(/<table aria-label="Illustrative HDB price and valuation examples" role="table">([\s\S]*?)<\/table>/)[1];
  const rows = Object.fromEntries([...table.matchAll(/<tr role="row"><th scope="row" role="rowheader" data-label="[^"]+">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)]
    .map(([, label, cells]) => [label, [...cells.matchAll(/<td role="cell" data-label="[^"]+">\$([\d,]+)<\/td>/g)].map(match => Number(match[1].replaceAll(',', '')))]));
  const prices = rows['Agreed purchase price'];
  const values = rows['Value determined through HDB'];
  const bases = rows['Lower of price or valuation'];
  const cash = rows['COV payable in cash'];
  for (const amounts of [prices, values, bases, cash]) assert.equal(amounts.length, 2);
  assert.ok(prices[0] > values[0], 'first case must demonstrate positive COV');
  assert.ok(prices[1] < values[1], 'second case must demonstrate a price below valuation');
  for (let i = 0; i < prices.length; i++) {
    assert.equal(bases[i], Math.min(prices[i], values[i]));
    assert.equal(cash[i], Math.max(0, prices[i] - values[i]));
  }
  assert.match(example, /about eight weeks after acceptance of the resale application/);
  assert.doesNotMatch(example, /Feb 2026|SRX X-Value|Realistic outcome|closing in 4–6 weeks/);
});

test('FAQ schema exactly matches the visible questions and answers', () => {
  const faqs = schemas.filter(schema => schema['@type'] === 'FAQPage');
  assert.equal(faqs.length, 1);
  const section = visible.split('<h2 id="frequently-asked-questions">')[1].split('<h2 id="sources-and-review-date">')[0];
  const pairs = [...section.matchAll(/<h3>([^<]+)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)]
    .map(([, question, answer]) => ({ question: text(question), answer: text(answer) }));
  assert.equal(pairs.length, 6);
  assert.deepEqual(faqs[0].mainEntity.map(item => ({ question: item.name, answer: item.acceptedAnswer.text })), pairs);
  const cov = pairs.find(item => item.question === 'What is Cash Over Valuation (COV)?').answer;
  assert.match(cov, /without CPF or a housing loan/);
  assert.match(cov, /at or below valuation has no COV/);
});

test('valuation copy preserves the seller journey without unsupported outcome claims', () => {
  assert.ok(html.includes(`<link rel="canonical" href="${ARTICLE_URL}">`));
  assert.ok(visible.includes('href="/sell-hdb/singapore/"'));
  assert.ok(visible.includes('href="/valuation.html"'));
  assert.match(visible, /Typically within 1 hour during 9am–9pm/);
  assert.match(visible, /500\+ properties sold and rented/);
  assert.match(visible, /Recent registered HDB resale transactions/);
  assert.doesNotMatch(visible, /within 10 minutes|\$18k above|losing \$20|\$30,000 apart|fast sale above expectations|URA \+ SRX/);
});

test('review date and descriptions stay aligned across the article, card and feeds', () => {
  const article = schemas.find(schema => schema['@type'] === 'Article');
  const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.equal(article.datePublished, '2026-04-21');
  assert.equal(article.dateModified, '2027-01-01');
  assert.equal(article.description, description);
  assert.ok(visible.includes('<time datetime="2027-01-01">Updated Jan 1, 2027</time>'));
  assert.match(visible, /Reviewed 1 Jan 2027/);
  for (const key of ['og:description', 'twitter:description']) assert.ok(html.includes(`="${key}" content="${description}"`));
  assert.ok(html.includes('property="article:modified_time" content="2027-01-01"'));
  const card = read('insights/index.html').split('<a href="/insights/hdb-valuation-explained.html" class="blog-card">')[1].split('</a>')[0];
  assert.ok(card.includes(description));
  const item = JSON.parse(read('insights/feed.json')).items.find(item => item.url === ARTICLE_URL);
  assert.equal(item.summary, description);
  assert.equal(item.content_text, description);
  assert.equal(item.date_published, '2026-04-21T00:00:00+08:00');
  assert.equal(item.date_modified, '2027-01-01T00:00:00+08:00');
  const xml = read('insights/feed.xml');
  const entry = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].find(match => match[1].includes(ARTICLE_URL))[1];
  assert.ok(entry.includes(`<summary type="text">${description}</summary>`));
  assert.ok(entry.includes('<published>2026-04-21T00:00:00+08:00</published>'));
  assert.ok(entry.includes('<updated>2027-01-01T00:00:00+08:00</updated>'));
  // The feed can be updated by another article without redating this one.
  const feedUpdated = Date.parse(xml.split('<entry>')[0].match(/<updated>([^<]+)<\/updated>/)[1]);
  const entryUpdates = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)]
    .map(match => Date.parse(match[1].match(/<updated>([^<]+)<\/updated>/)[1]));
  assert.ok(Number.isFinite(feedUpdated) && entryUpdates.every(Number.isFinite));
  assert.ok(feedUpdated >= Math.max(...entryUpdates), 'feed timestamp must cover its newest entry');
});

test('the valuation header separates the fee from COV and links directly to each answer', () => {
  const header = visible.split('<header class="article-header">')[1].split('<div class="article-byline">')[0];
  const lead = text(header.split('<p class="article-lede">')[1].split('</p>')[0]);
  assert.match(lead, /^The buyer pays \$120 including GST for an HDB Request for Value\. Cash over valuation \(COV\) is separate\./);
  const amounts = [...lead.matchAll(/\$([\d,]+)/g)].map(([, n]) => Number(n.replaceAll(',', '')));
  assert.deepEqual(amounts, [120, 600000, 588000, 12000]);
  assert.equal(amounts[1] - amounts[2], amounts[3]);
  const nav = header.split('<nav class="seller-jumps" aria-label="HDB valuation tools and fees">')[1].split('</nav>')[0];
  const links = [...nav.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/g)].map(([, id, label]) => [id, text(label)]);
  assert.deepEqual(links, [
    ['home-valuation', 'Check block sales'], ['cov-calculator', 'Calculate COV'],
    ['hdb-valuation-fee', 'Fee & deadline'], ['hdb-valuation-result', 'Find my result'],
  ]);
  for (const [id] of links) assert.equal(visible.split('id="'+id+'"').length, 2, id);
});

test('sellers can check block sales directly from the valuation guide', () => {
  const start = html.indexOf('<section id="home-valuation"');
  const end = html.indexOf('<h2 id="a-worked-example"', start);
  assert.ok(start > 0 && end > start);
  const section = html.slice(start, end);
  assert.match(section, /How can I check my home valuation before selling an HDB flat\?/);
  const amounts = [...section.matchAll(/\$([\d,]+)/g)].slice(0, 3).map(([, n]) => Number(n.replaceAll(',', '')));
  assert.deepEqual(amounts, [568000, 528000, 40000]);
  assert.equal(amounts[0] - amounts[1], amounts[2]);
  assert.match(section, /id="guide-estimate" data-jt-estimate data-context="hdb-valuation-guide"/);
  assert.match(section, /data-scroll-on-result="start"/);
  assert.ok(section.indexOf('id="guide-estimate"') < section.indexOf('href="/neighbour-prices/#block-example"'));
  const offer = section.split('id="hdb-valuation-calculator"')[1];
  for (const id of ['home-valuation', 'cov-calculator']) assert.ok(offer.includes('href="#'+id+'"'));
  assert.match(section, /<form class="jte-form" action="\/neighbour-prices\/#block-search" method="get"/);
  assert.doesNotMatch(section, /<form[^>]+novalidate/i);
  assert.match(read('assets/block-estimate.js'), /form\.noValidate = true/);
  for (const field of ['block', 'street']) {
    assert.ok(section.includes(`for="guide-${field}"`));
    assert.match(section, new RegExp(`id="guide-${field}"[^>]+required`));
  }
  assert.doesNotMatch(section, /<input[^>]+name=/, 'keep typed addresses out of fallback URLs');
  assert.match(section, /class="jte-status" role="status" aria-live="polite"/);
  assert.match(section, /class="jte-result" hidden/);
  assert.match(section, /<strong>three sales<\/strong>, the calculator uses the lowest and highest prices/);
  assert.match(section, /<strong>four or more<\/strong>, it uses the 25th and 75th percentiles/);
  assert.match(section, /rounds the range and median to the nearest \$1,000/);
  assert.match(section, /12 months, then 24 months/);
  assert.match(section, /same periods along your street/);
  assert.match(section, /at least three sales to show a range/);
  assert.match(section, /Only HDB can confirm the official value/);
  assert.match(section, /href="\/neighbour-prices\/#block-example"/);
  assert.match(section, /href="https:\/\/data\.gov\.sg\/datasets\//);
  assert.doesNotMatch(section, /type="(?:email|tel)"/);
  assert.match(html, /src="\/js\/estate-lead\.js" defer/);
  assert.match(read('js/estate-lead.js'), /#guide-estimate\[data-jt-estimate\]/);
  assert.ok(html.includes('href="/assets/block-estimate.css"'));
  assert.doesNotMatch(html, /src="\/assets\/block-estimate\.js"/);
});

test('buyers can check block sales and return to COV without leaving the valuation guide', () => {
  const cov = visible.split('id="cov-calculator"')[1].split('<h2')[0];
  assert.match(cov, /last sale price.*owe COV\?.*No\..*href="#home-valuation".*agreed price with HDB’s official value/);
  assert.ok(cov.includes('href="#hdb-valuation-calculator"'));
  const lookup = visible.split('id="home-valuation"')[1].split('</section>')[0];
  assert.match(lookup, /href="#cov-calculator".*cash over valuation/);
  assert.match(lookup, /id="guide-estimate"[^>]+data-compare-in-new-tab="true"/);
  const section = visible.split('id="cov-calculator"')[1].split('id="a-worked-example"')[0];
  for (const href of ['/neighbour-prices/#block-example', '/neighbour-prices/#block-search',
    '/hdb-prices/#compare-towns', '/calculator/#resaleCashPanel']) {
    const links = [...section.matchAll(/<a [^>]*>[^<]*<\/a>/g)].map(m => m[0]).filter(a => a.includes('href="' + href + '"'));
    assert.ok(links.length, href);
    for (const link of links) {
      assert.ok(link.includes('target="_blank"') && link.includes('rel="noopener"'), link);
      assert.match(text(link), /\(new tab\)$/);
    }
  }
});

test('the sales lookup skips reCAPTCHA but the checklist form still loads it on intent', () => {
  const handlers = {}, scripts = [], fields = [];
  const form = (isSearch) => ({
    matches: selector => selector === 'form.jte-form[method="get"]' && isSearch,
    querySelector: () => null,
    appendChild: () => fields.push(isSearch ? 'search' : 'lead'),
  });
  const search = form(true), lead = form(false);
  const document = {
    readyState: 'interactive',
    querySelectorAll: () => [search, lead],
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
    head: { appendChild: script => scripts.push(script.src) },
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  vm.runInNewContext(read('js/recaptcha-helper.js'), { document, window: {} });
  assert.deepEqual(fields, ['lead']);
  for (const type of ['focusin', 'touchstart']) handlers[type]({target: {closest: () => search}});
  assert.equal(scripts.length, 0);
  for (const type of ['touchstart', 'focusin']) handlers[type]({target: {closest: () => lead}});
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /recaptcha\/api\.js/);
});

test('valuation fee intent: title, answer box, fee section and sources', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1].replace(/&amp;/g, '&');
  assert.match(title, /HDB Property Valuation/);
  assert.match(title, /Fee/);
  const snippet = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(snippet.length <= 155);
  assert.match(snippet, /\$600,000 purchase.*\$12,000/);
  assert.match(visible, /\$600,000.*\$588,000.*\$12,000 in cash for COV/);
  assert.ok(title.length <= 60, title);
  assert.ok((visible.match(/valuation fee/gi) || []).length >= 2);
  assert.match(visible, /<h2 id="hdb-valuation-fee">HDB valuation fee and who pays<\/h2>/);
  // The answer box sits before the first H2 and cites HDB.
  const intro = visible.split('<section class="article-body"')[1].split('<h2 ')[0];
  assert.match(intro, /HDB valuation fee: the short answer/);
  // A search result can stop at the end of the first sentence.
  const summary = intro.split('HDB valuation fee: the short answer')[1];
  const answer = text(summary.match(/<li>([\s\S]*?)<\/li>/)[1]);
  for (const first of [answer, snippet].map(value => value.split('.')[0])) {
    assert.match(first, /The buyer pays/);
    assert.match(first, /HDB valuation fee/);
    assert.match(first, /\$120/);
    assert.match(first, /GST/);
  }
  assert.match(answer, /\$120 including GST for each Request for Value\. The fee is non-refundable after submission/);
  assert.ok(intro.includes('href="https://www.hdb.gov.sg/e-resale/valuation-request"'));
  assert.ok(visible.includes('href="/insights/how-to-sell-hdb-flat-singapore.html"'));
  // Only one worked-example table and one "check the data" section.
  assert.equal((visible.match(/<table aria-label="Illustrative HDB price and valuation examples" role="table">/g) || []).length, 1);
  assert.equal((visible.match(/<h2 id="check-the-transaction-data/g) || []).length, 1);
});

test('valuation introduction distinguishes estimates from the official value and links to evidence', () => {
  const intro = visible.split('<section class="article-body"')[1].split('<h2 ')[0].split('</nav>').pop();
  assert.match(intro, /only HDB can confirm the official value/);
  assert.ok(intro.includes('href="/neighbour-prices/"'));
  assert.ok(intro.includes('href="#home-valuation">HDB valuation calculator</a>'));
  assert.match(intro, /at least three sales of your flat type/);
  assert.ok(intro.includes('href="#a-worked-example"'));
  assert.ok(visible.includes('id="a-worked-example"'));
});

test('valuation result links on both guides use the shared heading correction after fonts load', () => {
  for (const page of [html, read('zh/insights/hdb-valuation-explained.html')]) {
    assert.ok(page.split('</head>')[0].includes(ANSWER_LINK_SCRIPT));
    assert.equal(page.split('data-jt-answer-link').length, 2);
  }
});

test('the bank loan reference is separate from the HDB filing deadline in both languages and the FAQ hub', () => {
  const zh = read('zh/insights/hdb-valuation-explained.html');
  const faq = read('faq/index.html');
  const answer = schemas.find(s => s['@type'] === 'FAQPage').mainEntity.find(q => q.name === 'When does HDB valuation happen?');
  assert.match(answer.acceptedAnswer.text, /CPF or a housing loan.*next working day after the Option Date/);
  assert.ok(faq.includes(answer.acceptedAnswer.text));
  for (const page of [html, zh, faq]) assert.doesNotMatch(page, /unless their financial institution advises otherwise|除非贷款金融机构另有指示/);
  const section = visible.split('id="hdb-valuation-fee"')[1].split('<h2 ')[0];
  assert.match(section, /page 1 of the OTP.*next working day after the Option Date/);
  assert.match(section, /loan reference in clause 4\.1.*submission deadline in clause 4\.3/);
  assert.match(zh, /下一个工作日.*OTP 第一页的扫描件/);
  assert.match(zh, /第 4\.1 条说明贷款的参考价值.*第 4\.3 条规定提交估价申请的期限/);
  for (const page of [section, zh]) assert.ok(page.includes('href="/sell/guide/#valuation-deadlines"'));
  assert.match(read('sell/guide/index.html'), /id="valuation-deadlines"[\s\S]*?id="otp-date"/);
});

test('buyers can locate their result and distinguish the three deadlines in both languages', () => {
  const zh = read('zh/insights/hdb-valuation-explained.html');
  for (const page of [html, zh]) {
    const result = page.split('<h2 id="hdb-valuation-result">')[1].split('<h2 ')[0];
    assert.ok(page.includes('href="#hdb-valuation-result"'));
    assert.ok(page.includes('"@id": "https://joetay.com/about-joe/#joe-tay"'));
    assert.ok(result.includes('href="https://services2.hdb.gov.sg/web/bp28/TimeLine/my-flat-dashboard"'));
    assert.match(result, /My Flat Dashboard.*I am a resale flat buyer.*Singpass/);
    assert.match(result, /10 (working days|个工作日)/);
    assert.match(result, /21 (calendar days|天)/);
    assert.match(result, /three months|三个月/);
    assert.match(result, /4\.12/);
    assert.match(result, /www\.hdb\.gov\.sg\/buying-a-flat\/.*\/request-for-value"/);
    assert.ok(page.includes('href="/neighbour-prices/#block-example"'));
  }
  const answer = schemas.find(s => s['@type'] === 'FAQPage').mainEntity.find(q => q.name.includes('valuation result'));
  for (const file of ['faq/index.html', 'llms.txt']) {
    assert.ok(read(file).includes(answer.acceptedAnswer.text));
  }
  assert.ok(visible.includes('href="/sell/guide/#hdb-valuation-request">See how to submit the request</a>'));
  assert.match(visible, /\$580,000.*\$20,000 above the median.*\$570,000.*COV is \$10,000/);
});

test('the indicative valuation offer matches the service described on the page', () => {
  const page = read('valuation.html');
  const schema = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(schema.description, page.match(/<meta name="description" content="([^"]+)"/)[1]);
  assert.equal(schema.mainEntity.offers.price, '0');
  assert.equal(schema.mainEntity.provider['@id'], 'https://joetay.com/#agent');
  assert.match(schema.mainEntity.serviceType, /Indicative/);
  assert.ok(page.includes('href="/neighbour-prices/#block-example"'));
  assert.ok(page.includes('href="/about-joe/"'));
  assert.match(page, /<p class="val-lede">Joe Tay.*within 24 hours/);
  assert.match(read('llms.txt'), /Free property valuation.*within 24 hours/);
});

test('the valuation guide ends with one HDB estimate and a separate WhatsApp route', () => {
  const end = visible.split('<div data-jt-checklist></div>')[1].split('<footer')[0];
  const actions = [...end.matchAll(/<a [^>]*href="([^"]+)"[^>]*data-cta-location="hdb_valuation_end"/g)];
  assert.equal(actions.length, 2);
  assert.equal(actions[0][1], '/valuation.html?propType=HDB');
  const wa = new URL(actions[1][1]);
  assert.equal(wa.origin + wa.pathname, 'https://wa.me/6581881488');
  assert.match(wa.searchParams.get('text'), /recent sales in my block/);
  assert.equal((end.match(/href="[^"]*valuation\.html/g) || []).length, 1);
});

async function covTool({ legacy = false, offline = false } = {}) {
  const fields = {};
  for (const name of ['cov-price', 'cov-value', 'cov-budget']) {
    const input = visible.match(new RegExp(`<input id="${name}"[^>]+>`))[0];
    assert.doesNotMatch(input, / name=/);
    assert.match(input, /inputmode="decimal" autocomplete="off"/);
    if (legacy && name === 'cov-budget') continue;
    fields[name] = {
      value: input.match(/value="([^"]+)"/)?.[1] ?? '',
      setAttribute(key, value) { this[key] = value; },
    };
  }
  const listeners = {};
  const tracked = [];
  const window = { jtTrackCalculator: (...args) => tracked.push(args) };
  fields['cov-tool'] = { hidden: true, addEventListener(event, fn) { listeners[event] = fn; } };
  const result = fields['cov-result'] = {};
  fields['cov-help'] = {
    dataset: {},
    replaceChildren(child) { this.textContent = child.textContent; },
    textContent: visible.match(/<p id="cov-help">([^<]+)</)[1],
  };
  if (!legacy) {
    fields['cov-limit'] = { hidden: true };
    fields['cov-comparison'] = {};
  }
  const script = read('assets/hdb-cov.js').replace("import('./property-amount.mjs')", 'moduleLoad');
  const document = {
    getElementById: id => fields[id],
    createElement(tag) { assert.equal(tag, 'span'); return {}; },
  };
  await vm.runInNewContext(script, { window, document,
    moduleLoad: offline ? Promise.reject(new Error('offline')) : Promise.resolve({ dollarCents }) });
  return { fields, result, update: listeners.input, listeners, tracked };
}

test('COV calculator clears stale results and never suggests a negative cash payment', async () => {
  const { fields, result, update, listeners, tracked } = await covTool();
  assert.deepEqual(tracked, [], 'initial illustration is not a calculator start');
  assert.equal(fields['cov-tool'].hidden, false);
  assert.match(result.textContent, /S\$12,000$/);
  for (const price of ['588000', '580,000']) {
    fields['cov-price'].value = price;
    update();
    assert.match(result.textContent, /S\$0$/);
  }
  for (const bad of ['', '60,00', '-2', '0', '1.20', '1e6', '9007199254740992']) {
    fields['cov-price'].value = bad;
    update();
    listeners.change();
    assert.equal(fields['cov-price']['aria-invalid'], 'true');
    assert.match(result.textContent, /^Enter a positive/);
  }
  fields['cov-price'].value = ' 598,000 ';
  fields['cov-value'].value = '';
  update();
  assert.match(result.textContent, /HDB value/);
  fields['cov-value'].value = '588000';
  update();
  assert.ok(tracked.length > 0);
  for (const args of tracked) assert.deepEqual(args, ['hdb_cov', 'start']);
  listeners.change();
  assert.deepEqual(tracked.at(-1), ['hdb_cov', 'result']);
  assert.equal(fields['cov-value']['aria-invalid'], 'false');
  assert.match(result.textContent, /S\$10,000$/);
});

test('COV budget compares only the cash gap and gives a minimum HDB value without predicting it', async () => {
  const { fields, result, update, tracked, listeners } = await covTool();
  const price = fields['cov-price'], value = fields['cov-value'], budget = fields['cov-budget'];
  const comparison = fields['cov-comparison'];
  assert.equal(fields['cov-limit'].hidden, false);
  assert.equal(comparison.textContent, '');
  assert.match(fields['cov-help'].textContent, /600k/);
  assert.match(visible, /at least S\$590,000\. At S\$588,000, COV would be S\$12,000, or S\$2,000 over budget/);
  assert.match(visible, /for="cov-price cov-value cov-budget" aria-live="polite"/);
  budget.value = '10k';
  value.value = 'SGD 588,000';
  for (const entry of ['600k', 'S$600,000', '$600000', '0.6m', '600,000.00']) {
    price.value = entry;
    update();
    assert.match(result.textContent, /S\$12,000$/);
    assert.match(comparison.textContent, /^S\$2,000 over.*at least S\$590,000/);
  }
  value.value = '590k';
  update();
  assert.match(comparison.textContent, /^Exactly on your COV budget/);
  value.value = '595k';
  update();
  assert.match(comparison.textContent, /^S\$5,000 under/);
  budget.value = '0';
  update();
  assert.match(comparison.textContent, /^S\$5,000 over.*at least S\$600,000/);
  value.value = '610k';
  update();
  assert.match(result.textContent, /S\$0$/);
  assert.match(comparison.textContent, /^Exactly on/);
  budget.value = '700k';
  update();
  assert.match(comparison.textContent, /covers the full agreed price/);
  budget.value = '10k';
  value.value = '';
  update();
  assert.match(comparison.textContent, /^The HDB value would need to be at least S\$590,000/);
  price.value = '1.0000001m';
  update();
  assert.equal(comparison.textContent, '');
  price.value = '600k';
  value.value = '588k';
  for (const bad of ['-1', '1e5', '9.99999k', '9,00', '0.99', '9007199254740992']) {
    budget.value = bad;
    update();
    listeners.change();
    assert.equal(budget['aria-invalid'], 'true');
    assert.match(comparison.textContent, /^Enter a whole/);
    assert.doesNotMatch(comparison.textContent, /S\$/);
    assert.match(result.textContent, /S\$12,000$/);
  }
  assert.ok(tracked.every(args => args.join() === 'hdb_cov,start'));
  budget.value = ' ';
  update();
  assert.equal(budget['aria-invalid'], 'false');
  assert.equal(comparison.textContent, '');
  listeners.change();
  assert.deepEqual(tracked.at(-1), ['hdb_cov', 'result']);
});

test('upgrading the COV example keeps the original hint’s space above later answers', async () => {
  const fallback = (await covTool({ offline: true })).fields['cov-help'];
  const ready = (await covTool()).fields['cov-help'];
  assert.equal(fallback.dataset.original, undefined);
  assert.equal(ready.dataset.original, fallback.textContent);
  assert.match(ready.textContent, /600k/);
  assert.ok(html.includes('#cov-help{display:grid}'));
  assert.ok(html.includes('#cov-help::before,#cov-help span{grid-area:1 / 1}'));
  assert.ok(html.includes('#cov-help::before{content:attr(data-original);visibility:hidden}'));
});

test('COV calculations still work on older pages and without the optional amount parser', async () => {
  for (const legacy of [false, true]) {
    const { fields, result, update } = await covTool({ legacy, offline: true });
    assert.doesNotMatch(fields['cov-help'].textContent, /600k/);
    assert.match(result.textContent, /S\$12,000$/);
    fields['cov-price'].value = '600k';
    update();
    assert.match(result.textContent, /^Enter a positive/);
    fields['cov-price'].value = '599,000';
    update();
    assert.match(result.textContent, /S\$11,000$/);
  }
});

test('resale buyers can move from financing and valuation to the offer example', () => {
  assert.ok(read('calculator/index.html').includes('href="/buy/#offer-budget"'));
  assert.ok(read('buy/index.html').includes('id="offer-budget"'));
  for (const file of ['buy/index.html', 'sell/guide/index.html']) {
    assert.ok(read(file).includes('href="/insights/hdb-valuation-explained.html#cov-calculator"'));
  }
  assert.ok(visible.includes('id="cov-calculator"'));
  assert.ok(html.includes('src="/assets/hdb-cov.js"'));
  for (const file of [ARTICLE, 'insights/hfe-letter-singapore-guide.html']) {
    assert.ok(read(file).includes('href="/buy/#hdb-steps"'));
  }
});
