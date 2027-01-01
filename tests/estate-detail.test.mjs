import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { comparisonSales, isTownPage, labelTownTable, matchedMedian, matchesAnnualBudget, matchesStationBudget, parseTownSales, salesInMonth, salesWithinBudget, searchTownSales, stationSamples } from '../assets/town-sales.mjs';
import { compareBudget } from '../assets/hdb-budget.mjs';
import { priceCents } from '../assets/property-amount.mjs';
import { formatPrice, leaseHint, matchedLease, matchedMedian as detailMedian, saleFilter, saleLimits, streetComparison } from '../assets/estate-sales.mjs';
import { publishedStation, stationComparison } from '../scripts/lib/estate-mrt.mjs';
import { maisonetteTownPrices } from '../scripts/lib/flat-type-prices.mjs';
import { monthLabel } from '../scripts/lib/value-card.mjs';
import { DETAIL_PAGES, addedBy, detailBody, detailCopy, detailSchema, detailStats, flatCheckHtml, groupRoomLabels, lowestByLease, matches, streetName, townSalesData } from '../scripts/lib/estate-detail.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const salePrices = (html) => [...html.matchAll(/<tr data-b=.*?data-label="Price">([^<]+)</g)].map(m => priceCents(m[1]));
const slug = (town) => town.toLowerCase().replaceAll(' ', '-');
const pages = DETAIL_PAGES.map((page) => ({ page, dir: `hdb-prices/${slug(page.town)}/${page.slug}`, html: read(`hdb-prices/${slug(page.town)}/${page.slug}/index.html`) }));
const LIMITS = {
  'BUKIT BATOK 3-room': 400000, 'JURONG WEST 3-room': 400000, 'YISHUN maisonette': 900000,
  'TAMPINES 3-room': 500000, 'TAMPINES 4-room': 600000, 'TAMPINES 5-room': 800000,
  'YISHUN 4-room': 550000, 'PUNGGOL 3-room': 550000,
  'YISHUN 3-room': 450000, 'SENGKANG 4-room': 650000, 'WOODLANDS 3-room': 450000,
  'WOODLANDS 4-room': 550000, 'BEDOK 3-room': 450000, 'WOODLANDS 5-room': 700000,
  'SENGKANG 3-room': 550000, 'ANG MO KIO 3-room': 450000, 'JURONG WEST 4-room': 550000,
  'JURONG WEST 5-room': 600000,
  'BUKIT BATOK 2-room': 400000, 'BUKIT BATOK 4-room': 650000, 'BUKIT BATOK 5-room': 800000,
  'BUKIT PANJANG 4-room': 550000,
  'HOUGANG 4-room': 650000, 'YISHUN 2-room': 350000, 'CENTRAL AREA 4-room': 1200000,
  'BEDOK 4-room': 650000, 'SEMBAWANG 4-room': 650000, 'PASIR RIS 4-room': 650000,
  'HOUGANG 3-room': 450000, 'SENGKANG 5-room': 700000, 'PASIR RIS 5-room': 750000,
  'JURONG EAST 3-room': 400000, 'PUNGGOL 4-room': 650000, 'YISHUN 5-room': 700000,
  'BUKIT PANJANG 3-room': 450000, 'BUKIT PANJANG 5-room': 700000,
  'SEMBAWANG 5-room': 650000,
  'CHOA CHU KANG 4-room': 600000, 'ANG MO KIO 4-room': 650000,
  'CLEMENTI 3-room': 450000, 'CLEMENTI 4-room': 800000,
  'SENGKANG 2-room': 400000,
};
const window12 = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12'];
const sale = (extra) => ({
  month: '2026-10', town: 'BUKIT BATOK', flat_type: '3 ROOM', block: '123', street_name: 'BT BATOK ST 11', storey_range: '04 TO 06',
  floor_area_sqm: '67', flat_model: 'New Generation', lease_commence_date: '1985', remaining_lease: '58 years 02 months', resale_price: '400000', ...extra,
});

test('mobile headings keep both flat types intact without changing search text or inline markup', () => {
  const other = '<title>4-room</title><p>2-room</p><h2><em>3-room</em></h2><h3>12-room</h3>';
  const comparison = '<h2 id="budget-heading">5-room or 4-room?</h2>';
  const wrapped = '<h2 id="budget-heading"><span class="room-label">5-room</span> or <span class="room-label">4-room</span>?</h2>';
  assert.equal(groupRoomLabels(other + comparison), other + wrapped);
  assert.equal(groupRoomLabels(wrapped), wrapped);
  assert.match(read('assets/flat-check.css'), /\.room-label\{white-space:nowrap\}/);
  assert.ok(read('assets/flat-check.css').includes('.crumbs:has(+ main #sale-records)>span{display:inline-block}'));
  for (const { html, dir } of pages) {
    const plain = html.replace(/<span class="room-label">([2-5]-room)<\/span>/g, '$1');
    assert.ok(groupRoomLabels(plain) === html, dir);
  }
});

test('each detail page is linked from its town page, listed in the sitemap and has one breadcrumb trail', () => {
  const sitemap = read('sitemap.xml');
  for (const { page, dir, html } of pages) {
    const url = `https://joetay.com/${dir}/`;
    assert.ok(read(`hdb-prices/${slug(page.town)}/index.html`).includes(`href="/${dir}/"`), `${dir}: not linked from its town page`);
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), `${dir}: not in the sitemap`);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), dir);
    const nodes = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((m) => JSON.parse(m[1]));
    const trail = nodes.find((n) => n.breadcrumb).breadcrumb.itemListElement;
    assert.deepEqual(trail.map((i) => i.position), [1, 2, 3, 4], dir);
    assert.equal(trail[2].item, `https://joetay.com/hdb-prices/${slug(page.town)}/`);
    assert.equal(trail[3].item, url);
    assert.ok(html.split('</nav>').some((nav) => nav.includes('class="crumbs"') && nav.includes(`href="/hdb-prices/${slug(page.town)}/"`)), dir);
  }
});

test('each flat-type search title, preview and AI link give the same median as the sales data', () => {
  const links = read('llms.txt');
  for (const { dir, html } of pages) {
    const nodes = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((m) => JSON.parse(m[1]));
    const dataset = nodes.flatMap((n) => n['@graph'] || []).find((n) => n['@type'] === 'Dataset');
    const cents = salePrices(html).sort((a, b) => a - b);
    assert.ok(cents.length && cents.every(Number.isSafeInteger), dir);
    const mid = Math.floor(cents.length / 2);
    const medianCents = cents.length % 2 ? cents[mid] : (cents[mid - 1] + cents[mid]) / 2;
    const median = Math.round(medianCents / 100);
    assert.equal(dataset.variableMeasured.find((v) => v.name === 'Median resale price').value, median, dir);
    assert.equal(priceCents(html.match(/data-vc-median>([^<]+)/)[1]), median * 100, dir);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.equal(priceCents(title.match(/\$[\d,]+k?\b/)[0]), median * 100, dir);
    assert.ok(html.includes(`<meta property="og:title" content="${title}">`), dir);
    assert.equal(nodes.find((n) => n.breadcrumb).name, title, dir);
    assert.ok(links.includes(`[${title.replace(' | PropertySG', '')}](https://joetay.com/${dir}/)`), dir);
  }
});

test('town rankings open every matching flat guide at the same price and sales count', () => {
  const table = read('hdb-prices/index.html').split('<table id="town-table">')[1].split('</table>')[0];
  const direct = [...table.matchAll(/data-v="(\d+)" data-n="(\d+)"><a href="([^"]+)" data-town-section="([^"]+)"/g)];
  const guides = pages.filter(({ page }) => !page.model);
  assert.deepEqual(direct.map(m => m[3]).sort(), guides.map(({ dir }) => `/${dir}/`).sort());
  for (const [, price, sales, href, section] of direct) {
    const { html, page } = guides.find(({ dir }) => `/${dir}/` === href);
    assert.equal(section, `/hdb-prices/${slug(page.town)}/#${page.id}`);
    assert.equal(priceCents(html.match(/data-vc-median>([^<]+)/)[1]), Number(price) * 100);
    assert.equal(salePrices(html).length, Number(sales), href);
  }
});

test('flat guides compare the same period and price with the matching national row, including tied ranks', () => {
  const money = n => '$' + n.toLocaleString('en-SG');
  for (const { page, dir, html } of pages) {
    if (!page.added || page.model) {
      assert.doesNotMatch(html, /class="(vc-comparison|town-comparison)"/, dir);
      continue;
    }
    const path = `/hdb-prices/${page.id}-flat-prices.html`;
    const national = read(path);
    const coverage = html.match(/"temporalCoverage": "([^"]+)"/)[1];
    assert.ok(national.includes(`"temporalCoverage": "${coverage}"`), dir);
    const [from, to] = coverage.split('/').map(monthLabel);
    const rows = national.split('\n').filter(line => line.includes('class="price-rank"'));
    const target = `town-${slug(page.town)}`;
    const row = rows.find(line => line.includes(`id="${target}"`));
    assert.ok(row, dir);
    const med = priceCents(html.match(/data-vc-median>([^<]+)/)[1]) / 100;
    const sg = priceCents(national.match(/data-vc-median>([^<]+)/)[1]) / 100;
    assert.ok(row.includes(`data-label="Median price">${money(med)}<`), dir);
    const prices = rows.map(line => priceCents(line.match(/data-label="Median price">([^<]+)/)[1]) / 100);
    const rank = 1 + prices.filter(price => price < med).length;
    const prefix = prices.filter(price => price === med).length > 1 ? 'Joint rank' : 'Rank';
    const label = `${prefix} ${rank} of ${prices.length}`;
    assert.ok(row.includes(`>${label}<`), dir);
    assert.ok(html.includes(`href="#other-towns"><strong>${label} towns</strong> <span>Lowest median first · ${from}–${to}</span>`), dir);
    const answer = html.split('id="other-towns"')[1].split('</p>')[0];
    assert.ok(answer.includes(`From ${from} to ${to}, the median ${page.type} resale price`), dir);
    assert.ok(answer.includes(`was ${money(med)}.`), dir);
    assert.ok(answer.includes(med === sg ? 'matched the Singapore median.'
      : `${money(Math.abs(med - sg))} ${med < sg ? 'below' : 'above'} the Singapore median of ${money(sg)}.`), dir);
    assert.ok(answer.includes(`href="${path}#${target}">Compare ${page.type} medians in ${prices.length} towns`), dir);
    assert.ok(answer.includes('at least 10 sales'), dir);
  }
});

test('the two periods on flat guides agree with local sales and national ranks, including joint places', () => {
  const rows = read('hdb-prices/hdb-town-rankings.csv').trim().split('\n').slice(1).map(line => line.split(','));
  for (const { page, dir, html } of pages) {
    const match = html.match(/<table class="mini period-ranks"[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/);
    const record = rows.find(([name, type]) => name.toUpperCase() === page.town && type === page.type);
    if (!page.added || page.model || !record) {
      assert.ok(!match, dir);
      continue;
    }
    const periods = [...match[1].matchAll(/<tr role="row">(.+?)<\/tr>/g)].map(m => m[1]);
    assert.equal(periods.length, 2, dir);
    const latest = html.split('id="by-quarter"')[1].match(/data-label="Median">([^<]+).*?data-label="Sales">(\d+)/);
    const annual = html.match(/data-vc-median>([^<]+)/)[1];
    for (const [i, start] of [4, 10].entries()) {
      const [n, price, rank, total, tied] = record.slice(start, start + 5);
      const local = i ? annual : latest[1];
      assert.equal(Number(n), i ? salePrices(html).length : Number(latest[2]), dir);
      if (price) assert.equal(priceCents(local), Number(price) * 100, dir);
      const count = Number(n) === 1 ? '1 sale' : `${Number(n).toLocaleString('en-SG')} sales`;
      const place = rank ? `${rank} of ${total}${tied === 'yes' ? ' <small>Joint rank</small>' : ''}` : 'Unranked';
      assert.ok(periods[i].includes(`data-label="Period">${i ? 12 : 3} months `), dir);
      assert.ok(periods[i].includes(`data-label="Median">${local} <small>${count}</small>`), dir);
      assert.ok(periods[i].includes(`data-label="Town rank">${place}</td>`), dir);
    }
    assert.ok(html.includes('<h3>Nearby towns over 12 months</h3>'), dir);
  }
});

test('recent ranks distinguish a local median from eligibility and keep the year across December', () => {
  const page = DETAIL_PAGES.find(p => p.added && p.ft === '3 ROOM');
  const months = ['2027-01', '2026-12', ...window12.slice(0, 10)];
  const render = n => {
    const tx = Array.from({ length: 12 }, (_, i) => sale({ town: page.town, month: i < n ? '2027-01' : '2026-08', resale_price: '450000' }));
    const place = n >= 10 ? { rank: 2, total: 8, tied: true } : undefined;
    const ranking = { median: 500000, rank: 1, total: 20, href: '/example', recent: { n, med: 450000, place } };
    const html = detailBody({ page, t: 'Test', townSlug: slug(page.town), tx, st: detailStats(tx), window12: months,
      compare: [{ name: 'Bedok', n: 15, med: 410000 }], ranking, valueCard: '', esc: String });
    const table = html.split('class="mini period-ranks"')[1].split('</table>')[0];
    assert.ok(table.includes('Feb 2026–Jan 2027'));
    assert.ok(table.includes('Nov 2026–Jan 2027'));
    return table.split('<tbody role="rowgroup">')[1].split('</tr>')[0];
  };
  for (const n of [0, 1, 4, 5, 9, 10]) {
    const row = render(n);
    assert.ok(row.includes(`data-label="Median">${n < 5 ? '–' : '$450,000'} `));
    assert.ok(row.includes(`<small>${n} ${n === 1 ? 'sale' : 'sales'}</small>`));
    assert.ok(row.includes(n < 10 ? 'Unranked' : '2 of 8 <small>Joint rank</small>'));
  }
});

test('a rounded match has no one-dollar gap and an unavailable rank leaves nearby prices intact', () => {
  const page = DETAIL_PAGES[0];
  const tx = Array(12).fill(sale({ resale_price: '400000.45' }));
  const render = ranking => detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx,
    st: detailStats(tx), window12, compare: [{ name: 'Jurong East', n: 15, med: 410000 }],
    ranking, valueCard: '', esc: String });
  assert.match(render({ median: 399999.55, total: 2, href: '/example' }), /\$400,000\. That matched the Singapore median\./);
  assert.match(render(), /3-room prices in nearby towns[\s\S]*?Jurong East/);
  assert.doesNotMatch(render(), /class="town-comparison"/);
});

test('median titles round once to the same dollar as the description and keep exact thousands short', () => {
  const page = DETAIL_PAGES.find((p) => p.town === 'BUKIT BATOK');
  for (const [med, price] of [[410000, '$410k'], [410443.5, '$410,444'], [499999.5, '$500k'], [999999.5, '$1,000,000'], [1015888, '$1,015,888']]) {
    const { title, desc } = detailCopy({ page, t: 'Bukit Batok', st: { med, prices: [med], n: 1 }, latestFullMonth: '2026-11' });
    assert.ok(title.includes(price), title);
    assert.ok(title.length <= 60, title);
    assert.ok(desc.includes(`median $${Math.round(med).toLocaleString('en-SG')} in`), desc);
  }
});

test('a long town name with a million-dollar median keeps the full price and the site name', () => {
  const page = DETAIL_PAGES.find((p) => p.town === 'CENTRAL AREA');
  for (const med of [1160000, 1158888]) {
    const { title } = detailCopy({ page, t: 'Central Area', st: { med, prices: [med], n: 1 }, latestFullMonth: '2026-11' });
    assert.equal(title, `Central Area 4-Room HDB Median: $${med.toLocaleString('en-SG')} | PropertySG`);
    assert.ok(title.length <= 60, title);
  }
});

test('rental answers follow available approval dates even when the resale window is newer', () => {
  const page = DETAIL_PAGES[0];
  const tx = Array(12).fill(sale());
  const render = (rent) => detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx,
    st: detailStats(tx), window12, compare: [], rent, other: null, valueCard: '', esc: String });
  const months = ['2026-06', '2026-10', '2026-04', '2026-05', '2026-09', '2026-07', '2026-08'];
  const rent = { med: 3150, n: 20, months: Object.freeze(months) };
  const html = render(rent);
  assert.match(html, /\$3,150 a month \(20 rentals approved by HDB, Apr 2026 to Oct 2026\)/);
  assert.match(html, /From Dec 2025 to Nov 2026, <strong>12 of 12 Bukit Batok 3-room flats/);
  assert.match(render({ ...rent, months: window12 }), /20 rentals approved by HDB, Dec 2025 to Nov 2026/);
  assert.doesNotMatch(render({ ...rent, months: [] }), /Rent it out/);
  assert.doesNotMatch(render(null), /Rent it out/);
});

test('a street with at least half the sales is named beside the median, with the rest shown separately', () => {
  const page = DETAIL_PAGES[0];
  const render = (main, rest) => {
    const tx = [...Array(main).fill(sale({ resale_price: '900000' })), ...Array(rest).fill(sale({ street_name: 'BT BATOK CTRL', resale_price: '500000' }))];
    return detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx, st: detailStats(tx), window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  };
  assert.match(render(6, 6), /had 6 of these 12 sales<\/strong>/);
  assert.match(render(7, 5), /Bukit Batok Street 11 had 7 of these 12 sales<\/strong>, at a median \$900,000\. The other 5 sold for a median \$500,000/);
  assert.doesNotMatch(render(20, 4), /id="main-street"/);
});

test('street comparisons apply the same price ceiling and omit incomplete measurements', () => {
  const page = DETAIL_PAGES[0];
  const group = street_name => ['399999.99', '400000', '400000.01', '410000', '420000']
    .map(resale_price => sale({ street_name, resale_price }));
  const tx = [...group('BT BATOK ST 11'), ...group('BT BATOK CTRL')];
  const render = () => detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx, st: detailStats(tx),
    window12, compare: [], rent: null, other: null, valueCard: '', esc: String }).split('id="main-street"')[1].split('</section>')[0];
  assert.match(render(), /Up to \$400,000.*?This street">2 of 5<.*?Rest of town">2 of 5</);
  assert.match(render(), /Median area.*?67 m²/);
  assert.match(render(), /Median lease left.*?58 yrs/);
  tx[0].remaining_lease = '';
  assert.doesNotMatch(render(), /Median lease left|Lease figures/);
  assert.match(render(), /Median area/);
  tx[9].floor_area_sqm = '0';
  assert.doesNotMatch(render(), /Median area|NaN|undefined/);
});

test('published street comparisons and FAQ answers use the same sales as the block list', () => {
  const middle = values => {
    values.sort((a, b) => a - b);
    return (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2;
  };
  for (const { html, dir, page } of pages) {
    const sales = [...html.matchAll(/<tr data-b="[^"]+" data-s="([^"]+)".*?data-label="Lease">([^<]+)<.*?data-label="Price">([^<]+)<.*?data-label="Area">([^<]+)</g)]
      .map(([, street, years, price, area]) => ({ street, years: parseInt(years, 10), cents: priceCents(price), area: parseFloat(area) }));
    assert.equal(sales.length, salePrices(html).length, dir);
    const counts = new Map();
    for (const { street } of sales) counts.set(street, (counts.get(street) || 0) + 1);
    const [name, n] = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0];
    const leaders = [...counts].filter(([, count]) => count === n);
    const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .flatMap(m => JSON.parse(m[1])['@graph'] || []);
    const answer = graph.find(n => n['@type'] === 'FAQPage').mainEntity.find(q => q.name.startsWith('Which street')).acceptedAnswer.text;
    assert.ok(html.includes(`<p>${answer}</p>`), dir);
    for (const [street] of leaders) assert.ok(answer.includes(streetName(street)), dir);
    if (leaders.length > 1) assert.ok(answer.includes(`${n} sales each, out of ${sales.length} `), dir);
    const section = html.match(/<section id="main-street"[\s\S]*?<\/section>/)?.[0];
    assert.equal(Boolean(section), n >= 5 && 2 * n >= sales.length && sales.length - n >= 5, dir);
    if (!section) continue;
    assert.ok(section.includes('href="#by-street">All street prices</a>'), dir);
    assert.ok(section.includes('href="#check-price">Check a flat</a>'), dir);
    const groups = [sales.filter(s => s.street === name), sales.filter(s => s.street !== name)];
    const cap = LIMITS[`${page.town} ${page.id}`];
    const [onStreet, rest] = groups.map(rows => Math.round(middle(rows.map(r => r.cents)) / 100).toLocaleString('en-SG'));
    const prices = `at a median $${onStreet}. The other ${sales.length - n} sold for a median $${rest}.`;
    assert.ok(section.includes(`${streetName(name)} had ${n} of these ${sales.length} sales</strong>, ${prices}`), dir);
    if (leaders.length === 1) assert.ok(answer.endsWith(prices), dir);
    const rows = [[`Up to $${cap.toLocaleString('en-SG')}`, ...groups.map(g => `${g.filter(s => s.cents <= cap * 100).length} of ${g.length}`)]];
    if (sales.every(s => s.area > 0)) rows.push(['Median area', ...groups.map(g => `${middle(g.map(s => s.area))} m²`)]);
    if (sales.every(s => s.years >= 0)) rows.push(['Median lease left', ...groups.map(g => `${middle(g.map(s => s.years))} yrs`)]);
    assert.deepEqual([...section.matchAll(/data-label="At sale">([^<]+)<.*?data-label="This street">([^<]+)<.*?data-label="Rest of town">([^<]+)</g)].map(m => m.slice(1)), rows, dir);
  }
});

test('older and newer flats that sell far apart are priced separately beside the median', () => {
  const page = DETAIL_PAGES[0];
  const render = (old, recent, price = '900000') => {
    const tx = [
      ...Array.from({ length: old }, (_, i) => sale({ street_name: `BT BATOK ST ${i}`, resale_price: '500000' })),
      ...Array.from({ length: recent }, (_, i) => sale({ street_name: `BT BATOK ST ${i}`, remaining_lease: '90 years', resale_price: price })),
    ];
    return detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx, st: detailStats(tx), window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  };
  assert.match(render(12, 8), /id="lease-split".*The 12 with under 60 years left on the lease sold for a median \$500,000\. The 8 with 80 years or more left sold for a median \$900,000\./);
  assert.doesNotMatch(render(12, 8, '700000'), /id="lease-split"/);
  assert.doesNotMatch(render(18, 4), /id="lease-split"/);
  assert.doesNotMatch(render(20, 0), /id="lease-split"/);
  const split = pages.filter(({ html }) => html.includes('id="lease-split"')).map(({ dir }) => dir);
  assert.deepEqual(split, ['hdb-prices/bedok/4-room', 'hdb-prices/ang-mo-kio/4-room', 'hdb-prices/clementi/4-room']);
});

test('the printed sale count matches the rows a visitor can look up, once each', () => {
  for (const { page, dir, html } of pages) {
    const stated = Number(html.match(/<dt>Sales<\/dt><dd>([\d,]+)<\/dd>/)[1].replaceAll(',', ''));
    if (!page.added) assert.ok(html.includes(`Median of ${stated.toLocaleString('en-SG')} sales`), dir);
    assert.equal((html.match(/<tr data-b="/g) || []).length, stated, dir);
    const streets = new Set([...html.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1]));
    for (const [, street] of html.matchAll(/<tr data-b="[^"]+" data-s="([^"]+)"/g)) assert.ok(streets.has(street), `${dir}: ${street} cannot be chosen`);
  }
});

test('LRT groups use the correct network, station, town and minimum number of distinct blocks', () => {
  const town = 'Bukit Panjang';
  const groups = ['Senja', 'Petir', 'Pending'].map(station => ({
    town, station, street: station.toUpperCase() + ' RD', blocks: ['10', '11', '12'],
  }));
  const sample = (i, count, blocks = 3) => Array.from({ length: count }, (_, j) => sale({
    town: 'BUKIT PANJANG', flat_type: '4 ROOM', street_name: groups[i].street, block: String(10 + j % blocks),
    resale_price: String(500000 + j * 1000),
  }));
  const group = tx => stationComparison(town, { id: '4-room', tx }, groups, 'LRT');
  const a = sample(0, 10), b = sample(1, 10), thin = sample(2, 9);
  assert.equal(group([...a, ...thin]), null);
  assert.equal(group([...a, ...sample(1, 20, 2)]), null);
  const good = group([...a, ...b, ...thin]);
  assert.deepEqual(good.rows.map(r => [r.station, r.n, r.price]), [['Petir', 10, 504500], ['Senja', 10, 504500]]);
  assert.equal(publishedStation(good, a[0]), 'Senja');
  assert.equal(publishedStation(good, thin[0]), '');
  assert.equal(publishedStation(good, { ...b[0], block: '10A' }), '');
  assert.equal(stationComparison('Sembawang', { id: '4-room', tx: [...a, ...b] }, groups, 'LRT'), null);
  assert.throws(() => stationComparison(town, { id: '4-room', tx: a }, [...groups, groups[0]], 'LRT'), /Two LRT assignments/);
});

test('shared price records keep every sale, grouping repeated block and storey labels by month', () => {
  const page = DETAIL_PAGES[0];
  const answers = tx => detailSchema({ page, t: 'Bukit Batok', window12, st: detailStats(tx),
    canonical: 'https://joetay.com/hdb-prices/bukit-batok/3-room/' })[1].mainEntity.map(q => q.acceptedAnswer.text);
  const tx = ['11', '12', '13'].flatMap((street, i) =>
    Array.from({ length: 4 }, (_, j) => sale({ street_name: 'BT BATOK ST ' + street, block: '12' + i,
      resale_price: String(j ? 400000 + i : 350000), month: j === 2 ? '2026-09' : '2026-10' })));
  const [, prices, streets] = answers(tx);
  assert.ok(streets.includes('Bukit Batok Street 11, Bukit Batok Street 12 and Bukit Batok Street 13 tied for first with 4 sales each, out of 12'));
  assert.ok(prices.includes('the lowest was $350,000, recorded in 3 sales'));
  for (const block of ['120', '121', '122']) assert.ok(prices.split('The highest')[0].includes('Blk ' + block));
  assert.ok(prices.endsWith('The highest was $400,002, recorded in 3 sales at Blk 122 Bukit Batok Street 13 (storeys 4 to 6) in Sep 2026 and Oct 2026.'));
  tx[0].resale_price = '350000.01';
  assert.ok(answers(tx)[1].includes('the lowest was $350,000, recorded in 2 sales'));
  assert.ok(answers(tx.map(r => ({ ...r, resale_price: '400000' })))[1].startsWith('All 12 sales'));
});

test('LRT shortcuts keep joint leaders and rank eligible stations by count, independently of share', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'SENGKANG' && p.id === '4-room');
  const t = 'Sengkang';
  const groups = ['Rumbia', 'Fernvale', 'Bakau', 'Compassvale', 'Renjong'].map((station, i) => ({
    town: t, station, street: 'SENGKANG ST ' + (i + 1), blocks: ['10', '11', '12'],
  }));
  const render = counts => {
    const tx = groups.flatMap(({ street, blocks }, i) => Array.from({ length: 10 + i }, (_, j) =>
      sale({ town: page.town, flat_type: page.ft, street_name: street, block: blocks[j % 3],
        resale_price: String(j < counts[i] ? page.budget : page.budget + 0.01) })));
    const rail = { ...stationComparison(t, { id: page.id, tx }, groups, 'LRT'), network: 'LRT' };
    return detailBody({ page, t, townSlug: 'sengkang', tx, st: detailStats(tx), rail, window12,
      compare: [], rent: null, other: null, valueCard: '', esc: String }).split('<section id="lrt-prices"')[1].split('</section>')[0];
  };
  const section = render([8, 8, 4, 9, 5]);
  assert.match(section, /href="#lrt-budget-heading"/);
  const [intro, ranks] = section.split('<div id="lrt-budget">')[1].split('<details>');
  assert.match(intro, /Of the 34 sales within this budget, 34 were in the station groups/);
  assert.match(intro, /Compassvale · 9 sales.*Fernvale · 8 sales.*Rumbia · 8 sales/);
  assert.doesNotMatch(intro, /Renjong|Bakau/);
  assert.match(ranks, /Compare 4 LRT stations/);
  assert.doesNotMatch(ranks, /Bakau/);
  assert.match(ranks, /Compassvale<br><small>Rank 1<.*9 of 13.*69\.2%/);
  assert.match(ranks, /Fernvale<br><small>Joint rank 2<.*8 of 11.*72\.7%/);
  assert.match(ranks, /Rumbia<br><small>Joint rank 2<.*8 of 10.*80\.0%/);
  assert.match(ranks, /Renjong<br><small>Rank 4<.*5 of 14.*35\.7%/);
  const tied = render([6, 6, 6, 5, 4]);
  assert.ok(tied.includes('Bakau LRT, Fernvale LRT and Rumbia LRT tied for the most with 6 sales each'));
  assert.equal(tied.match(/Joint rank 1</g).length, 3);
  assert.doesNotMatch(render([0, 5, 4, 0, 1]), /lrt-budget/);
});

test('station answers include ties at either end of the displayed median range only once', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'JURONG WEST' && p.id === '5-room');
  const t = 'Jurong West';
  const groups = ['Pioneer', 'Boon Lay', 'Lakeside'].map((station, i) => ({
    town: t, station, street: 'JURONG WEST ST ' + (i + 1), blocks: ['10', '11', '12'],
  }));
  const render = prices => {
    const tx = groups.flatMap(({ street, blocks }, i) => Array.from({ length: 10 + i }, (_, j) =>
      sale({ town: page.town, flat_type: page.ft, street_name: street, block: blocks[j % 3], resale_price: String(prices[i]) })));
    const rail = { ...stationComparison(t, { id: page.id, tx, limit: page.budget }, groups), network: 'MRT' };
    return detailBody({ page, t, townSlug: 'jurong-west', tx, st: detailStats(tx), rail, window12,
      compare: [], rent: null, other: null, valueCard: '', esc: String }).split('the median price was ')[1].split('. Size,')[0];
  };
  assert.ok(render([630000, 668000, 668000]).includes('near both Boon Lay MRT (11 sales) and Lakeside MRT (12 sales)'));
  assert.ok(render([630000.01, 630000, 668000]).includes('near both Boon Lay MRT (11 sales) and Pioneer MRT (10 sales)'));
  const same = render([600000, 600000, 600000]);
  assert.equal(same.split('$600,000').length, 2);
  for (const { station } of groups) assert.equal(same.split(station).length, 2);
});

