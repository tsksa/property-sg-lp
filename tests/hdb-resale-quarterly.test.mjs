import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { readTable } from '../scripts/lib/article-covers.mjs';
import { bindRankingControls, rankingSales, rankTowns } from '../assets/hdb-town-ranking.mjs';

// The quarterly HDB resale guide gets a new page each quarter (JOE-473). The
// official figures are typed into scripts/market-articles/build_articles.py by
// hand from HDB's release, so pin them here, and keep the editions linked.
const read = (slug) => fs.readFileSync(new URL(`../insights/${slug}.html`, import.meta.url), 'utf8');
const Q3 = 'hdb-resale-prices-3q-2026-by-town';
const Q2 = 'hdb-resale-prices-2q-2026-by-town';
const CHEAPEST = 'cheapest-4-room-5-room-hdb-resale-flats';

test('ranked sales include the six complete months and the active lease cutoff, lowest price first', () => {
  const options = {
    from: '2026-07', to: '2026-12', long: true, limit: 50000000,
    total: 10, within: 6, median: 495000, lowest: 450000,
  };
  const sale = (month, years, amount) => ({ month, years, cents: amount * 100 });
  const eligible = Array.from({ length: 10 }, (_, i) =>
    sale(i ? '2026-12' : '2026-07', 70 + i, 450000 + 10000 * i));
  const shorter = sale('2026-08', 69, 430000);
  const rows = [sale('2027-01', 80, 395000), shorter, ...eligible.slice().reverse(), sale('2026-06', 80, 399000)];
  const original = rows.slice();
  assert.deepEqual(rankingSales(rows, options), eligible);
  assert.deepEqual(rankingSales(rows, {
    ...options, long: false, total: 11, within: 7, median: 490000, lowest: 430000,
  }), [shorter, ...eligible]);
  assert.deepEqual(rows, original);
  for (const change of [
    { from: '2026-06' }, { to: '2026-13' }, { total: 11 }, { within: 7 },
    { median: 495001 }, { lowest: 445000 }, { limit: 49999999 }, { limit: NaN },
  ]) assert.equal(rankingSales(rows, { ...options, ...change }), null);
  assert.equal(rankingSales([...rows, sale('2026-12', null, 399000)], options), null);
});

test('a small lease group can show its sales without a published median or rank', () => {
  const group = [{ month: '2026-12', years: 71, cents: 65000000 }];
  const options = { from: '2026-07', to: '2026-12', long: true, limit: 60000000, total: 1, within: 0 };
  assert.deepEqual(rankingSales(group, options), group);
  assert.equal(rankingSales(group, { ...options, median: 650000 }), null);
  assert.equal(rankingSales(group, { ...options, lowest: 650000 }), null);
  assert.equal(rankingSales([], { ...options, total: 0 }), null);
});

test('both tables keep the period and both lease counts on their matching cells', () => {
  const tables = read(CHEAPEST).split('<div class="hdb-ranking">').slice(1);
  assert.equal(tables.length, 2);
  for (const [i, table] of tables.entries()) {
    const part = table.split('</table>')[0];
    assert.ok(part.includes('data-type="' + (i + 4) + '-room" data-from="2026-07" data-to="2026-12"'));
    const counts = [...part.matchAll(/<small data-total="(\d+)"><b>(\d+)<\/b>(?: of (\d+))? sales/g)];
    assert.equal(counts.length, 52);
    for (const [, total, within, shown] of counts) {
      assert.equal(total, shown ?? '0');
      assert.ok(Number(within) <= Number(total));
    }
  }
});

