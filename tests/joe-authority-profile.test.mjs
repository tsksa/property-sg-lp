import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function publishedHtmlFiles(dir = ROOT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['.git', '.claude', 'node_modules', 'tests'].includes(entry.name)) return [];
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) return publishedHtmlFiles(absolute);
    return entry.name.endsWith('.html') ? [absolute] : [];
  });
}

test('the authority page identifies Joe and exposes independently verifiable credentials', () => {
  const page = read('about-joe/index.html');

  assert.match(page, /"@type": "ProfilePage"/);
  assert.match(page, /"name": "Joe Tay"/);
  assert.match(page, /"identifier": "R009618D"/);
  assert.match(page, /www\.era\.com\.sg\/agent\/R009618D-joe-tay/);
  assert.match(page, /propertyguru\.com\.sg\/agent\/joe-tay-80979/);
  assert.match(page, /href="https:\/\/eservices\.cea\.gov\.sg\/aceas\/public-register\/"/);
});

function structuredData(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
    .map(match => JSON.parse(match[1]));
}

test('Joe and PropertySG each have one identity across articles, services and calculators', () => {
  const profile = structuredData(read('about-joe/index.html')).find(node => node['@type'] === 'ProfilePage');
  const person = profile.mainEntity;
  assert.equal(person.url, 'https://joetay.com/about-joe/');
  assert.equal(person['@id'], person.url + '#joe-tay');
  assert.ok(read('about-joe/index.html').includes('id="joe-tay"'));
  function check(node, file) {
    if (!node || typeof node !== 'object') return;
    if (node['@type'] === 'Person' && node.name === 'Joe Tay') {
      assert.equal(node['@id'], person['@id'], file);
      assert.equal(node.url, person.url, file);
    }
    if (node['@type'] === 'RealEstateAgent' && node.name === 'PropertySG') {
      assert.equal(node['@id'], 'https://joetay.com/#agent', file);
    }
    for (const child of Object.values(node)) check(child, file);
  }
  for (const file of publishedHtmlFiles()) {
    check(structuredData(fs.readFileSync(file, 'utf8')), path.relative(ROOT, file));
  }
});