test('one eligible MRT station keeps its own median and filters without claiming a comparison', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'JURONG WEST' && p.id === '3-room');
  const t = 'Jurong West';
  const groups = ['Lakeside', 'Boon Lay'].map((station, i) => ({
    town: t, station, street: `RD ${i}`, blocks: ['10', '11', '12'],
  }));
  const sample = (i, count, blocks = 3) => Array.from({ length: count }, (_, j) => sale({
    town: page.town, street_name: groups[i].street, block: groups[i].blocks[j % blocks],
    resale_price: i ? '500000' : '400000',
  }));
  const tx = [...sample(0, 10), ...sample(1, 9)];
  const select = (rows, allowSingle) => stationComparison(t, { id: page.id, tx: rows, limit: page.budget, allowSingle }, groups);
  assert.equal(select(tx, false), null);
  assert.equal(select(sample(0, 9), true), null);
  assert.equal(select(sample(0, 12, 2), true), null);
  const rail = { ...select(tx, true), network: 'MRT' };
  assert.deepEqual(rail.rows.map(r => [r.station, r.n, r.within]), [['Lakeside', 10, 10]]);
  assert.equal(publishedStation(rail, tx[9]), 'Lakeside');
  assert.equal(publishedStation(rail, tx[10]), '');
  const params = { page, t, tx, st: detailStats(tx), rail, window12 };
  const html = detailBody({ ...params, townSlug: 'jurong-west', compare: [], rent: null, other: null, valueCard: '', esc: String });
  assert.ok(html.includes('data-station-sales="Lakeside" data-station-limit="400000"'));
  assert.ok(html.includes('near Lakeside MRT (10 sales).'));
  assert.doesNotMatch(html, /Boon Lay|these station groups|1 stations/);
  assert.ok(detailCopy({ ...params, latestFullMonth: window12[0] }).desc.includes('near Lakeside MRT'));
  const faq = detailSchema({ ...params, canonical: 'https://joetay.com/hdb-prices/jurong-west/3-room/' })[1];
  const answer = faq.mainEntity.find(item => item.name.includes('near Lakeside MRT'));
  assert.ok(answer.acceptedAnswer.text.includes('The median was $400,000.'));
  assert.ok(answer.acceptedAnswer.text.includes('Lakeside MRT accounted for 10 of 19 sales'));
});

test('MRT counts include both boundaries and distinguish missing lease data from zero matches', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'BUKIT BATOK' && p.id === '3-room');
  const town = 'Bukit Batok';
  const groups = ['Bukit Batok', 'Bukit Gombak'].map((station, i) => ({
    town, station, street: `BT BATOK ST ${i + 1}`, blocks: ['10', '11', '12'],
  }));
  const tx = groups.flatMap(({ street, blocks }) => Array.from({ length: 10 }, (_, i) =>
    sale({ street_name: street, block: blocks[i % 3], remaining_lease: i % 2 ? '59 years 11 months' : '60 years' })));
  tx[0].resale_price = '400000.01';
  tx[0].remaining_lease = null;
  const render = () => {
    const rail = { ...stationComparison(town, { id: page.id, tx, limit: page.budget }, groups), network: 'MRT' };
    return detailBody({ page, t: town, townSlug: 'bukit-batok', tx, st: detailStats(tx), rail, window12,
      compare: [], rent: null, other: null, valueCard: '', esc: String }).split('<div id="mrt-budget">')[1].split('</section>')[0];
  };
  const first = render();
  assert.match(first, /data-station-lease="Bukit Batok" data-station-limit="400000">4</);
  assert.match(first, /data-station-lease="Bukit Gombak" data-station-limit="400000">5</);
  assert.doesNotMatch(first, /incomplete/);
  for (const missing of [null, '100 years', '-1 year']) {
    tx[10].remaining_lease = missing;
    const partial = render();
    assert.match(partial, /data-station-sales="Bukit Gombak" data-station-limit="400000">10 of 10</);
    assert.doesNotMatch(partial, /data-station-lease="Bukit Gombak"/);
    assert.match(partial, /data-label="Also 60\+ yrs">–</);
    assert.match(partial, /A dash means lease data is incomplete/);
  }
  for (const r of tx) r.remaining_lease = '59 years 11 months';
  const short = render();
  assert.doesNotMatch(short, /data-station-lease|incomplete/);
  assert.match(short, /data-label="Also 60\+ yrs">0</);
  for (const r of tx) r.resale_price = '400001';
  const empty = render();
  assert.doesNotMatch(empty, /data-station-|undefined/);
  assert.match(empty, /No sales in the town were within this budget/);
});

test('MRT budget answers distinguish price and lease leaders and include every tie', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'YISHUN' && p.id === '5-room');
  const t = 'Yishun';
  const groups = ['Yishun', 'Khatib'].map((station, i) => ({
    town: t, station, street: `YISHUN ST ${i + 1}`, blocks: ['10', '11', '12'],
  }));
  const render = (a, b, missing = false) => {
    const tx = groups.flatMap(({ street, blocks }, j) => {
      const [within, long] = j ? b : a;
      return Array.from({ length: 10 }, (_, i) => sale({
        town: page.town, flat_type: page.ft, street_name: street, block: blocks[i % 3],
        resale_price: String(i < within ? page.budget : page.budget + 1),
        remaining_lease: missing && !j && !i ? null : i < long ? '60 years' : '59 years 11 months',
      }));
    });
    const rail = { ...stationComparison(t, { id: page.id, tx, limit: page.budget }, groups), network: 'MRT' };
    return detailBody({ page, t, townSlug: 'yishun', tx, st: detailStats(tx), rail, window12,
      compare: [], rent: null, other: null, valueCard: '', esc: String });
  };
  const split = render([8, 1], [6, 5]);
  assert.ok(split.includes('href="#mrt-budget">Compare sales up to $700,000 by station and remaining lease'));
  assert.ok(split.includes('From Dec 2025 to Nov 2026, Yishun MRT had the most 5-room sales within 500 m at $700,000 or less (8 of 10).'));
  assert.ok(split.includes('Khatib MRT had the most (5 sales).'));
  const both = render([8, 1], [8, 1]);
  assert.ok(both.includes('Khatib MRT and Yishun MRT tied for the most 5-room sales within 500 m at $700,000 or less (8 sales each).'));
  assert.ok(both.includes('Khatib MRT and Yishun MRT tied for the most (1 sale each).'));
  assert.ok(render([8, 2], [5, 2]).includes('tied for the most (2 sales each).'));
  assert.ok(render([8, 0], [8, 0]).includes('No flat meeting the price limit in these station groups had at least 60 years'));
  assert.doesNotMatch(render([8, 6], [5, 1]), /href="#mrt-budget"|MRT had the most /);
  assert.doesNotMatch(render([8, 1], [6, 5], true), /href="#mrt-budget"|MRT had the most |MRT tied for the most /);
});

test('LRT sale filters combine with price, floor area and lease, including the boundaries', () => {
  const row = { station: 'Pending', size: 'large', years: 60, cents: 55000000 };
  const fits = saleLimits({ station: 'Pending', size: 'large', lease: '60plus', price: '550k' });
  assert.ok(fits(row));
  for (const changed of [{ station: 'Petir' }, { station: undefined }, { size: 'mid' }, { years: 59 }, { cents: row.cents + 1 }]) {
    assert.equal(fits({ ...row, ...changed }), false);
  }
  assert.ok(saleLimits({ station: '' })({ ...row, station: undefined }));
  assert.equal(saleLimits({ station: 'Pending', price: '550,00' }), null);
});

for (const [town, line, types] of [
  ['Bukit Panjang', 'BPL', ['3-room', '4-room', '5-room']],
  ['Punggol', 'PTL', ['4-room']],
  ['Sengkang', 'STL', ['3-room', '4-room', '5-room']],
  ['Sembawang', null, ['4-room', '5-room']],
  ['Woodlands', null, ['3-room', '4-room', '5-room']],
  ['Bukit Batok', null, ['3-room', '4-room', '5-room']],
  ['Hougang', null, ['4-room']],
  ['Jurong East', null, ['3-room']],
  ['Jurong West', null, ['3-room', '4-room', '5-room']],
  ['Yishun', null, ['3-room', '4-room', '5-room']],
  ['Ang Mo Kio', null, ['3-room', '4-room']],
  ['Bedok', null, ['3-room', '4-room']],
  ['Choa Chu Kang', null, ['4-room']],
  ['Central Area', null, ['4-room']],
  ['Tampines', null, ['3-room', '4-room', '5-room']],
]) {
  for (const id of types) {
    test(`the ${town} ${id} station table and filters match the published sales by block`, () => checkLine(town, line, id));
  }
}

test('station lookups keep HDB street abbreviations and the published spelling of MRT stations', () => {
  for (const [file, street, block, station] of [
    ['mrt-blocks', 'BEDOK STH AVE 1', '22', 'Bedok'],
    ['mrt-blocks', 'JLN TECK WHYE', '150', 'Bukit Panjang'],
    ['mrt-blocks', 'LOR LEW LIAN', '1', 'Serangoon'],
    ['mrt-blocks', 'MARINE TER', '1', 'Marine Terrace'],
    ['mrt-blocks', 'BIDADARI PK DR', '103B', 'Potong Pasir'],
    ['mrt-blocks', 'TELOK BLANGAH HTS', '56', 'Telok Blangah'],
    ['mrt-blocks', "ST. GEORGE'S RD", '1', 'Boon Keng'],
    ['mrt-blocks', "ST. GEORGE'S LANE", '25A', 'Boon Keng'],
    ['mrt-blocks', 'TG PAGAR PLAZA', '1', 'Tanjong Pagar'],
    ['mrt-blocks', 'FARRER PK RD', '11', 'Farrer Park'],
    ['mrt-blocks', 'KG ARANG RD', '12', 'Katong Park'],
    ['mrt-blocks', 'ALJUNIED AVE 2', '115', 'MacPherson'],
    ['sengkang-lrt', 'JLN KAYU', '446B', 'Fernvale'],
  ]) {
    const { groups } = JSON.parse(read(`scripts/lib/hdb-${file}.json`));
    const matches = groups.filter(g => g.street === street && g.blocks.includes(block));
    assert.deepEqual(matches.map(g => g.station), [station], street);
  }
});

function checkLine(townName, line, id) {
  const { html, dir, page } = pages.find(({ page }) => page.town === townName.toUpperCase() && page.id === id);
  const network = line ? 'LRT' : 'MRT';
  const idPrefix = network.toLowerCase();
  const { groups, accessed } = JSON.parse(read(line ? `scripts/lib/hdb-${slug(townName)}-lrt.json` : 'scripts/lib/hdb-mrt-blocks.json'));
  const blocks = new Map();
  for (const { town, street, station, blocks: numbers } of groups) {
    if (!line && town !== townName) continue;
    assert.equal(town, townName);
    for (const n of numbers) {
      const key = street + '|' + n;
      assert.ok(!blocks.has(key), key);
      blocks.set(key, station);
    }
  }
  const samples = new Map();
  for (const [, block, street, attrs, cells] of html.matchAll(/<tr data-b="([^"]+)" data-s="([^"]+)"([^>]*)>(.*?)<\/tr>/g)) {
    const key = street + '|' + block;
    const station = blocks.get(key);
    const label = attrs.match(/data-station="([^"]+)"/)?.[1];
    if (!station) {
      assert.equal(label, undefined, key);
      continue;
    }
    if (!samples.has(station)) samples.set(station, []);
    samples.get(station).push({ key, label, cents: priceCents(cells.match(/data-label="Price">([^<]+)/)[1]),
      years: parseInt(cells.match(/data-label="Lease">([^<]+)/)[1], 10) });
  }
  const enough = rows => rows.length >= 10 && new Set(rows.map(r => r.key)).size >= 3;
  const eligible = [...samples].filter(([, rows]) => enough(rows));
  const section = html.split(`<section id="${idPrefix}-prices"`)[1]?.split('</section>')[0];
  assert.equal(Boolean(section), eligible.length >= (line ? 2 : 1));
  assert.equal(html.includes('id="sale-station"'), Boolean(section));
  assert.equal(read(`hdb-prices/${slug(townName)}/index.html`).includes(`href="/${dir}/#${idPrefix}-prices"`), Boolean(section));
  for (const [name, rows] of samples) {
    const show = Boolean(section) && enough(rows);
    assert.ok(rows.every(r => r.label === (show ? name : undefined)), name);
    assert.equal(html.includes(`<option value="${name}">${name} ${network}</option>`), show);
  }
  if (!section) return;
  const source = `https://www.lta.gov.sg/map/mrt/${line}/station_list.html`;
  if (line) {
    assert.ok(section.includes(`near the ${townName} LRT line`));
    assert.ok(section.includes(`href="${source}">${townName} LRT</a>`));
    if (townName === 'Sengkang') {
      assert.match(section, /nearest exit on the Sengkang LRT line/);
      assert.match(section, /exits A to D<\/a> under Sengkang MRT/);
      assert.ok([...blocks.values()].includes('Sengkang'));
    } else {
      assert.doesNotMatch(section, /Sengkang interchange/);
    }
  } else {
    assert.ok(html.includes('id="sale-station" aria-controls="sale-records" data-network="MRT"'));
    assert.ok(html.includes('href="#mrt-prices">By MRT station</a>'));
    assert.doesNotMatch(section, /\bLRT\b|undefined/);
  }
  const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap(m => JSON.parse(m[1])['@graph'] || []);
  const { citation } = nodes.find(n => n['@type'] === 'Dataset');
  assert.deepEqual(citation.filter(url => url.startsWith('https://www.lta.gov.sg/')), line ? [source] : []);
  assert.ok(citation.every(url => section.includes(`href="${url}"`)));
  assert.ok(section.includes('Location data accessed ' + accessed));
  assert.match(section, /500 m in a straight line/);
  const stops = [...section.matchAll(/data-station-sales="([^"]+)".*?data-label="Price">([^<]+).*?data-label="Sales">(\d+)/g)];
  assert.deepEqual(stops.map(s => s[1]).sort(), eligible.map(([s]) => s).sort());
  for (const [, name, price, count] of stops) {
    const values = samples.get(name).map(r => r.cents).sort((a, b) => a - b);
    assert.equal(Number(count), values.length);
    const middle = Math.floor(values.length / 2);
    const median = (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2;
    assert.equal(priceCents(price), Math.round(median / 100) * 100, name);
  }
  const n = eligible.reduce((total, [, rows]) => total + rows.length, 0);
  const facts = `${n} of ${salePrices(html).length} sales in the 12 months`;
  assert.ok(html.includes(facts));
  const cap = LIMITS[`${page.town} ${page.id}`];
  const upTo = values => values.filter(v => v <= cap * 100).length;
  const counts = eligible.map(([name, rows]) => [name, upTo(rows.map(r => r.cents))]);
  if (!line) {
    const total = counts.reduce((sum, [, count]) => sum + count, 0);
    const under = upTo(salePrices(html));
    assert.ok(section.includes(under ? `${total} of the ${under} sales within budget` : 'No sales in the town were within this budget.'));
    if (townName === 'Sembawang') {
      assert.ok(section.includes(`href="/hdb-prices/sembawang/${id === '4-room' ? '5-room' : '4-room'}/#mrt-budget"`));
    } else {
      assert.ok(!section.includes('at the same limit'));
    }
    if (counts.length > 2) {
      assert.ok(section.includes(`near MRT stations in ${townName}`));
    }
    const budget = section.split('<div id="mrt-budget">')[1];
    assert.ok(budget.includes(`Up to $${cap.toLocaleString('en-SG')}`));
    const rows = [...budget.matchAll(/<tr role="row"><td class="l" role="cell" data-label="MRT station">([^<]+)<\/td>(.*?)<\/tr>/g)];
    assert.deepEqual(rows.map(r => r[1]), stops.map(s => s[1]));
    const ranking = [];
    for (const [, name, cells] of rows) {
      const count = counts.find(([station]) => name === station)[1];
      const button = `data-station-sales="${name}" data-station-limit="${cap}"`;
      assert.equal(cells.includes(button), count > 0, name);
      const sales = samples.get(name);
      const longer = sales.filter(r => r.cents <= cap * 100 && r.years >= 60).length;
      const label = `${count} of ${sales.length}`;
      assert.ok(cells.includes(count ? `${button}>${label}</span>` : `>${label}</td>`));
      assert.equal(cells.includes('data-station-lease='), longer > 0, name);
      assert.ok(cells.includes(longer ? `data-station-lease="${name}" data-station-limit="${cap}">${longer}</span>`
        : 'data-label="Also 60+ yrs">0</td>'));
      if (count) ranking.push({ name, label, count, longer });
      else {
        const min = Math.min(...sales.map(row => row.cents));
        assert.ok(section.includes(`None of the ${sales.length} sales near ${name} MRT`));
        assert.ok(section.includes(`The lowest price there was $${Math.round(min / 100).toLocaleString('en-SG')}.`));
      }
    }
    if (ranking.length) {
      const best = ranking.sort((a, b) => b.longer - a.longer || b.count - a.count)[0];
      const period = section.match(/From (.*?), the median price/)[1];
      const price = ranking.filter(r => ranking.every(other => r.count >= other.count));
      const lease = ranking.filter(r => best.longer > 0 && r.longer === best.longer);
      const split = price.length > 1 || lease.length > 1 || (lease.length === 1 && price[0] !== lease[0]);
      assert.equal(section.includes('href="#mrt-budget"'), split);
      if (split) {
        const [first, second] = budget.split('<p>')[1].split('</p>')[0].split('. ');
        assert.ok(first.startsWith(`From ${period},`));
        assert.ok(first.includes(`the most ${id} sales within 500 m at $${cap.toLocaleString('en-SG')} or less`));
        for (const r of price) assert.ok(first.includes(r.name + ' MRT'));
        assert.ok(first.includes(price.length === 1 ? price[0].label : `(${price[0].count} sale${price[0].count === 1 ? '' : 's'} each)`));
        for (const r of lease) assert.ok(second.includes(r.name + ' MRT'));
        assert.ok(second.includes('at least 60 years left on the lease at sale'));
        if (lease.length) assert.ok(second.includes(`(${best.longer} sale`));
        return;
      }
      const sales = best.count === samples.get(best.name).length ? `all ${best.count}` : best.label;
      assert.ok(budget.includes(`For ${id} flats within 500 m of ${best.name} MRT, ${sales} sales were $${cap.toLocaleString('en-SG')} or less from ${period}.`));
      if (best.count > 1) {
        const quantity = !best.longer ? 'None of those flats' : best.longer === best.count ? `All ${best.count}` : `Of those, ${best.longer}`;
        assert.ok(budget.includes(`${quantity} had at least 60 years left on the lease at sale.`));
      }
    }
    return;
  }
  const ranked = counts.filter(([, count]) => count >= 5)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  assert.equal(section.includes('id="lrt-budget"'), ranked.length >= 2);
  assert.equal(section.includes('href="#lrt-budget-heading"'), ranked.length >= 2);
  if (ranked.length >= 2) {
    const examples = ranked.filter(([, n]) => n >= ranked[1][1]);
    const rows = section.split('<table class="station-counts"')[1].split('</tbody>')[0].split('<tr role="row">').slice(2);
    assert.equal(rows.length, ranked.length);
    for (const [i, [name, count]] of ranked.entries()) {
      const total = samples.get(name).length;
      const rank = 1 + ranked.filter(([, n]) => n > count).length;
      const label = ranked.filter(([, n]) => n === count).length > 1 ? 'Joint rank' : 'Rank';
      assert.ok(rows[i].includes(`${name}<br><small>${label} ${rank}</small>`), name);
      assert.ok(rows[i].includes(`data-station-sales="${name}" data-station-limit="${cap}">${count} of ${total}</span>`));
      assert.ok(rows[i].includes(`data-label="Share">${(100 * count / total).toFixed(1)}%</td>`));
    }
    const near = counts.reduce((sum, [, count]) => sum + count, 0);
    assert.ok(section.includes(`Of the ${upTo(salePrices(html))} sales within this budget, ${near} were in the station groups`));
    for (const [name, count] of examples) {
      assert.ok(section.includes(`data-station-sales="${name}" data-station-limit="${cap}">${name} · ${count} sales`));
    }
  }
  assert.ok(html.includes('href="#check-price">Check a flat</a>'));
}

