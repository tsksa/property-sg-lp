import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FLAT_TYPE_PAGES, flatTypeBody, flatTypeCopy, flatTypeSchema, flatTypeStats, townPriceRanks, RANK_COMPARISON_CSV, rankComparisonCsv, recentTownRanks, recentRanksForTown, monthlyTownTables } from '../scripts/lib/flat-type-prices.mjs';
import { budgetFinder, twoRoomSpace } from '../scripts/lib/estate-sections.mjs';
import { compareBudget } from '../assets/hdb-budget.mjs';
import { salesBySpace } from '../assets/town-sales.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const num = (s) => Number(s.replace(/[$,%]/g, ''));
const rowsOf = (html, label) => {
  const body = html.match(new RegExp(`aria-label="${label}">[\\s\\S]*?<tbody role="rowgroup">([\\s\\S]*?)</tbody>`))[1];
  return [...body.matchAll(/<tr role="row">(.*?)<\/tr>/g)].map(([, cells]) => [...cells.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1].replace(/<br>.*/, '').replace(/<[^>]+>/g, '')));
};
const sum = (rows, i) => rows.reduce((n, r) => n + num(r[i]), 0);
const hubCsv = read('hdb-prices/hdb-resale-prices-by-town.csv').trim().split('\n').map((line) => line.split(','));

const monthRows = (town, price, n, flat_type = '4 ROOM', month = '2026-12') =>
  Array.from({ length: n }, () => ({ town, resale_price: String(price), flat_type, month }));
const latestTables = (inWin, indexRows) => monthlyTownTables({ inWin, indexRows, latestFullMonth: '2026-12', esc: String });

test('month tables count the last full month only and separate volume from price rankings', () => {
  const html = latestTables([
    ...monthRows('BEDOK', 500000, 10), ...monthRows('TAMPINES', 650000, 10),
    ...monthRows('SENGKANG', 800000, 3, 'MULTI-GENERATION'),
    ...monthRows('CLEMENTI', 990000, 30, '4 ROOM', '2026-11'),
    ...monthRows('WOODLANDS', 880000, 30, '4 ROOM', '2027-01'),
  ], [{ town: 'Bukit Timah', s: 'bukit-timah' }]);
  assert.ok(html.includes('Bukit Timah</a></th><td>0</td><td>–</td>'));
  assert.match(html, /23 resale transactions across Singapore in Dec 2026/);
  assert.ok(html.includes('Bedok and Tampines had the most registrations (10 each).'));
  assert.doesNotMatch(html, /Clementi|Woodlands/);
  const all = html.split('id="month-all"')[1].split('</details>')[0];
  assert.ok(all.includes('Sengkang</a></th><td>3</td><td>–</td>'));
  assert.doesNotMatch(all, />Rank</);
  assert.ok(html.includes('Singapore · 20 sales · $575,000 median'));
  assert.equal(latestTables(monthRows('BEDOK', 500000, 9)), '');
});

test('small national counts and types without a ranking stay in the monthly sales explanation', () => {
  const html = latestTables([
    ...monthRows('BEDOK', 500000, 10), ...monthRows('WOODLANDS', 361000, 1, '2 ROOM'),
    ...monthRows('BUKIT MERAH', 240000, 1, '1 ROOM'), ...monthRows('YISHUN', 910000, 2, 'MULTI-GENERATION'),
  ]);
  assert.ok(html.includes('14 resale transactions across Singapore'));
  assert.ok(html.includes('The total includes 1-room flats (1 sale) and multi-generation flats (2 sales).'));
  assert.ok(html.includes('2-room</strong> · Singapore · 1 sale. Fewer than 10 sales.'));
  assert.ok(html.includes('href="/hdb-prices/2-room-flat-prices.html#by-town"'));
  assert.doesNotMatch(html, /\$(?:361|240|910),000|id="month-2-room"/);
  assert.doesNotMatch(latestTables(monthRows('BEDOK', 500000, 10)), /The total includes/);
});

