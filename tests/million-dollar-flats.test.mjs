import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MILLION_CSV, MILLION_PATH, buyerStampDuty, millionBody, millionCopy, millionCsv, millionSchema, millionStats, millionTownNote } from '../scripts/lib/million-dollar-flats.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const html = read(MILLION_PATH.slice(1));
const csv = read(MILLION_CSV.slice(1)).trim().split('\n').slice(1).map((line) => line.split(','));
const num = (s) => Number(s.replace(/[$,%]/g, ''));
const rowsOf = (label) => {
  const body = html.match(new RegExp(`aria-label="${label}">[\\s\\S]*?<tbody role="rowgroup">([\\s\\S]*?)</tbody>`))[1];
  return [...body.matchAll(/<tr role="row">(.*?)<\/tr>/g)].map(([, cells]) => [...cells.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')));
};

test('each value keeps its column label when price tables reflow on a narrow screen', () => {
  const guides = [html, ...['2-room', '3-room', '4-room', '5-room', 'executive']
    .map(type => read(`hdb-prices/${type}-flat-prices.html`))];
  for (const guide of guides) {
    const tables = [...guide.matchAll(/<div class="tbl md-table"><table class="mini" role="table" aria-label="([^"]+)"(?: data-[a-z-]+="[^"]*")*>([\s\S]*?)<\/table>/g)];
    assert.ok(tables.length >= 7);
    assert.equal(tables.length, guide.split('class="tbl md-table"').length - 1);
    assert.ok(guide.includes('@container prices') && guide.includes('content:attr(data-label)'));
    for (const [, name, table] of tables) {
      const headers = [...table.matchAll(/<th scope="col" role="columnheader"[^>]*>([^<]+)<\/th>/g)].map(m => m[1]);
      assert.ok(headers.length >= 3, name);
      const body = table.split('<tbody role="rowgroup">')[1];
      const rows = body.match(/<tr role="row"(?: data-[a-z-]+="[^"]*")*>.*?<\/tr>/g);
      assert.ok(rows.length > 0, name);
      assert.equal(rows.length, body.split('<tr ').length - 1, name);
      for (const row of rows) {
        const labels = [...row.matchAll(/<td[^>]*role="cell" data-label="([^"]+)">/g)].map(m => m[1]);
        assert.deepEqual(labels, headers, name);
      }
    }
  }
});
const [, total, all] = html.match(/<p class="lede">([\d,]+) HDB resale flats sold for \$1 million or more .*? of the ([\d,]+) resale flats sold/);
const sum = (rows, i) => rows.reduce((n, r) => n + num(r[i]), 0);

test('every breakdown on the page adds up to the total in the first sentence', () => {
  const tables = {
    town: rowsOf('Resale flats sold for \\$1 million or more, by town'),
    type: rowsOf('Resale flats sold for \\$1 million or more, by flat type'),
    floor: rowsOf('Share of resale flats sold for \\$1 million or more, by floor'),
    lease: rowsOf('Share of resale flats sold for \\$1 million or more, by remaining lease'),
    month: rowsOf('Resale flats sold for \\$1 million or more, by month'),
  };
  for (const [name, rows] of Object.entries(tables)) assert.equal(sum(rows, 1), num(total), name);
  for (const name of ['floor', 'lease', 'month']) {
    assert.equal(sum(tables[name], 2), num(all), name);
    for (const [label, part, whole, share] of tables[name]) assert.equal(share, `${((num(part) / num(whole)) * 100).toFixed(1)}%`, label);
  }
  assert.equal(tables.month.length, 12);
  assert.deepEqual(tables.town.map((r) => num(r[1])), tables.town.map((r) => num(r[1])).sort((a, b) => b - a));
});

test('the town download holds all 26 towns and matches each town page’s sales', () => {
  assert.equal(csv.length, 26);
  const nav = html.split('aria-label="Million-dollar sales by town">')[1].split('</nav>')[0];
  const names = [...nav.matchAll(/<a href="#town-[^"]+">(.+?)<\/a>/g)].map(m => m[1].replace('<wbr>', ''));
  assert.deepEqual(names, csv.map(row => row[0]).sort((a, b) => a.localeCompare(b)));
  assert.equal(csv.reduce((n, r) => n + Number(r[3]), 0), num(total));
  assert.equal(csv.reduce((n, r) => n + Number(r[4]), 0), num(all));
  const shown = new Map(rowsOf('Resale flats sold for \\$1 million or more, by town').map((r) => [r[0], r]));
  for (const [town, , , million, sales, share, highest] of csv) {
    const dir = town.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const label = town.replace('/', '/<wbr>');
    assert.equal(html.split(`href="#town-${dir}"`).length, 2, town);
    assert.equal(html.split(`id="town-${dir}"`).length, 2, town);
    assert.ok(html.includes(`<a id="town-${dir}" href="/hdb-prices/${dir}/">${label}</a>`), town);
    assert.match(read(`hdb-prices/${dir}/index.html`), new RegExp(`\\(${Number(sales).toLocaleString('en-SG')} sales`), town);
    if (Number(million)) {
      const [, count, rank, percentage, price] = shown.get(town);
      assert.deepEqual([count, percentage, price].map(num), [Number(million), Number(share), Number(highest)], town);
      const position = 1 + csv.filter(r => Number(r[3]) > Number(million)).length;
      const joint = csv.some(r => r[0] !== town && r[3] === million);
      assert.equal(rank, (joint ? 'Joint ' : '') + position, town);
    } else assert.ok(!shown.has(town) && Number(highest) < 1e6, town);
  }
});

test('town pages link standout sales counts, local shares and zero sales to the matching evidence', () => {
  const fmt = (n) => Number(n).toLocaleString('en-SG');
  for (const [town, , , million, sales, share, highest] of csv) {
    const dir = town.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const source = read(`hdb-prices/${dir}/index.html`);
    const position = 1 + csv.filter(r => Number(r[3]) > Number(million)).length;
    const bestShare = csv.every(r => Number(r[3]) * sales <= million * Number(r[4]));
    const notes = source.split('\n').filter(line => line.includes(`href="${MILLION_PATH}#town-`));
    assert.equal(notes.length, Number(!Number(million) || position <= 5 || bestShare), town);
    if (!notes.length) continue;
    const [note] = notes;
    assert.ok(note.includes(`href="${MILLION_PATH}#town-${dir}"`), town);
    assert.ok(note.includes(town) && note.includes(fmt(sales)), town);
    if (!Number(million)) {
      assert.ok(note.includes('None of') && note.includes(`The highest was $${fmt(highest)}`), town);
      assert.doesNotMatch(note, /ranked|tied for/);
      continue;
    }
    assert.ok(note.includes(`${fmt(million)} (${Number(share).toFixed(1)}%) reached $1 million`), town);
    if (position > 5) assert.match(note, /highest share of local HDB resales/);
    else {
      const tied = csv.some(r => r[0] !== town && r[3] === million);
      const place = ['first', 'second', 'third', 'fourth', 'fifth'][position - 1];
      assert.ok(note.includes(`${tied ? 'tied for' : 'ranked'} ${place} by number of million-dollar HDB sales`), town);
    }
  }
});

test('town notes keep all ties and compare exact shares even when rounded percentages match', () => {
  const towns = [11, 10, 9, 8, 7, 7, 6, 5, 4].map((million, i) => ({
    slug: `t${i}`, town: `Town ${i}`, million, n: [3000, 3000, 3000, 3000, 3000, 3000, 600, 500, 401][i],
  }));
  const note = (dir) => millionTownNote({ towns, from: '2025-03', to: '2026-02' }, dir, String);
  for (const dir of ['t4', 't5']) assert.match(note(dir), /Mar 2025 to Feb 2026.*tied for fifth/);
  for (const dir of ['t6', 't7']) assert.match(note(dir), /tied for the highest share.*1\.0%/);
  assert.equal(note('t8'), '');
  assert.equal(note('unknown'), '');
});

test('the top five include all towns tied at the cutoff and separate volume from local share', () => {
  const window12 = ['2026-12', '2026-11'];
  const all = [];
  function add(town, sold, total) {
    for (let i = 0; i < total; i++) all.push({
      town, month: '2026-12', street_name: town + ' ST 1', block: '1', flat_type: '4 ROOM',
      floor_area_sqm: '100', storey_range: '07 TO 09', remaining_lease: '65 years',
      resale_price: i < sold ? '1000000' : '900000',
    });
  }
  add('BEDOK', 8, 20);
  add('BISHAN', 7, 10);
  add('GEYLANG', 6, 12);
  add('HOUGANG', 5, 12);
  add('YISHUN', 4, 8);
  add('PUNGGOL', 4, 9);
  add('SENGKANG', 3, 10);
  const compute = () => millionStats({ all, window12, prior12: [] });
  const body = millionBody(compute(), String);
  assert.match(body, /Bedok led with 8 sales/);
  assert.match(body, /Yishun and Punggol tied for fifth with 4 sales each/);
  assert.match(body, /34 of 37 million-dollar sales \(91\.9%\)/);
  assert.match(body, /Bishan \(7 of 10\).*70\.0%/);
  assert.equal(body.split('data-label="Rank">Joint 5<').length - 1, 2);
  assert.match(body, /data-label="Rank">7</);
  add('TAMPINES', 8, 16);
  const st = compute();
  const answer = millionSchema({ st, canonical: 'x', dateModified: '2027-01-01', DATASET: 'd' })[1].mainEntity[1].acceptedAnswer.text;
  assert.match(answer, /Bedok and Tampines tied for first with 8 sales each/);
  assert.ok(millionBody(st, String).includes(answer));
  assert.doesNotMatch(millionBody(st, String), /tied for fifth/);
});

test('streets and individual sales retain every match at rank ten', () => {
  const all = Array.from({ length: 12 }, (_, i) => Array.from({ length: i < 9 ? 3 : i < 11 ? 2 : 1 }, (_, j) => ({
    town: 'BEDOK', month: '2026-12', street_name: 'BEDOK ST ' + (i + 1), block: String(i + 1),
    flat_type: '4 ROOM', floor_area_sqm: '100', storey_range: '04 TO 06', remaining_lease: '70 years',
    resale_price: j === 0 && i < 11 ? String(i < 9 ? 1200000 + i : 1100000) : '1000000',
  }))).flat();
  const st = millionStats({ all, window12: ['2026-12', '2026-11'], prior12: [] });
  assert.equal(st.streets.length, 11);
  assert.deepEqual(st.streets.slice(-2).map(s => s.n), [2, 2]);
  assert.equal(st.top.length, 11);
  assert.deepEqual(st.top.slice(-2).map(r => r.resale_price), ['1100000', '1100000']);
});

test('the page keeps its limits, contact routes and links', () => {
  assert.match(html, new RegExp(`<link rel="canonical" href="https://joetay\\.com${MILLION_PATH}">`));
  assert.ok(html.match(/<title>(.*?)<\/title>/)[1].length <= 60);
  assert.ok(html.match(/<meta name="description" content="(.*?)"/)[1].length <= 155);
  assert.match(html, /One high sale nearby does not set your price/);
  for (const href of ['/neighbour-prices/', '/valuation.html', '/stamp-duty-calculator/', '/calculator/', MILLION_CSV]) assert.ok(html.includes(`href="${href}"`), href);
  assert.match(html, /data-cta-location="million_dollar_flats" data-lead-type="valuation"/);
  assert.ok(read('sitemap.xml').includes(`<loc>https://joetay.com${MILLION_PATH}</loc>`));
  for (const page of ['hdb-prices/index.html', 'insights/hdb-resale-prices-3q-2026-by-town.html', 'insights/hdb-resale-price-changes-by-town-2026.html']) {
    assert.ok(read(page).includes(`href="${MILLION_PATH}"`), page);
  }
  // The questions in the markup must be answered in the visible text.
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])['@graph'] || []).find((n) => n['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 5);
  for (const q of faq.mainEntity) assert.ok(html.includes(`<summary>${q.name}</summary><p>${q.acceptedAnswer.text}</p>`), q.name);
});

// IRAS, Buyer's Stamp Duty for residential property from 15 Feb 2023.
test('Buyer’s Stamp Duty follows the residential bands', () => {
  for (const [price, duty] of [[180_000, 1_800], [360_000, 5_400], [1_000_000, 24_600], [1_500_000, 44_600], [3_000_000, 119_600], [4_000_000, 179_600]]) assert.equal(buyerStampDuty(price), duty);
  assert.match(html, /Buyer’s Stamp Duty on a \$1 million home is \$24,600/);
});

test('$1,000,000 counts, $999,999 does not, and the wording follows the data', () => {
  const window12 = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, '0')}`);
  const prior12 = window12.map((m) => m.replace('2026', '2025'));
  const sale = (extra) => ({ month: '2026-12', town: 'YISHUN', flat_type: '4 ROOM', block: '1', street_name: 'YISHUN AVE 1', storey_range: '04 TO 06', floor_area_sqm: '90', flat_model: 'Model A', remaining_lease: '70 years', resale_price: '999999', ...extra });
  const rows = [
    sale({}), sale({ month: '2026-11' }), sale({ resale_price: '1000000' }), sale({ month: '2025-12', resale_price: '2000000' }),
    sale({ town: 'BEDOK', flat_type: '3 ROOM', flat_model: 'Terrace', resale_price: '1100000', storey_range: '01 TO 03' }),
    sale({ town: 'BEDOK', storey_range: '25 TO 27', remaining_lease: '95 years' }), sale({ town: 'PUNGGOL' }),
  ];
  const st = millionStats({ all: rows, window12, prior12 });
  assert.deepEqual([st.million, st.n, st.prior.million, st.prior.n], [2, 6, 1, 1]);
  assert.match(millionCopy(st).lede, /^2 HDB resale flats .* That is 33\.3% of the 6 /);
  const body = millionBody(st, String);
  assert.match(body, /The 3-room sale was an HDB terrace house/);
  assert.match(body, /Towns with no sales at \$1 million or more[\s\S]*?<a id="town-punggol" href="\/hdb-prices\/punggol\/">Punggol<\/a> <span>Highest sale \$999,999<\/span>/);
  assert.match(body, /median 95 years of lease left against 70/);
  assert.match(millionSchema({ st, canonical: 'x', dateModified: '2026-12-29', DATASET: 'd' })[1].mainEntity[3].acceptedAnswer.text, /^Yes\. 1 did from .* or 20\.0% of the 5 4-room/);
  assert.equal(millionCsv(st, { sourceUrl: 'https://x', licence: 'y' }).trim().split('\n').length, 4);
  assert.throws(() => millionStats({ all: [sale({})], window12, prior12 }), /no sales/);
});