test('the Jurong East 3-room guide links to the station comparison only when published', () => {
  const { html } = pages.find(({ dir }) => dir === 'hdb-prices/jurong-east/3-room');
  const town = read('hdb-prices/jurong-east/index.html');
  assert.equal(html.includes('href="/hdb-prices/jurong-east/#jurong-east-mrt"'), town.includes('id="jurong-east-mrt"'));
});

for (const town of ['Yishun', 'Bukit Panjang']) {
  test(`${town} compares 5-room and 4-room sales at the same $700,000 cap`, () => checkFiveRoomBudget(slug(town)));
}

function checkFiveRoomBudget(town) {
  const { html } = pages.find(({ dir }) => dir === `hdb-prices/${town}/5-room`);
  const { sales } = JSON.parse(read(`hdb-prices/${town}/sales.json`));
  const section = html.split('id="budget-compare"')[1].split('</section>')[0];
  const heading = section.match(/<h2 id="budget-heading">(.+?)<\/h2>/)[1];
  assert.equal(heading.replace(/<\/?span[^>]*>/g, ''), '5-room or 4-room for $700,000 or less?');
  assert.ok(section.includes(`href="/hdb-prices/${town}/4-room/#all-sales"`));
  for (const type of ['5-room', '4-room']) {
    const within = sales[type].filter(row => row[6] <= 700000);
    const areas = within.map(row => row[4]).sort((a, b) => a - b);
    const mid = (areas[Math.floor((areas.length - 1) / 2)] + areas[Math.floor(areas.length / 2)]) / 2;
    const cells = [...section.matchAll(/data-label="([45]-room)">([^<]+)</g)].filter(m => m[1] === type);
    assert.deepEqual(cells.map(m => m[2]), [String(within.length), `${mid} m²`, String(within.filter(row => row[5] >= 60).length)]);
  }
}

test('Yishun links to both 3-room price groups at the town limit, independently of the MRT limit', () => {
  const { html } = pages.find(({ dir }) => dir === 'hdb-prices/yishun/3-room');
  const { sales, streets } = JSON.parse(read('hdb-prices/yishun/sales.json'));
  const rows = sales['3-room'].filter(r => r[6] <= 400000).sort((a, b) => a[6] - b[6]);
  const longer = rows.filter(r => r[5] >= 60);
  const shorter = rows.filter(r => r[5] < 60);
  const body = html.match(/<section id="lowest-prices"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  const town = read('hdb-prices/yishun/index.html');
  const published = Math.min(longer.length, shorter.length) >= 5 && rows.every(r => r[5] != null);
  assert.equal(town.includes('href="/hdb-prices/yishun/3-room/#lowest-prices"'), published);
  assert.equal(Boolean(body), published);
  assert.ok(pages.every(p => p.html === html || !p.html.includes('id="lowest-prices"')));
  if (!published) return;
  for (const group of [longer, shorter]) {
    const price = group[0][6];
    assert.ok(group.some(([, block, street, , , , amount]) => amount === price &&
      body.includes(`<strong>$${price.toLocaleString('en-SG')}</strong> at Blk ${block} ${streets[street][1]}`)));
  }
  assert.ok(body.includes(`Of the ${rows.length} sales up to $400,000, <strong>${longer.length} had at least 60 years left`));
  assert.ok(body.includes(`hidden data-sale-budget="400000" aria-controls="sale-records">See all ${rows.length} `));
  assert.ok(body.includes(`hidden data-sale-budget="400000" data-sale-lease="60plus" aria-controls="sale-records">See ${longer.length} `));
  assert.ok(!body.includes('data-sale-budget="450000"'));
});

test('the lowest price comparison handles exact limits, ties, thin groups and missing data', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'YISHUN' && p.id === '3-room');
  const tx = Array.from({ length: 10 }, (_, i) => sale({
    remaining_lease: i < 5 ? '59 years 11 months' : '60 years',
    resale_price: i === 5 || i === 6 ? '370000.50' : '400000',
    month: i === 6 ? '2026-11' : '2026-10', block: String(i + 100),
  }));
  const render = (rows, months = window12) => lowestByLease('Yishun', page, rows, months, String);
  const body = render([...tx, sale({ resale_price: '400000.01' })]);
  assert.match(body, /lowest of 11 registered prices was <strong>\$370,000\.5<\/strong> at Blk 106/);
  assert.match(body, /For flats with under 60 years left, the lowest price was <strong>\$400,000/);
  assert.match(body, /Of the 10 sales up to \$400,000, <strong>5 had at least 60 years left/);
  assert.equal(render(tx.slice(1)), '');
  assert.equal(render(tx.slice(0, -1)), '');
  assert.equal(render(tx, window12.slice(1)), '');
  for (const extra of [{ resale_price: '0' }, { resale_price: 'unknown' }, { remaining_lease: '' }]) {
    assert.equal(render([...tx, sale(extra)]), '');
  }
});

test('the listing shortcut separates available homes from sales within the example budget', () => {
  for (const { html, page, dir } of pages) {
    const buyer = html.split('<section id="for-sale">')[1].split('</section>')[0];
    const limit = LIMITS[`${page.town} ${page.id}`];
    const town = page.town.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    assert.ok(buyer.includes('href="https://homes.hdb.gov.sg/home/finding-a-flat"'), dir);
    assert.match(buyer.split('</p>')[0], /<a href="\/buy\/#listing-help">HDB not loading\?<\/a>$/, dir);
    assert.equal(buyer.split('href="/buy/#listing-help"').length, 2, dir);
    assert.ok(buyer.includes(`Mode of sale to Resale and Location to ${town === 'Central Area' ? 'Central' : town}.`));
    assert.ok(buyer.includes('href="/buy/#compare-listings"'));
    assert.match(buyer, /registered sales.*current availability/);
    const prices = salePrices(html);
    assert.ok(prices.length && prices.every(cents => cents > 0));
    const total = prices.filter(cents => cents <= 100 * limit).length;
    const cap = `$${limit.toLocaleString('en-SG')}`;
    const noun = page.model ? 'maisonettes' : `${page.type} flats`;
    const lede = html.match(/<p class="lede">([^<]+)<\/p>/)[1];
    const period = lede.match(/^From (\w{3} \d{4}) to (\w{3} \d{4}), /);
    assert.ok(period && lede.endsWith(`${total} of ${prices.length} ${town} ${noun} sold for ${cap} or less.`), dir);
    const median = html.match(/data-vc-median>([^<]+)/)[1];
    const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(desc.includes(`median ${median} in the 12 months to ${period[2]}. ${total} of ${prices.length} sales were ${cap} or less.`), dir);
    assert.ok(html.includes(`<meta property="og:description" content="${desc}">`), dir);
    const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    assert.equal(graph.find(node => node.breadcrumb).description, desc, dir);
    const nav = html.match(/<nav class="sales-links"[\s\S]*?<\/nav>/)[0];
    assert.equal(nav.includes(`hidden data-sale-budget="${limit}" aria-controls="sale-records">Sales up to ${cap}</button>`), total > 0, dir);
    assert.ok(buyer.includes(`<strong>${total} of ${prices.length} ${town}`), dir);
    assert.ok(buyer.includes(`sold for $${limit.toLocaleString('en-SG')} or less`));
    assert.equal(buyer.includes(`hidden data-sale-budget="${limit}" aria-controls="sale-records"`), total > 0);
  }
});

test('maisonette ranks use the displayed dollars, include other types and skip sparse towns', () => {
  const rows = (town, n, price, model = 'Maisonette', type = 'EXECUTIVE') =>
    Array.from({ length: n }, () => sale({ town, flat_model: model, flat_type: type, resale_price: String(price) }));
  const all = [
    ...rows('YISHUN', 10, 900000), ...rows('BEDOK', 9, 899999.75), ...rows('BEDOK', 1, 980000, 'Model A-Maisonette', '5 ROOM'),
    ...rows('PASIR RIS', 9, 750000), ...rows('TAMPINES', 10, 999999, 'Premium Maisonette'),
    ...rows('SENGKANG', 5, 780000), ...rows('KALLANG/WHAMPOA', 4, 800000, 'Improved-Maisonette', '5 ROOM'),
    ...rows('BISHAN', 10, 1000000, 'Apartment'), ...rows('BEDOK', 1, 'invalid'), ...rows('YISHUN', 1, 0),
    sale({ town: 'PASIR RIS', flat_model: 'Maisonette', month: '2025-11' }),
  ];
  const prices = maisonetteTownPrices({ all, window12 });
  assert.equal(prices.n, 48);
  assert.equal(prices.executive, 43);
  assert.equal(prices.fiveRoom, 5);
  assert.deepEqual(prices.ranks.get('bedok'), { rank: 1, total: 3, tied: true });
  assert.deepEqual(prices.ranks.get('yishun'), prices.ranks.get('bedok'));
  assert.deepEqual(prices.ranks.get('tampines'), { rank: 3, total: 3, tied: false });
  assert.equal(prices.towns.find(row => row.slug === 'bishan').n, 0);
  assert.equal(prices.towns.find(row => row.slug === 'pasir-ris').n, 9);
  assert.equal(prices.towns.find(row => row.slug === 'kallang-whampoa').hasModel, false);
});

test('all maisonette sales count towards the national median, including towns without a rank', () => {
  const page = DETAIL_PAGES.find(p => p.id === 'maisonette');
  const tx = Array(10).fill(sale({ town: 'YISHUN', flat_type: 'EXECUTIVE', flat_model: 'Maisonette', resale_price: '900000' }));
  const more = (town, n, price, flat_model = 'Model A-Maisonette') => Array(n).fill(sale({ town, flat_type: '5 ROOM', flat_model, resale_price: String(price) }));
  const all = [...tx, ...more('BEDOK', 10, 800000), ...more('SENGKANG', 5, 750000),
    ...more('QUEENSTOWN', 4, 745000), ...more('PUNGGOL', 1, 600000, 'Improved')];
  const modelPrices = maisonetteTownPrices({ all, window12 });
  const townMeta = new Set(['yishun', 'sengkang']);
  const body = detailBody({ page, t: 'Yishun', townSlug: 'yishun', tx, st: detailStats(tx),
    window12, compare: [], modelPrices, townMeta, valueCard: '', esc: String });
  const answer = body.split('id="other-towns"')[1];
  assert.match(answer, /rank 2 of 2 towns.*\$100,000 above the Singapore median of \$800,000 across all 29/);
  assert.match(answer, /10 of these sales as Executive and 19 as 5-room/);
  assert.ok(answer.includes('href="/hdb-prices/sengkang/#maisonettes"'));
  assert.ok(!answer.includes('href="/hdb-prices/bedok/#maisonettes"'));
  assert.match(answer, /Sengkang.*\$750,000.*Unranked/);
  assert.ok(answer.includes('Queenstown (4)') && !answer.includes('$745,000'));
  assert.ok(answer.includes('No recorded maisonette sales in Punggol'));
});

test('town, national and maisonette guides distinguish all models from Executive only', () => {
  const { html } = pages.find(p => p.page.id === 'maisonette');
  const href = 'href="/hdb-prices/yishun/maisonette/#other-towns"';
  assert.ok(read('hdb-prices/yishun/index.html').includes(href));
  assert.ok(read('hdb-prices/executive-flat-prices.html').includes(href));
  assert.ok(html.includes('href="#other-towns">Town rankings</a>'));
  assert.ok(html.includes('href="/hdb-prices/executive-flat-prices.html#executive-model-ranks"'));
  const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap(m => JSON.parse(m[1])['@graph'] || []);
  const answer = graph.find(n => n['@type'] === 'FAQPage').mainEntity.find(q => q.name.includes('maisonette rank')).acceptedAnswer.text;
  assert.ok(html.split('id="other-towns"')[1].split('<table')[0].includes(`<p>${answer}</p>`));
  assert.equal(html.split(`<p>${answer}</p>`).length, 3);
});

test('each ranked town uses its own median and sales, with ties at the same rank', () => {
  const { html } = pages.find(p => p.page.id === 'maisonette');
  const table = html.split('class="mini model-ranks"')[1].split('</table>')[0];
  const rows = table.split('\n').filter(line => line.includes('data-label="Town"')).map(line => ({
    line, n: Number(line.match(/data-label="Sales">(?:<a [^>]*>)?(\d+)/)[1]),
    price: Number(line.match(/data-label="Median">\$([0-9,]+)/)[1].replaceAll(',', '')),
  }));
  const prices = rows.filter(row => row.n >= 10).map(row => row.price);
  assert.ok(prices.length > 1);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  for (const { line, price, n } of rows) {
    const prefix = prices.filter(x => x === price).length > 1 ? 'Joint rank' : 'Rank';
    const label = n < 10 ? 'Unranked' : `${prefix} ${prices.indexOf(price) + 1} of ${prices.length}`;
    assert.ok(line.includes(`<span>${label}</span>`));
    const town = line.match(/href="\/hdb-prices\/([a-z-]+)\/#maisonettes"/)?.[1];
    if (town) assert.ok(read(`hdb-prices/${town}/index.html`).includes('id="maisonettes"'));
  }
});

test('maisonette street counts include the limit, keep all-price medians and count each address once', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'YISHUN' && p.id === 'maisonette');
  const row = (street_name, price, block = '123') => sale({ town: page.town, flat_type: 'EXECUTIVE',
    flat_model: 'Maisonette', street_name, block, resale_price: String(price) });
  const render = tx => detailBody({ page, t: 'Yishun', townSlug: 'yishun', tx, st: detailStats(tx),
    window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  const first = [810000, 890000, 900000, 900000.01, 950000].map(n => row('YISHUN ST 61', n));
  const body = render([...first, row('YISHUN ST 81', 940000), row('YISHUN RING RD', 900000)]);
  assert.equal(body.split('id="by-street"').length, 2);
  assert.ok(body.indexOf('id="by-street"') < body.indexOf('id="sale-records"'));
  assert.ok(body.includes('4 maisonettes sold for $900,000 or less</strong> across 2 blocks on 2 streets.'));
  assert.ok(body.includes('data-label="Median">$900,000</td><td role="cell" data-label="Up to $900,000"><span data-budget-street="YISHUN ST 61" data-street-limit="900000">3 of 5</span>'));
  assert.ok(body.includes('data-label="Median">–</td><td role="cell" data-label="Up to $900,000">0 of 1</td>'));
  assert.ok(!body.includes('data-budget-street="YISHUN ST 81"'));
  assert.ok(render([row('YISHUN ST 61', 900000)]).includes('1 maisonette sold for $900,000 or less</strong> across 1 block on 1 street.'));
  assert.doesNotMatch(render([row('YISHUN ST 61', 0), row('YISHUN ST 61', 900001)]), /data-budget-street|across 0 blocks/);
});

test('town and maisonette pages agree on the street link, limit and transaction counts', () => {
  const { page, html } = pages.find(p => p.dir === 'hdb-prices/yishun/maisonette');
  const town = read('hdb-prices/yishun/index.html');
  assert.ok(town.includes('href="/hdb-prices/yishun/maisonette/#by-street">Which Yishun streets had maisonettes at $900,000 or less?'));
  assert.ok(html.includes('id="by-street">Which Yishun streets had maisonettes at $900,000 or less?'));
  const rows = [...html.matchAll(/<tr data-b="[^"]+" data-s="([^"]+)".*?data-label="Price">([^<]+)</g)];
  const streets = [...html.matchAll(/data-street-sales="([^"]+)">([^<]+)<.*?data-label="Up to \$900,000">(?:<span [^>]*>)?(\d+) of (\d+)/g)];
  assert.equal(streets.length, new Set(rows.map(r => r[1])).size);
  for (const [, street, name, n, total] of streets) {
    const group = rows.filter(r => r[1] === street);
    assert.equal(group.length, Number(total), name);
    assert.equal(group.filter(r => priceCents(r[2]) <= page.budget * 100).length, Number(n), name);
    assert.equal(html.includes(`data-budget-street="${street}" data-street-limit="${page.budget}"`), Number(n) > 0);
    assert.equal(rows.filter(r => saleFilter(name)('', r[1], streetName(r[1]))).length, group.length, name);
  }
  for (const p of pages) {
    assert.doesNotMatch(p.html, /lease explains little/);
    if (!p.page.added && !p.page.model) assert.doesNotMatch(p.html, /data-budget-street=/);
  }
});

test('flat guides show exact budget counts by street with medians at all prices', () => {
  for (const { page, html, dir } of pages.filter(p => p.page.added && !p.page.model)) {
    const section = html.split('id="by-street"')[1].split('id="by-quarter"')[0];
    const budget = '$' + page.budget.toLocaleString('en-SG');
    assert.ok(section.includes(`Up to ${budget}`), dir);
    const sales = [...html.matchAll(/<tr data-b="[^"]+" data-s="([^"]+)".*?data-label="Price">([^<]+)</g)];
    const streets = [...section.matchAll(/data-street-sales="([^"]+)">([^<]+)<.*?data-label="Median">([^<]+)<.*?data-label="Up to [^"]+">(?:<span [^>]*>)?(\d+) of (\d+)/g)];
    assert.deepEqual(new Set(streets.map(s => s[1])), new Set(sales.map(s => s[1])), dir);
    let previous = Infinity;
    for (const [, raw, name, med, n, total] of streets) {
      const prices = sales.filter(s => s[1] === raw).map(s => priceCents(s[2])).sort((a, b) => a - b);
      assert.equal(prices.length, Number(total), name);
      assert.equal(prices.filter(x => x <= page.budget * 100).length, Number(n), name);
      assert.ok(Number(n) <= previous, dir);
      previous = Number(n);
      assert.equal(section.includes(`data-budget-street="${raw}" data-street-limit="${page.budget}"`), Number(n) > 0, name);
      const mid = prices.length / 2;
      if (prices.length < 5) assert.equal(med, '–', name);
      else assert.equal(priceCents(med), Math.round((prices[Math.floor(mid)] + prices[Math.ceil(mid) - 1]) / 200) * 100, name);
    }
  }
});

function streetExample(rows) {
  const page = DETAIL_PAGES.find(p => p.town === 'JURONG WEST' && p.id === '5-room');
  const tx = rows.flatMap(([street, years, n, price = page.budget]) => Array.from({ length: n }, () =>
    sale({ flat_type: page.ft, street_name: street, remaining_lease: years, resale_price: String(price) })));
  const body = detailBody({ page, t: 'Jurong West', townSlug: 'jurong-west', tx, st: detailStats(tx),
    window12, compare: [], rent: null, valueCard: '', esc: String });
  return body.split('id="by-street"')[1].split('id="by-quarter"')[0];
}

test('every street tied at the limit is named with its own remaining lease count', () => {
  const example = streetExample([
    ['ST 11', '59 years 11 months', 5], ['ST 11', '80 years', 2, 600000.01],
    ['ST 22', '60 years', 5], ['ST 33', '80 years', 12, 605000],
  ]);
  assert.match(example, /Street 11 and Street 22 tied for the most sales within budget, with 5 each/);
  assert.match(example, /none on Street 11 and 5 on Street 22 had at least 60 years left/);
  assert.ok(!example.includes('data-budget-street="ST 33"'));
  assert.match(example, /data-street-sales="ST 33">.*0 of 12/);
});

test('small or incomplete street samples do not support a lease claim', () => {
  const small = streetExample([['ST 11', '65 years', 4], ['ST 22', '60 years', 3]]);
  assert.doesNotMatch(small, /most sales within budget|years left on the lease/);
  const missing = streetExample([['ST 11', '65 years', 4], ['ST 11', '', 1], ['ST 22', '60 years', 3]]);
  assert.match(missing, /Street 11 had the most sales within budget \(5 of 5\)/);
  assert.doesNotMatch(missing, /years left on the lease/);
});

test('the two flat types use the same inclusive price limit, with complete size and lease samples', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'BUKIT BATOK' && p.id === '4-room');
  const rows = (flat_type, size) => ['59 years 11 months', '60 years', '50 years', '69 years', '77 years']
    .map((remaining_lease, i) => sale({ flat_type, remaining_lease, floor_area_sqm: String(size + i), resale_price: '650000' }));
  const home = rows('4 ROOM', 90);
  const peer = [...rows('5 ROOM', 115), sale({ flat_type: '5 ROOM', resale_price: '650000.01', remaining_lease: '88 years' })];
  const render = (tx, others) => detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx,
    st: detailStats(tx), window12, compare: [], rent: null, other: { med: 650000, tx: others }, valueCard: '', esc: String });
  const body = render(home, peer);
  assert.ok(body.includes('4-room or 5-room for $650,000 or less?'));
  assert.ok(body.includes('href="/hdb-prices/bukit-batok/5-room/#all-sales"'));
  const comparison = body.split('id="budget-compare"')[1].split('</section>')[0];
  assert.deepEqual([...comparison.matchAll(/data-label="Within budget">([^<]+)<.*?data-label="4-room">([^<]+)<.*?data-label="5-room">([^<]+)</g)]
    .map(m => m.slice(1)), [['Sales', '5', '5'], ['Median area', '92 m²', '117 m²'], ['60+ years left', '3', '3']]);
  for (const bad of [home.slice(1), [...home, sale({ remaining_lease: '' })], [...home, sale({ floor_area_sqm: '' })]]) {
    assert.ok(!render(bad, peer).includes('60+ years left'));
    assert.ok(!render(home, bad).includes('60+ years left'));
  }
});

test('Bukit Batok 2-room size filters split sales at 45 square metres', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'BUKIT BATOK' && p.id === '2-room');
  const tx = ['44.99', '45'].map(floor_area_sqm => sale({ flat_type: page.ft, floor_area_sqm }));
  const html = detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx, st: detailStats(tx),
    window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  assert.match(html, /data-size-sales="small">Under 45<.*?data-label="Sales">1</);
  assert.match(html, /data-size-sales="large">45 or more<.*?data-label="Sales">1</);
  assert.ok(!html.includes('60+ years left'));
});

test('the Jurong West 5-room guide counts 60-year leases only among sales within budget', () => {
  const { page, html } = pages.find(({ dir }) => dir === 'hdb-prices/jurong-west/5-room');
  assert.equal(page.budget, 600000);
  assert.ok(html.includes('href="/hdb-prices/jurong-west/4-room/"'));
  assert.ok(read('hdb-prices/index.html').includes('href="/hdb-prices/jurong-west/5-room/"'));
  const render = (leases) => {
    const tx = leases.map(remaining_lease => sale({ remaining_lease, resale_price: '600000' }));
    tx.push(sale({ remaining_lease: '72 years', resale_price: '600000.01' }));
    return detailBody({ page, t: 'Jurong West', townSlug: 'jurong-west', tx, st: detailStats(tx),
      window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  };
  const known = ['59 years 11 months', '60 years', '60 years 01 month', '58 years', '61 years'];
  assert.match(render(known), /Of these, 3 had at least 60 years left on the lease at sale/);
  assert.doesNotMatch(render([...known, '']), /had at least 60 years left/);
  assert.doesNotMatch(render(known.slice(1)), /had at least 60 years left/);
});

test('lease shortcuts use the same budget as the all-lease count and round the matching median once', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'BEDOK' && p.id === '4-room');
  function render(years, prices) {
    const tx = years.map((y, i) => sale({
      remaining_lease: y, resale_price: prices?.[i] || '650000',
    }));
    return detailBody({ page, t: 'Bedok', townSlug: 'bedok', tx, st: detailStats(tx),
      window12, compare: [], rent: null, other: null, valueCard: '', esc: String })
      .split('<section id="for-sale">')[1].split('</section>')[0];
  }
  const both = ['59 years 11 months', '60 years', '72 years', '70 years', '61 years', '78 years', '82 years'];
  const mixed = render(both, ['350000', '650000', '624000', '617000.50', '611000', '602000', '650000.01']);
  assert.match(mixed, /6 of 7 Bedok/);
  assert.match(mixed, /Of these, 5 had at least 60 years left/);
  assert.match(mixed, /median price for those 5 was \$617,001/);
  assert.match(mixed, /hidden data-sale-budget="650000" data-sale-lease="60plus"[^>]+>Show 5 with 60\+ years left/);
  const all = render(both.slice(1));
  assert.match(all, /All 6 had 60 to 82 years left/);
  assert.doesNotMatch(all, /data-sale-lease/);
  assert.match(render(Array(5).fill('59 years')), /All 5 had 59 years left/);
  assert.doesNotMatch(render(both.slice(0, 5)), /median price for those|data-sale-lease/);
  for (const years of [both.slice(0, 4), [...both, ''], [...both, '-1 year']]) {
    assert.doesNotMatch(render(years), /Of these,|data-sale-lease|years left on the lease/);
  }
});