test('month rankings share places at displayed dollar amounts and skip thin town samples', () => {
  const rows = [
    ...monthRows('BEDOK', 550000.2, 10), ...monthRows('YISHUN', 550000, 11),
    ...monthRows('TAMPINES', 650000, 10), ...monthRows('GEYLANG', 400000, 9),
  ];
  const html = latestTables(rows);
  assert.equal(latestTables(rows.reverse()), html);
  const four = html.split('id="month-4-room"')[1].split('</details>')[0];
  assert.ok(four.includes('Singapore · 40 sales · $550,000 median'));
  assert.doesNotMatch(four, /Geylang/);
  assert.deepEqual([...four.matchAll(/#4-room">([^<]+)<\/a>.*?<td>(\d+)<\/td><\/tr>/g)]
    .map(([, town, rank]) => [town, +rank]), [['Bedok', 1], ['Yishun', 1], ['Tampines', 3]]);
});

test('a national monthly figure without qualifying towns offers the full-year guide', () => {
  const html = latestTables([...monthRows('BEDOK', 300000, 6, '2 ROOM'), ...monthRows('YISHUN', 400000, 6, '2 ROOM')]);
  assert.ok(html.includes('Singapore · 12 sales · $350,000 median. No town reached 10 sales.'));
  assert.ok(html.includes('href="/hdb-prices/2-room-flat-prices.html#by-town"'));
  assert.doesNotMatch(html, /id="month-2-room"/);
});

test('the published monthly town ranks and links match the sales behind each town table', () => {
  const hub = read('hdb-prices/index.html');
  const month = JSON.parse(read('hdb-prices/budget-sales.json')).to;
  assert.ok(hub.includes('href="#latest-sales"') && hub.includes('href="/neighbour-prices/#block-search"'));
  const latest = hub.split('<section id="latest-sales"')[1].split('</section>')[0];
  const towns = [...latest.split('id="month-all"')[1].split('</details>')[0].matchAll(/\/hdb-prices\/([\w-]+)\/#town-ranks/g)]
    .map(([, slug]) => JSON.parse(read(`hdb-prices/${slug}/sales.json`)));
  assert.equal(towns.length, hubCsv.filter(row => row[1] === 'town').length);
  assert.equal(new Set(towns.map(t => t.town)).size, towns.length);
  for (const { id } of FLAT_TYPE_PAGES) {
    const expected = towns.flatMap(({ town, sales }) => {
      const p = (sales[id] || []).filter(row => row[0] === month).map(row => row[6]).sort((a, b) => a - b);
      if (p.length < 10) return [];
      return [[town, p.length, Math.round((p[Math.floor((p.length - 1) / 2)] + p[Math.floor(p.length / 2)]) / 2)]];
    }).sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0]));
    const section = latest.split(`id="month-${id}"`)[1]?.split('</details>')[0] || '';
    const rows = [...section.matchAll(/\/hdb-prices\/([\w-]+)\/#([\w-]+)">[^<]*<\/a><\/th><td>([\d,]+)<\/td><td>(\$[\d,]+)<\/td><td>(\d+)<\/td>/g)];
    assert.deepEqual(rows.map(([, town, type, n, price, rank]) => [town, type, num(n), num(price), +rank]),
      expected.map(([town, n, price]) => [town, id, n, price, 1 + expected.findIndex(row => row[2] === price)]), id);
  }
});

test('each town links directly to its rankings and only current flat-type guides with matching sales', () => {
  const hub = read('hdb-prices/index.html');
  const towns = hubCsv.slice(1).filter(row => row[1] === 'town');
  assert.ok(towns.length > 0);
  for (const [name] of towns) {
    const town = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const html = read(`hdb-prices/${town}/index.html`);
    const section = html.split('<h2 id="town-ranks" tabindex="-1">');
    assert.equal(section.length, 2, town);
    assert.ok(section[0].includes('href="#town-ranks">Town rankings</a>'), town);
    assert.ok(section[1].startsWith(`${name} HDB price rankings</h2>`), town);
    const table = section[1].split('</table>')[0];
    assert.match(table, /12 months to [A-Z][a-z]{2} \d{4}\. Compare towns with 10\+ sales per flat type\./);
    const rows = [...table.matchAll(/<tr><td>(.*?)<\/td><td>(.*?)<\/td><td>[^<]*<\/td><td>(.*?)<\/td><\/tr>/g)];
    assert.ok(rows.length > 0, town);
    for (const [, flat, price, sales] of rows) {
      const type = flat.match(/href="#([^"]+)"/)?.[1];
      const guide = `/hdb-prices/${town}/${type}/`;
      const count = Number(sales.replace(/<[^>]+>/g, '').split(' ')[0]);
      assert.ok(count > 0, town);
      assert.equal(price.includes('<small>Unranked</small>'), !price.includes('#town-'), town);
      if (!type || !hub.includes(`href="${guide}"`)) {
        assert.equal(sales, String(count), guide);
        continue;
      }
      assert.ok(sales.includes(`href="${guide}#all-sales"`), guide);
      assert.ok(sales.includes(`aria-label="${count} sales of ${type} flats in ${name} by street"`), guide);
      assert.ok(read(guide.slice(1) + 'index.html').includes(`id="all-sales">All ${count} sales by street`), guide);
    }
  }
});

test('town ranking rows account for the full annual total, including types without medians', () => {
  const total = hubCsv[0].indexOf('registered_sales');
  assert.ok(total >= 0);
  for (const row of hubCsv.slice(1).filter(r => r[1] === 'town')) {
    const town = row[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const html = read(`hdb-prices/${town}/index.html`);
    const section = html.split('id="town-ranks"')[1].split('</table>')[0];
    const body = section.split('<tbody>')[1].split('</tbody>')[0].replace(/<a [^>]+>|<\/a>/g, '');
    const rows = [...body.matchAll(/<tr><td>([^<]+)<\/td><td>(.*?)<\/td><td>([^<]+)<\/td><td>(\d+)(?: sales)?<\/td><\/tr>/g)];
    assert.equal(rows.length, (body.match(/<tr>/g) || []).length, town);
    assert.equal(new Set(rows.map(r => r[1])).size, rows.length, town);
    assert.equal(rows.reduce((n, r) => n + Number(r[4]), 0), Number(row[total]), town);
    const countOnly = rows.filter(([, label, , , n]) => label === '1 Room' || Number(n) < 5);
    assert.equal(section.includes('A dash means only the sales count is shown.'), countOnly.length > 0, town);
    for (const [, , price, size] of countOnly) {
      assert.equal(price, '– <small>Unranked</small>', town);
      assert.equal(size, '–', town);
    }
  }
});

test('national search titles keep the median when the full dollar price needs more space', () => {
  for (const page of FLAT_TYPE_PAGES) {
    for (const [med, price] of [
      [915000, '$915k'], [910943.5, '$910,944'], [499999.5, '$500k'],
      [999999.5, '$1,000,000'], [1015888, '$1,015,888'],
    ]) {
      const st = { page, med, n: 1200, from: '2025-12', to: '2026-11', kinds: page.kinds };
      const { title, desc, lede } = flatTypeCopy(st);
      const subject = page.type.replace('room', 'Room') + ' HDB Resale Prices';
      const dated = subject + ' 2026: ' + price + ' Median | PropertySG';
      assert.ok(title.length <= 60, title);
      assert.equal(title, dated.length <= 60 ? dated : subject + ': ' + price + ' Median | PropertySG');
      const dollars = '$' + Math.round(med).toLocaleString('en-SG');
      assert.ok(desc.includes(dollars) && desc.includes('Nov 2026'));
      assert.ok(lede.includes(dollars) && lede.includes('Dec 2025 to Nov 2026'));
    }
  }
});

test('town ranks use whole-dollar medians, skip thin samples and share positions for ties', () => {
  const ranks = townPriceRanks([
    { slug: 'last', n: 100, med: 390000.5 },
    { slug: 'thin', n: 9, med: 320000 },
    { slug: 'second', n: 10, med: 390000.49 },
    { slug: 'first', n: 21, med: 390000 },
  ]);
  assert.equal(ranks.has('thin'), false);
  assert.deepEqual(ranks.get('first'), { rank: 1, total: 3, tied: true });
  assert.deepEqual(ranks.get('second'), ranks.get('first'));
  assert.deepEqual(ranks.get('last'), { rank: 3, total: 3, tied: false });
  assert.equal(townPriceRanks([]).size, 0);
});

for (const { type, id, path: pagePath } of FLAT_TYPE_PAGES) {
  const html = read(pagePath.slice(1));
  const [, total, median] = html.match(new RegExp(`<p class="lede">([\\d,]+) ${type} resale flats sold from .*?, at a median price of (\\$[\\d,]+)\\.`));

  test(`${type}: the tables add up and match the price table for all towns`, () => {
    const towns = rowsOf(html, `${type} HDB resale prices by town`);
    for (const [label, col] of [['remaining lease', 2], ['floor', 3], ['3-month period', 2]]) {
      assert.equal(sum(rowsOf(html, `${type} HDB resale prices by ${label}`), col), num(total), label);
    }
    assert.deepEqual(towns.map((r) => num(r[1])), towns.map((r) => num(r[1])).sort((a, b) => a - b));
    const price = hubCsv[0].findIndex((h) => h === `${id.replace('-', '_')}_median_sgd`);
    assert.ok(price > 0, hubCsv[0].join());
    const towns26 = hubCsv.slice(1).filter((r) => r[0] !== 'Singapore');
    const byTown = new Map(towns26.map((r) => [r[0], Number(r[price])]));
    // Towns under 10 sales keep a named destination outside the ranking.
    const listed = towns26.filter((r) => r[price] !== '');
    assert.equal(towns.length, listed.length);
    const missing = towns26.filter(r => !r[price]);
    assert.equal(html.includes('id="no-town-rank"'), missing.length > 0);
    const note = html.match(/<nav class="unranked"[\s\S]*?<\/nav>/)?.[0] || '';
    assert.equal((note.match(/<a /g) || []).length, missing.length);
    const period = html.match(/<p class="lede">[^<]*sold from (.*?), at a median price/)[1];
    for (const [town] of missing) {
      const slug = town.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const target = `id="town-${slug}"`;
      assert.ok(note.includes(`aria-description="No ${type} rank · ${period}" ${target} href="/hdb-prices/${slug}/#${id}">${town}<small>`), town);
      assert.ok(read(`hdb-prices/${slug}/index.html`).includes('id="town-prices"'), town);
      assert.ok(!towns.some(row => row[0] === town), town);
    }
    assert.deepEqual(towns.map((r) => num(r[3])), towns.map((r) => Number(listed.find((x) => x[0] === r[0])[price + 1])));
    for (const [town, med] of towns) assert.ok(Math.abs(byTown.get(town) - num(med)) <= 1, town);
    assert.equal(rowsOf(html, 'HDB resale prices in Singapore by flat type').find((r) => r[0] === type)[1], median);
  });

  test(`${type}: three-month ranks use pooled sales and keep every annual figure separate`, () => {
    const data = html.split('<details class="recent-prices">')[1]?.split('</details>')[0];
    assert.ok(data && html.includes('href="#recent-towns"'));
    const rows = [...data.matchAll(/<tr role="row"><td class="l"[^>]*><span class="price-rank recent-rank"[^>]*><a href="\/hdb-prices\/([\w-]+)\/[^"]*">.*?<\/td>(.*?)<\/tr>/g)]
      .map(([, town, cells]) => [town, ...[...cells.matchAll(/<td[^>]+>(.*?)<\/td>/g)]
        .map(([, cell]) => cell.replaceAll('<br>', ' ').replace(/<[^>]*>/g, ''))]);
    const towns = hubCsv.slice(1).filter(r => r[1] === 'town');
    const count = hubCsv[0].indexOf(id.replace('-', '_') + '_sales');
    assert.ok(count > 0);
    const annual = new Map(towns.map(r => [r[0].toLowerCase().replace(/[^a-z0-9]+/g, '-'), num(r[count])]));
    assert.equal(rows.length, annual.size);
    assert.deepEqual(new Set(rows.map(r => r[0])), new Set(annual.keys()));
    const cutoff = new Date(towns[0][3] + '-01T00:00:00Z');
    cutoff.setUTCMonth(cutoff.getUTCMonth() - 2);
    const first = cutoff.toISOString().slice(0, 7);
    for (const length of [3, 12]) {
      const expected = new Map();
      for (const [town, n] of annual) {
        const sales = JSON.parse(read(`hdb-prices/${town}/sales.json`)).sales[id] || [];
        // Tiny annual samples have no transaction file for this flat type.
        if (n < 10) continue;
        assert.equal(sales.length, n);
        const prices = sales.filter(r => length === 12 || r[0] >= first).map(r => r[6]).sort((a, b) => a - b);
        if (prices.length < 10) continue;
        const mid = prices.length / 2;
        expected.set(town, [Math.round((prices[Math.floor(mid)] + prices[Math.ceil(mid) - 1]) / 2), prices.length]);
      }
      const prices = [...expected.values()].map(([price]) => price).sort((a, b) => a - b);
      let total = 0, previous = 0;
      for (const [town, recent, year] of rows) {
        const cell = length === 3 ? recent : year;
        const n = num(cell.match(/([\d,]+) sales?$/)[1]);
        total += n;
        if (length === 12) assert.equal(n, annual.get(town));
        assert.ok(n <= annual.get(town));
        const [price, sales] = expected.get(town) || [];
        if (length === 3) {
          const order = price ?? Infinity;
          assert.ok(order >= previous, town);
          previous = order;
        }
        if (!price) {
          assert.match(cell, /^Unranked [0-9] sales?$/);
          continue;
        }
        const rank = prices.indexOf(price) + 1;
        const prefix = prices[rank] === price ? 'Joint rank' : 'Rank';
        assert.equal(cell, `$${price.toLocaleString('en-SG')} ${prefix} ${rank} of ${prices.length} ${sales.toLocaleString('en-SG')} sales`, town);
      }
      const periods = rowsOf(html, `${type} HDB resale prices by 3-month period`);
      assert.equal(total, length === 3 ? num(periods[0][2]) : sum(periods, 2));
      if (length === 3) {
        const [months, median, count] = periods[0];
        const answer = html.split('id="recent-towns"')[1].split('<details')[0].replace(/<[^>]+>/g, '');
        const ranked = [...expected.values()].reduce((n, [, sales]) => n + sales, 0);
        const minimum = Math.min(...prices);
        assert.ok(answer.includes(`From ${months}, ${expected.size} of ${towns.length} towns had at least 10 sales`));
        assert.ok(answer.includes(`lowest median among those towns at $${minimum.toLocaleString('en-SG')}`));
        assert.ok(answer.includes(`Singapore’s median was ${median} across all ${count} sales.`));
        assert.equal(answer.includes('Why was the national median lower?'), num(median) < minimum);
        assert.ok(answer.includes(total === ranked ? 'All sales were in ranked towns.'
          : `${ranked.toLocaleString('en-SG')} were in ranked towns and ${(total - ranked).toLocaleString('en-SG')} in towns`));
        const group = read('hdb-prices/index.html').split(`id="range-${id}"`)[1].split('</details>')[0];
        assert.ok(group.includes(`href="${pagePath}#recent-towns"`));
        assert.ok(group.includes(`${months} · ${expected.size} of ${towns.length} towns had at least 10 sales`));
      }
    }
  });

  test(`${type}: each town price links to its own annual rank and matches the sales CSV`, () => {
    const column = hubCsv[0].indexOf(id.replace('-', '_') + '_median_sgd');
    assert.ok(column > 0);
    const towns = hubCsv.slice(1).filter(row => row[1] === 'town');
    const prices = towns.filter(row => row[column]).map(row => Number(row[column]));
    assert.ok(prices.length);
    assert.equal((html.match(/class="price-rank"/g) || []).length, prices.length);
    assert.ok(html.includes('.md-table:has(.price-rank){overflow:visible}'));
    // Only stacked, linked rows put the town above the type and rank.
    const rules = html.match(/@container prices \(max-width:20rem\)\{\s*\.price-rank\{[\s\S]*?\n\}/)?.[0] || '';
    assert.match(rules, /\.price-rank\{scroll-margin-block-start:calc\(var\(--jt-header-height,/);
    assert.match(rules, /\.price-rank:target\{display:flex;[^}]*flex-wrap:wrap/);
    assert.match(rules, /\.price-rank:target a\{flex-basis:100%;order:-1\}/);
    assert.ok(html.includes('Rank 1 is the lowest median. Ties share a rank.'));
    for (const row of towns) {
      const town = row[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const source = read(`hdb-prices/${town}/index.html`).split('id="town-prices"')[1].split('</table>')[0];
      const target = `town-${town}`;
      const href = `href="${pagePath}#${target}"`;
      if (!row[column]) {
        assert.ok(!source.includes(href) && !html.includes(`class="price-rank" id="${target}"`), town);
        assert.equal(html.split(`id="${target}"`).length, 2, town);
        const note = html.split(`id="${target}"`)[1].split('</a>')[0];
        const n = Number(row[column + 1]);
        const text = n === 1 ? '1 sale' : `${n || 'No'} sales`;
        assert.ok(note.endsWith(`<small>${text}</small>`), town);
        assert.doesNotMatch(note, /rank|\$/i, town);
        continue;
      }
      const price = Number(row[column]);
      const rank = prices.filter(n => n < price).length + 1;
      const tied = prices.filter(n => n === price).length > 1;
      const label = `${rank} of ${prices.length}`;
      const money = '$' + price.toLocaleString('en-SG');
      assert.equal(source.split(href).length, 2, town);
      const link = source.split(href)[1].split('</a>')[0];
      assert.ok(link.includes(money) && link.includes(`<small>${tied ? 'Joint rank' : 'Rank'} ${label}</small>`), town);
      assert.equal(html.split(`id="${target}"`).length, 2, town);
      const destination = html.split(`id="${target}"`)[1].split('</tr>')[0];
      assert.ok(destination.includes(`data-flat="${type}"`), town);
      assert.ok(destination.includes(money) && destination.includes(`${tied ? 'Joint rank' : 'Rank'} ${label}`), town);
      assert.ok(destination.includes(`href="/hdb-prices/${town}/`), town);
    }
  });

  test(`${type}: the town download matches every ranked row and the dataset link`, () => {
    const file = `/hdb-prices/${id}-town-rankings.csv`;
    const [header, ...records] = read(file.slice(1)).trim().split('\n');
    const [, , from, to] = hubCsv[1];
    assert.equal(header, 'town,flat_type,rank_lowest_median,towns_ranked,tied,median_price_sgd,p25_price_sgd,p75_price_sgd,median_lease_left_years,registered_sales,from_month,through_month,table_row,hdb_source,licence');
    assert.ok(html.includes(`href="${file}" download="hdb-${id}-town-rankings-${from}-to-${to}.csv"`));
    assert.ok(html.includes('href="/hdb-prices/hdb-resale-prices-by-town.csv" download'));
    const dataset = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .flatMap(m => JSON.parse(m[1])['@graph'] || []).find(n => n['@type'] === 'Dataset');
    assert.equal(dataset.distribution[0].contentUrl, 'https://joetay.com' + file);
    assert.equal(dataset.distribution[0].encodingFormat, 'text/csv');
    const towns = rowsOf(html, `${type} HDB resale prices by town`);
    const prices = towns.map(([, price]) => num(price));
    assert.equal(records.length, towns.length);
    towns.forEach(([town, price, years, sales], i) => {
      const slug = town.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const row = html.split(`id="town-${slug}"`)[1].split('</tr>')[0];
      const [, low, high] = row.match(/<span class="md-note">(\$[\d,]+) to (\$[\d,]+)<\/span>/);
      const rank = 1 + prices.filter(p => p < num(price)).length;
      const tied = prices.filter(p => p === num(price)).length > 1;
      assert.ok(num(sales) >= 10);
      assert.deepEqual(records[i].split(','), [town, type, rank, towns.length, tied ? 'yes' : 'no',
        num(price), num(low), num(high), parseInt(years, 10), num(sales), from, to,
        `https://joetay.com${pagePath}#town-${slug}`, dataset.isBasedOn, dataset.license].map(String));
    });
  });

  test(`${type}: budgets rise in order and each share is right`, () => {
    const rows = rowsOf(html, `${type} flats sold within each budget`);
    assert.equal(rows.length, 5);
    rows.forEach(([, n, share, towns], i) => {
      assert.equal(share, `${((num(n) / num(total)) * 100).toFixed(1)}%`);
      assert.match(towns, new RegExp(`^\\d+ of ${rowsOf(html, `${type} HDB resale prices by town`).length}$`));
      if (i) assert.ok(num(n) >= num(rows[i - 1][1]) && parseInt(towns, 10) >= parseInt(rows[i - 1][3], 10));
    });
  });

  test(`${type}: the budget tool starts with this type and agrees with the printed prices`, () => {
    const section = html.split('<h2 id="budget">')[1].split('<h2')[0];
    const data = JSON.parse(read('hdb-prices/budget-sales.json'));
    const budgets = rowsOf(html, `${type} flats sold within each budget`);
    assert.ok(section.includes(`class="budget-finder" hidden data-month="${data.to}"`));
    const options = section.split('<select id="budget-type">')[1].split('</select>')[0];
    assert.deepEqual(options.match(/<option [^>]+ selected>/g),
      [`<option value="${id}" data-count="${num(total)}" selected>`]);
    assert.ok(section.includes(`placeholder="e.g. ${budgets[0][0].slice(1)}"`));
    assert.ok(section.includes('href="/hdb-prices/#resale-budgets"'));
    assert.equal(html.split('src="/assets/hdb-budget.mjs"').length, 2);
    assert.equal(html.split('id="budget-sales"').length, 2);
    for (const [limit, sold] of budgets) {
      const counts = data.sales[id].map(({ town, prices }) => ({
        town, n: prices.reduce((sum, [price, count]) => sum + (price <= num(limit) ? count : 0), 0),
      }));
      assert.equal(counts.reduce((sum, r) => sum + r.n, 0), num(sold), limit);
      if (limit !== budgets[0][0]) continue;
      const eligible = counts.filter(r => r.town && r.n >= 10).sort((a, b) => b.n - a.n || a.town.localeCompare(b.town));
      const links = [...section.split('</p>')[0].matchAll(/<a [^>]+>(.*?)<\/a> \(([\d,]+)\)/g)];
      assert.deepEqual(links.map(([, town, n]) => ({ town: town.replace('<wbr>', ''), n: num(n) })),
        eligible.filter((r, i) => i < 3 || r.n === eligible[2].n));
    }
  });

  test(`${type}: links, contact routes and markup`, () => {
    assert.ok(html.includes(`<link rel="canonical" href="https://joetay.com${pagePath}">`));
    assert.ok(html.match(/<title>(.*?)<\/title>/)[1].length <= 60);
    assert.ok(html.match(/<meta name="description" content="(.*?)"/)[1].length <= 155);
    for (const href of ['/neighbour-prices/', '/valuation.html', '/calculator/', '/insights/hfe-letter-singapore-guide.html']) assert.ok(html.includes(`href="${href}"`), href);
    assert.ok(html.includes(`data-cta-location="${id.replace('-', '_')}_flat_prices" data-lead-type="valuation"`));
    for (const other of FLAT_TYPE_PAGES) if (other.type !== type) assert.ok(html.includes(`href="${other.path}"`), other.path);
    // The size comparison links to a preset filter in the town section.
    // A town without a rank has no section for this size. Only the
    // fallback links above go straight to that town’s price overview.
    const general = html.replace(/<h3 id="space-and-lease">[\s\S]*?<\/table>/, '')
      .replace(/<nav class="unranked"[\s\S]*?<\/nav>/, '');
    for (const [, town, rest] of general.matchAll(/href="\/hdb-prices\/([a-z-]+)\/([^"]*)"/g)) {
      const own = fs.existsSync(path.join(ROOT, 'hdb-prices', town, id, 'index.html'));
      if (rest === 'maisonette/' || rest === 'maisonette/#other-towns') {
        assert.equal(id, 'executive');
        assert.equal(town, 'yishun');
        assert.ok(read('hdb-prices/yishun/maisonette/index.html').includes('id="other-towns"'));
        continue;
      }
      if (rest === '#maisonettes') {
        assert.equal(id, 'executive');
        const block = read(`hdb-prices/${town}/index.html`).split('id="maisonettes">')[1]?.split('</section>')[0];
        assert.ok(block?.includes('Jumbo (adjoined) flat') && block.includes(`href="${pagePath}#jumbo-flats"`), town);
        continue;
      }
      assert.equal(rest, own ? `${id}/` : `#${id}`, town);
      if (!own) assert.ok(read(`hdb-prices/${town}/index.html`).includes(`id="${id}"`), `${town} #${id}`);
    }
    assert.ok(read('sitemap.xml').includes(`<loc>https://joetay.com${pagePath}</loc>`));
    for (const page of ['hdb-prices/index.html', ...(id === '2-room' ? [] : ['hdb-prices/million-dollar-flats.html'])]) assert.ok(read(page).includes(`href="${pagePath}"`), page);
    const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])['@graph'] || []).find((n) => n['@type'] === 'FAQPage');
    assert.equal(faq.mainEntity.length, ['2-room', 'executive'].includes(id) ? 5 : 4);
    for (const q of faq.mainEntity) assert.ok(html.includes(`<summary>${q.name}</summary><p>${q.acceptedAnswer.text}</p>`), q.name);
  });
}

test('2-room examples include the boundaries and suppress a median for a thin or incomplete sample', () => {
  const row = { floor_area_sqm: '45', remaining_lease: '60 years', resale_price: '350000' };
  const nine = Array.from({ length: 9 }, () => row);
  assert.equal(twoRoomSpace(nine).median, null);
  const result = twoRoomSpace([...nine, { ...row, resale_price: '400000' },
    { ...row, floor_area_sqm: '44.9' }, { ...row, remaining_lease: '59 years 11 months' },
    { ...row, resale_price: '400000.01' }]);
  assert.equal(result.comparable.length, 11);
  assert.equal(result.matches.length, 10);
  assert.equal(result.lowerTotal, 11);
  assert.equal(result.lowerMatches, 9);
  assert.equal(result.within, 12);
  assert.equal(result.median, 350000);
  for (const invalid of [{ remaining_lease: '' }, { remaining_lease: '100 years' },
    { floor_area_sqm: '' }, { floor_area_sqm: 'n/a' }, { resale_price: '0' }]) {
    assert.equal(twoRoomSpace([...nine, { ...row, ...invalid }]), null);
  }
});

test('the national 2-room table and town shortcuts agree with the individual sales', () => {
  const html = read('hdb-prices/2-room-flat-prices.html');
  // Revealing the budget form must not shift this anchor after navigation.
  assert.ok(html.indexOf('id="space-and-lease"') < html.indexOf('class="budget-finder"'));
  assert.ok(html.includes('href="#budget-price"'));
  const section = html.split('id="space-and-lease"')[1].split('<h2')[0];
  const hub = read('hdb-prices/index.html');
  assert.ok(hub.includes('href="/hdb-prices/2-room-flat-prices.html#space-and-lease">Compare 2-room sales up to $400,000'));
  assert.ok(html.includes('href="#space-and-lease"'));
  const links = [...section.matchAll(/href="\/hdb-prices\/([a-z-]+)\/#2-room"/g)].map(m => m[1]);
  const expected = [];
  for (const entry of fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const town = entry.name;
    const sales = JSON.parse(read(`hdb-prices/${town}/sales.json`)).sales['2-room'] || [];
    const page = read(`hdb-prices/${town}/index.html`);
    const matches = sales.filter(r => r[4] >= 45 && r[5] >= 60);
    const prices = matches.map(r => r[6]).filter(p => p <= 400000).sort((a, b) => a - b);
    const n = prices.length;
    const button = page.match(/data-ts-area="45" data-ts-limit="400000" data-ts-matches="(\d+)" data-ts-total="(\d+)" data-ts-median="(\d+)"/);
    if (n < 10) {
      assert.ok(!button, town);
      continue;
    }
    const middle = Math.round((prices[Math.floor((n - 1) / 2)] + prices[Math.floor(n / 2)]) / 2);
    assert.deepEqual(button?.slice(1).map(Number), [n, matches.length, middle], town);
    assert.ok(page.includes('href="/hdb-prices/2-room-flat-prices.html#space-and-lease"'));
    assert.ok(page.includes('id="2-room"'));
    expected.push({ town, n, total: matches.length, middle });
  }
  expected.sort((a, b) => b.n - a.n || a.town.localeCompare(b.town));
  assert.ok(expected.length);
  assert.deepEqual(links, expected.map(r => r.town));
  const actual = rowsOf(html, '2-room sales with at least 45 m² and 60 years left');
  assert.deepEqual(actual.map(([, all, count, price]) => [num(all), num(count), num(price)]),
    expected.map(r => [r.total, r.n, r.middle]));
});

test('both columns open the individual 2-room sales that meet the printed area and lease limits', () => {
  const html = read('hdb-prices/2-room-flat-prices.html');
  assert.match(html, /data-space-example="2-room" data-area="45" data-limit="400000"/);
  const rows = [...html.matchAll(/data-town="([a-z-]+)" data-total="(\d+)" data-comparable="(\d+)" data-matched="(\d+)" data-median="(\d+)"/g)];
  const month = JSON.parse(read('hdb-prices/budget-sales.json')).to;
  assert.ok(rows.length);
  for (const [, slug, total, comparable, matched, median] of rows) {
    const data = JSON.parse(read(`hdb-prices/${slug}/sales.json`));
    const space = { area: 45, comparable: Number(comparable), median: Number(median) };
    const row = { slug, total: Number(total), matched: Number(matched), space };
    const args = { month, type: '2-room', row, limit: 400000 };
    const all = data.sales['2-room'].filter(r => r[4] >= 45 && r[5] >= 60);
    for (const allPrices of [true, false]) {
      const wanted = all.filter(r => allPrices || r[6] <= args.limit);
      const shown = salesBySpace(data, { ...args, allPrices });
      assert.deepEqual(shown.map(r => [r.month, r.block, r.raw, r.floor, r.area, r.years, r.cents]),
        wanted.map(([m, b, i, f, a, y, p]) => [m, b, data.streets[i][0], f, a, y, Math.round(p * 100)]), slug);
    }
  }
});

test('2-room lists reject stale counts or medians, unknown leases and sales outside the period', () => {
  const sale = ['2026-09', '123', 0, '01 to 03', 45, 60, 400000];
  const sales = [...Array(10).fill(sale), [...sale.slice(0, 6), 400000.01]];
  const data = { town: 'test', from: '2025-10', to: '2026-09', streets: [['ST', 'Street']], sales: { '2-room': sales } };
  const space = { area: 45, comparable: 11, median: 400000 };
  const row = { slug: 'test', total: 11, matched: 10, space };
  for (const allPrices of [false, true]) {
    const args = { month: data.to, type: '2-room', row, limit: 400000, allPrices };
    assert.equal(salesBySpace(data, args).length, allPrices ? 11 : 10);
    for (const change of [{ total: 10 }, { matched: 9 }, { space: { ...space, comparable: 10 } },
      { space: { ...space, median: 399999 } }, { space: { ...space, area: 0 } }]) {
      assert.equal(salesBySpace(data, { ...args, row: { ...row, ...change } }), null);
    }
    assert.equal(salesBySpace(data, { ...args, month: '2026-10' }), null);
    assert.equal(salesBySpace(data, { ...args, limit: NaN }), null);
    const invalid = structuredClone(data);
    invalid.sales['2-room'][10][5] = null;
    assert.equal(salesBySpace(invalid, args), null);
  }
});

test('missing flat data never switches a guide to another flat type', () => {
  const data = { sales: { '4-room': [{}] }, totals: { '4 ROOM': { n: 120 } }, latestFullMonth: '2026-11' };
  assert.equal(budgetFinder({ ...data, selected: '5 ROOM' }), '');
  assert.match(budgetFinder(data), /value="4-room" data-count="120" selected/);
});

test('a saved town link opens the full flat type or an exact count when the town cannot rank', () => {
  for (const { type, id, path } of FLAT_TYPE_PAGES) {
    const column = hubCsv[0].indexOf(id.replace('-', '_') + '_sales');
    assert.ok(column > 0);
    for (const row of hubCsv.slice(1).filter(r => r[1] === 'town')) {
      const town = row[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const html = read(`hdb-prices/${town}/index.html`);
      assert.equal(html.split(`id="${id}"`).length, 2, town + ' ' + id);
      const n = Number(row[column]);
      const fallback = html.split(`<section data-est="unranked" id="${id}" tabindex="-1">`)[1]?.split('</section>')[0];
      if (n >= 10) {
        assert.ok(!fallback && html.includes(`<section data-est="type" id="${id}">`), town);
        continue;
      }
      const count = n === 1 ? '1 sale' : `${n || 'no'} sales`;
      assert.ok(fallback?.includes(`${type} flats in ${row[0]} · <strong>${count}</strong>,`), town);
      assert.ok(fallback.includes(`href="${path}#by-town">${type} ranks (10+ sales)`), town);
      assert.doesNotMatch(fallback, /\$|Rank \d/);
    }
  }
});

test('3-room budget and lease leaders include ties and require ten matches for a town median', () => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const page = FLAT_TYPE_PAGES.find(p => p.type === '3-room');
  const sales = (town, n, lease, price) => Array.from({ length: n }, (_, i) => ({
    town, month: window12[i % 12], flat_type: '3 ROOM', block: '1', street_name: 'ST 1',
    storey_range: '04 TO 06', floor_area_sqm: '67', flat_model: 'New Generation',
    remaining_lease: lease, resale_price: String(price),
  }));
  const render = (rows) => {
    const all = [...sales('YISHUN', 50, '75 years', 400001), ...sales('BEDOK', 50, '59 years 11 months', 330000), ...rows];
    const st = flatTypeStats({ all, window12, page });
    return flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String })
      .split('id="budget-by-lease">')[1].split('<h2')[0];
  };
  const nine = sales('WOODLANDS', 9, '80 years', 350000);
  const html = render([...nine, ...sales('YISHUN', 10, '60 years', 400000), ...sales('BEDOK', 10, '70 years', 375000)]);
  assert.match(html, /Bedok and Yishun tied for the most with 10 sales each/);
  assert.match(html, /29 of 79<\/strong>/);
  assert.match(html, /median for those 29 sales was \$375,000/);
  assert.match(html, /9 more sales in towns with fewer than 10 matches/);
  assert.match(html, /data-slug="bedok" data-total="60" data-matched="60" data-long="10"/);
  assert.doesNotMatch(html, /data-slug="woodlands"/);
  const small = render(nine);
  assert.match(small, /No town had 10 sales/);
  assert.doesNotMatch(small, /<table|median/);
  const missing = render([...nine, ...sales('YISHUN', 10, '', 400000)]);
  assert.match(missing, /incomplete/);
  assert.doesNotMatch(missing, /<table|median/);
});

test('3-room budget counts, lease medians and sale links agree with the town records', () => {
  const html = read('hdb-prices/3-room-flat-prices.html');
  assert.ok(read('hdb-prices/index.html').includes('href="/hdb-prices/3-room-flat-prices.html#budget-by-lease"'));
  assert.ok(html.includes('href="#budget-by-lease"'));
  const section = html.split('id="budget-by-lease">')[1].split('<h2')[0];
  const expected = [];
  const all = [];
  let within = 0;
  const middle = prices => {
    const sorted = [...prices].sort((a, b) => a - b);
    return Math.round((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2);
  };
  for (const entry of fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const town = entry.name;
    const sales = JSON.parse(read(`hdb-prices/${town}/sales.json`)).sales['3-room'] || [];
    const matched = sales.filter(r => r[6] <= 400000);
    const prices = matched.filter(r => r[5] >= 60).map(r => r[6]);
    within += matched.length;
    all.push(...prices);
    if (prices.length >= 10) expected.push([town, sales.length, matched.length, prices.length, middle(prices)]);
  }
  expected.sort((a, b) => b[3] - a[3] || a[0].localeCompare(b[0]));
  assert.ok(section.includes(`${all.length.toLocaleString('en-SG')} of ${within.toLocaleString('en-SG')}</strong>`));
  if (all.length >= 10) assert.ok(section.includes(`$${middle(all).toLocaleString('en-SG')}`));
  if (expected.length) assert.ok(section.includes('data-budget-example="3-room" data-limit="400000"'));
  const actual = [...section.matchAll(/data-slug="([^"]+)" data-total="(\d+)" data-matched="(\d+)" data-long="(\d+)">(.*?)<\/tr>/g)]
    .map(([, town, total, matched, long, cells]) => {
      assert.ok(cells.includes(`href="/hdb-prices/${town}/`));
      const figures = [...cells.matchAll(/>([\d,$]+)<\/td>/g)].map(m => num(m[1]));
      assert.deepEqual(figures.slice(0, 2), [Number(matched), Number(long)]);
      return [town, Number(total), ...figures];
    });
  assert.deepEqual(actual, expected);
});

const recentStats = (otherSales) => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const page = FLAT_TYPE_PAGES.find(p => p.id === '3-room');
  const sales = (town, price, n, month, lease) => Array.from({ length: n }, () => ({
    month, town, flat_type: '3 ROOM', block: '1', street_name: 'TEST ST', floor_area_sqm: '68',
    storey_range: lease === 50 ? '01 TO 03' : '25 TO 27', flat_model: 'New Generation',
    remaining_lease: lease + ' years', resale_price: String(price),
  }));
  const all = [
    ...sales('BEDOK', 395000, 50, '2026-09', 50), ...sales('BEDOK', 450000, 10, '2026-10', 65),
    ...sales('YISHUN', 510000, 40, '2026-04', 90), ...sales('YISHUN', 450000.3, otherSales, '2026-11', 80),
    ...sales('BISHAN', 710000, otherSales, '2026-12', 90), ...sales('GEYLANG', 350000, 9, '2026-10', 50),
  ];
  return flatTypeStats({ all, window12, page });
};

const recentExample = (otherSales) => {
  const st = recentStats(otherSales);
  return flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String });
};

test('CSV links land inside a town comparison with both national rankings and counts', () => {
  const towns = hubCsv.slice(1).filter(row => row[1] === 'town');
  const national = FLAT_TYPE_PAGES.map(page =>
    read(page.path.slice(1)).split('<details class="recent-prices">')[1].split('</details>')[0]);
  const csv = read('hdb-prices/' + RANK_COMPARISON_CSV);
  const to = csv.split('\n')[1].split(',')[2];
  for (const [name] of towns) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const html = read(`hdb-prices/${slug}/index.html`);
    const section = html.split('<details class="town-comparison">')[1].split('</details>')[0];
    assert.ok(section.includes(`Compare 3-month and 12-month ranks in ${name}`));
    assert.ok(section.includes('</summary>\n    <p id="recent-ranks" tabindex="-1">'));
    assert.equal(html.match(/id="recent-ranks"/g).length, 1);
    assert.ok(section.includes(`href="/hdb-prices/${RANK_COMPARISON_CSV}" download="hdb-town-rankings-to-${to}.csv"`));
    assert.ok(section.includes('<th scope="col">3 months</th><th scope="col">12 months</th>'));
    const rows = [...section.matchAll(/<th scope="row"><a href="([^"]+)">([^<]+)<\/a><\/th><td>(.*?)<\/td><td>(.*?)<\/td>/g)];
    assert.equal(rows.length, FLAT_TYPE_PAGES.length, name);
    rows.forEach(([, href, label, quarter, year], i) => {
      const page = FLAT_TYPE_PAGES[i];
      assert.equal(href, page.path + '#recent-' + slug);
      const target = 'id="recent-' + slug + '"';
      assert.equal(national[i].split(target).length, 2, name);
      const cell = national[i].split(target)[1].split('</td>')[0];
      assert.ok(cell.includes('href="/hdb-prices/' + slug + '/'), name);
      assert.equal(label, page.type);
      const row = national[i].replaceAll('<span class="md-note">', '').replaceAll('</span>', '').split(`href="/hdb-prices/${slug}/`)[1].split('</tr>')[0];
      assert.equal(quarter, row.split('data-label="3 months">')[1].split('</td>')[0], name);
      assert.equal(year, row.split('data-label="12 months">')[1].split('</td>')[0], name);
    });
  }
});

