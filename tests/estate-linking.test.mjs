import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  REQUEST_FOR_VALUE,
  TOWN_DISTRICT,
  UNMAPPED_DISTRICT_FALLBACK,
  newLaunchesBlock,
  projectsByDistrictFromFile,
  readingBlock,
  townsForDistrict,
} from '../scripts/lib/estate-linking.mjs';

// JOE-289 cycle: an internal-link audit found 10 of 26 active (selling/upcoming)
// new-launch pages had zero inbound links from anywhere in the /hdb-prices/
// cluster — the site's strongest internal-link-equity source — because their
// district (D02, D04, D08, D09, D10, D11, D17, D26) has no matching entry in
// TOWN_DISTRICT. UNMAPPED_DISTRICT_FALLBACK routes those districts to the
// nearest existing town page instead. This guards two ways it can silently
// regress: a fallback target that isn't a real town, and a new project landing
// in a district nobody routes anywhere.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s) => String(s);

test('every UNMAPPED_DISTRICT_FALLBACK target is a real town in TOWN_DISTRICT', () => {
  for (const [district, slug] of Object.entries(UNMAPPED_DISTRICT_FALLBACK)) {
    assert.ok(slug in TOWN_DISTRICT, `${district} routes to "${slug}", which is not a key in TOWN_DISTRICT`);
  }
});

test('a project in an unmapped district is surfaced on its fallback town page', () => {
  const projectsJson = {
    projects: [
      {
        name: 'Test Tower',
        location: 'Test Street',
        district: 'D09',
        status: 'selling',
        canonicalUrl: 'https://joetay.com/new-launches/test-tower.html',
      },
    ],
  };
  const byDistrict = projectsByDistrictFromFile(projectsJson);
  const block = newLaunchesBlock('central-area', 'Central Area', byDistrict, esc);
  assert.match(block, /Test Tower/);

  // Reproduces the original bug: before the fallback existed, a D09 project
  // showed up on no town page at all.
  const noneMatch = newLaunchesBlock('bedok', 'Bedok', byDistrict, esc);
  assert.doesNotMatch(noneMatch, /Test Tower/);
});

test('no live active project sits in a district with neither a direct town nor a fallback', () => {
  const projectsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'new-launches', 'projects.json'), 'utf8'));
  const routedDistricts = new Set([...Object.values(TOWN_DISTRICT), ...Object.keys(UNMAPPED_DISTRICT_FALLBACK)]);
  const orphaned = projectsJson.projects
    .filter((p) => ['selling', 'upcoming'].includes(p.status))
    .filter((p) => !routedDistricts.has(p.district));
  assert.deepEqual(
    orphaned.map((p) => `${p.name} (${p.district})`),
    [],
    'active project(s) in a district with no route to any /hdb-prices/ town page',
  );
});

// JOE-448: launch pages link the town price pages for their district. The
// lookup is the reverse of TOWN_DISTRICT, plus the fallback for districts with
// no town of their own, so every district with an active launch reaches a town.
test('townsForDistrict reverses TOWN_DISTRICT and adds the fallback town', () => {
  assert.deepEqual(townsForDistrict('D19'), ['hougang', 'punggol', 'sengkang', 'serangoon']);
  assert.deepEqual(townsForDistrict('D11'), ['toa-payoh']);
  assert.deepEqual(townsForDistrict('D24'), ['choa-chu-kang']);
  assert.deepEqual(townsForDistrict('D06'), []);
  for (const district of [...new Set([...Object.values(TOWN_DISTRICT), ...Object.keys(UNMAPPED_DISTRICT_FALLBACK)])]) {
    const towns = townsForDistrict(district);
    assert.ok(towns.length, `${district} maps to no town`);
    assert.equal(new Set(towns).size, towns.length, `${district} lists a town twice`);
  }
});