test('Ang Mo Kio keeps its main price and reports the lease range only for sales within the lower town budget', () => {
  const { page, html } = pages.find(({ dir }) => dir === 'hdb-prices/ang-mo-kio/3-room');
  assert.equal(page.budget, 450000);
  const render = (rows) => {
    const tx = [...rows, sale({ resale_price: '400000.01', remaining_lease: '88 years' })];
    return detailBody({ page, t: 'Ang Mo Kio', townSlug: 'ang-mo-kio', tx, st: detailStats(tx),
      window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  };
  const rows = [370000, 380000, 385000, 398000, 400000]
    .map((price, i) => sale({ resale_price: String(price), remaining_lease: (48 + i) + ' years 11 months' }));
  const body = render(rows);
  assert.match(body, /Show 6 sales up to \$450,000/);
  assert.match(body, /Dec 2025 to Nov 2026, 5 of 6 Ang Mo Kio 3-room flats sold for \$400,000 or less/);
  assert.match(body, /48 to 52 whole years left on the lease<\/strong> at sale. The median price was \$385,000/);
  assert.match(body, /hidden data-sale-budget="400000" aria-controls="sale-records">Show 5 sales up to \$400,000/);
  assert.doesNotMatch(render(rows.slice(1)), /id="lease-budget"/);
  for (const remaining_lease of ['', '-1 years', '100 years']) {
    assert.doesNotMatch(render([...rows, sale({ remaining_lease })]), /id="lease-budget"/);
  }
  const sales = [...html.matchAll(/<tr data-b=.*?data-label="Lease">([^<]+)<.*?data-label="Price">([^<]+)</g)]
    .map(m => ({ years: parseInt(m[1], 10), cents: priceCents(m[2]) })).filter(saleLimits({ price: '400000' }));
  const expected = matchedLease(sales);
  assert.equal(html.includes('id="lease-budget"'), Boolean(expected));
  if (expected) {
    const block = html.split('id="lease-budget"')[1].split('</section>')[0];
    assert.ok(block.includes(expected.split(' left on')[0].replace(' year', ' whole year')));
    assert.ok(block.includes('Show ' + sales.length + ' sales up to $400,000'));
    assert.ok(block.includes('median price was $' + detailMedian(sales).toLocaleString('en-SG')));
  }
});

test('the Sengkang 2-room shortcut requires ten comparable sales and includes each cutoff', () => {
  const page = DETAIL_PAGES.find(p => p.town === 'SENGKANG' && p.id === '2-room');
  const row = overrides => sale({ town: page.town, flat_type: page.ft, floor_area_sqm: '45', remaining_lease: '60 years', ...overrides });
  const render = tx => detailBody({ page, t: 'Sengkang', townSlug: 'sengkang', tx, st: detailStats(tx),
    window12, compare: [], rent: null, other: null, valueCard: '', esc: String })
    .split('<section id="for-sale">')[1].split('</section>')[0];
  const matches = Array.from({ length: 10 }, (_, i) => row({ resale_price: String(391000 + i * 1000) }));
  const others = [row({ floor_area_sqm: '44.9' }), row({ remaining_lease: '59 years 11 months' }), row({ resale_price: '400000.01' })];
  const mixed = render([...matches, ...others]);
  assert.match(mixed, /12 of 13 Sengkang 2-room flats/);
  assert.match(mixed, /Of 11 flats with at least 45 m² and 60 years left on the lease at sale, 10 sold for \$400,000 or less\. Their median price was \$395,500/);
  assert.match(mixed, /hidden data-sale-budget="400000" data-sale-size="large" data-sale-lease="60plus"[^>]+>Show 10 sales with 45\+ m² and 60\+ years left/);
  assert.doesNotMatch(render(matches), /data-sale-size|flats with at least/);
  assert.doesNotMatch(render([...matches.slice(1), ...others]), /data-sale-size|flats with at least/);
  for (const missing of [{ floor_area_sqm: '' }, { remaining_lease: '' }]) {
    assert.doesNotMatch(render([...matches, ...others, row(missing)]), /data-sale-size|flats with at least/);
  }
});

test('the size and lease shortcut selects the advertised 2-room sales and median after each refresh', () => {
  const { html } = pages.find(({ dir }) => dir === 'hdb-prices/sengkang/2-room');
  const buyer = html.split('<section id="for-sale">')[1].split('</section>')[0];
  const rows = [...html.matchAll(/<tr data-b=.*?data-size="([^"]+)".*?data-label="Lease">([^<]+)<.*?data-label="Price">([^<]+)<.*?data-label="Area">([^<]+)</g)]
    .map(m => ({ size: m[1], years: parseInt(m[2], 10), cents: priceCents(m[3]), area: parseFloat(m[4]) }));
  assert.equal(rows.length, salePrices(html).length);
  const within = rows.filter(s => s.cents <= 40000000);
  const comparable = rows.filter(s => s.years >= 60 && s.area >= 45);
  const expected = comparable.filter(s => s.cents <= 40000000);
  const filtered = rows.filter(saleLimits({ price: '400000', size: 'large', lease: '60plus' }));
  assert.deepEqual(filtered, expected);
  const show = expected.length >= 10 && expected.length < within.length;
  assert.equal(buyer.includes('data-sale-size='), show);
  if (show) {
    assert.ok(buyer.includes(`Of ${comparable.length} flats with at least 45 m²`));
    assert.ok(buyer.includes(`Show ${expected.length} sales with 45+ m² and 60+ years left`));
    assert.ok(buyer.includes(`Their median price was $${detailMedian(expected).toLocaleString('en-SG')}.`));
  }
});

test('the lease shortcut opens exactly the recorded longer leases at or below the published limit', () => {
  const selected = pages.filter(({ page }) => page.compareLeases);
  assert.equal(selected.length, 22);
  assert.ok(selected.some(({ dir }) => dir === 'hdb-prices/bukit-batok/3-room'));
  assert.ok(selected.some(({ dir }) => dir === 'hdb-prices/jurong-west/3-room'));
  assert.ok(selected.some(({ dir }) => dir === 'hdb-prices/yishun/maisonette'));
  for (const route of ['hougang/3-room', 'pasir-ris/5-room', 'sengkang/5-room', 'jurong-east/3-room', 'punggol/4-room', 'yishun/5-room', 'bukit-panjang/3-room', 'bukit-panjang/5-room', 'sembawang/5-room', 'choa-chu-kang/4-room', 'ang-mo-kio/4-room', 'clementi/3-room', 'clementi/4-room']) {
    assert.ok(selected.some(({ dir }) => dir === 'hdb-prices/' + route), route);
  }
  for (const { page, html, dir } of selected) {
    const buyer = html.split('<section id="for-sale">')[1].split('</section>')[0];
    const rows = [...html.matchAll(/<tr data-b=.*?data-label="Lease">([^<]+)<.*?data-label="Price">([^<]+)</g)]
      .map(m => ({ years: parseInt(m[1], 10), cents: priceCents(m[2]) }));
    assert.equal(rows.length, salePrices(html).length, dir);
    const price = String(page.budget);
    const within = rows.filter(saleLimits({ price }));
    const long = within.filter(saleLimits({ lease: '60plus' }));
    const known = within.length >= 5 && within.every(s => Number.isInteger(s.years) && s.years >= 0);
    const show = known && long.length >= 5 && long.length < within.length;
    assert.equal(buyer.includes('data-sale-lease='), show, dir);
    if (known && long.length === within.length) {
      const years = within.map(s => s.years);
      const lo = Math.min(...years), hi = Math.max(...years);
      const range = lo === hi ? String(lo) : lo + ' to ' + hi;
      assert.ok(buyer.includes('All ' + within.length + ' had ' + range + ' years left on the lease at sale.'), dir);
    }
    if (show) {
      const median = matchedMedian(long).toLocaleString('en-SG');
      assert.ok(buyer.includes(`median price for those ${long.length} was $${median}.`), dir);
      assert.ok(buyer.includes(`data-sale-budget="${price}" data-sale-lease="60plus"`), dir);
      assert.ok(buyer.includes(`Show ${long.length} with 60+ years left`), dir);
    }
  }
});

test('budget examples include the endpoint and omit empty actions and thin medians', () => {
  function render(prices) {
    const tx = prices.map(resale_price => sale({ resale_price: String(resale_price) }));
    const args = { page: DETAIL_PAGES[0], t: 'Bukit Batok', st: detailStats(tx), latestFullMonth: window12[0] };
    const count = prices.filter(price => price > 0 && price <= 400000).length;
    assert.ok(detailCopy(args).budgetSummary.startsWith(`${count} of ${prices.length} Bukit Batok`));
    const body = detailBody({ ...args, townSlug: 'bukit-batok', tx,
      window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
    assert.equal((body.match(/hidden data-sale-budget="400000"/g) || []).length, count ? 2 : 0);
    return body.split('<section id="for-sale">')[1].split('</section>')[0];
  }
  const empty = render(Array(5).fill(400000.01));
  assert.match(empty, /0 of 5 Bukit Batok/);
  assert.doesNotMatch(empty, /data-sale-budget|median floor area/);
  assert.doesNotMatch(render([0, -1, 400000.01, 410000, 420000]), /data-sale-budget/);
  const one = render([400000, 400000.01, 410000, 420000, 430000]);
  assert.match(one, /Show 1 sale up to \$400,000/);
  assert.doesNotMatch(one, /median floor area/);
  assert.match(render(Array(5).fill(400000)), /Their median floor area was 67 m²/);
});

test('contact fields stay disabled until the script is ready, with WhatsApp and phone outside them', () => {
  for (const html of [...pages.map((p) => p.html), read('insights/sell-hdb-first-or-buy-condo-first.html')]) {
    const form = html.match(/<form id="flatCheckForm"[\s\S]*?<\/form>/)[0];
    assert.equal((form.match(/<fieldset/g) || []).length, (form.match(/<fieldset[^>]* disabled hidden>/g) || []).length);
    const outside = form.replace(/<fieldset[\s\S]*?<\/fieldset>/g, '');
    assert.doesNotMatch(outside, /<input|<select|<button/);
    assert.match(outside, /href="https:\/\/wa\.me\/6581881488\?text=/);
    assert.match(outside, /href="tel:\+6581881488"/);
    assert.match(form, /href="\/privacy-policy\.html"/);
    assert.ok(html.includes('<script src="/js/recaptcha-helper.js" defer></script>') && html.includes('<script src="/js/flat-check.js" defer></script>'));
    assert.ok(html.includes('<link rel="stylesheet" href="/assets/flat-check.css">'));
  }
});

test('flat checks offer a private, intent-specific WhatsApp draft even before a search', async () => {
  const on = {};
  const listen = (event, fn) => { on[event] = fn; };
  const intent = { value: 'Buying' };
  const label = { textContent: '5-room' };
  const heading = {
    childNodes: [{ textContent: 'Own a ' }, label, { textContent: ' flat in Jurong West?' }],
    get textContent() { return this.childNodes.map(node => node.textContent).join(''); },
    set textContent(text) { this.childNodes.splice(0, this.childNodes.length, { textContent: text }); },
    replaceChildren(...nodes) { this.childNodes.splice(0, this.childNodes.length, ...nodes); },
  };
  const legend = { textContent: 'Step 1 of 2: your flat' };
  const first = { addEventListener: listen, querySelector: s => s === 'legend' ? legend : null };
  const attrs = {};
  const seller = 'https://wa.me/6581881488?text=Owner%20draft';
  const phone = { textContent: 'call +65 8188 1488' };
  const matches = { setAttribute(k, v) { this[k] = v; } };
  const actions = {
    querySelector: () => phone,
    replaceChildren(...links) { this.links = links; },
    setAttribute(k, v) { this[k] = v; },
  };
  const link = {
    href: seller, textContent: 'WhatsApp Joe', parentElement: actions,
    addEventListener: listen, setAttribute(k, v) { attrs[k] = v; },
  };
  const parts = {
    '[data-step="1"]': first, '[data-show]': { addEventListener() {} },
    '[data-cta="whatsapp-flat-check"]': link, '[data-matches]': matches,
  };
  const form = {
    elements: { intent, block: { value: '888A' }, name: { value: 'Private' }, phone: { value: '80000000' } },
    getAttribute: k => ({ 'data-town': 'Jurong West', 'data-noun': '5-room flat' })[k],
    addEventListener: listen, querySelector: s => parts[s] || null,
  };
  vm.runInNewContext(read('js/flat-check.js'), {
    window: { addEventListener: listen },
    document: { getElementById: id => id === 'flatCheckForm' ? form : heading, addEventListener() {} },
    queueMicrotask,
  });
  const draft = () => {
    const url = new URL(link.href);
    assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
    assert.deepEqual([...url.searchParams.keys()], ['text']);
    assert.doesNotMatch(decodeURIComponent(link.href), /888A|Private|80000000/);
    return url.searchParams.get('text');
  };
  const buyer = draft();
  assert.equal(actions.links[0], link);
  assert.equal(actions.links[1], phone);
  assert.equal(actions['data-jt-result-actions'], '');
  assert.equal(matches['data-jt-result-actions'], '');
  assert.match(heading.textContent, /5\u2011room flat in Jurong West/);
  assert.match(buyer, /a 5-room flat in Jurong West.*asking price/);
  assert.doesNotMatch(buyer + heading.textContent, /own|sell/i);
  assert.doesNotMatch(legend.textContent, /of 2/);
  assert.match(link.textContent, /asking price/);
  assert.equal(attrs['data-lead-type'], 'hdb_buyer');
  intent.value = 'Just checking';
  on.input();
  assert.match(draft(), /check recent prices for a 5-room flat in Jurong West/);
  assert.doesNotMatch(draft(), /own|buy|sell/i);
  assert.equal(attrs['data-lead-type'], 'valuation');
  intent.value = 'Selling';
  on.change();
  assert.equal(link.href, seller);
  assert.equal(link.textContent, 'WhatsApp Joe');
  assert.match(heading.textContent, /^Own/);
  assert.equal(heading.childNodes[1], label);
  assert.match(legend.textContent, /Step 1 of 2/);
  intent.value = 'Buying';
  on.pageshow();
  assert.equal(draft(), buyer);
  on.reset();
  intent.value = 'Selling';
  await Promise.resolve();
  assert.equal(link.href, seller);
  intent.value = 'Buying';
  on.click();
  assert.equal(draft(), buyer);
});

test('thin groups show no median, and one lease band is described rather than compared', () => {
  const page = DETAIL_PAGES[0];
  const tx = [
    ...Array.from({ length: 10 }, (_, i) => sale({ resale_price: String(400000 + i * 1000) })),
    ...Array.from({ length: 4 }, () => sale({ street_name: 'BT BATOK CTRL', remaining_lease: '90 years', storey_range: '13 TO 15', resale_price: '600000' })),
  ];
  assert.equal(tx.filter(matches(page)).length, 14);
  const st = detailStats(tx);
  assert.equal(st.lease.find((b) => b.n === 4).med, null);
  assert.equal(st.floors.find((b) => b.n === 4).med, null);
  const html = detailBody({ page, t: 'Bukit Batok', townSlug: 'bukit-batok', tx, st, window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  assert.match(html, /<span data-street-sales="BT BATOK CTRL">Bukit Batok Central<\/span><\/td><td role="cell" data-label="Median">–<\/td><td role="cell" data-label="Sales">4<\/td>/);
  assert.match(html, /58 to 90 years left at sale\. Only one lease band had at least 5 sales\./);
  assert.doesNotMatch(html, /lease explains/);
  assert.doesNotMatch(html, /Rent it out|Move to a|undefined|NaN/);
  const [, faq] = detailSchema({ page, t: 'Bukit Batok', st, canonical: 'https://joetay.com/x/', window12, dateModified: '2026-12-27', DATASET: 'd' });
  assert.equal(faq.mainEntity.length, 3);
  assert.ok(detailCopy({ page, t: 'Bukit Batok', st, latestFullMonth: '2026-11' }).title.length <= 60);
  assert.equal(streetName('BT BATOK WEST AVE 9'), 'Bukit Batok West Avenue 9');
  assert.ok(flatCheckHtml({ page, t: 'Bukit Batok', st, esc: String }).includes('data-hdb-type="3-room"'));
});

// Joe's alert prints only these fields, so the flat and the plan must be in them.
test('the guide form sends the flat, plan and contact details, and never before the spam floor', async () => {
  let now = 0; let timer; let submit;
  const calls = [];
  const field = (value) => ({ value });
  const send = { disabled: false, textContent: 'Ask Joe to check my numbers' };
  const group = { disabled: true, hidden: true };
  const elements = {
    address: field('Blk 123 Yishun Ring Road'), hdb_type: field('4-room'), condo_budget: field('$1.2m to $1.5m'), loan_left: field('$250,000'),
    selling_timeline: field('Within 6 months'), name: field(' Test '), phone: field('91234567'),
  };
  const form = {
    elements,
    getAttribute: (name) => (name === 'data-intent' ? 'Selling to buy a condo' : null),
    querySelector: (s) => (s === '[data-send]' ? send : s === 'fieldset' ? group : null),
    addEventListener: (event, fn) => { submit = fn; },
    checkValidity: () => true,
    requestSubmit: () => submit({ preventDefault() {} }),
  };
  vm.runInNewContext(read('js/flat-check.js'), {
    window: { location: { pathname: '/insights/sell-hdb-first-or-buy-condo-first.html' } },
    document: { getElementById: () => form, addEventListener() {} },
    Date: class extends Date { static now() { return now; } },
    setTimeout: (callback, delay) => { timer = { callback, delay }; },
    fetch: (url, options) => { calls.push([url, JSON.parse(options.body)]); return new Promise(() => {}); },
  });
  assert.ok(!group.disabled && !group.hidden);
  now = 500;
  form.requestSubmit();
  form.requestSubmit();
  assert.equal(calls.length, 0);
  const serverFloor = Number(read('netlify/functions/submit-lead.js').match(/tOnForm\s*<\s*(\d+)/)[1]);
  assert.ok(now + timer.delay >= serverFloor);
  now += timer.delay;
  timer.callback();
  assert.equal(calls.length, 1);
  const [url, body] = calls[0];
  assert.equal(url, '/.netlify/functions/submit-lead');
  assert.equal(body.lead_type, 'valuation');
  assert.equal(body.full_name, 'Test');
  assert.equal(body.hdb_type, '4-room');
  assert.equal(body.detected_address, 'Blk 123 Yishun Ring Road');
  assert.equal(body.selling_timeline, 'Within 6 months; condo budget $1.2m to $1.5m; loan left $250,000');
  assert.equal(body.intent, 'Selling to buy a condo');
  assert.ok(body.time_on_form_ms >= serverFloor);
});

test('block checks compare the entire selected street, including hidden sales and other floors', () => {
  const street = 'JURONG WEST ST 65';
  const sale = (b, cents, s = street) => ({ row: { hidden: true, dataset: { b, s } }, cents });
  const rows = [
    sale('673C', 57800000), sale('673C', 59200000), sale('673C', 61000000),
    sale('673A', 63000000), sale('671', 64400000), sale('672', 70700000),
    sale('673C', 99000000, 'JURONG WEST ST 64'), sale('673B', 39000000, 'JURONG WEST ST 651'),
  ];
  assert.deepEqual(streetComparison(rows, street, ' 673c '), { count: 6, median: 620000, own: 3 });
  assert.deepEqual(streetComparison(rows, street, '673'), { count: 6, median: 620000, own: 0 });
  assert.equal(streetComparison(rows.slice(0, 4), street, '673C'), null);
  assert.equal(streetComparison(rows, 'other', '673C'), null);
  assert.equal(streetComparison(rows.concat(sale('671', null)), street, '673C'), null);
  assert.equal(streetComparison(rows.map(r => sale('673C', r.cents)), street, '673C'), null);
  assert.ok(rows.every(r => r.row.hidden), 'no filters change just because the visitor checks a block');
});

test('editing a sales filter only changes affected rows and street summaries', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const writes = [];
  function watch(obj) {
    return new Proxy(obj, { set(target, key, value) {
      writes.push([key, value]);
      target[key] = value;
      return true;
    } });
  }
  const control = () => ({
    value: '', addEventListener(event, handler) { this[event] = handler; },
    remove() {}, replaceWith() {}, setAttribute() {},
  });
  const rows = ['101', '102', '103'].map(b => watch({
    hidden: false, dataset: { b, s: 'EAST RD' },
    cells: [null, null, { textContent: '62 yrs' }, { textContent: '390000' }],
  }));
  const title = watch({ textContent: 'East Road (3)' });
  const group = watch({ hidden: false, open: false, querySelector: () => title, querySelectorAll: () => rows });
  const street = { ...control(), dataset: { streetSales: 'EAST RD' }, textContent: 'East Road' };
  const query = control();
  const controls = { '#sale-query': query, 'button': control(), '[role="status"]': { textContent: 'Search' } };
  const context = { priceCents, document: {
    getElementById: () => null, createElement: control,
    querySelectorAll: key => key === '[data-street-sales]' ? [street] : [],
  } };
  vm.runInNewContext(source, context);
  context.setup({ querySelector: key => controls[key] }, {
    querySelectorAll: key => key === 'tr[data-b]' ? rows : [group],
  });
  assert.deepEqual(writes, []);
  query.value = '101';
  query.input();
  assert.deepEqual(rows.map(row => row.hidden), [false, true, true]);
  assert.equal(title.textContent, 'East Road (1)');
  assert.ok(group.open);
  writes.length = 0;
  query.value = '101 East';
  query.input();
  assert.deepEqual(writes, []);
  query.value = '102';
  query.input();
  assert.deepEqual(writes, [['hidden', true], ['hidden', false]]);
  query.value = '';
  query.input();
  assert.equal(title.textContent, 'East Road (3)');
  assert.ok(!group.open && rows.every(row => !row.hidden));
});

test('returning to recorded sales reconciles restored controls and keeps only a valid search in this history entry', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const input = (value = '') => ({
    value, setAttribute() {}, removeAttribute() {}, remove() {}, replaceWith() {}, focus() {},
    addEventListener(event, handler) { this[event] = handler; },
  });
  const on = {};
  const history = {
    state: { other: 42 }, writes: 0,
    replaceState(state, title, url) {
      this.writes++;
      this.state = state;
      this.url = url;
    },
  };
  const status = { textContent: 'Search' };
  const query = input(), budget = input(), size = input(), lease = input(), station = input();
  const limits = { open: false, querySelector: () => null };
  const clear = input();
  const controls = {
    '#sale-query': query, '#sale-limits': limits, '#sale-price': budget, '#sale-size': size,
    '#sale-lease': lease, '#sale-station': station, 'button': clear, '[role="status"]': status,
  };
  const rows = ['101', '102', '103'].map((b, i) => ({
    dataset: { b, s: 'EAST RD', size: i ? 'large' : 'mid', station: 'Central' },
    cells: [null, null, { textContent: '62 yrs' }, { textContent: String(390000 + i * 10000) }],
  }));
  const street = { ...input(), dataset: { streetSales: 'EAST RD' }, textContent: 'East Road' };
  const context = { priceCents, window: { history, addEventListener(event, handler) { on[event] = handler; } }, document: {
    getElementById: () => null, createElement: () => input(),
    querySelectorAll: key => key === '[data-street-sales]' ? [street] : [],
  } };
  vm.runInNewContext(source, context);
  const setup = () => context.setup({ querySelector: key => controls[key] }, { querySelectorAll: key => key === 'tr[data-b]' ? rows : [] });
  setup();
  const visible = () => rows.filter(row => !row.hidden).map(row => row.dataset.b);
  on.pagehide();
  assert.equal(history.writes, 0);

  // Chromium can restore selects after the module ran without firing change.
  size.value = 'large';
  on.pageshow({ persisted: false });
  assert.equal(limits.open, true);
  assert.equal(clear.disabled, false);
  assert.deepEqual(visible(), ['102', '103']);
  query.value = 'East Road';
  budget.value = '400,000.01';
  lease.value = '60plus';
  station.value = 'Central';
  budget.input();
  assert.deepEqual(visible(), ['102']);
  on.pagehide();
  assert.equal(history.state.other, 42);
  assert.equal(history.url, undefined);
  clear.click();
  assert.deepEqual(visible(), ['101', '102', '103']);
  limits.open = false;
  setup();
  assert.deepEqual(visible(), ['102']);
  assert.equal(query.value, 'East Road');
  assert.equal(budget.value, '400,000.01');
  assert.equal(station.value, 'Central');
  assert.equal(lease.value, '60plus');
  assert.equal(limits.open, true);
  // A visitor can edit the restored budget while other assets are loading.
  budget.value = '415k';
  budget.input();
  on.pageshow({ persisted: false });
  assert.deepEqual(visible(), ['102', '103']);
  assert.equal(budget.value, '415k');
  on.pagehide();
  clear.click();
  on.pageshow({ persisted: true });
  assert.deepEqual(visible(), ['101', '102', '103']);
  on.pagehide();
  assert.deepEqual(Object.keys(history.state), ['other']);

  query.value = 'example@example.test';
  budget.value = 'phone number';
  on.pagehide();
  assert.deepEqual(Object.keys(history.state), ['other']);
  budget.value = '400k';
  on.pagehide();
  assert.deepEqual(Object.keys(history.state), ['other']);

  Object.defineProperty(history, 'state', { get() { throw Error('history disabled'); } });
  budget.value = query.value = '';
  size.value = 'mid';
  on.pageshow({ persisted: false });
  assert.deepEqual(visible(), ['101']);
  on.pagehide();
});

test('the street shortcut clears limits on demand and returns to the same block check', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const node = (value = '') => ({
    value, dataset: {}, children: [], isConnected: true,
    setAttribute() {}, removeAttribute() {}, remove() {}, replaceWith() {},
    append(...items) { this.children.push(...items); },
    addEventListener(event, handler) { this[event] = handler; },
    focus() { this.focused = true; }, scrollIntoView() {},
  });
  const query = node('999'), price = node('340k'), status = node();
  const controls = {
    '#sale-query': query, '#sale-limits': { querySelector: () => null }, '#sale-price': price,
    '#sale-size': node('small'), '#sale-lease': node('60plus'), '#sale-station': node('Central'),
    'button': node(), '[role="status"]': status,
  };
  const rows = [400000, 410000, 420000, 430000, 440000, 500000].map((amount, i) => ({
    dataset: { s: i < 5 ? 'SERANGOON AVE 3' : 'SERANGOON NTH AVE 3', b: String(101 + i) },
    cells: [null, null, { textContent: '50 yrs' }, { textContent: '$' + amount }],
  }));
  const streets = ['SERANGOON AVE 3', 'SERANGOON NTH AVE 3'].map(streetSales => ({
    ...node(), dataset: { streetSales }, textContent: streetName(streetSales),
  }));
  const results = node();
  const form = {
    elements: { block: node('101'), street: node('SERANGOON AVE 3') },
    querySelector: key => key === '[data-matches]' ? results : null,
  };
  const context = { priceCents, window: { innerHeight: 844, addEventListener() {} }, document: {
    getElementById: key => key === 'flatCheckForm' ? form : null, createElement: () => node(),
    querySelectorAll: key => key === '[data-street-sales]' ? streets : [],
  } };
  vm.runInNewContext(source, context);
  context.setup({ ...node(), querySelector: key => controls[key], offsetHeight: 200 },
    { id: 'sale-records', querySelectorAll: key => key === 'tr[data-b]' ? rows : [] });
  results['jte:flat-matches']();
  const [heading, detail, view] = results.children[0].children;
  assert.match(heading.textContent, /\$420,000/);
  assert.match(detail.textContent, /5 sales on Serangoon Avenue 3, including 1 in this block/);
  assert.equal(view.type, 'button');
  assert.equal(price.value, '340k');
  assert.equal(query.value, '999');
  view.click();
  assert.equal(query.value, 'Serangoon Avenue 3');
  for (const key of ['price', 'lease', 'size', 'station']) assert.equal(controls['#sale-' + key].value, '');
  assert.equal(status.focused, true);
  assert.deepEqual(rows.map(r => r.hidden), [false, false, false, false, false, true]);
  const back = status.children.at(-1);
  assert.equal(back.type, 'button');
  back.click();
  assert.equal(view.focused, true);
  assert.equal(form.elements.block.value, '101');
});

test('Enter in step 1 updates the matching sales, high floors first for 13 and above, and a buyer never sends an enquiry', () => {
  const listed = [];
  const sale = (floor, month, ...area) => ({ getAttribute: (name) => ({ 'data-b': '228', 'data-s': 'BT BATOK ST 21', 'data-f': String(floor) })[name], cells: ['', `floor ${floor}`, '', '', month, ...area].map((textContent) => ({ textContent })) });
  const on = {}; let prevented = 0; let sent = 0; let searches = 0; let compared = 0;
  const node = (tag) => ({
    tag, children: [], textContent: '',
    append(text) { this.textContent += text; },
    appendChild(el) {
      this.children.push(el);
      if (el.tag === 'li') listed.push(el);
    },
    dispatchEvent(event) { if (event.type === 'jte:flat-matches') compared += 1; },
    focus() { searches += 1; }, scrollIntoView() {}, setAttribute() {},
  });
  const field = (value) => ({ value, tagName: 'INPUT', reportValidity: () => true, options: [{ text: value }], selectedIndex: 0 });
  const elements = { block: field('228'), street: field('BT BATOK ST 21'), storey: field('13'), intent: field('Selling'), name: field('Test'), phone: field('91234567'), selling_timeline: field('Now') };
  const first = { disabled: true, hidden: true, querySelectorAll: () => [elements.block], addEventListener: (event, fn) => { on[event] = fn; } };
  const second = { disabled: true, hidden: true };
  const show = { type: 'submit', textContent: '', addEventListener() {} };
  const send = { disabled: false, textContent: '' };
  const parts = { '[data-step="1"]': first, '[data-step="2"]': second, '[data-matches]': node(), '[data-send]': send, '[data-show]': show, fieldset: first };
  const form = {
    elements, getAttribute: () => '3-room flat', querySelector: (s) => parts[s] || null, checkValidity: () => true,
    addEventListener: (event, fn) => { on[event] = fn; },
  };
  let now = 0;
  vm.runInNewContext(read('js/flat-check.js'), {
    Event, window: { location: { pathname: '/hdb-prices/bukit-batok/3-room/' } },
    document: { getElementById: () => form, addEventListener() {}, querySelectorAll: () => [sale(19, '2026-10', '67 m²'), sale(13, '2026-03', '–'), sale(10, '2026-11')], createElement: node },
    Date: class extends Date { static now() { return now; } },
    fetch: () => { sent += 1; return new Promise(() => {}); },
  });
  now = 9000;
  const enter = { key: 'Enter', target: elements.block, preventDefault() { prevented += 1; } };
  on.keydown(enter);
  assert.ok(!second.disabled);
  const lines = listed.map(item => item.children.at(-1).textContent);
  assert.deepEqual(lines.map(line => line.match(/floor (\d+)/)[1]), ['19', '13', '10']);
  assert.match(lines[0], /floor 19, 67 m²,/);
  assert.doesNotMatch(lines.join(' '), /undefined|–/);
  assert.deepEqual(listed[0].children.map(child => child.tag), ['strong', 'time', 'span']);
  assert.deepEqual(listed.map(item => item.children[1].dateTime), ['2026-10', '2026-03', '2026-11']);
  assert.deepEqual(listed.map(item => item.children[1].textContent), ['Oct\u00a02026', 'Mar\u00a02026', 'Nov\u00a02026']);
  listed.length = 0;
  elements.storey.value = '10';
  on.keydown(enter);
  assert.deepEqual(listed.map(item => item.children.at(-1).textContent.match(/floor (\d+)/)[1]), ['10', '13', '19']);
  assert.deepEqual([prevented, searches, compared, sent], [2, 2, 2, 0]);
  elements.intent.value = 'Buying';
  on.submit({ preventDefault() {} });
  assert.ok(second.disabled);
  assert.equal(sent, 0);
  elements.intent.value = 'Selling';
  on.keydown(enter);
  on.submit({ preventDefault() {} });
  assert.equal(sent, 1);
});

test('changing a flat clears stale matches and cancels any enquiry still waiting to send', () => {
  const on = {};
  const listen = (event, fn) => { on[event] = fn; };
  const first = { addEventListener: listen, querySelectorAll: () => [] };
  const second = { disabled: true, hidden: true };
  const results = { hidden: true, appendChild() {}, focus() {}, scrollIntoView() {} };
  const show = { type: 'submit', addEventListener() {} };
  const send = { textContent: 'Ask Joe', disabled: false };
  const parts = { '[data-step="1"]': first, '[data-step="2"]': second, '[data-matches]': results, '[data-send]': send, '[data-show]': show };
  const fields = { block: '351', street: 'YISHUN AVE 11', storey: '4', intent: 'Selling', name: 'Test', phone: '80000000', selling_timeline: 'Not decided yet' };
  const elements = Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, { value, options: [{ text: value }], selectedIndex: 0 }]));
  const submit = () => on.submit({ preventDefault() {} });
  const form = {
    elements, addEventListener: listen, querySelector: s => parts[s] || null, getAttribute: () => '',
    checkValidity: () => true, requestSubmit: submit,
  };
  let now = 0;
  let timer;
  let sent = 0;
  vm.runInNewContext(read('js/flat-check.js'), {
    document: { getElementById: () => form, addEventListener() {}, createElement: () => ({ appendChild() {} }), querySelectorAll: () => [] },
    window: { location: { pathname: '/hdb-prices/yishun/maisonette/' } },
    Date: class extends Date { static now() { return now; } },
    setTimeout(fn) { timer = fn; return 1; },
    clearTimeout(id) { assert.equal(id, 1); timer = null; },
    fetch() { sent++; return new Promise(() => {}); },
  });
  submit();
  submit();
  assert.ok(send.disabled && timer);
  for (const [field, value, event] of [
    ['block', '326', 'input'], ['street', 'YISHUN RING RD', 'change'], ['storey', '7', 'change'], ['intent', 'Buying', 'change'],
  ]) {
    elements[field].value = value;
    on[event]();
    assert.ok(results.hidden && second.disabled && second.hidden, field);
    assert.equal(show.type, 'submit');
    assert.equal(show.textContent, 'Show matching sales');
    assert.equal(timer, null);
    assert.ok(!send.disabled && send.textContent === 'Ask Joe');
    assert.equal(elements.name.value, 'Test');
    submit();
    assert.equal(results.hidden, false);
    assert.equal(second.disabled, elements.intent.value === 'Buying');
    assert.equal(sent, 0);
  }
  elements.intent.value = 'Selling';
  on.change();
  submit();
  now = 4000;
  // An autofill change without input or change events must also force a new comparison.
  elements.block.value = '327';
  submit();
  assert.equal(sent, 0);
  submit();
  assert.equal(sent, 1);
  assert.ok(first.disabled);
});

test('a block filter allows optional suffixes without treating a street number as a block', () => {
  const example = (query, block) => saleFilter(query)(block, 'BOON LAY AVE', 'Boon Lay Avenue');
  for (const q of ['217', 'Blk 217b', 'Block #217 b', '217-b', 'Block 217B', 'blk.217b boon lay', '217b BOON LAY AVE']) {
    assert.equal(example(q, '217B'), true, q);
  }
  assert.equal(example('217-a', '217B'), false);
  assert.equal(example('217a', '217B'), false);
  assert.equal(example('217', '2170'), false);
  assert.equal(example('217B', '217'), false);
  assert.equal(example('217B Boon Lay Drive', '217B'), false);
  assert.equal(example('   ', '217B'), true);
  assert.equal(example('***', '217B'), false);
  assert.equal(example("['", '217B'), false);
});

test('street filters accept expanded and abbreviated HDB addresses and keep numbered streets distinct', () => {
  const isMatch = (source, q) => saleFilter(q)('228', source, streetName(source));
  for (const q of ['Bukit Batok', 'Bt Batok st 11', 'bukit batok ST11', 'street 11', 'ST 11', '228 Bt Batok']) {
    assert.ok(isMatch('BT BATOK ST 11', q), q);
  }
  assert.ok(isMatch('BT BATOK CTRL', 'central'));
  assert.ok(isMatch('YISHUN RING RD', 'ring road'));
  assert.ok(isMatch('YISHUN RING RD', 'Yishun ri'));
  assert.ok(!isMatch('YISHUN AVE 11', 'ave 1'));
  assert.ok(!isMatch('BT BATOK ST 11', '11'));
  assert.ok(!isMatch('BT BATOK WEST AVE 2', 'east'));
  assert.ok(!isMatch('YISHUN RING RD', 'road ring'));
});

test('a full street name takes priority over a longer street, even with a block or another filter', () => {
  const rows = [
    ['SERANGOON AVE 3', 'Serangoon Avenue 3'],
    ['SERANGOON NTH AVE 3', 'Serangoon North Avenue 3'],
    ['PUNGGOL WALK', 'Punggol Walk'],
    ['PUNGGOL FIELD WALK', 'Punggol Field Walk'],
  ].map(([raw, street], i) => ({ raw, street, block: '123A', cents: (i ? 390000 : 420000) * 100 }));
  const streets = new Map(rows.map(r => [r.raw, r.street]));
  const found = (address, budget = '') => searchTownSales(rows, { address, budget }).map(r => r.raw);
  for (const address of ['Serangoon Avenue 3', '123A Serangoon Ave 3', 'Blk 123 Serangoon Ave3']) {
    assert.deepEqual(found(address), ['SERANGOON AVE 3']);
    assert.deepEqual(found(address, '400k'), []);
    assert.ok(!saleFilter(address, streets)('123A', rows[1].raw, rows[1].street));
  }
  assert.deepEqual(found('Serangoon'), ['SERANGOON AVE 3', 'SERANGOON NTH AVE 3']);
  assert.deepEqual(found('123B Serangoon Ave 3'), []);
  assert.deepEqual(found('Punggol Walk'), ['PUNGGOL WALK']);
  assert.deepEqual(found('Punggol F'), ['PUNGGOL FIELD WALK']);
  assert.deepEqual(searchTownSales(rows.slice(1), { address: 'Serangoon Ave 3', streets }), []);
});

test('price and area cutoffs include exact matches and never treat an unknown lease as a short lease', () => {
  const row = { cents: 40000001, size: 'large', years: 60 };
  const fits = saleLimits({ price: 'S$400,000.01', size: 'large', lease: '60plus' });
  assert.ok(fits(row));
  for (const change of [{ cents: 40000002 }, { cents: null }, { years: 59 }, { size: 'mid' }]) {
    assert.ok(!fits({ ...row, ...change }));
  }
  assert.ok(!saleLimits({ price: '400k' })(row));
  assert.equal(saleLimits({ price: '400,00' }), null);
  assert.ok(saleLimits({ lease: 'under60' })({ years: 59 }));
  for (const years of [NaN, null, 60]) assert.ok(!saleLimits({ lease: 'under60' })({ years }));
  assert.ok(saleLimits({})({ years: NaN }));
});

test('size groups include fractional areas, retain cents and hide medians below five sales', () => {
  const tx = [64.9, 65, 67, 68, 69, 69.9, 70].map((floor_area_sqm, i) =>
    sale({ floor_area_sqm, resale_price: String(400000.01 + i) }));
  const html = detailBody({ page: DETAIL_PAGES[0], t: 'Bukit Batok', townSlug: 'bukit-batok', tx,
    st: detailStats(tx), window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  assert.match(html, /ranged from 64\.9 to 70 m²/);
  assert.match(html, /data-label="Price">\$400,000\.01<\/td>/);
  assert.match(html, /data-label="Area">69\.9 m²<\/td>/);
  for (const [size, count, price] of [['small', 1, '–'], ['mid', 5, '$400,003'], ['large', 1, '–']]) {
    assert.equal(html.split('data-size="' + size + '"').length - 1, count);
    const group = html.split('data-size-sales="' + size + '"')[1].split('</tr>')[0];
    assert.ok(group.includes('data-label="Median price">' + price + '</td>'));
    assert.ok(group.includes('data-label="Sales">' + count + '</td>'));
  }
});

test('the flat-type comparison removes only the budget and follows address and lease changes', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const input = (value = '') => ({
    value, dataset: {}, setAttribute() {}, removeAttribute() {}, remove() {}, replaceWith() {},
    addEventListener(event, handler) { this[event] = handler; },
  });
  const budget = input('450k');
  const status = {
    set textContent(text) { this.lines = [text]; },
    append(...items) { this.lines.push(...items.map(el => el.textContent || el)); },
  };
  const query = input('Central');
  const lease = input('60plus');
  const controls = {
    '#sale-query': query, '#sale-limits': { querySelector: () => null }, '#sale-price': budget,
    '#sale-size': input('mid'), '#sale-lease': lease, '#sale-station': input('Central'),
    'button': input(), '[role="status"]': status,
  };
  const saleRow = (price, years = 65, values = {}) => ({
    dataset: { b: '101', s: 'CENTRAL', station: 'Central', size: 'mid', ...values },
    cells: [null, null, { textContent: years + ' yrs' }, { textContent: price }],
  });
  const rows = ['390000', '405000', '420000', '435000', '450000', '450000.01', '460000', '490000']
    .map(price => saleRow(price));
  rows.push(saleRow('500000', 59), saleRow('500000', 62, { s: 'WEST' }),
    saleRow('500000', 65, { station: 'West' }), saleRow('500000', 65, { size: 'large' }));
  const streets = ['CENTRAL', 'WEST'].map(streetSales => ({
    ...input(), dataset: { streetSales }, textContent: streetSales,
  }));
  const context = { priceCents, document: {
    getElementById: () => null, createElement: () => input(),
    querySelectorAll: key => key === '[data-street-sales]' ? streets : [],
  } };
  vm.runInNewContext(source, context);
  context.setup({ querySelector: key => controls[key] }, { querySelectorAll: key => key === 'tr[data-b]' ? rows : [] });
  const medians = () => status.lines.filter(s => typeof s === 'string' && s.startsWith('Median'));
  assert.deepEqual(medians(), ['Median within budget · $420,000', 'Median at all prices · $442,500']);
  assert.equal(rows.filter(row => !row.hidden).length, 5);
  assert.match(status.lines[0], /^5 of 8 sales/);
  lease.value = '';
  lease.change();
  assert.equal(medians()[1], 'Median at all prices · $450,000');
  assert.match(status.lines[0], /^5 of 9 sales/);
  query.value = '';
  query.input();
  assert.equal(medians()[1], 'Median at all prices · $450,000');
  assert.match(status.lines[0], /^5 of 10 sales/);
  budget.value = '435k';
  budget.input();
  assert.deepEqual(medians(), []);
  budget.value = '';
  budget.input();
  assert.deepEqual(medians(), ['Median of matching sales · $450,000']);
});

test('an empty flat-type budget offers the exact lowest sale without dropping other filters', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  let choices, focused = false;
  const input = (value = '') => ({
    value, dataset: {}, style: {}, setAttribute() {}, removeAttribute() {}, replaceWith() {},
    append(child) { this.buttons.push(child); }, replaceChildren() { this.buttons = []; },
    remove() { if (choices === this) choices = null; },
    addEventListener(event, fn) { this[event] = fn; },
  });
  const status = { after(el) { choices = el; }, focus() { focused = true; } };
  const query = input('67 Central'), price = input('400k'), size = input('mid'), lease = input('60plus');
  const station = input('Central');
  station.dataset.network = 'MRT';
  const controls = {
    '#sale-query': query, '#sale-limits': { querySelector() {} }, '#sale-price': price,
    '#sale-size': size, '#sale-lease': lease, '#sale-station': station,
    'button': input(), '[role="status"]': status,
  };
  const sale = (amount, years, overrides = {}) => ({
    dataset: { b: '67', s: 'CENTRAL', size: 'mid', station: 'Central', ...overrides },
    cells: [null, null, { textContent: years + ' yrs' }, { textContent: amount }],
  });
  const rows = [
    sale('$410,000.05', 60), sale('$410,000.05', 62), sale('$410,000.06', 72),
    sale('$380,000', 59), sale('$350,000', 70, { size: 'small' }),
    sale('$320,000', 71, { station: 'West' }), sale('$300,000', 74, { s: 'WEST' }),
    sale('–', 81, { b: '72' }), sale('$401,000', 75, { b: '72' }),
  ];
  const streets = ['CENTRAL', 'WEST'].map(s => ({ ...input(), dataset: { streetSales: s }, textContent: s }));
  const context = { priceCents, window: { innerHeight: 800, addEventListener() {} }, document: {
    getElementById: () => null, createElement: () => input(),
    querySelectorAll: selector => selector === '[data-street-sales]' ? streets : [],
  } };
  vm.runInNewContext(source, context);
  const list = { id: 'sales', querySelectorAll: selector => selector === 'tr[data-b]' ? rows : [] };
  context.setup({ querySelector: key => controls[key], scrollIntoView() {} }, list);
  assert.equal(list.hidden, true);
  assert.match(status.textContent, /near Central MRT.*lowest sale.*\$410,000\.05.*Clear the lease filter to see 1 sale/);
  assert.deepEqual(choices.buttons.map(b => b.textContent), ['Set limit to $410,000.05', 'Clear lease filter']);
  assert.equal(price.value, '400k');
  choices.buttons[0].click();
  assert.equal(price.value, '410,000.05');
  assert.deepEqual([query.value, size.value, lease.value, station.value], ['67 Central', 'mid', '60plus', 'Central']);
  assert.equal(choices, null);
  assert.equal(focused, true);
  assert.equal(list.hidden, false);
  assert.deepEqual(rows.filter(row => !row.hidden), rows.slice(0, 2));
  price.value = '400k';
  price.input();
  choices.buttons[1].click();
  assert.equal(price.value, '400k');
  assert.equal(lease.value, '');
  assert.deepEqual(rows.filter(row => !row.hidden), [rows[3]]);
  for (const [text, limit] of [['72 Central', '100k'], ['Unknown', '100k'], ['67 Central', 'bad']]) {
    query.value = text;
    price.value = limit;
    price.input();
    assert.equal(choices, null);
  }
});

test('closed street tables remain searchable and open tables keep their size queries', () => {
  const css = read('assets/flat-check.css');
  const closed = '#sale-records > details.blk:not([open])';
  assert.ok(css.includes(closed + ' > .detail-table{container:none}'));
  assert.ok(css.includes(closed + ' .sales td{display:block}'));
  for (const { html, dir } of pages) {
    const blocks = html.split('<details class="blk">').slice(1);
    for (const block of blocks) {
      assert.match(block, /^<summary>[^<]+<\/summary>\s*<div class="tbl detail-table"><table class="sales"/, dir);
    }
    if (blocks.length) assert.ok(html.includes('.detail-table{container:detail / inline-size}'), dir);
  }
});

test('the full list stays separate from the price request and every street can select its sales', () => {
  for (const { html, dir } of pages) {
    assert.ok(html.includes('<script type="module" src="/assets/estate-sales.mjs"></script>'));
    assert.equal(html.split('id="sales-filter"').length, 2);
    assert.equal(html.split('id="sale-records"').length, 2);
    const filter = html.match(/<div id="sales-filter"[^>]* hidden>([\s\S]*?)<\/p>\s*<\/div>/)[1];
    assert.ok(filter.includes('aria-controls="sale-records"'));
    for (const id of ['sale-limits', 'sale-price', 'sale-size', 'sale-lease', 'sale-status']) {
      assert.ok(filter.includes('id="' + id + '"'));
    }
    assert.doesNotMatch(filter, /\bname=|type="tel"|type="email"/);
    const shortcuts = html.match(/<nav class="sales-links"[^>]*>([\s\S]*?)<\/nav>/)[1];
    for (const id of ['all-sales', 'by-street', 'for-sale']) assert.ok(shortcuts.includes('href="#' + id + '"'));
    const labels = new Map([...html.matchAll(/data-street-sales="([^"]+)">([^<]+)<\/span>/g)].map(m => [m[1], m[2]]));
    const records = html.slice(html.indexOf('id="sale-records"'));
    assert.equal((records.match(/<tr data-b=/g) || []).length, (html.match(/<tr data-b=/g) || []).length);
    for (const [, block, street] of records.matchAll(/<tr data-b="([^"]+)" data-s="([^"]+)"/g)) {
      assert.ok(labels.has(street), dir + ': ' + street);
      assert.ok(saleFilter(labels.get(street))(block, street, labels.get(street)));
    }
    for (const table of html.matchAll(/<table class="sales" role="table">([\s\S]*?)<\/table>/g)) {
      assert.equal((table[1].match(/role="columnheader"/g) || []).length, 6);
      for (const [, row] of table[1].matchAll(/<tr[^>]+role="row">(<td.*)<\/tr>/g)) {
        const labels = [...row.matchAll(/role="cell" data-label="([^"]+)"/g)].map(m => m[1]);
        assert.deepEqual(labels.slice(1), ['Floor', 'Lease', 'Price', 'Month', 'Area']);
        assert.match(row, /data-label="Area">\d+(?:\.\d+)? m²<\/td>$/);
      }
    }
    const sizes = [...html.matchAll(/data-size-sales="([^"]+)".*?data-label="Sales">(\d+)<\/td>/g)];
    const rows = [...records.matchAll(/<tr data-b="[^"]+"[^>]+data-size="([^"]*)"[^>]*>(.*?)<\/tr>/g)];
    assert.equal(rows.length, (html.match(/<tr data-b=/g) || []).length);
    assert.equal(sizes.reduce((n, m) => n + Number(m[2]), 0), rows.length);
    for (const [, size, count] of sizes) {
      assert.ok(filter.includes('<option value="' + size + '">'));
      assert.equal(rows.filter(r => r[1] === size).length, Number(count));
    }
  }
});

test('models stay with their sales after sorting and leave the original sale columns intact', () => {
  const tx = [
    sale({ flat_model: 'Model A', month: '2026-08' }),
    sale({ flat_model: 'New Generation', month: '2026-09' }),
    sale({ flat_model: 'Simplified', month: '2026-09', block: '124' }),
    sale({ flat_model: 'Model A2', month: '2026-11', resale_price: '410000' }),
  ];
  const data = townSalesData('test', window12, [{ id: '3-room', tx }], 'source');
  assert.equal(data.columns.length, 7);
  assert.ok(data.sales['3-room'].every(row => row.length === 7));
  const rows = parseTownSales(data, { town: 'test', to: '2026-11', type: '3-room', count: 4 });
  assert.deepEqual(rows.map(r => [r.month, r.block, r.model]), [
    ['2026-11', '123', 'Model A2'], ['2026-09', '123', 'New Generation'],
    ['2026-09', '124', 'Simplified'], ['2026-08', '123', 'Model A'],
  ]);
  assert.deepEqual(searchTownSales(rows, { model: 'Model A' }), [rows[3]]);
  assert.deepEqual(searchTownSales(rows, { model: 'Simplified', budget: '399999' }), []);
  assert.deepEqual(searchTownSales(rows, { model: 'New Generation', lease: 'under60', address: '123' }), [rows[1]]);
});

test('a missing or incomplete model breakdown never removes sales or labels a partial set', () => {
  const tx = [sale({}), sale({ flat_model: '   ' })];
  const data = townSalesData('test', window12, [{ id: '3-room', tx }], 'source');
  assert.equal(data.models['3-room'], undefined);
  const options = { town: 'test', to: '2026-11', type: '3-room', count: 2 };
  delete data.models;
  const plain = parseTownSales(data, options);
  assert.equal(plain.length, 2);
  assert.equal(plain.some(r => r.model), false);
  for (const indexes of [[0], [0, 1], [0, -1], [0, '0'], [0, 0.5], null]) {
    const models = { '3-room': { names: ['Improved'], indexes } };
    assert.deepEqual(parseTownSales({ ...data, models }, options), plain);
  }
  const models = { '3-room': { names: ['Improved', ' '], indexes: [0, 1] } };
  assert.deepEqual(parseTownSales({ ...data, models }, options), plain);
  for (const sample of [tx, [sale({}), sale({})]]) {
    assert.ok(!mountTownSales(sample).some(el => el.className === 'ts-model'));
  }
});

test('model choice restricts the price comparison and resets for a new comparison', () => {
  const tx = Array.from({ length: 12 }, (_, i) => sale({
    flat_model: i < 6 ? 'Model A' : 'Improved', resale_price: String(400000 + 1000 * i),
  }));
  const view = {};
  const controls = mountTownSales(tx, { view });
  const model = controls.find(el => el.className === 'ts-model');
  const caption = controls.find(el => el.className === 'ts-model-name');
  assert.equal(caption.textContent, 'All models');
  assert.deepEqual(model.options.map(o => o.value), ['', 'Improved', 'Model A']);
  const status = controls.find(el => el.className === 'ts-count');
  const clear = controls.find(el => el.textContent === 'Clear');
  model.value = 'Model A';
  model.change();
  assert.equal(clear.disabled, false);
  assert.equal(caption.textContent, 'Model A');
  assert.equal(status.children.find(el => el.className === 'ts-limits').textContent, 'Model A');
  const budget = controls.find(el => el.inputMode === 'decimal');
  budget.value = '404000';
  budget.input();
  assert.equal(status.textContent, '5 of 6 sales at $404,000 or less');
  assert.equal(status.children.find(el => el.className === 'ts-median').textContent, 'Median within budget · $402,000');
  assert.equal(status.children.find(el => el.className === 'ts-median ts-all-prices').textContent,
    'Median at all prices · $402,500');
  view.apply({});
  assert.equal(caption.textContent, 'All models');
  assert.equal(model.value, '');
  assert.equal(clear.disabled, true);
  model.value = 'Improved';
  model.change();
  clear.click();
  assert.equal(model.value, '');
  assert.equal(clear.disabled, true);
});

test('Back restores an exact model and still accepts earlier saved searches without a model', () => {
  const tx = [sale({}), sale({ flat_model: 'Model A' })];
  const view = {};
  const controls = mountTownSales(tx, { view });
  const model = controls.find(el => el.className === 'ts-model');
  model.value = 'New Generation';
  const budget = controls.find(el => el.inputMode === 'decimal');
  budget.value = '422000';
  model.change();
  const saved = view.snapshot();
  assert.equal(saved.model, model.value);
  const resume = () => mountTownSales(tx, { saved });
  assert.equal(resume().find(el => el.className === 'ts-model').value, model.value);
  saved.model = 'Unknown';
  assert.equal(resume().find(el => el.className === 'ts-model').value, '');
  delete saved.model;
  assert.equal(resume().find(el => el.inputMode === 'decimal').value, '422000');
});

test('lease filters use whole years at sale, include both endpoints and exclude unknown leases', () => {
  const tx = ['', '59 years 11 months', '60 years', '79 years 11 months', '80 years', '90 years'].map(
    (remaining_lease, i) => sale({ remaining_lease, resale_price: String(400000 + i), block: '12' + i }));
  const data = townSalesData('test', window12, [{ id: '3-room', tx }], 'source');
  const rows = parseTownSales(data, { town: 'test', to: '2026-11', type: '3-room', count: 6 });
  const bands = (lease, options) => searchTownSales(rows, { lease, order: 'low', ...options }).map(r => r.years);
  assert.deepEqual(bands('any'), [null, 59, 60, 79, 80, 90]);
  assert.deepEqual(bands('under60'), [59]);
  assert.deepEqual(bands('60to79'), [60, 79]);
  assert.deepEqual(bands('60plus'), [60, 79, 80, 90]);
  assert.deepEqual(bands('80plus', { order: 'high' }), [90, 80]);
  assert.deepEqual(bands('60plus', { budget: '400003', address: 'BT BATOK ST 11' }), [60, 79]);
  assert.deepEqual(bands('60plus', { budget: '400002.99', address: 'Blk 123' }), []);
  assert.deepEqual(bands('invalid'), []);
});

test('minimum size and storey use exact areas and the lower edge of each reported range', () => {
  const tx = [
    sale({ block: '10', floor_area_sqm: '89.5', storey_range: '10 TO 12' }),
    sale({ block: '11', floor_area_sqm: '90', storey_range: '07 TO 09' }),
    sale({ block: '12', floor_area_sqm: '90', storey_range: '04 TO 06' }),
    sale({ block: '13', floor_area_sqm: '95', storey_range: '13 TO 15', resale_price: '400001' }),
  ];
  const data = townSalesData('test', window12, [{ id: '3-room', tx }], 'source');
  const rows = parseTownSales(data, { town: 'test', type: '3-room', to: '2026-11', count: 4 });
  const blocks = options => searchTownSales(rows, options).map(r => r.block).sort();
  assert.deepEqual(blocks({ minArea: 90 }), ['11', '12', '13']);
  assert.deepEqual(blocks({ minArea: 89.5, minStorey: 10 }), ['10', '13']);
  assert.deepEqual(blocks({ minStorey: 8 }), ['10', '13']);
  const limits = { minArea: 90, minStorey: 7, budget: '400k', lease: 'under60' };
  assert.deepEqual(blocks(limits), ['11']);
  assert.deepEqual(blocks({ ...limits, address: 'Blk 12' }), []);
  assert.deepEqual(blocks({ ...limits, lease: '60plus' }), []);
  for (const invalid of [{ minArea: NaN }, { minArea: -1 }, { minStorey: 2.5 }, { minStorey: -1 }]) {
    assert.deepEqual(blocks(invalid), []);
  }
  assert.equal(blocks({}).length, 4);
});

function mountTownSales(tx, { samples = () => new Map(), heading = () => {}, choice, periods = [], otherTypes = [], saved, view = {} } = {}) {
  const source = read('assets/town-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const elements = [];
  function createElement(tag) {
    const el = {
      tag, value: '', options: [], children: [],
      set textContent(text) { this.text = text; this.children = []; },
      get textContent() { return this.text || ''; },
      get selectedOptions() { return this.options.filter(option => option.value === this.value); },
      add(option) { if (!this.options.length) this.value = option.value; this.options.push(option); },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      addEventListener(event, handler) { this[event] = handler; },
      focus() { this.focused = true; }, scrollIntoView() {}, setAttribute() {}, removeAttribute() {},
    };
    elements.push(el);
    return el;
  }
  const context = {
    priceCents, formatPrice, leaseHint, matchedLease, matchedMedian, saleFilter, document: { createElement, querySelector: () => null },
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
  };
  vm.runInNewContext(source, context);
  const data = townSalesData('test', window12, [{ id: '3-room', tx }, ...otherTypes], 'source');
  const rows = parseTownSales(data, { town: 'test', type: '3-room', to: '2026-11', count: tx.length });
  Object.assign(view, context.mount(createElement('div'), rows, data, '3-room', samples(rows), periods, null, heading, saved));
  if (choice) view.apply(choice);
  return elements;
}

test('the comparison return respects new input while the sales file loads', () => {
  const source = read('assets/town-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const window = new EventTarget();
  const document = { readyState: 'complete', body: {}, querySelector: () => null };
  document.activeElement = document.body;
  let frame, type = 'navigate';
  window.performance = { getEntriesByType: () => [{ type }] };
  const context = { window, document, matchedMedian, AbortController, requestAnimationFrame(cb) { frame = cb; } };
  vm.runInNewContext(source, context);
  assert.equal(context.comparisonReturn(), undefined, 'a fresh visit never jumps');
  type = 'back_forward';
  const events = [];
  const status = { isConnected: true, focus() { events.push('focus'); }, scrollIntoView() { events.push('scroll'); } };
  const show = open => context.comparisonReturn()({ open }, status);
  const paint = () => { frame(); frame(); };
  show(true);
  window.dispatchEvent(new Event('wheel'));
  paint();
  show(false);
  paint();
  show(true);
  document.activeElement = {};
  paint();
  assert.deepEqual(events, []);
  document.activeElement = document.body;
  show(true);
  paint();
  assert.deepEqual(events, ['focus', 'scroll']);
  // WebKit may focus the original link target without a new user action.
  document.activeElement = { matches: sel => sel === '#recent-ranks:target' };
  const summary = { scrollIntoView() { events.push('summary'); } };
  const compact = { open: true, querySelector: sel => sel === 'summary' ? summary : {} };
  context.comparisonReturn()(compact, status);
  paint();
  assert.deepEqual(events.slice(2), ['focus', 'summary']);
  context.comparisonReturn()(compact, status);
  window.dispatchEvent(new Event('hashchange'));
  paint();
  assert.equal(events.length, 4);
});

test('town results keep the printed month, the machine-readable date and exact cents', () => {
  const prices = ['390000.01', '754313.10', '918888.88', '1000000'];
  for (const [index, month] of window12.entries()) {
    const resale_price = prices[index % prices.length];
    const items = mountTownSales([sale({ month, resale_price })]);
    const time = items.find(e => e.tag === 'time');
    assert.equal(time.dateTime, month);
    assert.equal(time.textContent, monthLabel(month));
    const line = items.find(e => e.className === 'ts-line');
    const digits = resale_price.includes('.') ? 2 : 0;
    assert.equal(line.children.at(-1).textContent, '$' + Number(resale_price).toLocaleString('en-SG', { minimumFractionDigits: digits }));
  }
});

test('town sales keep the result page, address, budget and sort order for a return from the buyer tool', () => {
  const tx = Array.from({ length: 16 }, (_, i) => sale({
    block: String(101 + i), resale_price: String(380000 + 1000 * i),
  }));
  const initial = {};
  const controls = mountTownSales(tx, { view: initial });
  const link = controls.find(el => el.className === 'ts-compare');
  assert.equal(link.href, '/buy/#compare-listings');
  assert.equal(link.textContent, 'Compare two asking prices');
  const address = controls.find(el => el.type === 'search');
  const budget = controls.find(el => el.inputMode === 'decimal');
  const order = controls.find(el => el.options.some(option => option.value === 'low'));
  address.value = 'Bukit Batok Street 11';
  budget.value = '390,000.01';
  order.value = 'high';
  order.change();
  controls.find(el => el.textContent === 'Next').click();
  link.click({ ctrlKey: true });
  assert.equal(initial.snapshot().comparing, undefined);
  link.click({});
  const saved = initial.snapshot();
  assert.equal(saved.comparing, true);
  assert.equal(initial.snapshot().comparing, undefined);
  assert.equal(saved.page, 6);
  const resumed = {};
  const next = mountTownSales(tx, { saved, view: resumed });
  assert.equal(next.find(el => el.type === 'search').value, address.value);
  assert.equal(next.find(el => el.inputMode === 'decimal').value, budget.value);
  assert.equal(next.find(el => el.className === 'ts-count').textContent, '11 of 16 sales at $390,000.01 or less');
  assert.equal(next.find(el => el.textContent === 'Previous').disabled, false);
  assert.equal(next.find(el => el.textContent === 'Next').disabled, true);
  assert.equal(resumed.snapshot().order, 'high');
  next.find(el => el.textContent === 'Clear').click();
  assert.equal(resumed.snapshot().page, 0);
  assert.equal(resumed.snapshot().address, '');
  const old = {};
  mountTownSales(tx.slice(0, 5), { saved, view: old });
  assert.equal(old.snapshot().page, 0);
  const missing = {};
  mountTownSales(tx, { saved: { ...saved, lease: 'missing' }, view: missing });
  assert.equal(missing.snapshot().lease, 'any');
  assert.equal(missing.snapshot().budget, '');
  budget.value = 'invalid';
  assert.equal(initial.snapshot(), null);
  budget.value = '390k';
  address.value = 'example@example.invalid';
  assert.equal(initial.snapshot(), null);
  address.value = '101';
  assert.equal(initial.snapshot().address, '101');
});

test('Back restores the exact verified comparison, annual dates and filter visibility', () => {
  const tx = Array.from({ length: 16 }, () => sale({}));
  const group = { open: false };
  const focus = [];
  const button = name => ({
    closest: selector => selector === 'details' && name === 'rank' ? group : null,
    focus() { focus.push(name); }, scrollIntoView() {},
  });
  const annual = { months: 12, count: 16, median: 400000, button: button('price') };
  const rank = { ...annual, ranked: true, button: button('rank') };
  const recent = { ...annual, months: 3, button: button('recent') };
  const ceiling = { ...recent, limit: 400000, within: 16, area: 67, button: button('budget') };
  const periods = [annual, rank, recent, ceiling];
  for (const [comparison, source] of [[rank, 'rank'], [annual, 'price'], [recent, 'recent'], [ceiling, 'budget']]) {
    const view = {};
    const initial = mountTownSales(tx, { view, periods, choice: { comparison } });
    const expanded = source !== 'rank';
    if (expanded) initial.find(el => el.className === 'ts-toggle').click();
    initial.find(el => el.textContent === 'Next').click();
    initial.find(el => el.className === 'ts-compare').click({});
    const saved = view.snapshot();
    let title;
    const resumed = {};
    const controls = mountTownSales(tx, {
      view: resumed, saved, periods: [...periods].reverse(), heading: t => { title = t; },
    });
    assert.equal(title, `3-room · 16 sales over ${comparison.months} months`);
    assert.equal(resumed.snapshot().page, 6);
    assert.equal(controls.find(el => el.className === 'ts-tools').hidden, false);
    assert.equal(controls.find(el => el.className === 'ts-filters').hidden, !expanded);
    const dates = controls.find(el => el.className === 'ts-dates');
    assert.ok(dates.textContent.endsWith(comparison.months === 12 ? 'Dec 2025 to Nov 2026' : 'Sep 2026 to Nov 2026'));
    group.open = false;
    controls.find(el => el.className === 'ts-back').onclick();
    assert.equal(group.open, source === 'rank');
    assert.equal(focus.pop(), source);
  }
});

test('old, missing and unverified comparison targets leave the normal search controls available', () => {
  const tx = Array.from({ length: 12 }, () => sale({}));
  const rank = { months: 12, count: 12, median: 400000, ranked: true, button: {} };
  const view = {};
  mountTownSales(tx, { view, periods: [rank], choice: { comparison: rank } });
  const saved = view.snapshot();
  assert.ok(saved.returnTo);
  for (const [periods, returnTo] of [
    [[], saved.returnTo],
    [[{ ...rank, ranked: false }], saved.returnTo],
    [[rank], undefined],
    [[rank], '#other'],
    [[{ ...rank, median: 405000 }], saved.returnTo.replace('400000', '405000')],
  ]) {
    const next = {};
    const controls = mountTownSales(tx, { periods, saved: { ...saved, returnTo }, view: next });
    assert.equal(controls.find(el => el.className === 'ts-tools').hidden, true);
    assert.ok(!controls.find(el => el.className === 'ts-filters').hidden);
    assert.equal(next.snapshot().returnTo, undefined);
  }
});

test('a street with no sales of the selected flat type does not fall back to the north street', () => {
  const tx = [sale({ street_name: 'SERANGOON NTH AVE 1' })];
  const otherTypes = [{ id: '4-room', tx: [sale({ street_name: 'SERANGOON AVE 1' })] }];
  const controls = mountTownSales(tx, { otherTypes });
  const address = controls.find(el => el.type === 'search');
  const status = controls.find(el => el.className === 'ts-count');
  address.value = 'Serangoon Avenue 1';
  address.input();
  assert.match(status.textContent, /^No matching sales/);
  address.value = 'Serangoon North Avenue 1';
  address.input();
  assert.match(status.textContent, /^1 sale/);
});

test('a station shortcut keeps short leases, names the station and can open all sales cheapest first', () => {
  const tx = Array.from({ length: 10 }, (_, i) => sale({ resale_price: String(409000 - i * 1000) }));
  for (const within of [0, 1]) {
    let title;
    const elements = mountTownSales(tx, {
      samples: rows => new Map([['Central', rows]]),
      heading: text => { title = text; },
      choice: { near: { name: 'Central', limit: within ? 400000 : 399999, total: 10, within, median: 404500, lowest: 400000 } },
    });
    const status = elements.find(e => e.className === 'ts-count');
    assert.equal(title, '3-room near Central MRT');
    assert.equal(status.textContent, within ? '1 of 10 sales near Central MRT at $400,000 or less' : '1–6 of 10 sales near Central MRT');
    const first = elements.find(e => e.tag === 'ul').children[0];
    const line = first.children.find(e => e.className === 'ts-line');
    assert.equal(line.children.at(-1).textContent, '$400,000');
    elements.find(e => e.textContent === 'Clear').click();
    assert.equal(title, '');
    assert.equal(status.textContent, '1–6 of 10 sales');
  }
});

test('changing either minimum updates the visible sales immediately, and Clear restores them', () => {
  const elements = mountTownSales([sale({ floor_area_sqm: '67.5' }), sale({ floor_area_sqm: '70' }),
    sale({ floor_area_sqm: '71', storey_range: '07 TO 09' })]);
  const area = elements.find(e => e.className === 'ts-area');
  const storey = elements.find(e => e.className === 'ts-storey');
  const list = elements.find(e => e.tag === 'ul');
  const clear = elements.find(e => e.textContent === 'Clear');
  assert.deepEqual(area.options.map(o => o.value), ['', '67.5', '70', '71']);
  assert.deepEqual(storey.options.map(o => o.value), ['', '4', '7']);
  assert.equal(clear.disabled, true);
  area.value = '70';
  area.change();
  assert.equal(clear.disabled, false);
  assert.equal(list.children.length, 2);
  storey.value = '7';
  storey.change();
  assert.equal(list.children.length, 1);
  clear.click();
  assert.equal(area.value, '');
  assert.equal(storey.value, '');
  assert.equal(list.children.length, 3);
});

test('the space and lease shortcut keeps every storey and rejects a stale count, total or median', () => {
  const tx = Array.from({ length: 12 }, (_, i) => sale({
    floor_area_sqm: '45', remaining_lease: '60 years', resale_price: i < 10 ? '400000' : '400000.01',
  }));
  const size = { minArea: 45, minStorey: 0, count: 10, total: 12, median: 400000 };
  const choose = patch => mountTownSales(tx, { choice: { cap: '400,000', size: { ...size, ...patch } } });
  const elements = choose({});
  assert.equal(elements.find(el => el.className === 'ts-count').textContent, '10 of 12 sales at $400,000 or less');
  assert.equal(elements.find(el => el.className === 'ts-storey').value, '');
  assert.equal(elements.find(el => el.className === 'ts-area').value, '45');
  for (const patch of [{ count: 11 }, { total: 11 }, { median: 399999 }]) {
    const controls = choose(patch);
    assert.match(controls.find(el => el.className === 'ts-count').textContent, /does not match/);
    assert.equal(controls.find(el => el.tag === 'ul').children.length, 0);
  }
});

test('annual price shortcuts preserve all lease lengths and reject stale totals, counts, prices, areas or leases', () => {
  const tx = Array.from({ length: 11 }, (_, i) => sale({ resale_price: i < 10 ? '700000' : '700000.01' }));
  const annual = { limit: 700000, within: 10, total: 11, median: 700000, area: 67, lease: 58 };
  const open = annual => {
    const controls = mountTownSales(tx, { choice: { annual } });
    return controls.find(e => e.className === 'ts-count').textContent;
  };
  assert.equal(open(annual), '10 of 11 sales at $700,000 or less');
  for (const stale of [{ limit: 0 }, { total: 12 }, { within: 11 }, { median: 699999 }, { area: 68 }, { lease: 60 }]) {
    assert.match(open({ ...annual, ...stale }), /does not match/);
  }
  tx[0].remaining_lease = '';
  assert.match(open(annual), /does not match/);
});

test('annual lease shortcuts select the right sales and refuse a stale street or lease split', () => {
  const tx = Array.from({ length: 22 }, (_, i) => sale({
    remaining_lease: i < 11 ? '59 years 11 months' : '60 years',
    street_name: 'DEPOT RD', resale_price: i === 21 ? '800000.01' : '800000',
  }));
  const annual = { limit: 800000, band: '60plus', within: 10, total: 11, median: 800000, area: 67,
    lease: 60, street: 'Depot Road', streetSales: 10 };
  const open = change => {
    const controls = mountTownSales(tx, { choice: { annual: { ...annual, ...change } } });
    return controls.find(e => e.className === 'ts-count').textContent;
  };
  assert.equal(open(), '10 of 11 sales at $800,000 or less');
  assert.equal(open({ band: 'under60', within: 11, lease: 59, streetSales: 11 }), '11 of 11 sales at $800,000 or less');
  for (const bad of [{ band: 'any' }, { band: 'under60' }, { street: 'Other' }, { streetSales: 9 }]) {
    assert.match(open(bad), /does not match/);
  }
  tx[0].remaining_lease = '';
  assert.match(open(), /does not match/);
});

test('Bukit Merah publishes the two full-year lease groups only when both have enough sales', () => {
  const town = 'bukit-merah';
  const type = '4-room';
  const html = read(`hdb-prices/${town}/index.html`);
  const data = JSON.parse(read(`hdb-prices/${town}/sales.json`));
  const rows = parseTownSales(data, { town, type, count: data.sales[type].length, to: data.to });
  const limit = 800000;
  const bands = ['under60', '60plus'];
  const ready = rows.every(r => r.years !== null) &&
    bands.every(lease => searchTownSales(rows, { lease, budget: String(limit) }).length >= 10);
  const heads = [...html.matchAll(/<th scope="col" data-ts-flat="4-room" data-ts-band="[^"]+"[^>]+>/g)];
  assert.equal(html.includes('data-ts-ceiling="800000"'), ready);
  assert.equal(heads.length, ready ? 2 : 0);
  heads.forEach(([head], i) => {
    const attrs = Object.fromEntries([...head.matchAll(/data-ts-([\w-]+)="([^"]+)"/g)].map(m => [m[1], m[2]]));
    const { band, total, within, median, area, lease, street } = attrs;
    assert.equal(band, bands[i]);
    assert.ok(matchesAnnualBudget(rows, {
      limit, band, total: Number(total), within: Number(within), median: Number(median),
      area: Number(area), lease: Number(lease), street, streetSales: Number(attrs['street-sales']),
    }));
    assert.ok(html.includes(`<td>${within} of ${total}</td>`));
    if (band === '60plus') assert.ok(html.includes(`${within} four-room flats sold for $800,000 or less`));
  });
});

test('the annual comparison matches both published sales lists and medians', () => {
  const town = 'pasir-ris';
  const html = read(`hdb-prices/${town}/index.html`);
  const data = JSON.parse(read(`hdb-prices/${town}/sales.json`));
  const fields = [...html.matchAll(/data-ts-flat="(\d-room)" data-ts-total="(\d+)" data-ts-within="(\d+)" data-ts-median="(\d+)" data-ts-area="([\d.]+)" data-ts-lease="([\d.]+)"/g)];
  const limit = 700000;
  const groups = ['4-room', '5-room'].map(type => parseTownSales(data, { town, type, count: data.sales[type].length, to: data.to }));
  const ready = groups.every(rows => {
    const sales = searchTownSales(rows, { budget: String(limit) });
    return sales.length >= 10 && sales.every(r => r.years !== null);
  });
  assert.equal(html.includes('data-ts-ceiling="700000"'), ready);
  assert.deepEqual(fields.map(m => m[1]), ready ? ['4-room', '5-room'] : []);
  fields.forEach(([, , total, within, median, area, lease], i) => {
    assert.ok(matchesAnnualBudget(groups[i], {
      limit, total: Number(total), within: Number(within), median: Number(median), area: Number(area), lease: Number(lease),
    }));
  });
});

test('a price ceiling shows medians with and without it, keeping the other filters', () => {
  const tx = ['390000', '405000', '420000', '435000', '450000', '450000.01', '460000', '490000']
    .map(resale_price => sale({ resale_price, floor_area_sqm: '70' }));
  const controls = mountTownSales([...tx, sale({ floor_area_sqm: '60' })]);
  const budget = controls.find(e => e.inputMode === 'decimal');
  const area = controls.find(e => e.className === 'ts-area');
  const status = controls.find(e => e.className === 'ts-count');
  const list = controls.find(e => e.tag === 'ul');
  const line = name => status.children.find(el => el.className === name)?.textContent;
  area.value = '70';
  area.change();
  budget.value = '450k';
  budget.input();
  assert.equal(status.textContent, '5 of 8 sales at $450,000 or less');
  assert.equal(line('ts-dates'), '3-room · Dec 2025 to Nov 2026');
  assert.equal(line('ts-limits'), '70 m² or larger');
  assert.equal(line('ts-median'), 'Median within budget · $420,000');
  assert.equal(line('ts-median ts-all-prices'), 'Median at all prices · $442,500');
  assert.equal(line('ts-lease-hint'), '58 years left on the lease at sale.');
  assert.equal(list.children.length, 5);
  budget.value = '380000';
  budget.input();
  assert.equal(status.textContent, '0 of 8 sales at $380,000 or less');
  assert.equal(line('ts-median'), undefined);
  assert.equal(line('ts-median ts-all-prices'), undefined);
  assert.equal(line('ts-lease-hint'), undefined);
  assert.equal(list.children.length, 0);
  budget.value = '435000';
  budget.input();
  assert.equal(line('ts-median'), undefined);
  assert.equal(line('ts-median ts-all-prices'), undefined);
  budget.value = '490000';
  budget.input();
  assert.equal(line('ts-median'), 'Median within budget · $442,500');
  assert.equal(line('ts-median ts-all-prices'), undefined);
  budget.value = '450k?';
  budget.input();
  assert.match(status.textContent, /Enter a positive price/);
  assert.equal(line('ts-limits'), undefined);
  assert.equal(line('ts-lease-hint'), undefined);
  controls.find(e => e.textContent === 'Clear').click();
  assert.equal(status.textContent, '1–6 of 9 sales');
  assert.equal(line('ts-median'), 'Median of 9 matching sales · $435,000');
  assert.equal(line('ts-median ts-all-prices'), undefined);
  assert.equal(line('ts-lease-hint'), undefined);
});

test('town lease counts include the next page, keep the cap inclusive and clear with the cap', () => {
  const tx = [45, 59, 53, 48, 59, 52, 60, 80, 92].map((years, i) =>
    sale({ remaining_lease: years + ' years 11 months', resale_price: i === 8 ? '400000.01' : '400000' }));
  const controls = mountTownSales(tx);
  const budget = controls.find(e => e.inputMode === 'decimal');
  const status = controls.find(e => e.className === 'ts-count');
  const message = () => status.children.find(el => el.className === 'ts-lease-hint')?.textContent;
  const expected = '45 to 80 years left on the lease at sale. 2 of 8 had 60+ years.';
  budget.value = '400k';
  budget.input();
  assert.equal(message(), expected);
  controls.find(e => e.textContent === 'Next').click();
  assert.equal(message(), expected);
  budget.value = '';
  budget.input();
  assert.equal(message(), undefined);
});

test('an empty lease range can be removed without changing block, price, floor area, storey or station', () => {
  const group = { block: '12', resale_price: '400000', storey_range: '07 TO 09', remaining_lease: '59 years 11 months' };
  const controls = mountTownSales([
    sale(group), sale({ ...group, remaining_lease: '45 years' }), sale({ ...group, block: '123' }),
    sale({ ...group, resale_price: '400000.01' }), sale({ ...group, floor_area_sqm: '65' }),
    sale({ ...group, storey_range: '04 TO 06' }), sale({ ...group, remaining_lease: '80 years' }),
  ], { samples: rows => new Map([['Central', rows.filter(r => r.years !== 80)]]) });
  const select = key => controls.find(e => e.options.some(o => o.value === key));
  const lease = select('60plus');
  const station = select('Central');
  const status = controls.find(e => e.className === 'ts-count');
  const reset = controls.find(e => e.className === 'ts-lease-reset');
  const price = controls.find(e => e.inputMode === 'decimal');
  const address = controls.find(e => e.type === 'search');
  const area = controls.find(e => e.className === 'ts-area');
  const storey = controls.find(e => e.className === 'ts-storey');
  assert.ok(reset.hidden);
  station.value = 'Central';
  area.value = '67';
  storey.value = '7';
  address.value = 'Blk 12';
  lease.value = '60plus';
  price.value = '400k';
  lease.change();
  assert.equal(status.textContent, 'No matching sales near Central MRT.');
  assert.ok(status.children.some(e => e.textContent === 'Clear the lease filter to see 2 sales with 45 to 59 years left at sale.'));
  assert.ok(!reset.hidden);
  reset.click();
  assert.deepEqual([lease.value, station.value, area.value, storey.value, address.value, price.value],
    ['any', 'Central', '67', '7', 'Blk 12', '400k']);
  assert.ok(status.focused && reset.hidden);
  assert.equal(status.textContent, '2 of 3 sales near Central MRT at $400,000 or less');
  lease.value = '60plus';
  for (const invalid of ['39k', '400,00']) {
    price.value = invalid;
    price.input();
    assert.ok(reset.hidden);
  }
  price.value = '400k';
  address.value = 'Blk 99';
  address.input();
  assert.ok(reset.hidden);
});

test('a price increase and a wider lease range are separate choices', () => {
  const controls = mountTownSales([sale({ remaining_lease: '58 years' }),
    sale({ remaining_lease: '60 years', resale_price: '400000.01' })]);
  const lease = controls.find(e => e.options.some(o => o.value === '60plus'));
  const price = controls.find(e => e.inputMode === 'decimal');
  const reset = controls.find(e => e.className === 'ts-lease-reset');
  const lowest = controls.find(e => e.className === 'ts-lowest');
  lease.value = '60plus';
  price.value = '400000';
  price.input();
  assert.ok(!reset.hidden && !lowest.hidden);
  assert.equal(lowest.textContent, 'Set limit to $400,000.01');
  lowest.click();
  assert.ok(reset.hidden && lowest.hidden);
  assert.equal(lease.value, '60plus');
  assert.equal(price.value, '400,000.01');
});

test('lease hints avoid ranges across excluded years and omit incomplete lease data', () => {
  const hint = (...years) => leaseHint(years.map(years => ({ years })), '60to79');
  assert.equal(hint(), '');
  assert.equal(hint(49), 'Clear the lease filter to see 1 sale with 49 years left at sale.');
  assert.match(hint(49, 49), /2 sales with 49 years/);
  assert.match(hint(59, 80), /under 60 or at least 80 years/);
  for (const unknown of [NaN, null, -1]) assert.equal(hint(48, unknown), 'Clear the lease filter to see 2 sales.');
});

test('the budget summary distinguishes no comparable sales from one sale above the limit', () => {
  const controls = mountTownSales([sale({ block: '12', resale_price: '410000' }), sale({ block: '123' })]);
  const budget = controls.find(e => e.inputMode === 'decimal');
  const address = controls.find(e => e.type === 'search');
  const status = controls.find(e => e.className === 'ts-count');
  const lowest = controls.find(e => e.className === 'ts-lowest');
  budget.value = '400000';
  address.value = 'Blk 12';
  address.input();
  assert.equal(status.textContent, 'The only sale was above $400,000.');
  assert.ok(status.children.some(e => e.textContent === 'Sale price · $410,000'));
  assert.equal(lowest.hidden, false);
  budget.value = '410000';
  budget.input();
  assert.equal(status.textContent, 'The only sale was at or below $410,000.');
  assert.equal(lowest.hidden, true);
  budget.value = '380000';
  budget.input();
  assert.equal(lowest.hidden, false);
  address.value = 'Blk 17';
  address.input();
  assert.match(status.textContent, /No matching sales/);
  assert.ok(status.children.some(e => e.textContent === 'Up to $380,000 · Blk 17'));
  assert.equal(lowest.hidden, true);
});

test('the lowest sale keeps the other filters, includes ties and only changes the limit on request', () => {
  const controls = mountTownSales([
    sale({ resale_price: '420000' }),
    sale({ block: '12', resale_price: '350000' }),
    sale({ floor_area_sqm: '60', resale_price: '370000' }),
    sale({ resale_price: '410000.01' }),
    sale({ resale_price: '410000.01' }),
  ]);
  const budget = controls.find(e => e.inputMode === 'decimal');
  const address = controls.find(e => e.type === 'search');
  const area = controls.find(e => e.className === 'ts-area');
  const lowest = controls.find(e => e.className === 'ts-lowest');
  const status = controls.find(e => e.className === 'ts-count');
  const list = controls.find(e => e.tag === 'ul');
  assert.equal(lowest.hidden, true);
  budget.value = '345k';
  budget.input();
  assert.equal(lowest.textContent, 'Set limit to $350,000');
  address.value = 'Blk 123';
  address.input();
  assert.equal(lowest.textContent, 'Set limit to $370,000');
  area.value = '67';
  area.change();
  assert.equal(budget.value, '345k');
  assert.equal(list.children.length, 0);
  assert.equal(status.textContent, '0 of 3 sales at $345,000 or less');
  assert.ok(status.children.some(e => e.textContent === 'Lowest sale · $410,000.01'));
  assert.equal(lowest.textContent, 'Set limit to $410,000.01');
  assert.equal(lowest.hidden, false);
  budget.value = '345k?';
  budget.input();
  assert.equal(lowest.hidden, true);
  budget.value = '410000';
  budget.input();
  assert.equal(lowest.hidden, false);
  lowest.click();
  assert.equal(budget.value, '410,000.01');
  assert.equal(address.value, 'Blk 123');
  assert.equal(area.value, '67');
  assert.equal(status.textContent, '2 of 3 sales at $410,000.01 or less');
  assert.equal(status.focused, true);
  assert.equal(lowest.hidden, true);
  assert.equal(list.children.length, 2);
});

test('lease summaries need five complete records and count exactly 60 years in the longer group', () => {
  const term = (...years) => matchedLease(years.map(years => ({ years })));
  assert.equal(term(48, 49, 50, 60), '');
  for (const invalid of [NaN, null, undefined, 4.5, -1, 100, '59']) {
    assert.equal(term(48, 49, 50, 60, 71, invalid), '');
  }
  assert.equal(term(1, 1, 1, 1, 1), '1 year left on the lease at sale.');
  assert.equal(term(0, 48, 50, 55, 58), '0 to 58 years left on the lease at sale.');
  assert.equal(term(60, 62, 80, 89, 99), '60 to 99 years left on the lease at sale.');
  assert.equal(term(60, 59, 58, 51, 55), '51 to 60 years left on the lease at sale. 1 of 5 had 60+ years.');
});

test('matching medians cover the entire filtered list, keep sort order and round to whole dollars once', () => {
  const sample = cents => cents.map(value => ({ cents: value }));
  const rows = sample([43000000, 41000000, 42000000, 39000000, 38000000, 40000000, 37000000, 39500099]);
  const copy = [...rows];
  assert.equal(matchedMedian(rows.slice(0, 4)), null);
  assert.equal(matchedMedian(rows.slice(0, 5)), 410000);
  assert.equal(matchedMedian(rows), 397500);
  assert.deepEqual(rows, copy);
  assert.equal(matchedMedian(sample([100, 200, 349, 351, 500, 600])), 4);
});

test('flat-type medians require five complete sales after combining station, budget and lease filters', () => {
  const sales = [625000, 535000, 650000, 615000, 575000, 650001]
    .map(price => ({ cents: price * 100, station: 'Rumbia', years: 60 }));
  sales.push({ ...sales[0], station: 'Layar' }, { ...sales[0], years: 59 });
  const limits = { station: 'Rumbia', price: '650,000', lease: '60plus' };
  const matches = sales.filter(saleLimits(limits));
  assert.equal(detailMedian(matches), 615000);
  assert.equal(detailMedian(matches), matchedMedian(matches));
  assert.equal(detailMedian(sales.filter(saleLimits({ ...limits, price: '649k' }))), null);
  for (const cents of [null, 0, NaN, -1, 120.5]) {
    assert.equal(detailMedian([...matches, { cents }]), null);
  }
});

test('a town comparison requires the exact period, published count and rounded median', () => {
  const rows = ['2027-02', '2027-01', '2026-12', '2026-11', '2026-10', '2026-08', '2026-07', '2026-02', '2026-01']
    .flatMap((month, i) => Array.from({ length: 4 }, () => ({ month, cents: 50000050 + i * 100 })));
  const recent = { months: 3, count: 12, median: 500003 };
  for (const [months, count, median, first] of [[3, 12, 500003, '2026-11'], [6, 20, 500004, '2026-08'], [12, 28, 500005, '2026-02']]) {
    const matches = comparisonSales(rows, '2027-01', { months, count, median });
    assert.deepEqual(matches, rows.filter(r => r.month >= first && r.month <= '2027-01'));
  }
  for (const bad of [{ months: 1 }, { count: 11 }, { median: 500002 }]) {
    assert.equal(comparisonSales(rows, '2027-01', { ...recent, ...bad }), null);
  }
  assert.equal(comparisonSales(rows.slice(4, 12), '2027-01', { months: 3, count: 8, median: 500002 }), null);
  assert.equal(comparisonSales(rows, '2027-13', recent), null);
});

test('a recent budget checks the count and median area within the limit, including the exact price', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    month: ['2026-11', '2026-12', '2027-01'][i % 3], cents: i < 10 ? 60000000 : 60000001, area: i < 5 ? 88 : 89,
  }));
  rows.push({ month: '2026-10', cents: 40000000, area: 100 });
  const recent = { months: 3, count: 12, median: 600000 };
  const budget = { ...recent, limit: 600000, within: 10, area: 88.5 };
  assert.deepEqual(comparisonSales(rows, '2027-01', budget), rows.slice(0, 10));
  assert.deepEqual(comparisonSales(rows, '2027-01', recent), rows.slice(0, 12));
  for (const bad of [{ count: 13 }, { median: 0 }, { area: 89 }, { within: 12 }, { limit: 0 }, { limit: 599999 }]) {
    assert.equal(comparisonSales(rows, '2027-01', { ...budget, ...bad }), null);
  }
  rows[0].cents++;
  assert.equal(comparisonSales(rows, '2027-01', { ...budget, within: 9, area: 89 }), null);
});

test('opening a recent budget applies the period and price without restricting the lease', () => {
  const tx = Array.from({ length: 12 }, (_, i) => sale({ resale_price: i < 10 ? '400000' : '410000' }));
  tx.push(sale({ month: '2026-08', resale_price: '350000' }));
  const recent = { months: 3, count: 12, median: 400000 };
  for (const area of [67, 68]) {
    const comparison = { ...recent, limit: 400000, within: 10, area };
    const elements = mountTownSales(tx, { periods: [recent, comparison], choice: { comparison } });
    const status = elements.find(e => e.className === 'ts-count');
    const list = elements.find(e => e.tag === 'ul');
    if (area === 67) {
      assert.equal(status.textContent, '10 of 12 sales at $400,000 or less');
      assert.equal(list.children.length, 6);
    } else {
      assert.match(status.textContent, /does not match/);
      assert.equal(list.children.length, 0);
    }
    elements.find(e => e.textContent === 'Clear').click();
    assert.equal(status.textContent, '1–6 of 13 sales');
  }
});

test('each numeric median in a town comparison opens the corresponding registrations', () => {
  const towns = fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true }).filter(e => e.isDirectory());
  let comparisons = 0;
  for (const { name: town } of towns) {
    const html = read(`hdb-prices/${town}/index.html`);
    const table = html.match(/id="medians">([\s\S]*?)<\/table>/)?.[1];
    if (!table) continue;
    const months = [...table.matchAll(/>(\d+) months<\/th>/g)].map(match => Number(match[1]));
    assert.equal(months.length, 2);
    const note = html.match(/<p class="lede" data-ts-recent="(\d+)">(.+?)<\/p>/);
    let budgets = 0;
    const data = JSON.parse(read(`hdb-prices/${town}/sales.json`));
    for (const [, type, cells] of table.matchAll(/href="#([^"]+)">[^<]+<\/a><\/th>(.*?)<\/tr>/g)) {
      const rows = parseTownSales(data, { town, type, count: data.sales[type].length, to: data.to });
      const values = [...cells.matchAll(/<td>(.*?)<\/td>/g)];
      assert.equal(values.length, 2);
      for (const [i, [, value]] of values.entries()) {
        if (value === 'Fewer than<br>10 sales') continue;
        const [, amount, count] = value.match(/^<b>\$([\d,]+)<\/b><br>(\d+) sales$/);
        const expected = { median: Number(amount.replaceAll(',', '')), months: months[i], count: Number(count) };
        assert.equal(comparisonSales(rows, data.to, expected)?.length, expected.count, `${town} ${type} ${months[i]} months`);
        const countInNote = note?.[2].match(new RegExp(`data-ts-flat="${type}" data-ts-area="([\\d.]+)">(\\d+) of (\\d+)</strong>`));
        if (months[i] === 3 && countInNote) {
          const [, area, within, total] = countInNote.map(Number);
          assert.equal(total, expected.count);
          const capped = { ...expected, limit: Number(note[1]), area, within };
          assert.equal(comparisonSales(rows, data.to, capped)?.length, within, `${town} ${type} budget`);
          budgets++;
        }
        comparisons++;
      }
    }
    if (note) assert.equal(budgets, note[2].includes('median floor area') ? 2 : 0, `${town} budget pair`);
  }
  assert.ok(comparisons > 0);
});