test('the six-month guide separates individual prices from town medians in both feeds and FAQs', () => {
  const html = read(CHEAPEST);
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  const article = data.find(item => item['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-09-17');
  assert.equal(article.dateModified, '2027-01-01');
  assert.match(article.description, /\$320,000.*Geylang Bahru.*July to December 2026/);
  assert.ok(html.includes(`<meta name="description" content="${article.description}">`));
  assert.doesNotMatch(html, /March to August 2026|April to September 2026|June to November 2026|\$385,000/);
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
  assert.match(faq[0].acceptedAnswer.text, /\$320,000.*Block 97 Geylang Bahru.*51 years and 2 months.*\$879,000/);
  assert.match(faq[1].acceptedAnswer.text, /Jurong West.*\$530,000.*Jurong East and Woodlands shared second place at \$540,000/);
  assert.match(faq[2].acceptedAnswer.text, /610 four-room sales.*57 had at least 70 years/);
  assert.match(faq[3].acceptedAnswer.text, /\$420,000.*\$622,000.*\$630,000/);
});

test('the six-month price guide keeps flat sizes together and preserves the searchable headline', () => {
  const html = read(CHEAPEST);
  const heading = html.match(/<h1 id="article-title">(.*?)<\/h1>/)[1];
  const crumb = html.match(/<span aria-current="page">(.*?)<\/span><\/div>/)[1];
  for (const label of ['4-room', '5-room']) {
    for (const part of [heading, crumb]) assert.ok(part.includes(`<span class="room-label">${label}</span>`));
  }
  const title = heading.replace(/<\/?span[^>]*>/g, '');
  assert.ok(html.includes(`<meta property="og:title" content="${title}">`));
  assert.match(fs.readFileSync(new URL('../insights/blog.css', import.meta.url), 'utf8'), /\.article \.room-label\{white-space:nowrap\}/);
});

test('six-month rankings link each town to its 12-month sales for the same flat type', () => {
  const html = read(CHEAPEST);
  for (const size of [4, 5]) {
    const section = html.split('id="rank-' + size + '-budget"')[1].split('</table>')[0];
    assert.ok(section.includes('12 months of sales across all leases'));
    const links = [...section.matchAll(/<th scope="row"[^>]*><a href="([^"]+)" aria-label="([^"]+)">([^<]+)<\/a>/g)];
    assert.equal(links.length, 26);
    for (const [, href, label, name] of links) {
      const town = name.toLowerCase().replace(/[ /]/g, '-');
      const base = '/hdb-prices/' + town + '/';
      const guide = base + size + '-room/';
      const hasGuide = fs.existsSync(new URL('..' + guide + 'index.html', import.meta.url));
      assert.equal(href, hasGuide ? guide : base + '#' + size + '-room', name);
      assert.equal(label, name + ' ' + size + '-room sales over 12 months');
      if (!hasGuide) {
        const page = fs.readFileSync(new URL('..' + base + 'index.html', import.meta.url), 'utf8');
        assert.ok(page.includes('id="' + size + '-room"'), href);
      }
    }
  }
});

test('both town rankings include every sort choice before the browser restores the form', () => {
  const html = read(CHEAPEST);
  for (const rooms of [4, 5]) {
    const menu = html.split(`id="rank-by-${rooms}"`)[1].split('</select>')[0];
    assert.deepEqual([...menu.matchAll(/<option value="(\w+)"/g)].map(m => m[1]), ['price', 'count', 'low']);
    assert.match(menu, /<option value="low" hidden disabled>Lowest sale<\/option>/);
  }
});

test('the four budget leaders link to the matching lease and flat size', () => {
  const html = read(CHEAPEST);
  for (const [size, suffix, leader] of [
    [4, '', 'Yishun · 118 of 610'], [4, '-70', 'Woodlands · 16 of 57'],
    [5, '', 'Jurong West · 82 of 307'], [5, '-70', 'Sembawang · 42 of 196'],
  ]) {
    const id = `rank-${size}-budget${suffix}`;
    const link = html.split(`href="#${id}"`)[1]?.split('</a>')[0];
    assert.ok(link?.includes(`aria-describedby="limit-${size}"`) && link.includes(leader), id);
    assert.ok(link.includes(suffix ? '70+ years left' : 'All leases'), id);
    assert.equal(html.split(`id="${id}"`).length, 2, id);
    const table = html.split(`id="${id}"`)[1].split('</table>')[0];
    assert.ok(table.includes(`id="rank-by-${size}"`), id);
  }
});

test('a budget link selects the matching count, while Back respects later changes', () => {
  const location = { hash: '#rank-4-budget-70' };
  const history = { state: { other: 1 }, replaceState(value) { this.state = value; } };
  const link = Object.assign(new EventTarget(), { hash: location.hash });
  const view = Object.assign(new EventTarget(), { history, location, document: { querySelectorAll: () => [link] } });
  const controls = size => {
    const lease = Object.assign(new EventTarget(), { id: 'rank-' + size, value: 'all' });
    const metric = Object.assign(new EventTarget(), { value: 'price', selectedOptions: [] });
    const results = [];
    bindRankingControls(lease, metric, (...choice) => results.push(choice), view);
    return { lease, metric, results };
  };
  const four = controls(4);
  const five = controls(5);
  assert.deepEqual(four.results, [['long', 'count']]);
  assert.deepEqual(five.results, [['all', 'price']]);
  four.metric.value = 'low';
  four.metric.dispatchEvent(new Event('change'));
  assert.equal(history.state.other, 1);
  four.metric.value = 'price';
  four.lease.value = 'all';
  view.dispatchEvent(new Event('pageshow'));
  assert.deepEqual([four.lease.value, four.metric.value], ['long', 'low']);
  assert.equal(four.results.length, 2);
  link.dispatchEvent(Object.assign(new Event('click'), { ctrlKey: true }));
  assert.equal(four.metric.value, 'low');
  link.dispatchEvent(new Event('click'));
  assert.deepEqual(four.results.at(-1), ['long', 'count']);
  history.state = null;
  location.hash = '#rank-5-budget';
  view.dispatchEvent(new Event('hashchange'));
  assert.deepEqual(five.results.at(-1), ['all', 'count']);
  assert.equal(four.results.length, 3);
});

test('all twelve share links round-trip the flat size, lease and sort without changing other state', () => {
  const html = read(CHEAPEST);
  for (const id of ['rank-4', 'rank-5']) {
    const location = { hash: '' };
    const history = {
      state: { other: 8 },
      replaceState(next, title, hash) {
        this.state = next;
        location.hash = hash;
      },
    };
    const document = { querySelectorAll: () => [], getElementById: id => html.includes('id="' + id + '"') };
    const controls = view => {
      const lease = Object.assign(new EventTarget(), { id, value: 'all' });
      const metric = Object.assign(new EventTarget(), { value: 'price', selectedOptions: [] });
      const results = [];
      bindRankingControls(lease, metric, (...pair) => results.push(pair), view);
      return { lease, metric, results };
    };
    const sender = controls(Object.assign(new EventTarget(), { location, history, document }));
    for (const [sort, name] of [['count', 'budget'], ['low', 'lowest'], ['price', 'median']]) {
      sender.metric.value = sort;
      sender.metric.dispatchEvent(new Event('change'));
      for (const basis of ['long', 'all']) {
        sender.lease.value = basis;
        sender.lease.dispatchEvent(new Event('change'));
        const fragment = id + '-' + name + (basis === 'long' ? '-70' : '');
        assert.equal(location.hash, '#' + fragment);
        assert.equal(html.split('id="' + fragment + '"').length, 2);
        assert.equal(history.state.other, 8);
        const view = Object.assign(new EventTarget(), { location: { ...location }, document });
        const recipient = controls(view);
        assert.deepEqual(recipient.results, [[basis, sort]], fragment);
        view.location.hash = id === 'rank-4' ? '#rank-5-budget' : '#rank-4-median-70';
        view.dispatchEvent(new Event('hashchange'));
        assert.equal(recipient.results.length, 1);
      }
    }
  }
});

test('older HTML and blocked history still allow local sorting without a broken fragment', () => {
  const writes = [];
  const history = {
    state: {},
    replaceState(state, title, href) {
      writes.push(href);
      throw new Error('History blocked');
    },
  };
  const document = { querySelectorAll: () => [], getElementById: () => null };
  const location = { hash: '#rank-4-budget-70' };
  const view = Object.assign(new EventTarget(), { history, document, location });
  const lease = Object.assign(new EventTarget(), { id: 'rank-4', value: 'all' });
  const metric = Object.assign(new EventTarget(), { value: 'price', selectedOptions: [] });
  const results = [];
  bindRankingControls(lease, metric, (...pair) => results.push(pair), view);
  metric.value = 'low';
  metric.dispatchEvent(new Event('change'));
  assert.deepEqual(results.at(-1), ['long', 'low']);
  assert.equal(writes.length, 1);
  assert.ok(!writes[0]);
  assert.equal(location.hash, '#rank-4-budget-70');
  location.hash = '#rank-4-unknown-70';
  view.dispatchEvent(new Event('hashchange'));
  assert.equal(results.length, 2);
});

test('the town ranking follows restored controls and leaves an unchanged table alone', () => {
  const view = new EventTarget();
  const lease = Object.assign(new EventTarget(), { value: 'all' });
  const metric = Object.assign(new EventTarget(), { value: 'price', selectedOptions: [] });
  const updates = [];
  bindRankingControls(lease, metric, (basis, sort) => updates.push([basis, sort]), view);
  view.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(updates, [['all', 'price']]);

  // Browsers can restore both values without firing change events.
  lease.value = 'long';
  metric.value = 'count';
  view.dispatchEvent(new Event('pageshow'));
  view.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(updates, [['all', 'price'], ['long', 'count']]);

  metric.value = 'low';
  metric.dispatchEvent(new Event('change'));
  lease.value = 'all';
  lease.dispatchEvent(new Event('change'));
  assert.deepEqual(updates.slice(2), [['long', 'low'], ['all', 'low']]);
});

test('Back cannot restore Lowest sale if the current table has incomplete prices', () => {
  const view = new EventTarget();
  const lease = Object.assign(new EventTarget(), { value: 'long' });
  const metric = Object.assign(new EventTarget(), { value: 'price', selectedOptions: [] });
  const updates = [];
  bindRankingControls(lease, metric, (basis, sort) => updates.push([basis, sort]), view);
  metric.value = 'low';
  metric.selectedOptions = [{ disabled: true }];
  view.dispatchEvent(new Event('pageshow'));
  assert.equal(metric.value, 'price');
  assert.deepEqual(updates, [['long', 'price']]);
});

test('older copies with just a lease selector still respond to Back', () => {
  const view = new EventTarget();
  const lease = Object.assign(new EventTarget(), { value: 'long' });
  const updates = [];
  bindRankingControls(lease, null, basis => updates.push(basis), view);
  lease.value = 'all';
  view.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(updates, ['long', 'all']);
});

test('both rankings reconcile to the published sales and keep equal medians tied', () => {
  const html = read(CHEAPEST);
  for (const [index, count, qualified, first, first70] of [
    [0, 5937, 23, 530000, 555000], [1, 3484, 22, 622000, 630000],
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
        if (value === 'Median — 0 sales') return { median: NaN, sales: 0, matches: 0, low: NaN };
        const [, amount, matches, sales, cap, lowest] = value.match(/^Median (—|\$[\d,]+) (\d+) of (\d+) sales at \$(\d+)k or less(?: Lowest \$([\d,]+))?$/);
        assert.equal(Number(cap), index === 0 ? 500 : 600);
        assert.ok(Number(matches) <= Number(sales));
        assert.equal(amount === '—', Number(sales) < 10);
        const median = amount === '—' ? NaN : Number(amount.slice(1).replaceAll(',', ''));
        assert.equal(lowest === undefined, Number(sales) < 10);
        const low = Number(lowest?.replaceAll(',', ''));
        if (Number.isFinite(low)) {
          assert.ok(low > 0 && low <= median);
          assert.equal(low <= Number(cap) * 1000, Number(matches) > 0);
        }
        return { median, sales: Number(sales), matches: Number(matches), low };
      };
      const a = parse(all);
      const b = parse(long);
      assert.equal(a.median, Number(source[i][1]));
      assert.equal(b.median, Number(source[i][2]));
      assert.ok(a.sales >= b.sales);
      assert.ok(a.matches >= b.matches);
      return { rank: Number(rank), town, sales: a.sales, all: a.median, long: b.median,
        allCount: a.matches, longCount: b.matches, allLow: a.low, longLow: b.low };
    });
    const lows = prices.flatMap(row => [row.allLow, row.longLow]).filter(Number.isFinite);
    assert.deepEqual([...table.matchAll(/data-low="([\d.]+)"/g)].map(m => Number(m[1])), lows);
    const lowest = rankTowns(prices, 'allLow');
    assert.deepEqual(lowest.filter(x => x.rank === 1).map(x => x.town).sort(),
      index === 0 ? ['Kallang/Whampoa'] : ['Jurong West']);
    assert.equal(lowest[0].allLow, index === 0 ? 320000 : 420000);
    if (index === 0) assert.deepEqual([lowest[0].all, lowest[0].sales], [879000, 176]);
    const longLow = rankTowns(prices, 'longLow');
    assert.equal(longLow.filter(x => x.rank !== null).length, qualified);
    assert.deepEqual([longLow[0].town, longLow[0].longLow],
      index === 0 ? ['Woodlands', 443000] : ['Choa Chu Kang', 485000]);
    assert.equal(prices.reduce((n, row) => n + row.sales, 0), count);
    assert.equal(prices[0].all, first);
    const ordered = rankTowns(prices, 'long');
    assert.equal(ordered[0].long, first70);
    assert.equal(ordered.filter(row => row.rank != null).length, qualified);
    assert.ok(ordered.slice(qualified).every(row => row.rank === null));
    assert.deepEqual(rankTowns(prices, 'all'), prices);
    const expected = index === 0
      ? [['all', 610, 20, 'Yishun', 118], ['long', 57, 8, 'Woodlands', 16]]
      : [['all', 307, 14, 'Jurong West', 82], ['long', 196, 8, 'Sembawang', 42]];
    for (const [basis, total, towns, top, most] of expected) {
      const byCount = rankTowns(prices, basis, true);
      const key = basis + 'Count';
      assert.equal(byCount.reduce((n, row) => n + row[key], 0), total);
      assert.deepEqual([byCount[0].town, byCount[0][key]], [top, most]);
      assert.equal(byCount.filter(row => row.rank !== null).length, towns);
      assert.ok(byCount.slice(towns).every(row => row[key] === 0 && row.rank === null));
    }
    if (index === 0) {
      assert.deepEqual(prices.slice(0, 4).map(x => x.rank), [1, 2, 2, 4]);
      assert.deepEqual(prices.slice(1, 3).map(x => [x.town, x.all]), [['Jurong East', 540000], ['Woodlands', 540000]]);
    }
  }
});

