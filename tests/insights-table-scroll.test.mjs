import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const pages = ['insights/', 'zh/insights/'].flatMap(dir =>
  fs.readdirSync(new URL(dir, root)).filter(f => f.endsWith('.html')).map(f => dir + f));

// A table with four or more columns is wider than a 375px phone and, unwrapped,
// makes the whole article scroll sideways (seen on the mega-launches and EC
// articles). Such tables must sit in their own horizontal scroll region.
const WRAPPER = /<div (?:class="[^"]*\b(?:table-scroll|table-wrap|decision-table-wrap)\b[^"]*"|[^>]*style="[^"]*overflow-x:\s*auto)[^>]*>\s*$/;

function firstRowColumns(table) {
  const row = (table.match(/<tr[\s\S]*?<\/tr>/) || [''])[0];
  return (row.match(/<t[hd][\s>]/g) || []).length;
}

test('the insights index fits a single guide card inside a narrow phone', () => {
  const css = fs.readFileSync(new URL('insights/blog.css', root), 'utf8');
  assert.match(css, /\.blog-grid\{[^}]*grid-template-columns:repeat\(auto-fit,minmax\(min\(320px,100%\),1fr\)\)/);
});

test('English guide headings keep relative type and allow room for long words on phones', () => {
  const css = fs.readFileSync(new URL('insights/blog.css', root), 'utf8');
  const tools = fs.readFileSync(new URL('assets/decision-tools.css', root), 'utf8');
  const mobile = css.match(/@media screen and \(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1];
  assert.ok(mobile);
  for (const selector of ['.article:lang(en) h1', '.article-body:lang(en) h2', '.blog-card:lang(en) h2', '.article-cta:lang(en) h3']) {
    const rule = mobile.split(selector + '{')[1]?.split('}')[0];
    assert.match(rule, /font-size:clamp\(1\.\d+rem,[.\d]+rem \+ [.\d]+vw,/, selector);
  }
  assert.match(mobile, /var\(--guide-title-size,1\.9rem\)/);
  assert.match(css, /\.article:has\(\.seller-jumps\) h1\{--guide-title-size:clamp\(/);
  assert.match(tools, /\.commission-guide h1\{--guide-title-size:1\.75rem;/);
});

test('insights tables with four or more columns scroll inside their own region', () => {
  const unwrapped = [];
  for (const page of pages) {
    const html = fs.readFileSync(new URL(page, root), 'utf8');
    for (const match of html.matchAll(/<table[\s\S]*?<\/table>/g)) {
      if (firstRowColumns(match[0]) < 4) continue;
      const before = html.slice(Math.max(0, match.index - 400), match.index);
      if (!WRAPPER.test(before)) unwrapped.push(`${page}: ${match[0].slice(0, 80)}`);
    }
  }
  assert.deepEqual(unwrapped, []);
});

test('the mega-launches and English/Chinese EC articles use focusable, labelled scroll regions', () => {
  for (const page of ['insights/singapore-mega-launches-2027.html', 'insights/ec-vs-private-condo-2027.html', 'zh/insights/ec-vs-private-condo-2027.html']) {
    const html = fs.readFileSync(new URL(page, root), 'utf8');
    const tables = html.match(/<table\b/g).length;
    const regions = html.match(/<div class="table-scroll(?: guide-data cols-3)?" role="region" aria-label="[^"]+" tabindex="0" style="overflow-x:auto">\s*<table\b/g) || [];
    assert.equal(regions.length, tables, page);
  }
});

test('Chinese EC scroll regions keep the table names in the page language', () => {
  const html = fs.readFileSync(new URL('zh/insights/ec-vs-private-condo-2027.html', root), 'utf8');
  const regions = [...html.matchAll(/<div class="table-scroll" role="region" aria-label="([^"]+)" tabindex="0" style="overflow-x:auto">\s*<table aria-label="([^"]+)"/g)];
  assert.equal(regions.length, 3);
  for (const [, regionName, tableName] of regions) {
    assert.equal(regionName, tableName);
    assert.match(regionName, /[\u3400-\u9fff]/, 'scroll region needs a Chinese accessible name');
  }
});

test('launch and EC rows use their real column headings on phones', () => {
  for (const [page, count] of [
    ['insights/new-condo-launches-2026-2027-calendar.html', 2],
    ['insights/ec-vs-private-condo-2027.html', 3],
    ['zh/insights/ec-vs-private-condo-2027.html', 3],
    ['zh/new-launches/index.html', 4],
  ]) {
    const html = fs.readFileSync(new URL(page, root), 'utf8');
    const tables = [...html.matchAll(/<table [^>]*class="launch-rows[^"]*" role="table">([\s\S]*?)<\/table>/g)];
    assert.equal(tables.length, count, page);
    for (const [, table] of tables) {
      const heads = [...table.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)].map(m => m[1]);
      assert.ok(heads.length >= 3, page);
      assert.match(table, /<thead role="rowgroup"><tr role="row">/);
      const body = table.split('<tbody role="rowgroup">')[1];
      const rows = [...body.matchAll(/<tr role="row">([\s\S]*?)<\/tr>/g)];
      assert.ok(rows.length && rows.length === body.split('</tr>').length - 1, page);
      for (const [, row] of rows) {
        const cells = [...row.matchAll(/<th scope="row" role="rowheader">|<td role="cell" data-label="([^"]+)">/g)];
        assert.equal(cells.filter(c => !c[1]).length, 1, page);
        assert.equal(cells.length, heads.length, page);
        for (const [i, cell] of cells.entries()) {
          if (cell[1]) assert.equal(cell[1], heads[i], page);
          else assert.match(heads[i], /^(Project|Site|Rule|Benchmark|项目|地段|规则|基准)$/);
        }
      }
    }
    const skips = [...html.matchAll(/<a class="launch-skip" href="#([^"]+)">([^<]+)<\/a>/g)];
    assert.equal(skips.length, 2, page);
    for (const link of skips) {
      assert.ok(html.indexOf('<h2 id="' + link[1] + '">', link.index) > link.index, link[1]);
      assert.match(link[2], page.startsWith('zh/') ? /跳至/ : /Skip to/);
    }
  }
});

test('phone layouts retain the guide table, its headings and one labelled cell per column', () => {
  const expected = new Map([
    ['insights/enhanced-cpf-housing-grant-singapore.html', 1],
    ['insights/hdb-downpayment-cash-cpf-grants.html', 1],
    ['insights/hdb-income-ceiling-2026-ndr-changes.html', 1],
    ['insights/hdb-loan-eligibility-singapore.html', 1],
    ['insights/hdb-intent-to-sell.html', 2],
    ['insights/hdb-legal-fees-for-sellers.html', 4],
    ['insights/hdb-loan-vs-bank-loan-singapore.html', 3],
    ['insights/hdb-resale-grants-singapore.html', 1],
    ['insights/hdb-sale-proceeds-when-you-get-the-money.html', 2],
    ['insights/hdb-temporary-extension-of-stay-sellers.html', 2],
    ['insights/hdb-valuation-explained.html', 1],
    ['insights/how-to-sell-condo-singapore.html', 2],
    ['insights/msr-vs-tdsr-singapore.html', 1],
    ['insights/property-agent-commission-singapore.html', 2],
    ['insights/q3-2026-ura-private-home-prices.html', 1],
    ['insights/renting-out-hdb-condo-singapore.html', 2],
    ['insights/sell-hdb-first-or-buy-condo-first.html', 2],
    ['insights/seller-stamp-duty-singapore.html', 1],
    ['insights/selling-hdb-after-mop-singapore.html', 1],
    ['insights/singapore-mega-launches-2027.html', 2],
    ['insights/use-cpf-buy-hdb-flat-singapore.html', 3],
    ['zh/insights/hdb-valuation-explained.html', 1],
  ]);
  for (const page of pages) {
    const html = fs.readFileSync(new URL(page, root), 'utf8');
    const tables = [...html.matchAll(/<div class="[^"]*\bguide-data cols-(\d)"[^>]*>\s*<table([^>]*)>([\s\S]*?)<\/table>/g)];
    if (expected.has(page)) {
      assert.equal(tables.length, expected.get(page), page);
      expected.delete(page);
    }
    for (const [, width, attrs, table] of tables) {
      assert.match(attrs, / role="table"/, page);
      if (!attrs.includes('aria-label="')) assert.match(table, /<caption>[^<]+<\/caption>/, page);
      const [head, body] = table.split('<tbody role="rowgroup">');
      assert.match(head, /<thead role="rowgroup">\s*<tr role="row">/, page);
      const labels = [...head.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)].map(m => m[1]);
      assert.equal(labels.length, Number(width), page);
      const rows = [...body.matchAll(/<tr role="row">([\s\S]*?)<\/tr>/g)];
      assert.ok(rows.length > 0, page);
      assert.equal(rows.length, body.split('</tr>').length - 1, page);
      for (const [, row] of rows) {
        const cells = [...row.matchAll(/<(?:th scope="row" role="rowheader"|td role="cell") data-label="([^"]+)">/g)];
        assert.deepEqual(cells.map(m => m[1]), labels, page);
        assert.equal(row.split(/<\/t[hd]>/).length - 1, labels.length, page);
      }
    }
  }
  assert.deepEqual([...expected.keys()], []);
});

test('the upgrade options keep the full column labels and inline link when reflowed', () => {
  const html = fs.readFileSync(new URL('insights/sell-hdb-first-or-buy-condo-first.html', root), 'utf8');
  const table = html.match(/<table class="order-compare" role="table">([\s\S]*?)<\/table>/)[1];
  const labels = [...table.matchAll(/<th scope="col" role="columnheader">([^<]+)<\/th>/g)].map(m => m[1]);
  assert.deepEqual(labels, ['Order', 'Money you need', 'What can go wrong']);
  const rows = [...table.split('<tbody role="rowgroup">')[1].matchAll(/<tr role="row">([\s\S]*?)<\/tr>/g)];
  assert.equal(rows.length, 3);
  for (const [, row] of rows) {
    assert.deepEqual([...row.matchAll(/data-label="([^"]+)"/g)].map(m => m[1]), labels);
  }
  assert.match(rows[0][1], /<a href="\/rent\/">somewhere to rent<\/a>/);
});

test('stacked guide values override narrow SSD headings and numeric alignment', () => {
  const css = fs.readFileSync(new URL('insights/blog.css', root), 'utf8');
  const cells = css.match(/\.article-body \.guide-data table tbody tr>\[data-label\]\{display:grid;([^}]+)\}/)?.[1];
  assert.ok(cells);
  assert.match(cells, /width:auto;/);
  assert.match(cells, /text-align:left;/);
  assert.match(cells, /white-space:normal;/);
});