test('the sales search runs only on the matching town, including shared links without a slash', () => {
  for (const suffix of ['', '/', '/index.html']) {
    assert.equal(isTownPage('jurong-west', '/hdb-prices/jurong-west' + suffix), true);
  }
  for (const path of ['/hdb-prices/', '/hdb-prices/jurong-east', '/hdb-prices/jurong-western/',
    '/hdb-prices/jurong-west/5-room/', '/hdb-prices/jurong-west.html', '/condo-prices/jurong-west']) {
    assert.equal(isTownPage('jurong-west', path), false, path);
  }
  for (const town of ['', undefined, '../other', 'queenstown/4-room', 'test.html']) {
    assert.equal(isTownPage(town, '/hdb-prices/' + town), false);
  }
});

test('town sales keep exact prices and match HDB street abbreviations and lettered blocks', () => {
  const tx = [
    sale({ month: '2025-12', block: '123B', resale_price: '600000.01' }),
    sale({ month: '2026-11', block: '123A', resale_price: '600000' }),
    sale({ block: '98', street_name: "C'WEALTH CRES", resale_price: '555555.5' }),
  ];
  const data = townSalesData('test', window12, [{ id: '3-room', tx }], 'source');
  const rows = parseTownSales(data, { town: 'test', to: '2026-11', type: '3-room', count: 3 });
  const blocks = (options) => searchTownSales(rows, options).map(r => r.block);
  assert.deepEqual(blocks({}), ['123A', '98', '123B']);
  assert.deepEqual(blocks({ order: 'high' }), ['123B', '123A', '98']);
  assert.deepEqual(blocks({ order: 'low' }), ['98', '123A', '123B']);
  assert.deepEqual(blocks({ budget: 'S$600,000', address: 'Blk 123' }), ['123A']);
  assert.deepEqual(blocks({ budget: '600k', address: 'bt batok st 11' }), ['123A']);
  assert.deepEqual(blocks({ budget: '600000.01', address: '123 B Bukit Batok' }), ['123B']);
  assert.deepEqual(blocks({ address: 'St 1' }), []);
  assert.deepEqual(blocks({ address: 'Commonwealth Crescent' }), ['98']);
  assert.deepEqual(blocks({ address: "C'wealth Cres" }), ['98']);
  assert.deepEqual(blocks({ budget: '555,555.49' }), []);
  for (const budget of ['600,00', '0', '-40', '1e6', '555555.499']) {
    assert.equal(searchTownSales(rows, { budget }), null);
  }
  assert.deepEqual(blocks({}), ['123A', '98', '123B']);
});