test('budget ranks allow small counts, share ties and do not reorder the source', () => {
  const rows = [0, 1, 3, 3, 2].map(longCount => ({ longCount, long: NaN }));
  assert.deepEqual(rankTowns(rows, 'long', true).map(x => x.rank), [1, 1, 3, 4, null]);
  assert.ok(rankTowns(rows, 'long').every(x => x.rank === null));
  assert.deepEqual(rows.map(x => x.longCount), [0, 1, 3, 3, 2]);
});

test('3Q 2026 resale guide quotes HDB’s final 3Q 2026 figures and release', () => {
  const html = read(Q3);
  // HDB, "3rd Quarter 2026 Public Housing Data and Upcoming Flat Supply", 23 October 2026, paras 1–2.
  const official = readTable(html, 0).rows;
  assert.deepEqual(official[0], ['Resale Price Index', '202.5', '−0.1% on 2Q 2026 (202.8)']);
  assert.deepEqual(official[1], ['Resale transactions', '7,645', '+19.5% on 2Q (6,396); +5.9% on 3Q 2025 (7,221)']);
  assert.ok(html.includes('https://www.hdb.gov.sg/hdb-pulse/news/2026/3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply'));
  assert.ok(html.includes('23 October 2026'));
  const article = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1])).find((s) => s['@type'] === 'Article');
  assert.equal(article.mainEntityOfPage, `https://joetay.com/insights/${Q3}.html`);
  assert.equal(article.datePublished, '2026-10-31');
  assert.equal(article.dateModified, '2027-01-01');
  assert.ok(html.includes(`Updated <time datetime="${article.dateModified}">Jan 1, 2027</time>`));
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

