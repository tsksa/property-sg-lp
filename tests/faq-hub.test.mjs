import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { findGuides } from '../assets/insight-search.mjs';
import { FAQ_DESCRIPTION, FAQ_TITLE, FAQ_TOPICS, faqHubHtml, faqsOf, loadTopics, questionId } from '../scripts/generate-faq-hub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'faq/index.html'), 'utf8');
const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// AUDIT.md A3 / G6: one page answering the common seller and landlord
// questions, built only from answers the guides already publish.
test('the published FAQ hub is what the generator produces', () => {
  assert.equal(html, faqHubHtml());
});

test('every answer on the hub is the answer its source guide publishes, and links to that guide', () => {
  const topics = loadTopics();
  assert.ok(topics.length >= 7, `expected at least 7 topics, found ${topics.length}`);
  for (const topic of topics) {
    const published = new Map(faqsOf(topic.source));
    assert.ok(topic.faqs.length >= 3, `${topic.id}: too few questions`);
    const section = html.split(`<h2 id="${topic.id}">`)[1].split('<h2 ')[0];
    for (const [question, answer] of topic.faqs) {
      assert.equal(published.get(question), answer, `${topic.id}: "${question}" differs from its source`);
      const id = questionId(question);
      const heading = section.split(`<h3 id="${id}">`)[1]?.split('<h3 ')[0];
      assert.ok(heading?.includes(`href="#${id}">${esc(question)}`), `${topic.id}: "${question}" missing its link`);
      assert.ok(heading.includes(`</h3>\n<p>${esc(answer)}</p>`), `${topic.id}: "${question}" missing its answer`);
    }
    assert.ok(section.includes(`<p class="faq-more">Full guide: <a href="${topic.href}">`), `${topic.id}: no link to the full guide`);
    assert.ok(fs.existsSync(path.join(ROOT, topic.source)), `${topic.id}: source page missing`);
  }
});

test('each question has a distinct link that can be opened without JavaScript', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate HTML id');
  assert.equal(html.match(/class="faq-question"/g).length, loadTopics().flatMap((t) => t.faqs).length);
  assert.ok(ids.includes('how-much-does-an-hdb-valuation-cost-and-who-pays'));
  assert.ok(ids.includes('when-does-the-5-year-mop-start'));
  assert.ok(ids.includes('what-is-the-property-agent-commission-for-selling-an-hdb-flat-in-singapore'));
  assert.equal(questionId("Buyer's Stamp Duty?"), questionId('Buyer’s Stamp Duty?'));
});

test('the hub cites the official sources its guides link to, in the right topics', () => {
  const cited = [];
  for (const topic of loadTopics()) {
    const guide = fs.readFileSync(path.join(ROOT, topic.source), 'utf8');
    const section = html.split(`<h2 id="${topic.id}">`)[1].split('<h2 ')[0];
    assert.ok(topic.references.length > 0, `missing official source for ${topic.id}`);
    for (const [label, url] of topic.references) {
      const target = new URL(url);
      assert.equal(target.protocol, 'https:');
      assert.ok(target.hostname.endsWith('.gov.sg'), url);
      assert.ok(guide.includes(`href="${esc(url)}"`), `${topic.id}: ${url} missing from source guide`);
      assert.ok(section.includes(`href="${esc(url)}" rel="noopener">${esc(label)}</a>`), `missing link for ${label}`);
      cited.push(url);
    }
  }
  const page = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(page['@type'], 'WebPage');
  assert.deepEqual(page.citation, cited);
  assert.ok(html.includes(`Source links checked <time datetime="${page.dateModified}">`));
});

test('no question appears twice and skipped questions exist on their source page', () => {
  const questions = loadTopics().flatMap((topic) => topic.faqs.map(([question]) => question));
  assert.equal(new Set(questions).size, questions.length, 'duplicate question on the hub');
  for (const topic of FAQ_TOPICS) {
    const published = faqsOf(topic.source).map(([question]) => question);
    if (!published.length) continue;
    for (const skipped of topic.skip || []) assert.ok(published.includes(skipped), `${topic.id}: skip entry "${skipped}" no longer matches a question`);
  }
});