test('a stale or partial town download cannot present itself as a complete sales list', () => {
  const data = townSalesData('test', window12, [{ id: '3-room', tx: [sale({})] }], 'source');
  const expected = { town: 'test', to: '2026-11', type: '3-room', count: 1 };
  for (const change of [{ town: 'elsewhere' }, { to: '2026-10' }, { type: '4-room' }, { count: 2 }]) {
    assert.equal(parseTownSales(data, { ...expected, ...change }), null);
  }
  for (const change of [{ from: '2025-11' }, { streets: [] }, { streets: [['short']] }, { sales: null }]) {
    assert.equal(parseTownSales({ ...data, ...change }, expected), null);
  }
  for (const [field, value] of [[0, '2026-12'], [0, '2025-13'], [1, ''], [2, 8], [3, '5'], [3, '7 to 3'], [3, '0 to 2'], [4, 0], [5, -1], [6, -1], [6, 50.001]]) {
    const corrupt = structuredClone(data);
    corrupt.sales['3-room'][0][field] = value;
    assert.equal(parseTownSales(corrupt, expected), null);
  }
});

function townTable() {
  const element = props => ({ ...props, setAttribute(name, value) { this[name] = value; } });
  const row = (items, header) => element({
    cells: items.map((textContent, cellIndex) => element({
      textContent, cellIndex, dataset: {}, colSpan: 1, rowSpan: 1,
      tagName: header || cellIndex === 0 ? 'TH' : 'TD',
    })),
  });
  return element({
    classList: new Set(),
    tHead: element({ rows: [row(['Flat type', ' 6 months ', '12 months'], true)] }),
    tBodies: [element({ rows: [row(['3-room', '$380,000', '$388,000']), row(['4-room', '$516,500', '$530,000'])] })],
  });
}