test('the October link now compares all three registration months with the 4Q medians', () => {
  const html = read(Q3);
  assert.match(html, /href="#october-early-read">see 4Q resale prices/);
  assert.match(html, /<h2 id="october-early-read">What were HDB resale prices in 4Q 2026\?/);
  const monthly = readTable(html, 5);
  assert.deepEqual(monthly.heads, ['Measure', 'Oct 2026', 'Nov 2026', 'Dec 2026', '4Q 2026']);
  assert.deepEqual(monthly.rows, [
    ['All sales', '2,166', '2,105', '2,058', '6,329'],
    ['Median, all flats', '$650,000', '$641,000', '$638,444', '$645,000'],
    ['3-room median', '$430,000', '$440,000', '$425,000', '$430,000'],
    ['4-room median', '$629,444', '$625,000', '$625,000', '$625,000'],
    ['5-room median', '$760,000', '$750,000', '$753,944', '$755,000'],
    ['Sales at $1m or more', '238', '203', '200', '641'],
  ]);
  assert.match(html, /4Q comparison uses the same dataset downloaded on <time datetime="2027-01-01">/);
  assert.doesNotMatch(html, /2,167|October and November 2026/);
});

test('4Q town prices and buyer examples match the visible answer and feed description', () => {
  const html = read(Q3);
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  const article = data.find(s => s['@type'] === 'Article');
  const faq = data.find(s => s['@type'] === 'FAQPage').mainEntity.find(q => q.name.includes('4Q 2026'));
  assert.match(faq.acceptedAnswer.text, /\$625,000 across 2,672 .*Jurong West.*\$519,000 across 140 sales.*24 towns/);
  assert.ok(html.includes(`<h3>${faq.name}</h3>\n<p>${faq.acceptedAnswer.text}</p>`));
  assert.match(html, /Geylang<\/a> at \$371,500 \(70 sales\)/);
  assert.match(html, /5-room\/.+Jurong West<\/a> had the lowest median at \$620,000 \(119 sales\).*tied for second at \$650,000/);
  assert.match(html, /45 of the 119 5-room sales.*39 had at least 60 years/);
  assert.match(html, /33 of 92 4-room flats.*28 with at least 60 years/);
  const feed = JSON.parse(fs.readFileSync(new URL('../insights/feed.json', import.meta.url), 'utf8'));
  const entry = feed.items.find(i => i.url === article.mainEntityOfPage);
  assert.match(article.description, /4Q medians from 6,329 public sales/);
  assert.equal(entry.summary, article.description);
  assert.equal(entry.content_text, article.description);
  const atom = fs.readFileSync(new URL('../insights/feed.xml', import.meta.url), 'utf8');
  assert.ok(atom.includes(`<summary type="text">${article.description}</summary>`));
});

