import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { readTable } from '../scripts/lib/article-covers.mjs';
import { rankTowns } from '../assets/hdb-town-ranking.mjs';

// The quarterly HDB resale guide gets a new page each quarter (JOE-473). The
// official figures are typed into scripts/market-articles/build_articles.py by
// hand from HDB's release, so pin them here, and keep the editions linked.
const read = (slug) => fs.readFileSync(new URL(`../insights/${slug}.html`, import.meta.url), 'utf8');
const Q3 = 'hdb-resale-prices-3q-2026-by-town';
const Q2 = 'hdb-resale-prices-2q-2026-by-town';
const CHEAPEST = 'cheapest-4-room-5-room-hdb-resale-flats';

test('the six-month guide separates individual prices from town medians in both feeds and FAQs', () => {
  const html = read(CHEAPEST);
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  const article = data.find(item => item['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-09-17');
  assert.equal(article.dateModified, '2026-12-27');
  assert.match(article.description, /\$390,000.*June to November 2026/);
  assert.ok(html.includes(`<meta name="description" content="${article.description}">`));
  assert.doesNotMatch(html, /March to August 2026|April to September 2026|\$385,000/);
  const feed = name => fs.readFileSync(new URL(`../insights/feed.${name}`, import.meta.url), 'utf8');
  const json = JSON.parse(feed('json')).items.find(item => item.id === article.mainEntityOfPage);
  assert.equal(json.summary, article.description);
  assert.equal(json.content_text, article.description);
  assert.equal(json.date_modified, article.dateModified + 'T00:00:00+08:00');
  const atom = feed('xml').split('<entry>').find(entry => entry.includes(json.id));
  assert.ok(atom.includes(`<summary type="text">${article.description}</summary>`));
  assert.ok(atom.includes(`<updated>${json.date_modified}</updated>`));
  const faq = data.find(item => item['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 4);
  for (const item of faq) {
    assert.ok(html.includes(`<h3>${item.name}</h3>\n<p>${item.acceptedAnswer.text}</p>`));
  }
  assert.match(faq[0].acceptedAnswer.text, /\$390,000.*Hougang.*Woodlands/);
  assert.match(faq[2].acceptedAnswer.text, /592 four-room sales.*55 had at least 70 years/);
  assert.match(faq[3].acceptedAnswer.text, /\$420,000.*\$623,000.*\$630,000/);
});

test('both rankings reconcile to the published sales and keep equal medians tied', () => {
  const html = read(CHEAPEST);
  for (const [index, count, qualified, first, first70] of [
    [0, 5925, 23, 530000, 555000], [1, 3497, 24, 623000, 630000],
  ]) {
    const { heads, rows } = readTable(html, index);
    assert.deepEqual(heads, ['Rank', 'Town', 'All leases', '70+ years left', 'Lease, all sales', 'Size, all sales']);
    assert.equal(rows.length, 26);
    assert.equal(new Set(rows.map(row => row[1])).size, 26);
    const table = html.split('<table ')[index + 1].split('</table>')[0];
    const source = [...table.matchAll(/<tr role="row" data-all="([\d.]+)"(?: data-long="([\d.]+)")?>/g)];
    assert.equal(source.length, 26);
    const prices = rows.map(([rank, town, all, long], i) => {
      const parse = value => {
        const [, amount, sales] = value.match(/^(—|\$[\d,]+) (\d+) sales$/);
        assert.equal(amount === '—', Number(sales) < 10);
        return { median: amount === '—' ? NaN : Number(amount.slice(1).replaceAll(',', '')), sales: Number(sales) };
      };
      const a = parse(all);
      const b = parse(long);
      assert.equal(a.median, Number(source[i][1]));
      assert.equal(b.median, Number(source[i][2]));
      assert.ok(a.sales >= b.sales);
      return { rank: Number(rank), town, sales: a.sales, all: a.median, long: b.median };
    });
    assert.equal(prices.reduce((n, row) => n + row.sales, 0), count);
    assert.equal(prices[0].all, first);
    const ordered = rankTowns(prices, 'long');
    assert.equal(ordered[0].long, first70);
    assert.equal(ordered.filter(row => row.rank != null).length, qualified);
    assert.ok(ordered.slice(qualified).every(row => row.rank === null));
    assert.deepEqual(rankTowns(prices, 'all'), prices);
    assert.equal(table.split(`/#${index + 4}-room"`).length - 1, 26);
    if (index === 1) assert.deepEqual(ordered.slice(0, 5).map(x => x.rank), [1, 2, 3, 3, 5]);
  }
});

test('3Q 2026 resale guide quotes HDB’s final 3Q 2026 figures and release', () => {
  const html = read(Q3);
  // HDB, "3rd Quarter 2026 Public Housing Data and Upcoming Flat Supply", 23 October 2026, paras 1–2.
  assert.ok(html.includes('<tr><th scope="row">Resale Price Index</th><td>202.5</td><td>−0.1% on 2Q 2026 (202.8)</td></tr>'));
  assert.ok(html.includes('<tr><th scope="row">Resale transactions</th><td>7,645</td><td>+19.5% on 2Q (6,396); +5.9% on 3Q 2025 (7,221)</td></tr>'));
  assert.ok(html.includes('https://www.hdb.gov.sg/hdb-pulse/news/2026/3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply'));
  assert.ok(html.includes('23 October 2026'));
  const article = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1])).find((s) => s['@type'] === 'Article');
  assert.equal(article.mainEntityOfPage, `https://joetay.com/insights/${Q3}.html`);
  assert.equal(article.datePublished, '2026-10-31');
  assert.equal(article.dateModified, '2026-12-27');
  assert.ok(html.includes(`Updated <time datetime="${article.dateModified}">Dec 27, 2026</time>`));
  const feed = JSON.parse(fs.readFileSync(new URL('../insights/feed.json', import.meta.url), 'utf8'));
  const item = feed.items.find(i => i.url === article.mainEntityOfPage);
  assert.equal(item.date_modified, article.dateModified + 'T00:00:00+08:00');
  const atom = fs.readFileSync(new URL('../insights/feed.xml', import.meta.url), 'utf8');
  const entry = atom.split('<entry>').find(s => s.includes('<id>' + item.url + '</id>'));
  assert.ok(entry.includes('<updated>' + item.date_modified + '</updated>'));
});