test('whole-dollar budgets keep en-SG grouping without loading the locale formatter on startup', () => {
  const source = read('assets/estate-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const context = {};
  vm.runInNewContext(`Number.prototype.toLocaleString = () => { throw Error('unexpected locale lookup'); };\n${source}`, context);
  for (const value of [1, 999, 1000, 12345, 400000, 678901, 1000000, 1234567890, Number.MAX_SAFE_INTEGER]) {
    const expected = value.toLocaleString('en-SG');
    assert.equal(context.formatPrice(value), expected);
    assert.equal(context.formatPrice(String(value)), expected);
  }
  for (const value of [0, -1, 999.99, '0123456.50', 610000.125, NaN]) {
    assert.equal(formatPrice(value), Number(value).toLocaleString('en-SG'));
  }
});

test('only displayed median counts become controls, with the visible text in the accessible name', () => {
  const source = read('assets/town-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const table = townTable();
  const row = table.tBodies[0].rows[0];
  table.querySelector = () => ({ closest: () => row });
  const element = tag => ({
    tag,
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, handler) { this[name] = handler; },
    append(...items) { this.children = items; },
  });
  const context = { document: { createElement: element, querySelector: () => null }, priceCents, matchedMedian, formatPrice };
  vm.runInNewContext(source, context);
  context.document.querySelector = () => table;
  for (const cell of row.cells) {
    cell.querySelector = () => cell;
    cell.lastChild = { nodeValue: '38 sales' };
    cell.replaceChildren = button => { cell.button = button; };
  }
  row.cells[1].querySelector = () => null;
  row.cells[1].lastChild.nodeValue = '10 sales';
  let chosen;
  const options = context.priceButtons('3-room', '2026-11', choice => { chosen = choice; });
  assert.equal(options.length, 1);
  assert.equal(row.cells[1].button, undefined);
  const button = row.cells[2].button;
  assert.equal(button.type, 'button');
  assert.ok(button['aria-label'].startsWith('$388,000 38 sales'));
  assert.match(button['aria-label'], /3-room.*12 months/);
  button.click();
  assert.equal(chosen.comparison, options[0]);
  assert.equal(chosen.comparison.count, 38);
  assert.equal(chosen.comparison.median, 388000);

  const figure = {
    textContent: '12 of 38', dataset: { tsArea: '67' },
    closest: () => ({ dataset: { tsRecent: '400000' } }),
    replaceChildren(control) { this.button = control; },
  };
  table.tHead.rows[0].cells[2].textContent = '3 months';
  context.document.querySelector = key => key === '#medians table.mini' ? table : figure;
  context.priceButtons('3-room', '2026-11', choice => { chosen = choice; });
  assert.equal(figure.button['aria-label'], '12 of 38 · View 3-room sales at $400,000 or less over 3 months');
  figure.button.click();
  assert.equal(chosen.comparison.limit, 400000);
  assert.equal(chosen.comparison.within, 12);
});

test('only ranked prices open registrations, retaining the place and the matching period', () => {
  const source = read('assets/town-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const table = townTable();
  const row = table.tBodies[0].rows[0];
  table.tHead.rows[0].cells[1].textContent = '3 months';
  table.querySelector = () => ({ closest: () => row });
  const element = tag => ({
    tag,
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, handler) { this[name] = handler; },
    append() {},
  });
  const context = { document: { createElement: element, querySelector: () => null }, priceCents, matchedMedian };
  vm.runInNewContext(source, context);
  function setCell(cell, ...lines) {
    const br = { nodeName: 'BR' };
    cell.childNodes = lines.flatMap((nodeValue, i) => i ? [br, { nodeValue }] : [{ nodeValue }]);
    cell.firstChild = cell.childNodes[0];
    cell.lastChild = cell.childNodes.at(-1);
    cell.replaceChildren = button => { cell.button = button; };
  }
  setCell(row.cells[1], 'Unranked', '4 sales');
  setCell(row.cells[2], '$363,000', 'Joint rank 9 of 17', '45 sales');
  let chosen;
  const buttons = () => context.tableButtons(table, 'th a', '2-room', arg => { chosen = arg.comparison; }, true);
  assert.equal(buttons().length, 1);
  assert.equal(row.cells[1].button, undefined);
  const button = row.cells[2].button;
  assert.equal(button.type, 'button');
  assert.equal(button['aria-label'], '$363,000 Joint rank 9 of 17 45 sales · View 2-room flat sales over 12 months');
  button.click();
  assert.deepEqual({ ...chosen }, { months: 12, count: 45, median: 363000, ranked: true, button });
  setCell(row.cells[1], '$350,000', 'Rank 2 of 4', '10 sales');
  setCell(row.cells[2], '$359,000', 'Rank 3 of 5', '1,002 sales');
  assert.deepEqual([...buttons()].map(p => [p.months, p.count]), [[3, 10], [12, 1002]]);
  setCell(row.cells[1], '$350,000', 'Rank 2 of 4', '9 sales');
  setCell(row.cells[2], '$363,000', 'Rank unknown', '45 sales');
  assert.equal(buttons().length, 0);
});

test('a six-month summary and a three-month ranking keep distinct registration periods', () => {
  const source = read('assets/town-sales.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const context = { matchedMedian };
  vm.runInNewContext(source, context);
  const six = { months: 6, count: 34 };
  const three = { months: 3, count: 20 };
  const verified = new Set([six, { months: 12, count: 67 }, three, { ...three }, { ...three, limit: 500000, within: 11 }]);
  const windows = context.recentWindows(verified, '2027-01');
  assert.deepEqual([...windows.keys()], ['2026-08', '2026-11']);
  assert.deepEqual(windows.get('2026-08'), six);
  assert.deepEqual(windows.get('2026-11'), three);
  assert.equal(context.recentWindows([{ months: 12 }, { ...three, limit: 500000 }], '2027-01').size, 0);
});

test('every price in the town rankings agrees with the period in the searchable sales file', () => {
  let ranked = 0;
  for (const town of fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true })) {
    if (!town.isDirectory()) continue;
    const html = read(`hdb-prices/${town.name}/index.html`);
    const table = html.match(/<details class="town-comparison">([\s\S]*?)<\/table>/)?.[1];
    if (!table) continue;
    const data = JSON.parse(read(`hdb-prices/${town.name}/sales.json`));
    const periods = [...table.matchAll(/>(\d+) months<\/th>/g)].map(m => Number(m[1]));
    assert.deepEqual(periods, [3, 12]);
    for (const [, type, cells] of table.matchAll(/href="\/hdb-prices\/([\w-]+)-flat-prices\.html#recent-[\w-]+">[^<]+<\/a><\/th>(.*?)<\/tr>/g)) {
      const values = [...cells.matchAll(/<td>(.*?)<\/td>/g)];
      assert.equal(values.length, periods.length);
      for (const [i, [, value]] of values.entries()) {
        if (value.startsWith('Unranked')) continue;
        const [, amount, count] = value.match(/^\$([\d,]+)<br>(?:Joint rank|Rank) \d+ of \d+<br>([\d,]+) sales$/);
        const expected = { months: periods[i], median: Number(amount.replaceAll(',', '')), count: Number(count.replaceAll(',', '')) };
        const rows = parseTownSales(data, { town: town.name, to: data.to, type, count: data.sales[type].length });
        assert.equal(comparisonSales(rows, data.to, expected)?.length, expected.count, `${town.name} ${type} ${periods[i]} months`);
        ranked++;
      }
    }
  }
  assert.ok(ranked > 0);
});