test('the 3Q town menu reaches all 26 rows and narrow tables retain their column labels', () => {
  const html = read(Q3);
  const jumps = [...html.matchAll(/<a href="#q3-([a-z-]+)">([^<]+)<\/a>/g)];
  assert.equal(new Set(jumps.map(m => m[1])).size, 26);
  for (const [, slug, name] of jumps) {
    assert.ok(html.includes(`<a id="q3-${slug}" href="/hdb-prices/${slug}/">${name}</a>`));
  }
  const tables = [...html.matchAll(/class="table-scroll quarterly-figures" role="region" aria-label="([^"]+)" tabindex="0"[^>]*>\s*<table role="table" aria-label="\1">([\s\S]+?)<\/table>/g)];
  assert.equal(tables.length, 6);
  for (const [, label, table] of tables) {
    const headers = [...table.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)].map(m => m[1]);
    assert.ok(headers.length >= 3, label);
    const rows = [...table.split('<tbody role="rowgroup">')[1].matchAll(/<tr role="row">([\s\S]+?)<\/tr>/g)];
    assert.ok(rows.length > 0, label);
    for (const [, row] of rows) {
      assert.match(row, /<th scope="row" role="rowheader">/);
      const labels = [...row.matchAll(/<td role="cell" data-label="([^"]+)">/g)].map(m => m[1]);
      assert.deepEqual(labels, headers.slice(1), label);
    }
  }
});

