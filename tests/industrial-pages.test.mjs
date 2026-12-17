import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { servicePage } from '../scripts/generate-buy-rent-pages.mjs';
import { compareLease } from '../assets/industrial-comparison.mjs';
import { industrialPages } from '../scripts/generate-industrial-pages.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

for (const page of industrialPages) {
  test(page.name + ' guide is current, discoverable and has distinct owner and occupier actions', () => {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.equal(html, servicePage(page));
    assert.ok(html.includes(`rel="canonical" href="${page.url}"`));
    for (const file of ['sitemap.xml', 'llms.txt', 'index.html', 'buy/index.html', 'rent/index.html', 'sell/index.html', 'about-joe/index.html']) {
      assert.ok(read(file).includes(page.pagePath), file);
    }
    assert.ok(html.includes('id="compare"'));
    assert.ok(html.includes('src="/assets/industrial-comparison.mjs"'));
    assert.equal(html.match(/type="number"/g)?.length, 7);
    const actions = [...html.matchAll(/<a href="([^"]+)"[^>]*data-cta-location="\w+_(owner|occupier)"/g)];
    assert.deepEqual(actions.map(match => match[2]), ['owner', 'occupier']);
    for (const [, href, intent] of actions) {
      const url = new URL(href);
      assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
      assert.ok(url.searchParams.get('text').includes(page.name));
      assert.ok(url.searchParams.get('text').includes(intent === 'owner' ? 'own' : 'buy or rent'));
    }
    assert.ok(html.includes('/assets/conversion-tracking.js'));
  });
}

test('HDB valuation answer offers a preselected form or direct contact before the detailed guide', () => {
  const html = read('insights/hdb-valuation-explained.html').split('<h2 id="the-three-numbers">')[0];
  assert.ok(html.includes('/valuation.html?propType=HDB'));
  assert.equal(html.match(/data-cta-location="hdb_valuation_answer"/g)?.length, 2);
  assert.ok(read('valuation.html').includes('name="propType" value="HDB"'));
});
test('quotes use the lease total for savings and the quoted monthly cost for PSF', () => {
  const a = { area: 2000, rent: 4000, works: 18000 };
  const b = { area: 2000, rent: 4350, works: 0 };
  const result = compareLease(36, a, b);
  assert.equal(result.first.psf, 2);
  assert.equal(result.first.monthly, 4500);
  assert.equal(result.second.monthly, 4350);
  assert.equal(result.difference, 5400);
  assert.equal(compareLease(36, b, a).difference, -5400);
  assert.equal(compareLease(36, b, b).difference, 0);
  assert.equal(compareLease(3, b, { ...b, works: 0.01 }).difference, -0.01);
  for (const months of [NaN, 0, 0.5, 1201]) assert.equal(compareLease(months, a, b), null);
  for (const invalid of [{ area: 0 }, { rent: NaN }, { works: -1 }, { rent: 0 }]) {
    assert.equal(compareLease(36, a, { ...b, ...invalid }), null);
  }
});

test('each quote review links to Joe without including private quote inputs', () => {
  for (const page of industrialPages) {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.ok(read('valuation.html').includes('href="' + page.pagePath + '"'));
    const review = html.match(/<a hidden class="lease-review" href="([^"]+)"[^>]*data-cta-location="(\w+_quote_review)"/);
    assert.ok(review);
    const url = new URL(review[1]);
    assert.equal(url.origin + url.pathname, 'https://wa.me/6581881488');
    assert.ok(url.searchParams.get('text').includes(page.name));
    assert.equal(review[2], page.slug.replaceAll('-', '_') + '_quote_review');
  }
  assert.doesNotMatch(read('assets/industrial-comparison.mjs'), /href|fetch\(|sendBeacon|localStorage/);
});