test('narrow comparisons use this table’s labels and retain the original row and column headers', () => {
  const table = townTable();
  const head = table.tHead.rows[0];
  const body = table.tBodies[0];
  const values = body.rows.map(row => row.cells.map(c => c.textContent));
  labelTownTable(table);
  assert.ok(table.classList.has('ts-labelled'));
  assert.equal(table.role, 'table');
  assert.equal(table.tHead.role, 'rowgroup');
  assert.equal(body.role, 'rowgroup');
  assert.equal(head.role, 'row');
  assert.ok(head.cells.every(cell => cell.scope === 'col' && cell.role === 'columnheader'));
  for (const row of body.rows) {
    assert.equal(row.role, 'row');
    assert.deepEqual(row.cells.map(c => c.dataset.tsLabel), ['Flat type', '6 months', '12 months']);
    assert.deepEqual(row.cells.map(c => c.role), ['rowheader', 'cell', 'cell']);
  }
  assert.deepEqual(body.rows.map(row => row.cells.map(c => c.textContent)), values);
});

test('keep the native comparison when column labels cannot be assigned unambiguously', () => {
  for (const change of [
    table => { table.tHead = null; },
    table => table.tHead.rows.push(table.tHead.rows[0]),
    table => { table.tHead.rows[0].cells[0].textContent = ' '; },
    table => { table.tHead.rows[0].cells[0].colSpan = 2; },
    table => { table.tBodies[0].rows[0].cells[1].rowSpan = 2; },
    table => table.tBodies[0].rows[1].cells.pop(),
    table => table.tBodies.push(table.tBodies[0]),
    table => { table.tFoot = {}; },
  ]) {
    const table = townTable();
    change(table);
    const before = JSON.stringify(table);
    labelTownTable(table);
    assert.equal(JSON.stringify(table), before);
    assert.equal(table.classList.size, 0);
  }
});

test('a monthly sale list verifies the source month, town, yearly total, monthly total and median', () => {
  const type = '3-room';
  const row = { slug: 'bukit-batok', total: 12, matched: 10, median: 400001 };
  const tx = [
    ...Array.from({ length: 5 }, () => sale({ month: window12[0] })),
    ...Array.from({ length: 5 }, () => sale({ month: window12[0], resale_price: '400001' })),
    sale({ resale_price: '250000' }), sale({ resale_price: '270000' }),
  ];
  const data = townSalesData(row.slug, window12, [{ id: type, tx }], 'source');
  const args = { row, month: data.to, type };
  const list = salesInMonth(data, args);
  assert.equal(list.length, row.matched);
  assert.ok(list.every(r => r.month === window12[0]));
  for (const change of [{ slug: 'other' }, { total: 11 }, { matched: 11 }, { median: 400000 }]) {
    assert.equal(salesInMonth(data, { ...args, row: { ...row, ...change } }), null);
  }
  for (const change of [{ type: '4-room' }, { month: window12[1] }]) {
    assert.equal(salesInMonth(data, { ...args, ...change }), null);
  }
  const few = townSalesData(row.slug, window12, [{ id: type, tx: tx.slice(1) }], 'source');
  assert.equal(salesInMonth(few, { ...args, row: { ...row, total: 11, matched: 9 } }), null);
});

test('each monthly town and flat type can open exactly the published sales behind the median', () => {
  const hub = read('hdb-prices/index.html');
  const month = JSON.parse(read('hdb-prices/budget-sales.json')).to;
  const latest = hub.split('<section id="latest-sales"')[1].split('</section>')[0];
  assert.ok(latest.includes(`data-month-sales="${month}" hidden`));
  const annual = hub.split('<table id="town-table">')[1].split('</table>')[0];
  const totals = new Map([...annual.matchAll(/data-n="(\d+)"><a href="([^"]+)"(?: data-town-section="([^"]+)")?/g)].map(([, n, href, section]) => [section || href, +n]));
  const sales = [...latest.matchAll(/<a href="(\/hdb-prices\/([\w-]+)\/#([\w-]+))">[^<]+<\/a><\/th><td>([\d,]+)<\/td><td>\$([\d,]+)<\/td><td>\d+<\/td>/g)];
  assert.ok(sales.length > 0);
  assert.equal(sales.length, latest.split('id="month-all"')[1].split('</details>').slice(1).join('').split('<th scope="row">').length - 1);
  for (const [, href, slug, type, count, price] of sales) {
    const row = { slug, total: totals.get(href), matched: Number(count.replaceAll(',', '')), median: Number(price.replaceAll(',', '')) };
    const data = JSON.parse(read(`hdb-prices/${slug}/sales.json`));
    const shown = salesInMonth(data, { row, type, month });
    assert.equal(shown?.length, row.matched, href);
    assert.ok(shown.every(tx => tx.month === month));
  }
});

test('budget details require the right period, flat type, town and both counts, down to the cent', () => {
  const tx = [
    ...Array.from({ length: 9 }, () => sale({ remaining_lease: '60 years' })),
    sale({ remaining_lease: '59 years 11 months', resale_price: '400000.01' }),
    sale({ remaining_lease: '65 years', resale_price: '400000.02' }),
  ];
  const type = '3-room', row = { slug: 'bukit-batok', total: 11, matched: 10, long: 9 };
  const data = townSalesData(row.slug, window12, [{ id: type, tx }], 'source');
  const args = { row, month: data.to, type, limit: 400000.01 };
  const all = salesWithinBudget(data, args);
  assert.equal(all.length, 10);
  assert.equal(Math.max(...all.map(r => r.cents)), 40000001);
  const longer = salesWithinBudget(data, { ...args, longOnly: true });
  assert.equal(longer.length, 9);
  assert.ok(longer.every(r => r.years === 60));
  for (const change of [{ type: '4-room' }, { month: '2026-10' }, { limit: 400000 }, { limit: Infinity }]) {
    assert.equal(salesWithinBudget(data, { ...args, ...change }), null);
  }
  for (const change of [{ slug: 'other' }, { total: 12 }, { matched: 11 }, { long: 10 }]) {
    assert.equal(salesWithinBudget(data, { ...args, row: { ...row, ...change } }), null);
  }
});

test('every published budget row opens the exact recorded sales for both lease choices', () => {
  const hub = read('hdb-prices/index.html');
  assert.match(hub, /<dialog id="budget-sales" aria-labelledby="budget-sales-heading" aria-describedby="budget-sales-period">/);
  const dataset = JSON.parse(read('hdb-prices/budget-sales.json'));
  const options = [...hub.split('<select id="budget-type">')[1].split('</select>')[0].matchAll(/value="([^"]+)" data-count="(\d+)"/g)];
  assert.equal(options.length, Object.keys(dataset.sales).length);
  const presets = [...hub.matchAll(/data-budget-example="([^"]+)" data-limit="(\d+)">([\s\S]*?)<\/table>/g)];
  assert.equal(presets.length, 4);
  for (const [, type, value, table] of presets) {
    const count = Number(options.find(([, id]) => type === id)[2]);
    const { towns } = compareBudget(dataset, { month: dataset.to, type, count, minimum: 10, limit: Number(value) });
    const visible = towns.filter((r, i) => i < 6 || r.matched === towns[5].matched);
    assert.equal((table.match(/data-slug=/g) || []).length, visible.length);
    for (const { slug, total, matched, long } of visible) {
      assert.ok(table.includes(`data-slug="${slug}" data-total="${total}" data-matched="${matched}" data-long="${long}"`));
    }
  }
  for (const [, type, count] of options) {
    for (const limit of [350000, 400000, 550000, 600000, 9999999]) {
      const args = { month: dataset.to, type, count: Number(count), minimum: 10, limit };
      const { towns } = compareBudget(dataset, args);
      for (const row of towns) {
        const data = JSON.parse(read(`hdb-prices/${row.slug}/sales.json`));
        const all = salesWithinBudget(data, { ...args, row });
        const longer = salesWithinBudget(data, { ...args, row, longOnly: true });
        assert.equal(all.length, row.matched);
        assert.equal(longer.length, row.long);
        assert.ok(all.every(r => r.cents <= limit * 100));
        assert.deepEqual(longer, all.filter(r => r.years >= 60));
        assert.equal(all.length, data.sales[type].filter(([, , , , , , price]) => price <= limit).length);
      }
    }
  }
});

test('station filters use complete, distinct samples for the correct type or fall back to the whole town', () => {
  const type = '3-room';
  const rows = Array.from({ length: 24 }, (_, i) => ({
    block: String(i % 4), raw: i < 12 ? 'A ST' : 'B ST', street: i < 12 ? 'A Street' : 'B Street',
    cents: (300000 + 1000 * i) * 100, years: 50 + i,
  }));
  const a = { name: 'North', medianPrice: 305500, indices: Array.from({length:12}, (_, i) => i) };
  const b = { name: 'South', medianPrice: 317500, indices: a.indices.map(i => i + 12) };
  const mrt = { type, stations: [a, b] };
  const locations = stationSamples(mrt, type, rows);
  assert.deepEqual(locations.get('North'), rows.slice(0, 12));
  assert.deepEqual(searchTownSales(locations.get('South'), { budget: '315k', address: '1', lease: '60plus' }), [rows[13]]);
  assert.equal(stationSamples(null, type, rows).size, 0);
  assert.equal(stationSamples(mrt, '4-room', rows).size, 0);
  assert.equal(stationSamples({ type, stations: [a] }, type, rows).size, 0);
  for (const invalid of [
    null, { ...b, name: 'North' }, { ...b, name: '<invalid>' }, { ...b, medianPrice: 1 },
    { ...b, indices: b.indices.slice(0, 9) }, { ...b, indices: [...b.indices, 23] },
    { ...b, indices: [...b.indices, 24] }, { ...b, indices: [...b.indices].reverse() },
    { ...a, name: 'South' },
  ]) assert.equal(stationSamples({ type, stations: [a, invalid] }, type, rows).size, 0);
  assert.equal(stationSamples(mrt, type, rows.map(r => ({ ...r, block: '1' }))).size, 0);
});

test('the station shortcut verifies both the price cap and the lowest price when no sale fits', () => {
  const sales = Array.from({ length: 10 }, (_, i) => ({ cents: 55000000 + i, years: 45 + i }));
  const samples = new Map([['Central', sales]]);
  const item = { name: 'Central', limit: 550000, total: 10, within: 1, median: 550000, lowest: 550000 };
  assert.ok(matchesStationBudget(samples, item));
  assert.ok(matchesStationBudget(samples, { ...item, limit: 549999, within: 0 }));
  assert.equal(matchesStationBudget(samples, { ...item, limit: 549999, within: 0, lowest: 550000.01 }), false);
  for (const stale of [{ name: 'Other' }, { limit: 0 }, { total: 9 }, { within: 0 }, { median: 550001 }, { lowest: 0 }]) {
    assert.equal(matchesStationBudget(samples, { ...item, ...stale }), false);
  }
});

test('each town offers exactly the registered sales in its published flat types and month window', () => {
  const towns = fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true }).filter(e => e.isDirectory());
  assert.ok(towns.length > 0);
  for (const { name: town } of towns) {
    const html = read(`hdb-prices/${town}/index.html`);
    const data = JSON.parse(read(`hdb-prices/${town}/sales.json`));
    const types = [...html.matchAll(/<section data-est="type" id="([^"]+)">/g)].map(m => m[1]);
    assert.deepEqual(Object.keys(data.sales), types, town);
    assert.ok(data.source.startsWith('https://data.gov.sg/datasets/'));
    assert.equal(data.licence, 'https://data.gov.sg/open-data-licence');
    if (!types.length) continue;
    const counts = types.map(type => type + ':' + data.sales[type].length).join(',');
    assert.ok(html.includes(`src="/assets/town-sales.mjs" data-town="${town}" data-to="${data.to}" data-counts="${counts}"`), town);
    assert.ok(html.includes('href="/assets/town-sales.css"'));
    for (const type of types) {
      const count = data.sales[type].length;
      assert.ok(count >= 10);
      const rows = parseTownSales(data, { town, type, count, to: data.to });
      assert.equal(rows?.length, count, town + ' ' + type);
      assert.ok(rows.every(r => typeof r.model === 'string' && r.model.trim()), town + ' ' + type);
      const section = html.split(`<section data-est="type" id="${type}">`)[1].split('</section>')[0];
      const sample = section.match(/data-ts-area="(\d+)" data-ts-storey="(\d+)" data-ts-matches="(\d+)"/);
      if (sample) {
        const budget = section.match(/data-ts-budget="(\d+)"/)[1];
        const [minArea, minStorey, expected] = sample.slice(1).map(Number);
        const match = searchTownSales(rows, { budget, lease: '60plus', minArea, minStorey });
        assert.equal(match.length, expected, town);
        assert.ok(expected >= 10 && section.includes(`and ${expected} met both.`));
      }
      assert.ok(rows.every((r, i) => !i || r.month <= rows[i - 1].month));
      const known = rows.filter(r => r.years !== null);
      const band = lease => searchTownSales(rows, { lease });
      assert.equal(band('under60').length + band('60plus').length, known.length);
      assert.equal(band('60to79').length + band('80plus').length, band('60plus').length);
    }
    for (const [, budget, ids, sentence] of html.matchAll(/<span data-ts-budget="(\d+)" data-ts-types="([^"]+)">(.*?)<\/span>/g)) {
      assert.equal(ids.split(' ').length, 2);
      for (const type of ids.split(' ')) {
        const rows = parseTownSales(data, { town, type, count: data.sales[type].length, to: data.to });
        const matches = searchTownSales(rows, { budget, lease: '60plus' });
        assert.ok(matches.length >= 10);
        const eligible = searchTownSales(rows, { lease: '60plus' });
        const areas = matches.map(sale => sale.area).sort((a, b) => a - b);
        const middle = Math.floor(areas.length / 2);
        const left = areas[Math.floor((areas.length - 1) / 2)];
        const area = Math.round((left + (areas[middle] - left) / 2) * 10) / 10;
        const price = matchedMedian(matches).toLocaleString('en-SG');
        const summary = sentence.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        const count = `${type} (${matches.length} of ${eligible.length})`;
        const figures = `$${price} · ${area} m²`;
        if (ids === '2-room 3-room' && ['bukit-batok', 'hougang', 'yishun'].includes(town)) {
          const rates = matches.map(sale => sale.cents / 100 / sale.area / 10.7639).sort((a, b) => a - b);
          const psf = Math.round((rates[Math.floor((rates.length - 1) / 2)] + rates[middle]) / 2);
          assert.ok(summary.includes(`${count} ${figures} · $${psf.toLocaleString('en-SG')} psf`), town + ' ' + type);
        } else {
          assert.ok(summary.includes(`${count} · ${figures}`), town + ' ' + type);
        }
      }
    }
  }
});

test('later pages use size groups for their flat type, and pages in one town link to each other', () => {
  const groups = { '2-room': ['Under 45', '45 or more'], '3-room': ['Under 65', '65 to under 70', '70 or more'], '4-room': ['Under 90', '90 to under 100', '100 or more'], '5-room': ['Under 115', '115 to under 125', '125 or more'] };
  for (const { page, html, dir } of pages.filter(({ page }) => page.added)) {
    // Punggol and Sengkang sold no 3-room flats under 65 m², so that group is left out.
    // Punggol 4-room, Sengkang 5-room and Sembawang 5-room had no sales in the largest size group.
    const noLarge = (page.id === '4-room' && page.town === 'PUNGGOL') || (page.id === '5-room' && ['SENGKANG', 'SEMBAWANG'].includes(page.town));
    const expected = page.id === '3-room' && ['PUNGGOL', 'SENGKANG'].includes(page.town) ? groups[page.id].slice(1)
      : noLarge ? groups[page.id].slice(0, -1) : groups[page.id];
    assert.deepEqual([...html.matchAll(/<span data-size-sales="\w+">([^<]+)</g)].map((m) => m[1]), expected, dir);
    const counts = [...html.matchAll(/<span data-size-sales="\w+">.*?data-label="Sales">([\d,]+)</g)].map((m) => Number(m[1].replace(',', '')));
    assert.equal(counts.reduce((a, b) => a + b), (html.match(/<tr data-b="/g) || []).length, dir);
    // A page links only to pages added by its own date, so earlier pages stay as published.
    for (const other of DETAIL_PAGES.filter(addedBy(page))) if (other !== page && other.town === page.town) assert.ok(html.includes(`href="/hdb-prices/${slug(page.town)}/${other.slug}/"`), `${dir} → ${other.slug}`);
    assert.ok(html.includes('href="/insights/hdb-sale-proceeds-when-you-get-the-money.html"'), dir);
    assert.doesNotMatch(html, /\ba (?:<[^>]+>)?Ang Mo Kio/, `${dir} says "an Ang Mo Kio"`);
  }
  const four = pages.find(({ dir }) => dir === 'hdb-prices/tampines/4-room').html;
  assert.match(four, /Move to a bigger flat:<\/strong> the median Tampines 5-room flat.*href="\/hdb-prices\/tampines\/5-room\/">See 5-room sales/);
});

test('a smaller size group that sold for more is explained by its longer lease', () => {
  const page = DETAIL_PAGES.find((p) => p.town === 'TAMPINES' && p.id === '4-room');
  const rows = (floor_area_sqm, remaining_lease, resale_price) => Array.from({ length: 5 }, () => sale({ flat_type: '4 ROOM', floor_area_sqm, remaining_lease, resale_price }));
  const body = (tx) => detailBody({ page, t: 'Tampines', townSlug: 'tampines', tx, st: detailStats(tx), window12, compare: [], rent: null, other: null, valueCard: '', esc: String });
  assert.match(body([...rows('93', '93 years', '765000'), ...rows('104', '61 years', '635000')]), /Flats of 90 to under 100 m² sold for a higher median than flats of 100 m² or more\. They are also newer, with a median 93 years of lease left against 61/);
  assert.doesNotMatch(body([...rows('93', '61 years', '765000'), ...rows('104', '61 years', '635000')]), /also newer/);
  assert.doesNotMatch(body([...rows('93', '93 years', '600000'), ...rows('104', '61 years', '635000')]), /also newer/);
});

test('price guides keep each eligible destination once, with local sizes first', () => {
  const paths = (s) => [...s.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  for (const { page, html, dir } of pages) {
    const nav = html.match(/<nav class="price-guides" aria-labelledby="more-prices">([\s\S]*?)<\/nav>/)?.[1];
    if (!page.added) {
      assert.equal(nav, undefined, dir);
      assert.doesNotMatch(html, /#more-prices/);
      continue;
    }
    assert.ok(nav, dir);
    assert.equal(html.match(/id="more-prices"/g)?.length, 1, dir);
    assert.match(html, /id="other-towns"[\s\S]*?<\/table>[^\n]*\n\s*<p><a href="#more-prices">/);
    const [local, other] = nav.split('<h3>In other towns</h3>');
    const peers = pages.filter(p => p.page !== page && addedBy(page)(p.page));
    const here = peers.filter(p => p.page.town === page.town);
    const away = peers.filter(p => p.page.town !== page.town);
    const url = p => `/${p.dir}/`;
    assert.deepEqual(paths(local), [`/hdb-prices/${slug(page.town)}/`, ...here.map(url).sort()], dir);
    assert.deepEqual(paths(other).sort(), away.map(url).sort(), dir);
    const sameSize = away.filter(p => p.page.id === page.id);
    if (sameSize.length) assert.equal(paths(other)[0], sameSize.map(url).sort()[0], dir);
    for (const id of new Set(away.map(p => p.page.id))) {
      const group = away.filter(item => item.page.id === id);
      if (group.length === 1) {
        assert.ok(other.includes(`class="single-guide" href="${url(group[0])}"`), dir);
        continue;
      }
      const summary = `<summary>${group[0].page.noun}s <span>(${group.length} towns)</span></summary>`;
      const links = other.split(summary)[1]?.split('</details>')[0];
      assert.ok(links, `${dir} ${id}`);
      assert.deepEqual(paths(links), group.map(url).sort(), dir);
      assert.equal(links.match(/aria-label="/g)?.length, group.length, dir);
    }
  }
});

test('pages measured from 27 Dec 2026 do not link to later price pages', () => {
  const later = DETAIL_PAGES.filter((p) => p.added).map((p) => `/hdb-prices/${slug(p.town)}/${p.slug}/`);
  for (const { html, dir } of pages.filter(({ page }) => !page.added)) {
    for (const path of later) assert.ok(!html.includes(path), `${dir} → ${path}`);
  }
  // Yishun has its own 4-room page now, but the maisonette page keeps its first link.
  const yishun = pages.find(({ dir }) => dir === 'hdb-prices/yishun/maisonette').html;
  assert.ok(yishun.includes('href="/hdb-prices/yishun/#4-room">See 4-room sales'));
});