test('the rankings CSV separates each window, including ties, small samples and towns with no sales', () => {
  const st = recentStats(10);
  st.noSales.push('Clementi');
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const raw = rankComparisonCsv({
    groups: [recentTownRanks(st)], window12, url: 'https://joetay.com/hdb-prices/', sourceUrl: 'source', licence: 'licence',
  });
  const [header, ...rows] = raw.trim().split('\n').map(line => line.split(','));
  assert.deepEqual(header, ['town', 'flat_type', 'through_month', 'from_month_3m', 'registered_sales_3m',
    'median_price_sgd_3m', 'rank_lowest_median_3m', 'towns_ranked_3m', 'tied_3m', 'from_month_12m',
    'registered_sales_12m', 'median_price_sgd_12m', 'rank_lowest_median_12m', 'towns_ranked_12m', 'tied_12m',
    'minimum_sales_for_rank', 'town_comparison', 'hdb_source', 'licence']);
  assert.deepEqual(rows.map(row => row[0]), ['Bedok', 'Bishan', 'Clementi', 'Geylang', 'Yishun']);
  assert.deepEqual(rows[4], ['Yishun', '3-room', '2026-12', '2026-10', '10', '450000', '1', '3', 'yes',
    '2026-01', '50', '510000', '2', '3', 'no', '10', 'https://joetay.com/hdb-prices/yishun/#recent-ranks', 'source', 'licence']);
  assert.deepEqual(rows[0].slice(4, 9), ['10', '450000', '1', '3', 'yes']);
  assert.deepEqual(rows[1].slice(4, 9), ['10', '710000', '3', '3', 'no']);
  for (const [row, n] of [[rows[2], '0'], [rows[3], '9']]) {
    for (const start of [4, 10]) assert.deepEqual(row.slice(start, start + 5), [n, '', '', '3', '']);
  }
});

