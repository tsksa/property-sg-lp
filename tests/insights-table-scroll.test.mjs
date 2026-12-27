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
    const regions = html.match(/<div class="table-scroll" role="region" aria-label="[^"]+" tabindex="0" style="overflow-x:auto">\s*<table\b/g) || [];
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