// The open registration file is revised over time. Keep the 23 Dec download
// separate from the official sales volume and the medians published in Annex C.
test('3Q public records reconcile across towns, flat types and remaining leases', () => {
  const html = read(Q3);
  const sum = (rows, column) => rows.reduce((n, row) => n + Number(row[column].replaceAll(',', '')), 0);
  const types = readTable(html, 1).rows;
  const towns = readTable(html, 2).rows;
  const leases = readTable(html, 4).rows;
  assert.equal(towns.length, 26);
  assert.equal(sum(towns, 5), 7402);
  assert.equal(sum(towns, 4), 596);
  assert.equal(sum(types, 1) + 5, 7402); // one 1-room and four multi-generation sales
  assert.equal(sum(leases, 1), 3265);
  assert.deepEqual(types.find(([type]) => type === '4-room').slice(1, 3), ['3,265', '$628,000']);
  assert.equal(towns.find(([town]) => town === 'Queenstown')[1], '$450,000 (105)');
  assert.match(html, /Annex-C\.pdf"[^>]*>[^<]+<\/a> reports \$491,500/);
  assert.ok(html.includes('7,402 public sale records'));
  assert.doesNotMatch(html, /7,406|3,266|2,176|628,844/);
});

test('3Q examples count flats with enough lease within the stated price limit', () => {
  const html = read(Q3);
  const budgets = readTable(html, 3);
  assert.match(budgets.heads[2], /60\+ years left/);
  assert.deepEqual(budgets.rows, [
    ['Jurong West 3-room $400,000', '53 of 78', '5 of 53'],
    ['Jurong West 5-room $600,000', '37 of 113', '33 of 37'],
    ['Queenstown 3-room $500,000', '55 of 105', '0 of 55'],
    ['Queenstown 4-room $1,000,000', '33 of 95', '26 of 33'],
  ]);
  for (const [label] of budgets.rows) {
    const [, town, type] = label.match(/^(.+) (\d-room) \$/);
    const path = `/hdb-prices/${town.toLowerCase().replaceAll(' ', '-')}/`;
    assert.ok(html.includes(`href="${path}#${type}">${town} ${type}</a>`));
    const target = fs.readFileSync(new URL(`..${path}index.html`, import.meta.url), 'utf8');
    assert.ok(target.includes(`id="${type}"`));
  }
});

test('quarterly floor areas are dated separately from each town’s rolling sales', () => {
  const section = read(Q3).split('id="three-room-size"')[1].split('<h2')[0];
  assert.match(section, /Jurong West, five 3-room flats.*July to September 2026.*73 m².*Jurong West Street 91/);
  assert.match(section, /36 Bukit Batok 3-room flats.*\$400,000 or less, 13.*60 years left.*60 to 69 m²/);
  assert.match(section, /For a full year of sales/);
  for (const town of ['jurong-west', 'bukit-batok']) {
    assert.ok(section.includes('href="/hdb-prices/' + town + '/3-room/#by-size"'));
  }
});

test('the October link still works and the monthly table stops at November', () => {
  const html = read(Q3);
  assert.ok(html.includes('id="october-early-read"'));
  const monthly = readTable(html, 5);
  assert.deepEqual(monthly.heads, ['Measure', 'Oct 2026', 'Nov 2026']);
  assert.deepEqual(monthly.rows, [
    ['All sales', '2,167', '2,105'],
    ['3-room median', '$430,000', '$440,000'],
    ['4-room median', '$629,444', '$625,000'],
    ['5-room median', '$760,000', '$750,000'],
    ['Sales at $1m or more', '238', '203'],
  ]);
});

test('the 2Q and 3Q 2026 editions link to each other', () => {
  assert.ok(read(Q3).includes(`href="${Q2}.html"`));
  assert.ok(read(Q2).includes(`<a href="${Q3}.html">The 3Q 2026 edition</a>`));
});

// JOE-476: the rental guide moved to a 3Q 2026 edition the same way.
const RENT_Q3 = 'singapore-rental-market-3q-2026';
const RENT_Q2 = 'singapore-rental-market-2q-2026';

test('3Q 2026 rental guide quotes HDB’s and URA’s 3Q 2026 figures', () => {
  const html = read(RENT_Q3);
  // HDB 3Q 2026 release paras 6–7; URA pr26-73 (23 October 2026).
  assert.ok(html.includes('<tr><th scope="row">HDB applications approved to rent out a flat</th><td>9,381</td><td>−6.2% on 2Q (10,002); −7.3% on 3Q 2025 (10,123)</td></tr>'));
  assert.ok(html.includes('<tr><th scope="row">HDB flats rented out, end of quarter</th><td>59,378</td><td>+0.9% on 2Q (58,855)</td></tr>'));
  assert.ok(html.includes('<tr><th scope="row">URA private rental index</th><td>—</td><td>+1.3% (2Q: +0.7%)</td></tr>'));
  assert.ok(html.includes('<tr><th scope="row">Vacancy, completed private homes</th><td>7.2%</td><td>up from 6.4%; CCR 8.4%, RCR 7.4%, OCR 6.5%</td></tr>'));
  assert.ok(html.includes('https://www.ura.gov.sg/news/media/pr26-73/'));
  assert.ok(read(RENT_Q3).includes(`href="${RENT_Q2}.html"`));
  assert.ok(read(RENT_Q2).includes(`<a href="${RENT_Q3}.html">The 3Q 2026 edition</a>`));
});

// 24 Dec download of HDB's Renting Out of Flats dataset, grouped by approval month.
// The quarterly press release and the published town medians are separate sources.
test('the rental guide distinguishes applications, public records, means and medians', () => {
  const html = read(RENT_Q3);
  const types = readTable(html, 2);
  assert.deepEqual(types.heads, ['Flat type (records)', 'Average', 'Median', 'Middle 50%']);
  assert.deepEqual(types.rows, [
    ['2-room (288)', '$2,300', '$2,350', '$2,200–$2,500'],
    ['3-room (2,955)', '$2,853', '$2,900', '$2,650–$3,100'],
    ['4-room (3,247)', '$3,419', '$3,400', '$3,100–$3,700'],
    ['5-room (1,939)', '$3,600', '$3,500', '$3,290–$4,000'],
    ['Executive (429)', '$3,876', '$3,900', '$3,500–$4,200'],
  ]);
  assert.equal(types.rows.reduce((n, [type]) => n + Number(type.match(/\(([\d,]+)\)/)[1].replace(',', '')), 0) + 3, 8861);
  assert.ok(html.includes('8,861 public rental records'));
  assert.ok(html.includes('9,381 approved applications'));
  assert.doesNotMatch(html, /8,808|\$3,890|across all 4-room rentals HDB approved/i);
  assert.deepEqual(readTable(html, 3).rows, [
    ['Jul–Sep 2026', '3,247', '$3,419', '$3,400'],
    ['Oct 2026', '1,049', '$3,378', '$3,400'],
    ['Nov 2026', '1,163', '$3,423', '$3,400'],
  ]);
  const article = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(article.datePublished, '2026-10-31');
  assert.equal(article.dateModified, '2026-12-24');
  assert.ok(html.includes(`Updated <time datetime="${article.dateModified}">Dec 24, 2026</time>`));
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, json]) => JSON.parse(json)).find(doc => doc['@type'] === 'FAQPage');
  const answer = faq.mainEntity.find(item => item.name === 'What is the average rent for a 4-room HDB flat?').acceptedAnswer.text;
  assert.match(answer, /average.+\$3,419.+median.+\$3,400/i);
  assert.ok(html.includes(`<p>${answer}</p>`));
});