test('all five comparison tables and the hub link the same two-period download', () => {
  const [header, ...rows] = read('hdb-prices/' + RANK_COMPARISON_CSV).trim().split('\n').map(line => line.split(','));
  const towns = hubCsv.slice(1).filter(r => r[1] === 'town');
  assert.equal(rows.length, towns.length * FLAT_TYPE_PAGES.length);
  const to = towns[0][3];
  const link = `href="/hdb-prices/hdb-town-rankings.csv" download="hdb-town-rankings-to-${to}.csv"`;
  const hub = read('hdb-prices/index.html');
  assert.equal(hub.split(link).length - 1, 2);
  assert.ok(hub.split('<table id="town-table">')[0].includes('>Ranks CSV</a>'));
  assert.ok(hub.includes('>Prices CSV</a>'));
  for (const { type, path } of FLAT_TYPE_PAGES) {
    const table = read(path.slice(1)).split('<details class="recent-prices">')[1].split('</details>')[0];
    assert.ok(table.includes(link));
    const subset = rows.filter(r => r[1] === type);
    assert.deepEqual(subset.map(r => r[0]).sort(), towns.map(r => r[0]).sort());
    for (const row of subset) {
      const slug = row[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
      assert.equal(row.length, header.length);
      assert.equal(row[2], to);
      assert.equal(row[9], towns[0][2]);
      assert.deepEqual(row.slice(15), ['10', `https://joetay.com/hdb-prices/${slug}/#recent-ranks`, ...towns[0].slice(18, 20)]);
      const cells = table.split(`href="/hdb-prices/${slug}/`)[1].split('</tr>')[0];
      for (const [months, start] of [[3, 4], [12, 10]]) {
        const [n, price, rank, total, tied] = row.slice(start, start + 5);
        const cell = cells.split(`data-label="${months} months">`)[1].split('</td>')[0];
        const label = tied === 'yes' ? 'Joint rank' : 'Rank';
        const value = Number(n) < 10 ? 'Unranked' : `$${Number(price).toLocaleString('en-SG')} ${label} ${rank} of ${total}`;
        const sales = Number(n).toLocaleString('en-SG') + (n === '1' ? ' sale' : ' sales');
        assert.equal(cell.replaceAll('<br>', ' ').replace(/<[^>]*>/g, ''), `${value} ${sales}`, slug);
        if (Number(n) < 10) assert.deepEqual([price, rank, tied], ['', '', '']);
      }
    }
  }
});

test('recent town rankings include every tied town and suppress prices for small or empty groups', () => {
  const group = recentTownRanks(recentStats(10));
  const render = (slug) => recentRanksForTown([group], slug, 'Town', String);
  assert.ok(render('yishun').includes('$450,000<br>Joint rank 1 of 3<br>10 sales'));
  assert.ok(render('yishun').includes('$510,000<br>Rank 2 of 3<br>50 sales'));
  assert.ok(render('bishan').includes('$710,000<br>Rank 3 of 3<br>10 sales'));
  assert.equal(render('geylang').match(/Unranked<br>9 sales/g).length, 2);
  assert.equal(render('missing').match(/Unranked<br>0 sales/g).length, 2);
  assert.doesNotMatch(render('missing'), /\$|undefined|NaN/);
});

test('town guides omit comparisons with only one qualifying town', () => {
  const group = recentTownRanks(recentStats(9));
  assert.equal(group, null);
  assert.equal(recentRanksForTown([group], 'bedok', 'Bedok', String), '');
});

test('low-price examples count every sale at the cutoff and explain the lease mix only for qualifying towns', () => {
  const base = recentStats(10);
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const answer = (st) => flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String })
    .split('id="low-budget">')[1].split('</p>')[0];
  const one = answer(base);
  assert.match(one, /3-room sales at \$395,000 or less\?.*?\n.*59 such sales/);
  assert.ok(one.includes('>Bedok</a> had 50, all with under 60 years left at sale.'));
  assert.doesNotMatch(one, /Geylang|Yishun/);
  const all = base.rows.map(r => r.resale_price === '395000' ? { ...r, resale_price: '450000.30' } : r);
  const tied = answer(flatTypeStats({ all, window12, page: base.page }));
  assert.ok(tied.includes('$450,000 or less?'));
  assert.ok(tied.includes('19 such sales.'));
  const both = answer(flatTypeStats({
    all: all.filter(r => r.resale_price !== '450000'), window12, page: base.page,
  }));
  assert.match(both, /\$450,000\.3 or less\?.*?\n.*69 such sales/);
  assert.ok(both.includes('>Bedok</a> had 50, all with under 60 years left at sale.'));
  assert.ok(both.includes('>Yishun</a> had 10, including 10 with at least 60 years left at sale.'));
  assert.doesNotMatch(both, /Geylang|Bishan/);
});

