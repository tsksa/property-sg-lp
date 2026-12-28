import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { findGuides } from '../assets/insight-search.mjs';
import { auditPage } from '../scripts/aeo-audit.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const html = read('insights/index.html');

test('the directory offers direct links, a static fallback and a local search', () => {
  const topics = html.match(/<nav class="guide-links"[\s\S]*?<\/nav>/)?.[0];
  assert.ok(topics);
  const links = [...topics.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  assert.ok(links.includes('/insights/hdb-valuation-explained.html') && links.includes('/insights/property-agent-commission-singapore.html'));
  for (const href of links) {
    if (href.startsWith('#')) assert.ok(html.includes(`id="${href.slice(1)}"`), href);
    else assert.ok(html.includes(`href="${href}" class="blog-card"`), href);
  }
  assert.match(html, /class="guide-browse" href="#all-guides"/);
  assert.match(html, /<h2 id="all-guides"/);
  assert.match(html, /<div role="search"[^>]* hidden>/);
  assert.match(html, /id="guide-search" type="search" aria-label="[^"]+" aria-controls="guide-results"/);
  assert.match(html, /<p role="status"><\/p>/);
  assert.match(html, /<script type="module" src="\/assets\/insight-search\.mjs"/);
  assert.doesNotMatch(read('assets/insight-search.mjs'), /fetch\(|XMLHttpRequest|localStorage|sessionStorage|gtag\(|\.innerHTML/);
});

test('the index identifies its publisher, sources and own update date without re-dating articles', () => {
  const page = auditPage('https://joetay.com/insights/', html);
  assert.deepEqual(page.errors, []);
  assert.deepEqual(page.gaps, []);
  assert.ok(html.includes(`<time datetime="${page.modified}">`));
  assert.match(html, /href="https:\/\/data\.gov\.sg\/datasets\//);
  assert.match(html, /href="https:\/\/eservice\.ura\.gov\.sg\//);
  for (const name of ['twitter:card', 'twitter:title', 'twitter:description']) {
    assert.equal(html.split(`name="${name}"`).length, 2, name);
  }
});

test('a title starting with the requested phrase ranks ahead of summary and later matches', () => {
  const entries = [
    { title: 'What affects your home loan', kind: 'Guide', detail: 'Eligibility' },
    { title: 'Financing rules', kind: 'Guide', detail: 'Home loan' },
    { title: 'Home loan calculator', kind: 'Tool', detail: 'HDB and bank rates' },
    { title: 'HDB downpayment', kind: 'Guide', detail: 'Cash and CPF' },
  ];
  const results = q => findGuides(entries, q).map(item => item.title);
  assert.deepEqual(results(' HOME  loan  '), [entries[2].title, entries[0].title, entries[1].title]);
  assert.deepEqual(results('home loan HDB'), [entries[2].title]);
  assert.deepEqual(results('CPF down payment'), [entries[3].title]);
  assert.deepEqual(results('how much is my bank fee'), []);
  assert.deepEqual(results('  '), []);
  assert.deepEqual(results('?.'), []);
});

test('singular and plural terms find the same title, summary and leading phrase', () => {
  const entries = [
    { title: 'Compare home loans', kind: 'Guide', detail: 'Loan rules' },
    { title: 'Home loan calculator', kind: 'Tool', detail: 'Monthly payments' },
    { title: 'HDB valuation', kind: 'Guide', detail: 'Valuation fee' },
    { title: 'Stamp duty calculator', kind: 'Tool', detail: 'Duties on a sale' },
    { title: 'New launches', kind: 'Guide', detail: 'ECs and condos' },
    { title: 'Tampines', kind: 'HDB resale prices', detail: 'Flats' },
  ];
  for (const [single, plural, first] of [
    ['home loan', 'home loans', 1],
    ['monthly payment', 'monthly payments', 1],
    ['month pay', 'months pay', 1],
    ['valuation fee', 'valuation fees', 2],
    ['stamp duty', 'stamp duties', 3],
    ['EC launch', 'ECs launches', 4],
    ['Tampines price', 'Tampines prices', 5],
  ]) {
    assert.equal(findGuides(entries, plural)[0], entries[first], plural);
    assert.deepEqual(findGuides(entries, single), findGuides(entries, plural), single);
  }
  assert.deepEqual(findGuides(entries, 'Tampines loan'), []);
  assert.deepEqual(findGuides(entries, 'news'), []);
  assert.deepEqual(findGuides(entries, 'loans loan'), findGuides(entries, 'loan'));
});

test('prefix matching allows partial plurals while keeping place names and other words intact', () => {
  const entries = [
    { title: 'Monthly instalments', kind: 'Tool', detail: 'Bank payments' },
    { title: 'Buyer duties', kind: 'Guide', detail: 'Stamp duties and monthly fees' },
    { title: 'Raffles Place', kind: 'Condo prices', detail: 'New launch' },
    { title: 'Newspaper coverage', kind: 'Guide', detail: 'Market reports' },
  ];
  assert.deepEqual(findGuides(entries, 'months'), entries.slice(0, 2));
  assert.deepEqual(findGuides(entries, 'duti'), [entries[1]]);
  assert.deepEqual(findGuides(entries, 'news'), [entries[3]]);
  assert.deepEqual(findGuides(entries, 'Raffles Place'), [entries[2]]);
  assert.deepEqual(findGuides(entries, 'news launch'), []);
  assert.deepEqual(findGuides(entries, 'buyers duty'), [entries[1]]);
});

test('plural subjects work across guide and tool vocabulary without a topic list', () => {
  const entries = [
    { title: 'BTO calendar', kind: 'Guide', detail: 'Upgrade timeline and option fee' },
    { title: 'HDB renovation loan', kind: 'Tool', detail: 'Resale flat and lease' },
    { title: 'Buyer stamp duty', kind: 'Guide', detail: 'Property tax and address' },
    { title: 'New launches', kind: 'Guide', detail: 'House keys for families' },
  ];
  for (const [query, index] of [
    ['BTOs upgrades', 0], ['timelines options', 0], ['renovations resales', 1], ['leases', 1],
    ['properties taxes', 2], ['addresses', 2], ['houses key', 3], ['family launch', 3],
    ['How does my family get house keys', 3],
  ]) assert.deepEqual(findGuides(entries, query), [entries[index]], query);
});

test('question words drop out before and after normalizing a search', () => {
  const entries = [
    { title: 'HDB resale grants', kind: 'Guide', detail: 'A family home' },
    { title: 'Home loans', kind: 'Guide', detail: 'Bank lock-ins' },
  ];
  for (const q of ['Who gets HDB grants?', 'Does my family get a grant?', 'what grants can I get']) {
    assert.deepEqual(findGuides(entries, q), [entries[0]], q);
  }
  assert.deepEqual(findGuides(entries, 'who gets'), []);
  assert.deepEqual(findGuides(entries, 'bank lock-in'), [entries[1]]);
  assert.deepEqual(findGuides(entries, 'lock-ins'), [entries[1]]);
});

test('district numbers are unambiguous and location matches distinguish HDB and condo prices', () => {
  const entries = [
    { title: 'D19 Hougang, Punggol', kind: 'Condo resale prices', detail: 'district' },
    { title: 'D01 Raffles Place', kind: 'Condo resale prices', detail: 'district' },
    { title: 'Hougang', kind: 'HDB resale prices', detail: 'flat' },
    { title: 'Ang Mo Kio', kind: 'HDB resale prices', detail: 'flat' },
  ];
  for (const q of ['D1', 'd01', 'District 1']) assert.deepEqual(findGuides(entries, q), [entries[1]]);
  assert.deepEqual(findGuides(entries, 'district 19'), [entries[0]]);
  assert.deepEqual(findGuides(entries, 'Hougang HDB'), [entries[2]]);
  assert.deepEqual(findGuides(entries, 'condo hougang'), [entries[0]]);
  assert.deepEqual(findGuides(entries, 'AMK'), [entries[3]]);
  assert.deepEqual(findGuides(entries, 'D06'), []);
});

test('a town and flat type find the specific sales first, including local room shorthand', () => {
  const kind = 'HDB resale prices';
  const towns = [{ title: 'Jurong West', kind, detail: 'flat sale 2 3 4 5 room' }];
  const details = html.match(/<details class="jt-pl-flats">[\s\S]*?<\/details>/)[0];
  const guides = [...details.replace(/<\/?span>/g, '').matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, title]) =>
    ({ href, title, kind, detail: 'flat sale' }));
  const first = query => findGuides([...towns, ...guides], query)[0];
  for (const guide of guides) {
    const query = guide.href.slice('/hdb-prices/'.length, -1).replace(/[-/]/g, ' ');
    assert.equal(first(query), guide, query);
  }
  for (const query of ['5 room HDB for sale in Jurong West', 'Jurong West 5rm', 'Jurong West 5-rm', 'Jurong West 5rooms']) {
    assert.equal(first(query)?.href, '/hdb-prices/jurong-west/5-room/', query);
  }
  assert.equal(first('AMK 3 rm')?.href, '/hdb-prices/ang-mo-kio/3-room/');
  assert.equal(first('Yishun maisonette')?.href, '/hdb-prices/yishun/maisonette/');
  assert.equal(first('Jurong West'), towns[0]);
  assert.equal(first('Jurong West 2-room'), towns[0]);
  assert.equal(first('Jurong West 15rm'), undefined);
  assert.equal(first('5-room condo'), undefined);
});

test('when the same words score equally, lead with the project before a comparison', () => {
  const comparison = { title: 'Hougang Central vs One Chuan Grove', kind: 'Guide', detail: 'Compare launch dates' };
  const project = { title: 'Chuan Grove updates', kind: 'New launches', detail: 'One Chuan Grove launch date' };
  const results = findGuides([comparison, project], 'Chuan Grove launch date');
  assert.deepEqual(results, [project, comparison]);
  assert.deepEqual(findGuides([comparison, project], 'Hougang Central'), [comparison]);
});