test('published 4-room town rents drive the cover and yields, with links to local rental figures', () => {
  const html = read(RENT_Q3);
  const towns = readTable(html, 1).rows;
  const yields = readTable(html, 4).rows;
  assert.equal(towns.length, 25);
  assert.equal(towns.find(([name]) => name === 'Jurong West')[2], '$3,600');
  assert.match(html, /263 public records.+\$3,500/);
  assert.ok(html.includes('href="/hdb-prices/queenstown/#rent"'));
  assert.ok(html.includes('href="/hdb-prices/jurong-west/#rent"'));
  assert.equal(yields.length, 24);
  assert.deepEqual(towns.map(([town]) => town).filter(town => !yields.some(([name]) => name === town)), ['Marine Parade']);
  assert.match(html, /Marine Parade had only seven/);
  assert.equal(yields.find(([name]) => name === 'Hougang')[2], '$617,444');
  const dollars = value => Number(value.replace(/[$,]/g, ''));
  for (const [town, rent, price, rate] of yields) {
    assert.equal(rent, towns.find(([name]) => name === town)[2]);
    assert.equal(rate, `${(dollars(rent) * 12 / dollars(price) * 100).toFixed(1)}%`, town);
  }
});

test('landlords can compare a vacant month and check eligibility before offering a whole flat', () => {
  const html = read(RENT_Q3);
  assert.ok(html.includes('id="rental-renewal"'));
  assert.ok(html.includes('href="#rental-renewal"'));
  for (const amount of [3400 * 12, 3600 * 11, 3400 * 12 - 3600 * 11, Math.ceil(3400 * 12 / 11)]) {
    assert.ok(html.includes(`$${amount.toLocaleString('en-SG')}`));
  }
  assert.match(html, /Singapore Citizen owners/);
  assert.match(html, /Prime and Plus flats cannot be rented out in full/);
  assert.ok(html.includes('href="renting-out-hdb-condo-singapore.html#hdb-rental-quota"'));
  assert.ok(html.includes('renting-out-a-flat/regulations'));
});

test('the wait-out guide reports HDB’s 3Q finding on private owners’ purchases', () => {
  const html = read('15-month-wait-out-removed-private-owners-hdb');
  assert.ok(html.includes('id="what-happened-after-the-change"'));
  assert.match(html, /had not seen a significant increase in the prices or the number of resale flats bought by private owners/);
  assert.ok(html.includes('3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply'));
});