test('all national low-price answers agree with the interactive sales at the cutoff and a cent below', () => {
  const source = JSON.parse(read('hdb-prices/budget-sales.json'));
  for (const page of FLAT_TYPE_PAGES) {
    const html = read(page.path.slice(1));
    const answer = html.split('id="low-budget">')[1].split('</p>')[0];
    const limit = num(answer.match(/sales at (\$[\d,.]+) or less/)[1]);
    const count = Number(html.match(new RegExp('value="' + page.id + '" data-count="(\\d+)"'))[1]);
    const args = { month: source.to, type: page.id, count, minimum: 10 };
    const below = compareBudget(source, { ...args, limit: limit - .01 });
    assert.deepEqual(below.towns, []);
    assert.equal(below.firstLimit, limit);
    const exact = compareBudget(source, { ...args, limit });
    assert.equal(num(answer.match(/recorded ([\d,]+) such sales/)[1]), exact.matched);
    assert.equal(answer.match(/<a href=/g).length, exact.towns.length);
    for (const { town, matched, long } of exact.towns) {
      const note = long ? 'including ' + long + ' with at least 60 years' : 'all with under 60 years';
      assert.ok(answer.replaceAll('<wbr>', '').includes('>' + town + '</a> had ' + matched + ', ' + note));
    }
  }
});