test('2Q separates official volume from registered sales and includes every 4-room lease', () => {
  const html = read(Q2);
  assert.deepEqual(readTable(html, 0).rows[2].slice(0, 2), ['Resale transactions', '6,396']);
  assert.match(html, /6,183 public HDB records/);
  const types = readTable(html, 1).rows;
  const leases = readTable(html, 3).rows;
  const count = (rows) => rows.reduce((sum, row) => sum + Number(row[1].replaceAll(',', '')), 0);
  assert.equal(count(types) + 6, 6183); // five 1-room and one multi-generation sale
  assert.deepEqual(types.find(([type]) => type === '5-room').slice(1, 4), ['1,418', '$738,000', '$745,444']);
  assert.deepEqual(leases.map(row => row.slice(0, 3)), [
    ['Under 60 years', '539', '$550,000'],
    ['60 to under 80 years', '979', '$580,000'],
    ['80 years or more', '1,185', '$710,000'],
  ]);
  assert.equal(count(leases), 2703);
  assert.doesNotMatch(html, /6,185|491 flats|1,183|5,170 deals/);
});

test('2Q keeps real table headers and labels each price when the columns stack', () => {
  const html = read(Q2);
  const tables = [...html.matchAll(/<table role="table"[\s\S]*?<\/table>/g)];
  assert.equal(tables.length, 4);
  for (const [i, [table]] of tables.entries()) {
    const rows = [...table.matchAll(/<tr role="row"><th scope="row" role="rowheader">.*?<\/tr>/g)];
    const { heads, rows: data } = readTable(html, i);
    assert.equal(rows.length, data.length);
    for (const [row] of rows) {
      const labels = [...row.matchAll(/<td role="cell" data-label="([^"]+)">/g)].map(match => match[1]);
      assert.deepEqual(labels, heads.slice(1));
    }
  }
});

