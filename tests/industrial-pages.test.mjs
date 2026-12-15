import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { servicePage } from '../scripts/generate-buy-rent-pages.mjs';
import { industrialPages } from '../scripts/generate-industrial-pages.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

for (const page of industrialPages) {
  test(page.name + ' guide is current, discoverable and has distinct owner and occupier actions', () => {
    const html = read(page.pagePath.slice(1) + 'index.html');
    assert.equal(html, servicePage(page));
    assert.ok(html.includes(`rel="canonical" href="${page.url}"`));
    for (const file of ['sitemap.xml', 'llms.txt', 'sell/index.html', 'about-joe/index.html']) {
      assert.ok(read(file).includes(page.pagePath), file);
    }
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