test('three-month comparisons preserve tied displayed prices and leave nine sales unranked', () => {
  const html = recentExample(10).split('id="recent-towns"')[1].split('</details>')[0];
  assert.ok(html.includes('Bedok (10 sales) and Yishun (10 sales) shared the lowest median among those towns at <strong>$450,000</strong>'));
  assert.equal(html.match(/Joint rank 1 of 3/g).length, 2);
  assert.ok(html.includes('Rank 3 of 3'));
  assert.match(html, /Geylang<\/a>.*3 months">Unranked<br>.*9 sales/);
});

test('a national median can sit below all ranked towns because small samples still count', () => {
  const base = recentStats(10);
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const answer = all => {
    const st = flatTypeStats({ all, window12, page: base.page });
    return flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String })
      .split('id="recent-towns"')[1].split('<details')[0];
  };
  const small = base.rows.filter(row => row.town === 'GEYLANG');
  const others = ['WOODLANDS', 'ANG MO KIO', 'CHOA CHU KANG'].flatMap(town => small.map(row => ({ ...row, town })));
  const lower = answer([...base.rows, ...others]);
  assert.ok(lower.includes('3 of 7 towns had at least 10 sales'));
  assert.ok(lower.includes('Why was the national median lower?'));
  assert.ok(lower.includes('Singapore’s median was $350,000 across all 66 sales.'));
  assert.ok(lower.includes('30 were in ranked towns and 36 in towns with fewer than 10 sales each.'));
  const complete = answer(base.rows.filter(row => row.town !== 'GEYLANG'));
  assert.ok(complete.includes('All sales were in ranked towns.'));
  assert.ok(!complete.includes('Why was the national median lower?'));
});

