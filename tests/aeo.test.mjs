import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { audit, auditPage } from '../scripts/aeo-audit.mjs';
import { contentChanged, keyFile, payload, removedUrls } from '../scripts/indexnow.mjs';
import { audit as seoAudit } from '../scripts/seo-audit.mjs';
import { siteEntries } from '../scripts/build-publish-dir.mjs';

const pages = audit();

test('every sitemap page is quotable: indexable, valid schema, one h1, questions shown on the page', () => {
  assert.ok(pages.length > 130);
  assert.deepEqual(pages.filter((p) => p.errors.length).map((p) => [p.url, p.errors]), []);
  assert.deepEqual(pages.filter((p) => p.gaps.includes('faq-schema-answer-differs')).map((p) => p.url), []);
});

test('launch and price pages say when they were checked and who stands behind them', () => {
  const data = pages.filter((p) => /\/(new-launches\/[^/]+\.html|(?:hdb|condo)-prices\/.+)$/.test(p.url) && !p.url.endsWith('sold-out.html'));
  assert.ok(data.length > 70);
  for (const p of data) for (const gap of ['no-dateModified', 'schema-not-linked-to-joe']) assert.ok(!p.gaps.includes(gap), `${p.url}: ${gap}`);
  for (const p of data.filter((x) => x.url.includes('-prices/'))) assert.ok(!p.gaps.includes('no-official-source-link'), p.url);
});

test('the audit notices a page assistants cannot use', () => {
  const bad = auditPage('https://joetay.com/x/', '<html><head><meta name="robots" content="noindex"></head><body><main><p>Hi</p></main></body></html>');
  assert.ok(bad.errors.includes('robots-blocks-quoting') && bad.errors.includes('h1-count-0') && bad.errors.includes('canonical-mismatch'));
});

test('robots.txt blocks no crawler from the public pages', () => {
  const robots = fs.readFileSync(new URL('../robots.txt', import.meta.url), 'utf8');
  assert.deepEqual([...robots.matchAll(/^User-agent:\s*(.+)$/gim)].map((m) => m[1].trim()), ['*']);
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/m);
});

test('IndexNow announces content changes only, with a published key', () => {
  const page = (nav, text) => `<title>T</title><body><header class="jt-sh">${nav}</header><main>${text}</main></body>`;
  assert.equal(contentChanged(page('a', 'x'), page('b', 'x')), false);
  assert.equal(contentChanged(page('a', 'x'), page('a', 'y')), true);
  assert.equal(contentChanged(null, page('a', 'x')), true);
  const map = (...paths) => paths.map((p) => `<url><loc>https://joetay.com/${p}</loc></url>`).join('');
  assert.deepEqual(removedUrls(map('a/', 'b/'), map('b/', 'c/')), ['https://joetay.com/a/']);
  const name = keyFile(); const key = name.replace('.txt', '');
  assert.equal(fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').trim(), key);
  assert.ok(siteEntries().includes(name), 'key file must be deployed');
  assert.equal(payload(['https://joetay.com/'], key).keyLocation, `https://joetay.com/${name}`);
});

test('SEO basics hold on every page, and each service page is linked from related content', () => {
  const seo = seoAudit();
  const never = ['duplicate-title', 'duplicate-description', 'broken-internal-link', 'hreflang-not-returned', 'field-without-label', 'few-inbound-links', 'mostly-same-text-as-sibling', 'image-without-size', 'no-viewport'];
  for (const p of seo) assert.deepEqual(p.findings.filter((f) => never.includes(f)), [], p.url);
});

test('an updated article shows readers the same update date as its schema', () => {
  for (const { url } of pages.filter((p) => /\/insights\/[^/]+\.html$/.test(p.url))) {
    const html = fs.readFileSync(new URL(`..${new URL(url).pathname}`, import.meta.url), 'utf8');
    const [published, modified] = ['datePublished', 'dateModified'].map((k) => html.match(new RegExp(`"${k}":\\s*"([\\d-]+)`))?.[1]);
    if (!modified || modified === published) continue;
    assert.ok(html.slice(html.indexOf('article-meta-top')).slice(0, 1200).includes(`datetime="${modified}"`) || /Updated [A-Z][a-z]{2} \d{1,2}, 20\d\d/.test(html), url);
  }
});
