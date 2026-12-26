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
  assert.ok(links.includes('hdb-valuation-explained.html') && links.includes('property-agent-commission-singapore.html'));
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