test('both profiles show phone verification and the service pages link to it in the right language', () => {
  const era = 'https://www.era.com.sg/agent/R009618D-joe-tay';
  for (const [prefix, language] of [['', 'en-SG'], ['zh/', 'zh-Hans']]) {
    const page = read(prefix + 'about-joe/index.html');
    const profile = structuredData(page).find(node => node['@type'] === 'ProfilePage');
    assert.equal(profile.inLanguage, language);
    assert.ok(profile.mainEntity.sameAs.includes(era));
    assert.equal(profile.mainEntity.hasCredential.identifier, 'R009618D');
    assert.equal(profile.mainEntity.worksFor.identifier, 'L3002382K');
    assert.ok(page.includes('href="#verify-agent"'));
    const section = page.split('<h2 id="verify-agent" tabindex="-1">')[1].split('</section>')[0];
    assert.ok(section.includes(`href="${era}"`));
    assert.match(section, /cea\.gov\.sg\/consumers\/engaging-a-property-agent\/check-if-your-property-agent-is-registered\//);
    assert.match(section, /8188 1488[\s\S]*R009618D[\s\S]*L3002382K/);
    assert.match(section, /eservices\.cea\.gov\.sg\/aceas\/public-register\//);
    const services = prefix ? ['zh/sell-hdb'] : ['rent-out', 'sell', 'sell-hdb/singapore'];
    for (const service of services) {
      const html = read(service + '/index.html');
      assert.ok(html.includes(`href="/${prefix}about-joe/#verify-agent"`), service);
      assert.equal(structuredData(html).find(node => node['@type'] === 'Service').provider['@id'], profile.mainEntity['@id']);
    }
  }
});

test('the homepage and both Joe profiles link to the same public Google Maps listing as their schema', () => {
  const maps = 'https://www.google.com/maps/search/?api=1&query=Joe+Tay+-+ERA+Real+Estate+Singapore&query_place_id=ChIJEQzscg17UWMRE0zmo-D5Uf4';
  for (const file of ['index.html', 'about-joe/index.html', 'zh/about-joe/index.html']) {
    const page = read(file);
    const home = file === 'index.html';
    const nodes = structuredData(page);
    const entity = home
      ? nodes.find(node => node['@id'] === 'https://joetay.com/#agent')
      : nodes.find(node => node['@type'] === 'ProfilePage').mainEntity;
    assert.equal(entity.sameAs.filter(link => link === maps).length, 1, file);

    const block = page.split(home ? 'class="footer-sitelinks"' : 'class="verify-grid"')[1].split('</div>')[0];
    if (home) assert.match(block, /role="navigation" aria-label="About Joe and property resources"/);
    else assert.match(block, /^[^<]*<a [^>]*href="https:\/\/eservices\.cea\.gov\.sg\/aceas\/public-register\/"/);
    const links = [...block.matchAll(/<a [^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/g)]
      .filter(match => match[1].replaceAll('&amp;', '&') === maps);
    assert.equal(links.length, 1, file);
    const [link] = links[0];
    assert.match(link, /target="_blank"/);
    assert.match(link, /rel="noopener"/);
    assert.match(link, file.startsWith('zh/') ? /Joe Tay 的 Google 地图商家资料/ : /Joe Tay on Google Maps/);
  }
});

test('the authority page presents review-derived client stories without promising results', () => {
  const page = read('about-joe/index.html');
  const homepage = read('index.html');

  assert.match(page, /id="client-stories"/);
  assert.match(page, /not independently audited results or a promise of the same outcome/);
  assert.match(page, /Mr Ng[\s\S]*S\$18,000 above HDB valuation/);
  assert.match(page, /previous condo client[\s\S]*siblings marketing their parent’s HDB flat/);
  assert.match(page, /Joseph and Karen[\s\S]*Persistence, frequent communication and honest feedback/);
  assert.match(page, /no exact timing or price was published/);
  assert.match(page, /no rental amount or timing was published/);
  assert.match(homepage, /href="\/about-joe\/#client-stories">Read three client-reported property journeys<\/a>/);
});

test('HomeLah is absent from the published HTML and legacy URLs redirect internally', () => {
  const offenders = publishedHtmlFiles()
    .filter((file) => /homelah/i.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(ROOT, file));

  assert.deepEqual(offenders, []);
  const redirects = read('_redirects');
  assert.match(redirects, /^\/agents\/ \/about-joe\/ 301!$/m);
  assert.match(redirects, /^\/autopilot\/ \/calculator\/ 301!$/m);
});

test('search and AI discovery surfaces publish the authority page, not the legacy agent page', () => {
  const sitemap = read('sitemap.xml');
  const llms = read('llms.txt');
  const homepage = read('index.html');

  assert.match(sitemap, /<loc>https:\/\/joetay\.com\/about-joe\/<\/loc>/);
  assert.doesNotMatch(sitemap, /joetay\.com\/(agents|autopilot)\//);
  assert.match(llms, /\[About Joe Tay[^\]]*\]\(https:\/\/joetay\.com\/about-joe\/\)/);
  assert.doesNotMatch(llms, /HomeLah|joetay\.com\/agents\//i);
  assert.match(homepage, /href="\/about-joe\/">About Joe<\/a>/);
  assert.doesNotMatch(homepage, /href="\/agents\//);
});

test('shared home previews describe the room in the page language and keep Joe’s portrait separate', () => {
  for (const rel of [
    'about-joe/index.html', 'zh/about-joe/index.html', 'zh/insights/hdb-valuation-explained.html',
    'calculator/index.html', 'bto-calculator/index.html', 'renovation-loan-calculator/index.html',
    'stamp-duty-calculator/index.html', 'glossary/index.html', 'insights/index.html',
    'new-launches/index.html', 'new-launches/sold-out.html',
  ]) {
    const html = read(rel);
    const og = html.match(/<meta property="og:image:alt" content="([^"]+)">/);
    const twitter = html.match(/<meta name="twitter:image:alt" content="([^"]+)">/);
    assert.match(og?.[1] ?? '', rel.startsWith('zh/') ? /客厅.*钥匙/ : /living room.*keys/i, rel);
    assert.equal(twitter?.[1], og[1], rel);
    for (const tag of ['property="og:image"', 'name="twitter:image"']) {
      assert.ok(html.includes(`<meta ${tag} content="https://joetay.com/joetay-social-preview.jpg">`), rel);
    }
    if (rel.endsWith('about-joe/index.html')) {
      const profile = structuredData(html).find(node => node['@type'] === 'ProfilePage');
      assert.equal(profile.mainEntity.image, 'https://joetay.com/joe-tay-propertysg-advisor.jpg', rel);
    }
  }
});

test('Joe’s current ERA title is consistent across the public profiles and metadata', () => {
  for (const rel of ['about-joe/index.html', 'zh/about-joe/index.html']) {
    assert.match(read(rel), /"jobTitle":\s*"Division Director"/, rel);
  }
  assert.match(read('about-joe/index.html'), /ERA Division Director/);
  assert.match(read('zh/about-joe/index.html'), /ERA 部门总监/);
  for (const file of [...publishedHtmlFiles(), ...['humans.txt', 'llms.txt', 'site.webmanifest'].map(f => path.join(ROOT, f))]) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /District Director|区域总监/i, file);
  }
});