test('recent town links open a specific row while the general section link stays available', () => {
  const html = recentExample(10);
  assert.equal(html.split('id="recent-towns"').length, 2);
  const section = html.split('<details class="recent-prices">')[1].split('</details>')[0];
  for (const town of ['bedok', 'yishun', 'bishan', 'geylang']) {
    const target = 'id="recent-' + town + '"';
    assert.equal(html.split(target).length, 2);
    assert.ok(section.includes(target + ' data-flat="3-room prices to Dec 2026"'));
    const row = section.split(target)[1].split('</tr>')[0];
    assert.ok(row.includes('href="/hdb-prices/' + town + '/#3-room"'));
    assert.ok(row.includes('data-label="3 months"') && row.includes('data-label="12 months"'));
  }
});

test('a single qualifying town cannot win a three-month comparison', () => {
  const html = recentExample(9);
  assert.ok(!html.includes('href="#recent-towns"') && !html.includes('id="recent-towns"'));
  assert.ok(html.includes('id="town-bedok"'));
});

test('the wording follows the data', () => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const page = FLAT_TYPE_PAGES.find((p) => p.type === '3-room');
  const sale = (extra, n = 1) => Array.from({ length: n }, (_, i) => ({ month: window12[i % 12], town: 'YISHUN', flat_type: '3 ROOM', block: '1', street_name: 'YISHUN AVE 1', storey_range: '04 TO 06', floor_area_sqm: '67', flat_model: 'New Generation', remaining_lease: '70 years', resale_price: '400000', ...extra }));
  const rows = [
    ...sale({}, 59), ...sale({ remaining_lease: '90 years' }), ...sale({ town: 'BEDOK', remaining_lease: '50 years', resale_price: '500000' }, 40),
    ...sale({ town: 'BEDOK', resale_price: '600000' }, 12), ...sale({ town: 'BISHAN', remaining_lease: '90 years', storey_range: '25 TO 27', resale_price: '700000' }, 9),
    ...sale({ town: 'BEDOK', flat_model: 'Terrace', resale_price: '1100000' }), ...sale({ flat_type: '4 ROOM' }, 5), ...sale({ month: '2025-12' }, 5),
  ];
  const st = flatTypeStats({ all: rows, window12, page });
  assert.equal(st.n, 122);
  assert.match(flatTypeCopy(st).title, /^3-Room HDB Resale Prices 2026: \$500k Median \| PropertySG$/);
  const body = flatTypeBody({ st, others: [st], valueCard: '', detailPaths: ['/hdb-prices/yishun/3-room/'], esc: String });
  assert.ok(body.includes('id="town-bishan" href="/hdb-prices/bishan/#3-room">Bishan<small>9 sales</small>'));
  assert.ok(body.includes('The ranked towns accounted for 113 of Singapore’s 122 sales.'));
  const withoutBishan = rows.filter(r => r.town !== 'BISHAN');
  const one = flatTypeStats({ all: [...withoutBishan, ...sale({ town: 'BISHAN' })], window12, page });
  const single = flatTypeBody({ st: one, others: [one], valueCard: '', detailPaths: [], esc: String });
  assert.ok(single.includes('Bishan<small>1 sale</small>'));
  assert.ok(single.includes('One sale fell outside the ranking.'));
  // One more sale restores the original fragment to the table, with no duplicate ID.
  const more = flatTypeStats({ all: [...rows, ...sale({ town: 'BISHAN', resale_price: '700000' })], window12, page });
  const ranked = flatTypeBody({ st: more, others: [more], valueCard: '', detailPaths: [], esc: String });
  assert.equal(ranked.split('id="town-bishan"').length, 2);
  assert.ok(ranked.includes('class="price-rank" id="town-bishan"'));
  assert.ok(!ranked.includes('id="no-town-rank"'));
  const tied = ['BEDOK', 'YISHUN', 'WOODLANDS', 'HOUGANG', 'BISHAN'].flatMap((town, i) =>
    sale({ town, resale_price: String(350000 - i * 1000) }, [30, 25, 20, 20, 9][i]));
  const tieStats = flatTypeStats({ all: tied, window12, page });
  const answer = flatTypeBody({ st: tieStats, others: [tieStats], valueCard: '', detailPaths: [], esc: String })
    .split('<h2 id="budget">')[1].split('</p>')[0];
  assert.deepEqual([...answer.matchAll(/<a [^>]+>(.*?)<\/a>/g)].map(m => m[1]), ['Bedok', 'Yishun', 'Hougang', 'Woodlands']);
  assert.match(body, /href="\/hdb-prices\/yishun\/3-room\/">Yishun/);
  assert.match(body, /href="\/hdb-prices\/bedok\/#3-room">Bedok/);
  assert.match(body, /\$1,100,000 for an HDB terrace house at .*?highest for a flat in a block was \$700,000/);
  // The oldest flats cost more overall but less within the one town with both.
  assert.match(body, /60 to 79 years left sold for less than the oldest group.*1 of the 1 towns?/);
  const faq = (yoy) => flatTypeSchema({ st, yoy, canonical: 'x', dateModified: '2026-12-29', DATASET: 'd' })[1].mainEntity;
  assert.match(faq(0.4)[3].acceptedAnswer.text, /^Broadly flat\. .*rose 0\.4%/);
  assert.match(faq(-3)[3].acceptedAnswer.text, /^Comparing similar flats, .*fell 3\.0%/);
  assert.equal(faq(null).length, 3);
  assert.match(faq(null)[1].acceptedAnswer.text, /^None of the 122/);
  assert.throws(() => flatTypeStats({ all: rows.slice(0, 5), window12, page }), /too few/);
});