test('the hub is a normal indexable page, reachable from the footer and the sitemap', () => {
  assert.ok(FAQ_TITLE.length <= 60, `title is ${FAQ_TITLE.length} characters`);
  assert.ok(FAQ_DESCRIPTION.length <= 160, `description is ${FAQ_DESCRIPTION.length} characters`);
  assert.match(html, /<link rel="canonical" href="https:\/\/joetay\.com\/faq\/">/);
  assert.match(html, /<h1 id="article-title">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  // One marked-up instance of a repeated FAQ per site: the source guides keep it.
  assert.doesNotMatch(html, /"@type": "FAQPage"/);
  assert.ok(fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').includes('<loc>https://joetay.com/faq/</loc>'));
  assert.ok(fs.readFileSync(path.join(ROOT, 'scripts/lib/site-footer.mjs'), 'utf8').includes("['/faq/',"));
});

test('the FAQ can be searched locally without hiding or replacing its text and links', () => {
  assert.match(html, /<a class="guide-browse" href="#faq-topics-title">/);
  assert.match(html, /<div role="search" aria-label="Property questions" hidden>/);
  assert.match(html, /id="guide-search" type="search" aria-label="[^"]+" aria-controls="guide-results"/);
  assert.ok(html.includes('<p role="status"></p>'));
  assert.equal((html.match(/class="faq-back" href="#faq-lookup"/g) || []).length, loadTopics().length);
  assert.ok(html.includes('<script type="module" src="/assets/insight-search.mjs"></script>'));
  const script = fs.readFileSync(path.join(ROOT, 'assets/insight-search.mjs'), 'utf8');
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|localStorage|sessionStorage|gtag\(|\.innerHTML/);
});

test('next steps take each property question to a real section and distinguish a request from a result', () => {
  const steps = [...html.matchAll(/<h3 id="([^"]+)"><a class="faq-question"[^\n]+\n<p>[^\n]+<\/p>\n<a class="faq-next" href="([^"]+)">([^<]+)<\/a>/g)];
  const links = new Map(steps.map(([, id, href]) => [id, href]));
  assert.equal(links.size, 21);
  assert.equal(links.get('can-i-rent-out-my-whole-hdb-flat'), '/insights/renting-out-hdb-condo-singapore.html#renting-out-a-whole-hdb-flat');
  assert.equal(links.get('can-i-apply-to-rent-out-my-hdb-flat-if-ill-be-overseas'), '/insights/renting-out-hdb-condo-singapore.html#hdb-rental-overseas');
  assert.equal(links.get('can-i-rent-out-a-room-in-my-hdb-flat'), '/insights/renting-out-hdb-condo-singapore.html#renting-out-hdb-rooms');
  assert.equal(links.get('can-i-rent-out-my-ec-before-the-mop'), '/insights/renting-out-hdb-condo-singapore.html#renting-out-an-ec');
  assert.equal(links.get('what-is-the-minimum-rental-period-in-singapore'), '/rent/#lease-duty');
  assert.equal(links.get('does-the-option-fee-increase-my-condo-sale-proceeds'), '/insights/how-to-sell-condo-singapore.html#condo-proceeds');
  const [, , href, title] = steps.find(([, id]) => id === 'does-the-option-fee-increase-my-condo-sale-proceeds');
  const entry = { title, href, kind: 'Guide or tool', detail: '' };
  assert.deepEqual(findGuides([entry], 'sell condo'), [entry]);
  assert.equal(links.size, html.match(/class="faq-next"/g).length);
  for (const [, id, href] of steps) {
    const [page, target] = href.split('#');
    const file = page.endsWith('/') ? page + 'index.html' : page;
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(`id="${target}"`), id);
  }
  assert.equal(links.get('when-does-hdb-valuation-happen'), '/sell/guide/#hdb-valuation-request');
  assert.equal(links.get('how-much-is-the-hdb-option-fee'), '/buy/#hdb-option-calculator');
  assert.equal(links.get('where-can-i-check-my-hdb-valuation-result-and-how-long-does-it-take'), '/insights/hdb-valuation-explained.html#hdb-valuation-result');
  assert.equal(links.get('can-a-seller-get-an-official-hdb-valuation-before-listing'), '/insights/hdb-valuation-explained.html#home-valuation');
  assert.equal(links.get('what-is-cash-over-valuation-cov'), '/insights/hdb-valuation-explained.html#cov-calculator');
});

test('rental searches separate the approval steps and cost and surface the correct owner rules', () => {
  const tools = [...html.matchAll(/<a class="faq-next" href="([^"]+)">([^<]+)<\/a>/g)]
    .map(([, href, title]) => ({ href, title, kind: 'Guide or tool', detail: '' }));
  const answers = loadTopics().flatMap(topic => topic.faqs.map(([title, detail]) => ({ title, detail, href: '#' + questionId(title), kind: 'Answer' })));
  for (const [query, id] of [
    ['HDB rental approval', 'hdb-rental-application'],
    ['HDB rental application', 'hdb-rental-application'],
    ['HDB rental eligibility', 'renting-out-a-whole-hdb-flat'],
    ['HDB bedroom rental rules', 'renting-out-hdb-rooms'],
    ['renting out EC', 'renting-out-an-ec'],
    ['Power of Attorney', 'hdb-rental-overseas'],
    ['HDB MOP transfer', 'can-i-rent-out-my-whole-hdb-flat'],
    ['HDB part-share', 'can-i-rent-out-my-whole-hdb-flat'],
    ['HDB rental approval cost', 'how-much-does-hdb-rental-approval-cost'],
  ]) {
    const [first] = findGuides([...answers, ...tools], query);
    assert.ok(first?.href?.endsWith('#' + id), query);
  }
});

test('valuation questions and guide links agree on submission, fee, result and calculator searches', () => {
  const tools = [...html.matchAll(/<a class="faq-next" href="([^"]+)">([^<]+)<\/a>/g)]
    .map(([, href, title]) => ({ href, title, kind: 'Guide or tool', detail: '' }));
  const answers = loadTopics().flatMap(topic => topic.faqs.map(([title, detail]) => ({ title, detail, kind: 'Answer' })));
  for (const [query, id] of [
    ['HDB valuation submission', 'hdb-valuation-request'], ['how to submit HDB valuation', 'hdb-valuation-request'],
    ['HDB valuation fee', 'hdb-valuation-fee'], ['HDB valuation report', 'hdb-valuation-result'],
    ['HDB valuation calculator', 'hdb-valuation-calculator'], ['valuation deadline', 'hdb-option-calculator'],
    ['home valuation', 'home-valuation'], ['property valuation', 'home-valuation'],
  ]) {
    const [first] = findGuides([...answers, ...tools], query);
    assert.ok(first?.href?.endsWith('#' + id), query);
  }
});

test('partial submission searches keep matches on original question and guide text', () => {
  const answer = { title: 'Where can I check the result?', kind: 'Answer', detail: 'Ten working days from submission' };
  const guide = { title: 'Submitting an HDB request', kind: 'Guide', detail: '' };
  for (const entry of [answer, guide]) {
    const word = entry === answer ? 'submission' : 'submitting';
    for (let i = 3; i <= word.length; i++) {
      assert.deepEqual(findGuides([entry], word.slice(0, i)), [entry], word.slice(0, i));
    }
    for (const term of ['submit', 'submission', 'submissions', 'submitting']) {
      assert.deepEqual(findGuides([entry], term), [entry], term);
    }
  }
});