test('the 2Q town CSV reproduces all visible medians, price limits and sales counts', () => {
  const html = read(Q2);
  const towns = readTable(html, 2).rows;
  const file = `/assets/data/${Q2}.csv`;
  const csv = fs.readFileSync(new URL('..' + file, import.meta.url), 'utf8');
  const [header, ...rows] = csv.trim().split('\n').map(line => line.split(','));
  assert.equal(html.split(`href="${file}" download`).length - 1, 2);
  assert.equal(new Set(rows.map(row => row[0])).size, 26);
  assert.equal(rows.length, 26);
  assert.equal(towns.length, 26);
  assert.deepEqual(header.slice(8), [
    'at_least_1m', 'over_1m', 'three_room_up_to_400k', 'three_room_up_to_400k_lease_60plus',
    'four_room_up_to_550k', 'four_room_up_to_550k_lease_70plus',
  ]);
  const jumps = [...html.matchAll(/<a href="#q2-([a-z-]+)">([^<]+)<\/a>/g)];
  assert.equal(jumps.length, rows.length);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.length, header.length);
    const [, slug, name] = jumps[i];
    assert.equal(name, row[0]);
    assert.ok(html.includes(`id="q2-${slug}" href="/hdb-prices/${slug}/">${name}</a>`));
    const medians = [2, 4, 6].map(col => {
      if (Number(row[col]) < 10) {
        assert.equal(row[col + 1], '');
        return '—';
      }
      return `$${Number(row[col + 1]).toLocaleString('en-US')} (${row[col]})`;
    });
    assert.deepEqual(towns[i], [row[0], ...medians, row[8], row[1]]);
    for (const [part, total] of [[9, 8], [8, 1], [11, 10], [10, 2], [13, 12], [12, 4]]) {
      assert.ok(Number(row[part]) >= 0 && Number(row[part]) <= Number(row[total]), row[0]);
    }
  }
  const total = col => rows.reduce((sum, row) => sum + Number(row[col]), 0);
  assert.deepEqual([1, 2, 4, 6, 8, 9, 10, 11, 12, 13].map(total),
    [6183, 1489, 2703, 1418, 490, 466, 442, 21, 656, 198]);
  assert.deepEqual(rows.find(row => row[0] === 'Jurong West').slice(10), ['35', '5', '95', '26']);
  assert.deepEqual(rows.find(row => row[0] === 'Bukit Batok').slice(10, 12), ['25', '8']);
  assert.deepEqual(rows.find(row => row[0] === 'Yishun').slice(12), ['107', '12']);
  assert.match(html, /442 three-room flats sold for \$400,000 or less/);
  assert.match(html, /656 four-room flats sold for \$550,000 or less, 198/);
});