test('Executive: apartments and maisonettes add up, and the short-lease rule stays on the 2-room page', () => {
  const html = read('hdb-prices/executive-flat-prices.html');
  const kinds = rowsOf(html, 'Executive HDB resale prices by kind of flat');
  assert.equal(sum(kinds, 3), num(html.match(/<p class="lede">([\d,]+) Executive/)[1]));
  assert.match(html, /An executive condominium \(EC\) is a different type of home/);
  assert.match(html, /How much is an Executive maisonette\?/);
  const rule = /short-lease 2-room Flexi flat cannot be sold on the open market/;
  assert.match(read('hdb-prices/2-room-flat-prices.html'), rule);
  assert.doesNotMatch(html, rule);
});

test('Executive wording: no new flats, thin groups and ties', () => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const page = FLAT_TYPE_PAGES.find((p) => p.type === 'Executive');
  const sale = (extra, n) => Array.from({ length: n }, (_, i) => ({ month: window12[i % 12], town: 'YISHUN', flat_type: 'EXECUTIVE', block: '1', street_name: 'YISHUN AVE 1', storey_range: '01 TO 03', floor_area_sqm: '145', flat_model: 'Apartment', remaining_lease: '70 years', resale_price: '900000', ...extra }));
  const rows = [
    ...sale({}, 50), ...sale({ town: 'BEDOK' }, 20), ...sale({ town: 'TAMPINES', flat_model: 'Maisonette', remaining_lease: '58 years', resale_price: '1000000' }, 30),
    ...sale({ town: 'BISHAN', flat_model: 'Maisonette', resale_price: '1300000' }, 12), ...sale({ storey_range: '13 TO 15', resale_price: '890000' }, 11), ...sale({ storey_range: '25 TO 27' }, 3),
    ...sale({ flat_type: '5 ROOM', town: 'PUNGGOL', flat_model: 'Model A-Maisonette' }, 2),
  ];
  const st = flatTypeStats({ all: rows, window12, page });
  const body = flatTypeBody({ st, others: [st], valueCard: '', detailPaths: ['/hdb-prices/yishun/maisonette/'], esc: String });
  assert.match(body, /Bedok and Yishun had the lowest median at \$900,000, then Tampines/);
  assert.match(body, /No Executive flat sold with 80 years or more left\. Executive flats with 60 to 79/);
  assert.match(body, /Higher floors did not sell for more overall: floors 13 to 24/);
  assert.match(body, /data-label="Floor">25 and above<\/td><td role="cell" data-label="Median price">–<\/td>/);
  assert.ok(body.includes('id="town-punggol" href="/hdb-prices/punggol/#executive">Punggol<small>No sales</small>'));
  assert.match(body, /another 2 maisonette sales as 5-room flats/);
  assert.match(body, /for a maisonette at Blk 1/);
  assert.match(body, /href="\/hdb-prices\/yishun\/maisonette\/"/);
  assert.match(body, /Buying an Executive flat/);
  assert.doesNotMatch(body, /#jumbo-flats|id="jumbo-flats"/);
});

test('Executive town ranks use the displayed median and sales minimum for each model separately', () => {
  const html = read('hdb-prices/executive-flat-prices.html');
  const section = html.split('id="executive-model-ranks"')[1].split('</table>')[0];
  const cells = [...section.matchAll(/<td [^>]*data-label="(Apartment|Maisonette)">(.*?)<\/td>/g)];
  for (const model of ['Apartment', 'Maisonette']) {
    const values = cells.filter(m => m[1] === model && m[2] !== '–').map(m => m[2]);
    assert.ok(values.length > 1);
    const prices = values.map(value => num(value.split('<br>')[0])).sort((a, b) => a - b);
    for (const value of values) {
      const price = num(value.split('<br>')[0]);
      const index = prices.indexOf(price);
      const label = index === prices.lastIndexOf(price) ? 'Rank' : 'Joint rank';
      assert.ok(value.includes(label + ' ' + (index + 1) + ' of ' + prices.length + '<br>'), value);
      assert.ok(num(value.match(/([\d,]+) sales/)[1]) >= 10);
    }
  }
});

test('shared Executive model prices skip ranks and nine sales cannot lead a column', () => {
  const page = FLAT_TYPE_PAGES.find(p => p.kinds);
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const sales = (town, model, price, n) => Array.from({ length: n }, (_, i) => ({
    month: window12[i % 12], town, flat_type: 'EXECUTIVE', block: '1', street_name: 'TEST RD',
    storey_range: '01 TO 03', floor_area_sqm: '145', flat_model: model,
    remaining_lease: '65 years', resale_price: String(price),
  }));
  const all = [
    ...sales('YISHUN', 'Apartment', 620000, 9), ...sales('YISHUN', 'Maisonette', 810000.1, 21),
    ...sales('BEDOK', 'Premium Apartment', 810000, 31), ...sales('BEDOK', 'Premium Maisonette', 810000, 10),
    ...sales('TAMPINES', 'Apartment', 770000, 20), ...sales('TAMPINES', 'Maisonette', 910000, 13),
    ...sales('HOUGANG', 'Maisonette', 600000, 9), ...sales('HOUGANG', 'Apartment', 850000, 15),
  ];
  const st = flatTypeStats({ all, window12, page });
  const html = flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String });
  const section = html.split('id="executive-model-ranks"')[1].split('</table>')[0];
  assert.ok(section.includes('Bedok and Yishun shared the lowest median for Executive maisonettes ($810,000).'));
  assert.ok(section.includes('Tampines had the lowest median for Executive apartments ($770,000).'));
  assert.equal(section.match(/Joint rank 1 of 3/g).length, 2);
  assert.ok(section.includes('Rank 3 of 3<br>13 sales'));
  assert.ok(section.includes('Rank 2 of 3<br>31 sales'));
  assert.equal(section.match(/>–<\/td>/g).length, 2);
  assert.doesNotMatch(section, /\$620,000|\$600,000/);
});

test('jumbo sales span types without changing Executive totals or grouping by area alone', () => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const page = FLAT_TYPE_PAGES.find((p) => p.kinds);
  const sale = (extra) => ({ month: '2026-12', town: 'BEDOK', flat_type: 'EXECUTIVE', block: '1', street_name: 'BEDOK RD',
    storey_range: '01 TO 03', floor_area_sqm: '155', flat_model: 'Adjoined flat', remaining_lease: '65 years', resale_price: '1000000', ...extra });
  const all = [
    ...Array.from({ length: 120 }, (_, i) => sale({ month: window12[i % 12], flat_model: i % 2 ? 'Maisonette' : 'Apartment',
      town: i % 3 ? 'YISHUN' : 'BEDOK', resale_price: i % 3 ? '910000' : '850000' })),
    ...Array.from({ length: 4 }, () => sale({ flat_type: '5 ROOM', resale_price: '880000' })),
    sale({ flat_type: '4 ROOM' }), sale({ resale_price: '1000001' }),
    ...Array.from({ length: 4 }, () => sale({ flat_type: '5 ROOM', town: 'TAMPINES', resale_price: '1200000' })),
    sale({ month: '2025-12' }), sale({ flat_type: '5 ROOM', resale_price: 'invalid' }),
  ];
  const st = flatTypeStats({ all, window12, page });
  assert.equal(st.n, 121);
  assert.equal(st.kinds[2].n, 1);
  const body = flatTypeBody({ st, others: [st], valueCard: '', detailPaths: [], esc: String });
  assert.ok(body.includes('href="#jumbo-flats"') && body.includes('id="jumbo-flats"'));
  assert.ok(body.includes('5 of 10 jumbo flats sold for $1 million or less from Jan 2026 to Dec 2026'));
  assert.ok(body.includes('HDB recorded 1 as 4-room, 8 as 5-room and 1 as Executive.'));
  assert.deepEqual(rowsOf(body, 'Jumbo HDB resale prices across all flat types'), [['Bedok', '$880,000', '$1,000,001', '5 of 6']]);
  assert.ok(body.includes('Before 1 December 2026') && body.includes('On or after 1 December 2026'));
  assert.ok(body.includes('114 m²') && body.includes('/resale-flat-planning/conversion-scheme"'));
});