// JOE-448: town pages answer sellers' "<town> HDB resale price" searches but
// linked only articles and tools, never the selling service or valuation.
test('town reading lists distinguish an agent estimate, HDB valuation and negotiable commission', () => {
  const block = readingBlock('Bedok', esc);
  const items = [...block.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.equal(items[0], 'Selling a flat in Bedok? <a href="/sell-hdb/singapore/">HDB selling service</a>');
  assert.equal(items[1], '<a href="/valuation.html">Joe’s free price estimate</a>');

  const towns = fs.readdirSync(path.join(ROOT, 'hdb-prices'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.ok(towns.length >= 20);
  for (const town of towns) {
    const html = fs.readFileSync(path.join(ROOT, 'hdb-prices', town, 'index.html'), 'utf8');
    assert.match(html, /<li>Selling a flat in [^<?]+\? <a href="\/sell-hdb\/singapore\/">HDB selling service<\/a><\/li>/, `${town}: no selling-service link`);
    assert.ok(html.includes(`<li>${items[1]}</li>`), `${town}: no agent estimate link`);
    assert.match(html, /href="\/insights\/property-agent-commission-singapore\.html">Compare commission quotes<\/a>/, town);
    assert.doesNotMatch(html, /What that 2% commission covers/, town);
  }
});

test('the HDB price comparisons lead to the buyer’s Request for Value deadline', () => {
  const guide = fs.readFileSync(path.join(ROOT, 'sell/guide/index.html'), 'utf8');
  assert.match(guide, /id="hdb-valuation-request"[\s\S]*?How to submit an HDB valuation request/);
  assert.match(REQUEST_FOR_VALUE, /HDB’s value can differ from the median/);
  assert.match(REQUEST_FOR_VALUE, /Buying with CPF or a loan\? Submit your <a href="\/sell\/guide\/#hdb-valuation-request">HDB valuation request<\/a> by the next working day after the Option Date\./);
  const base = path.join(ROOT, 'hdb-prices');
  const pages = fs.readdirSync(base, { recursive: true }).filter(p => p.endsWith('index.html'));
  assert.ok(pages.length >= 30 && pages.includes('index.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(base, page), 'utf8');
    const main = html.split('<main ')[1].split('</main>')[0];
    assert.equal(main.split(REQUEST_FOR_VALUE).length, 2, page);
    assert.equal(html.split('href="/sell/guide/#hdb-valuation-request"').length, 2, page);
    if (page.split(path.sep).length === 2) {
      assert.match(main.split(REQUEST_FOR_VALUE)[0], /<h2 id="town-ranks"[^>]*>[^<]+ HDB price rankings<\/h2>[\s\S]*?<\/table><\/div>\s*$/, page);
    } else if (page !== 'index.html') {
      assert.ok(main.split('<section id="for-sale">')[1].split('</section>')[0].includes(REQUEST_FOR_VALUE), page);
    }
  }
});

// JOE-469: the calculator link names what it is, the loan comparison guide is
// linked, and two links follow the town's lease profile.
test('the reading list names the HDB loan calculator and varies two links by lease profile', () => {
  const plain = readingBlock('Bedok', esc);
  assert.match(plain, /<li><a href="\/calculator\/">HDB loan calculator<\/a><\/li>/);
  assert.doesNotMatch(plain, /Affordability calculator/);
  assert.match(plain, /<li><a href="\/insights\/hdb-loan-vs-bank-loan-singapore\.html">HDB loan vs bank loan: rates and downpayment<\/a><\/li>/);
  assert.match(plain, /href="\/insights\/selling-hdb-after-mop-singapore\.html"/);
  assert.match(plain, /<li><a href="\/insights\/how-to-sell-hdb-flat-singapore\.html">How to sell your HDB flat, step by step<\/a><\/li>/);

  const third = (block) => [...block.matchAll(/<li>([\s\S]*?)<\/li>/g)][3][1];
  assert.match(third(plain), /hdb-valuation-explained\.html">HDB valuation and COV calculator/);
  assert.match(third(readingBlock('Bedok', esc, { under60: 0.55, over80: 0.1 })), /hdb-valuation-explained\.html">Older lease\?/);
  assert.match(third(readingBlock('Punggol', esc, { under60: 0, over80: 0.7 })), /selling-hdb-after-mop-singapore\.html">Just past MOP\?/);
  for (const profile of [null, { under60: 0.55, over80: 0 }, { under60: 0, over80: 0.7 }]) {
    const items = [...readingBlock('Bedok', esc, profile).matchAll(/<li>/g)];
    assert.equal(items.length, 10);
    for (const href of ['/insights/hdb-valuation-explained.html', '/insights/selling-hdb-after-mop-singapore.html', '/insights/how-long-to-sell-hdb-singapore-2026.html']) {
      assert.ok(readingBlock('Bedok', esc, profile).includes(`href="${href}"`), `${href} missing for ${JSON.stringify(profile)}`);
    }
  }
  for (const target of ['insights/hdb-loan-vs-bank-loan-singapore.html', 'insights/selling-hdb-after-mop-singapore.html', 'insights/hdb-valuation-explained.html']) {
    assert.ok(fs.existsSync(path.join(ROOT, target)), `${target} does not exist`);
  }
});

test('local comparisons use published medians, escape data and skip thin samples', async () => {
  const { streetComparison, projectComparison } = await import('../scripts/lib/local-comparisons.mjs');
  const streets = [{ street: 'Thin', four: null }, { street: 'A & B', four: 510000 }, { street: 'C', four: 521000 }];
  const text = streetComparison('Yishun', 'Oct 2026', streets);
  assert.match(text, /A &amp; B/);
  assert.match(text, /\$11,000/);
  assert.doesNotMatch(text, /Thin/);
  assert.equal(streetComparison('Yishun', 'Oct 2026', streets.slice(0, 2)), '');
  const projects = [{project: 'A', n: 24, psf: 1850, tenure: 'Freehold'}, {project: 'B', n: 10, psf: 1730, tenure: 'Freehold'}];
  assert.match(projectComparison(19, 'Sep 2026', projects), /\$120 per sq ft/);
  projects[1].n = 9;
  assert.equal(projectComparison(19, 'Sep 2026', projects), '');
});