test('the 2Q answers, dataset and feeds reflect the December update without redating publication', () => {
  const html = read(Q2);
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  const article = data.find(item => item['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-09-17');
  assert.equal(article.dateModified, '2026-12-28');
  assert.ok(html.includes(`<h1 id="article-title">${article.headline}</h1>`));
  assert.ok(html.includes(`<meta name="description" content="${article.description}">`));
  const feed = name => fs.readFileSync(new URL(`../insights/feed.${name}`, import.meta.url), 'utf8');
  const json = JSON.parse(feed('json')).items.find(item => item.id === article.mainEntityOfPage);
  assert.equal(json.summary, article.description);
  assert.equal(json.content_text, article.description);
  assert.equal(json.date_modified, article.dateModified + 'T00:00:00+08:00');
  const atom = feed('xml').split('<entry>').find(entry => entry.includes(json.id));
  assert.ok(atom.includes(`<summary type="text">${article.description}</summary>`));
  assert.ok(atom.includes(`<updated>${json.date_modified}</updated>`));
  const dataset = data.find(item => item['@type'] === 'Dataset');
  assert.equal(dataset.temporalCoverage, '2026-04-01/2026-06-30');
  assert.equal(dataset.distribution[0].contentUrl, `https://joetay.com/assets/data/${Q2}.csv`);
  assert.ok(html.includes(`href="${dataset.isBasedOn}"`));
  assert.ok(html.includes(`href="${dataset.license}"`));
  const faq = data.find(item => item['@type'] === 'FAQPage').mainEntity;
  assert.equal(faq.length, 4);
  for (const item of faq) {
    assert.ok(html.includes(`<h3>${item.name}</h3>\n<p>${item.acceptedAnswer.text}</p>`));
  }
  assert.match(faq[3].acceptedAnswer.text, /466 HDB flats sold for more than \$1 million.*24 sold for exactly \$1 million.*490/);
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
  assert.equal(article.dateModified, '2027-01-01');
  assert.ok(html.includes(`Updated <time datetime="${article.dateModified}">Jan 1, 2027</time>`));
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
  assert.equal(yields.reduce((sum, row) => sum + Number(row[4]), 0), 3254);
  assert.deepEqual(yields.slice(0, 2).map(row => [row[0], row[4]]), [['Jurong West', '173'], ['Jurong East', '42']]);
  let previous = Infinity;
  for (const [town, rent, price, rate, count] of yields) {
    const gross = dollars(rent) * 12 / dollars(price) * 100;
    assert.ok(Number(count) >= 20, town);
    assert.ok(gross <= previous, town);
    previous = gross;
    assert.equal(rent, towns.find(([name]) => name === town)[2]);
    assert.equal(rate, `${gross.toFixed(1)}%`, town);
  }
});

test('rental comparisons pair each mobile figure with its heading and identify the linked period', () => {
  const html = read(RENT_Q3);
  assert.doesNotMatch(html, /rolling 12-month rental figures/);
  assert.match(html, /approval months on the town page/);
  const tables = [...html.matchAll(/<table class="resale-compare rent-towns"[^>]*role="table">([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 2);
  for (const [i, [, table]] of tables.entries()) {
    const expected = i === 0
      ? ['3-room', '4-room', '4-room, year on year', '5-room']
      : ['Median rent', 'Median resale price', 'Gross yield', 'Resale records'];
    const headings = [...table.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)];
    assert.deepEqual(headings.slice(1).map(m => m[1]), expected);
    const rows = [...table.matchAll(/<tr role="row"><th scope="row" role="rowheader">(.+?)<\/tr>/g)];
    assert.equal(rows.length, i === 0 ? 25 : 24);
    for (const [, row] of rows) {
      assert.deepEqual([...row.matchAll(/<td role="cell" data-label="([^"]+)">/g)].map(m => m[1]), expected);
      if (i === 0) assert.match(row, /href="\/hdb-prices\/[a-z-]+\/#rent"/);
    }
  }
  assert.match(html, /class="launch-skip" href="#gross-rental-yield-by-town"/);
  assert.match(html, /class="launch-skip" href="#rental-renewal"/);
});

test('the 2Q rental archive separates public records from approvals and compares like-for-like changes', () => {
  const html = read(RENT_Q2);
  const docs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, json]) => JSON.parse(json));
  const article = docs.find(doc => doc['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-09-17');
  assert.equal(article.dateModified, '2027-01-01');
  assert.match(html, /10,002<\/strong> applications.+9,424 rental records/);
  const faq = docs.find(doc => doc['@type'] === 'FAQPage');
  const answer = faq.mainEntity.find(item => item.name === 'What is the average rent for a 4-room HDB flat?').acceptedAnswer.text;
  assert.match(answer, /average monthly rent was \$3,390.+median was \$3,400 across 3,432 public/);
  assert.ok(html.includes(`<p>${answer}</p>`));
  assert.match(html, /4-room median was \$3,400 in July \(1,148 records\) and \$3,350 in August \(1,093 records\)/);
  assert.doesNotMatch(html, /across all 4-room rentals HDB approved/);
  const prices = quarter => new Map(readTable(read(quarter), 1).rows.map(([town, , price]) =>
    [town, Number(price.replace(/[$,]/g, ''))]));
  const earlier = prices(RENT_Q2);
  const later = prices(RENT_Q3);
  assert.deepEqual([...earlier.keys()], [...later.keys()]);
  assert.equal(earlier.size, 25);
  const changes = [...earlier].map(([name, price]) => [name, later.get(name) - price]);
  assert.deepEqual([1, 0, -1].map(sign => changes.filter(([, v]) => Math.sign(v) === sign).length), [14, 9, 2]);
  assert.deepEqual(changes.filter(([, change]) => change === Math.max(...changes.map(row => row[1]))),
    [['Central Area', 200], ['Clementi', 200]]);
  assert.match(html, /rose in 14 of the same 25 towns, stayed flat in nine and fell in two/);
  const yields = readTable(html, 2).rows;
  assert.equal(yields.length, 24);
  assert.equal(yields.reduce((sum, row) => sum + Number(row[4]), 0), 2684);
  for (const [town, , resale, gross, count] of yields) {
    assert.ok(Number(count) >= 20, town);
    assert.equal(gross, `${(earlier.get(town) * 12 / Number(resale.replace(/[$,]/g, '')) * 100).toFixed(1)}%`, town);
  }
  assert.equal(html.match(/href="\/hdb-prices\/[a-z-]+\/#rent"/g).length, 25);
  assert.equal(html.match(/role="cell" data-label=/g).length, 196);
});

test('rental guides, cards and feeds state the coverage of HDB rent and yield comparisons', () => {
  const page = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const index = page('insights/index.html');
  const feed = JSON.parse(page('insights/feed.json'));
  const atom = page('insights/feed.xml');
  for (const slug of [RENT_Q2, RENT_Q3]) {
    const item = feed.items.find(entry => entry.url.endsWith(`/${slug}.html`));
    assert.match(item.summary, /25 towns and 4-room gross yields in 24/);
    assert.equal(item.content_text, item.summary);
    assert.ok(index.includes(`<p>${item.summary}</p>`) && atom.includes(item.summary));
    assert.doesNotMatch(read(slug), /(?:rents|yields) for every town/);
  }
  for (const [path, section] of [
    ['rent/index.html', 'hdb-median-rents-by-town'],
    ['insights/renting-out-hdb-condo-singapore.html', 'hdb-median-rents-by-town'],
    ['sell/guide/index.html', 'gross-rental-yield-by-town'],
  ]) {
    const html = page(path);
    assert.ok(html.includes(`href="/insights/${RENT_Q3}.html#${section}"`), path);
    assert.ok(read(RENT_Q3).includes(`id="${section}"`));
    assert.doesNotMatch(html, /rents? for every town/);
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
