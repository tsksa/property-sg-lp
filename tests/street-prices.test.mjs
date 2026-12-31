import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { STREET_PAGES, streetBody, streetCopy, streetPath, streetSchema, streetStats } from '../scripts/lib/street-prices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const num = (s) => Number(s.replace(/[$,]/g, ''));
const strip = (s) => s.replace(/<br>.*/, '').replace(/<[^>]+>/g, '').trim();
const rowsOf = (html, label) => {
  const body = html.split(`aria-label="${label}">`)[1].split('<tbody')[1].split('</tbody>')[0];
  return [...body.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(([, cells]) => [...cells.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => strip(m[1])));
};
const sum = (rows, i) => rows.reduce((n, r) => n + num(r[i]), 0);
const esc = (v) => String(v).replaceAll('&', '&amp;');

for (const page of STREET_PAGES) {
  const file = page.path.slice(1);
  const html = read(file);
  const total = num(html.match(/<p class="lede">[^<]*?([\d,]+) resale flats sold/)[1]);

  test(`${page.name}: every table adds up to the number of sales in the introduction`, () => {
    const types = rowsOf(html, `${page.area} HDB resale prices by flat type`);
    assert.equal(sum(types, 3), total);
    const streets = rowsOf(html, `${page.area} HDB resale prices by street`);
    assert.equal(sum(streets, streets[0].length - 1), total);
    let blocks = 0;
    for (const [name, ...cells] of streets) {
      const rows = rowsOf(html, `${name} HDB sales by block`);
      assert.equal(sum(rows, 1), num(cells.at(-1)), name);
      blocks += rows.length;
    }
    assert.ok(html.includes(`<p>${blocks} blocks had at least one sale`));
    const main = [...types].sort((a, b) => num(b[3]) - num(a[3]))[0];
    for (const [label, col] of [['remaining lease', 2], ['floor', 3]]) {
      assert.equal(sum(rowsOf(html, `${page.area} ${main[0]} prices by ${label}`), col), num(main[3]), label);
    }
    for (const [type, price, , n] of types) assert.equal(price === '–', num(n) < 10, type);
  });

  test(`${page.name}: the page says these are past sales, not listings`, () => {
    assert.match(html, /This page shows prices of flats already sold, not flats on the market today/);
    assert.match(html, /<summary>Are these [^<]+ flats for sale now\?<\/summary><p>No\. /);
    assert.doesNotMatch(html, /town-wide/);
  });

  test(`${page.name}: search details, links and the price check form are in place`, () => {
    const title = html.match(/<title>(.*?)<\/title>/)[1];
    const desc = html.match(/<meta name="description" content="(.*?)"/)[1];
    assert.ok(title.length <= 60 && title.startsWith(`${page.name} HDB Resale Prices`), title);
    assert.ok(desc.length <= 158, desc);
    assert.ok(html.includes(`<link rel="canonical" href="https://joetay.com${page.path}">`));
    assert.ok(read('sitemap.xml').includes(`<loc>https://joetay.com${page.path}</loc>`));
    assert.ok(read('llms.txt').includes(`https://joetay.com${page.path}`));
    const town = page.town.toLowerCase().replace(/ /g, '-');
    assert.ok(read('hdb-prices/index.html').includes(`href="${page.path}"`));
    assert.ok(read(`hdb-prices/${town}/index.html`).includes(`href="${page.path}#street-`));
    assert.equal(html.split(`id="estateLeadForm" class="est-lead" data-town="${page.area}"`).length, 2);
    assert.match(html, /<script src="\/js\/estate-lead\.js/);
    for (const [, href] of html.matchAll(/href="(\/hdb-prices\/[^"#]*)/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, href.endsWith('/') ? `${href}index.html` : href)), href);
    }
  });

  test(`${page.name}: town prices lead to the same street, then to its own block list`, () => {
    assert.ok(html.indexOf('id="by-block"') < html.indexOf('class="est-sell"'), 'the checklist loads below the street and block targets');
    const nav = html.split('<nav class="street-links"')[1].split('</nav>')[0];
    for (const id of ['by-street', 'by-block', 'est-sell-h']) {
      assert.ok(nav.includes(`href="#${id}"`));
      assert.equal(html.split(`id="${id}"`).length, 2);
    }
    const town = read(`hdb-prices/${page.town.toLowerCase().replace(/ /g, '-')}/index.html`);
    const links = [...town.matchAll(/href="([^"]+)"\s*>([^<]+)<\/a>/g)].filter(([, path]) => path.startsWith(page.path));
    assert.ok(links.length > 0);
    for (const [, path, text] of links) {
      const name = text.replace(/\bRd\b/, 'Road').replace(/\bCres\b/, 'Crescent').replace(/\bSt\b/, 'Street');
      const id = name.toLowerCase().replace(/ /g, '-');
      assert.equal(path, `${page.path}#street-${id}`);
    }
    const streets = rowsOf(html, `${page.area} HDB resale prices by street`);
    for (const [street] of streets) {
      const id = street.toLowerCase().replace(/ /g, '-');
      assert.equal(html.split(`id="street-${id}"`).length, 2);
      assert.ok(html.includes(`id="street-${id}" href="#blocks-${id}" aria-label="${street} blocks and latest sales">${street}</a>`));
      assert.equal(html.split(`id="blocks-${id}"`).length, 2);
      assert.ok(html.includes(`<summary id="blocks-${id}">${street} · `));
    }
    const body = html.split('<section id="by-street">')[1].split('</section>')[0];
    const prices = [...body.matchAll(/data-label="\d-room">([^<]+)<br><span class="md-note">([\d,]+) sales?<\/span>/g)];
    assert.equal(prices.length, streets.length * (streets[0].length - 2));
    for (const [, price, count] of prices) assert.equal(price === '–', num(count) < 10);
  });

  test(`${page.name}: the visible answers match the structured data`, () => {
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flatMap((s) => s['@graph'] || s);
    const faq = schemas.find((s) => s['@type'] === 'FAQPage');
    const text = html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'");
    assert.equal(faq.mainEntity.length, 4);
    for (const q of faq.mainEntity) assert.ok(text.includes(q.name) && text.includes(q.acceptedAnswer.text), q.name);
  });
}

const window12 = ['2026-11', '2026-10'];
const prior12 = ['2025-11', '2025-10'];
const page = { town: 'BEDOK', match: /^BEDOK RESERVOIR /, area: 'Bedok Reservoir', name: 'Bedok Reservoir Road', path: '/x.html' };
const sale = (extra = {}) => ({
  town: 'BEDOK', street_name: 'BEDOK RESERVOIR RD', block: '701', flat_type: '4 ROOM', month: '2026-11', resale_price: '500000',
  floor_area_sqm: '92', storey_range: '04 TO 06', remaining_lease: '58 years 01 month', lease_commence_date: '1985', ...extra,
});
const many = (n, extra) => Array.from({ length: n }, () => sale(extra));
const build = (all) => {
  const st = streetStats({ all, window12, prior12, page });
  return { st, copy: streetCopy(st), body: streetBody({ st, sellerBlock: '', detailPaths: ['/hdb-prices/bedok/4-room/'], esc }), schema: streetSchema({ st, canonical: 'https://joetay.com/x.html', dateModified: '2026-12-31', DATASET: 'd' }) };
};

test('only the named streets in the right town and months are counted', () => {
  const { st } = build([...many(60), sale({ street_name: 'BEDOK NTH RD' }), sale({ town: 'PUNGGOL' }), sale({ month: '2026-12' })]);
  assert.equal(st.n, 60);
  assert.equal(streetPath('BEDOK', 'BEDOK RESERVOIR VIEW'), '/hdb-prices/bedok-reservoir-road-hdb-prices.html#street-bedok-reservoir-view');
  assert.equal(streetPath('BEDOK', 'BEDOK NTH RD'), '');
  assert.equal(streetPath('PUNGGOL', 'SENJA RD'), '');
});

test('the named street shows its own median when neighbouring streets change it', () => {
  const view = { street_name: 'BEDOK RESERVOIR VIEW', resale_price: '800000', remaining_lease: '73 years', block: '760' };
  const { copy, schema } = build([...many(30), ...many(40, view)]);
  const answer = '4-room flats on Bedok Reservoir Road sold for a median $500,000 from Oct 2026 to Nov 2026 (30 sales).';
  assert.equal(copy.lede, `${answer} In total, 70 resale flats sold on Bedok Reservoir View and Bedok Reservoir Road. The 4-room median across these streets was $800,000.`);
  assert.ok(copy.desc.startsWith(answer));
  assert.match(schema[1].mainEntity[0].acceptedAnswer.text, /On Bedok Reservoir Road alone, it was \$500,000/);
  assert.doesNotMatch(build(many(60)).copy.lede, /alone/);
});

test('the area median stays labelled when a named street has fewer than ten sales', () => {
  const view = { street_name: 'BEDOK RESERVOIR VIEW', resale_price: '800000' };
  const { copy, body } = build([...many(9), ...many(50, view)]);
  assert.match(copy.desc, /59 HDB flats sold in Bedok Reservoir in/);
  assert.doesNotMatch(copy.desc + copy.lede, /on Bedok Reservoir Road sold|\$500,000/);
  assert.match(body, /–<br><span class="md-note">9 sales<\/span>/);
  const exact = build([...many(10), ...many(50, view)]);
  assert.ok(exact.copy.desc.includes('median $500,000 from Oct 2026 to Nov 2026 (10 sales)'));
  assert.match(exact.body, /\$500,000<br><span class="md-note">10 sales<\/span>/);
});

test('small samples show a dash and are left out of the sentences', () => {
  const { body, schema } = build([...many(60), ...many(9, { flat_type: '5 ROOM', resale_price: '900000', remaining_lease: '85 years', storey_range: '25 TO 27' })]);
  assert.deepEqual(rowsOf(body, 'Bedok Reservoir HDB resale prices by flat type')[1], ['5-room', '–', '–', '9']);
  assert.doesNotMatch(schema[1].mainEntity[0].acceptedAnswer.text, /5-room/);
  assert.match(body, /similar lease, so compare size, floor and block first/);
  assert.match(body, /A dash means fewer than 10 sales/);
  assert.doesNotMatch(body, /id="year-before"/);
  assert.match(body, /href="\/hdb-prices\/bedok\/4-room\/"/);
});

test('the floor note says when the higher flats were also newer', () => {
  const high = { storey_range: '13 TO 15', resale_price: '700000', remaining_lease: '73 years' };
  assert.match(build([...many(40), ...many(20, high)]).body, /floors 13 to 24 sold for a median \$700,000, against \$500,000 on floors 1 to 6\. The higher flats also had more lease left, with a median 73 years against 58/);
  assert.doesNotMatch(build([...many(40), ...many(20, { ...high, remaining_lease: '59 years' })]).body, /so floor is not the only difference/);
});

test('a street with too few sales stops the build instead of publishing a thin page', () => {
  assert.throws(() => build(many(49)), /too few sales for the Bedok Reservoir Road page \(49\)/);
});
