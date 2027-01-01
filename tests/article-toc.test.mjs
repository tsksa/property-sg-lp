import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { injectToc, slugifyHeading } from '../scripts/lib/article-toc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INSIGHTS = path.join(ROOT, 'insights');

// Exercise the published code. The initial fragment can be positioned before
// the web fonts have changed line wrapping near the top of a long article.
function linkVisit({ y = 25, type = 'navigate', hash = '#hdb-rental-quota', target = true } = {}) {
  const files = ['faq/index.html', 'insights/renting-out-hdb-condo-singapore.html',
    'insights/hdb-valuation-explained.html', 'insights/sell-hdb-first-or-buy-condo-first.html'];
  const scripts = files.map(file => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const matches = [...html.matchAll(/<script data-jt-answer-link>([\s\S]*?)<\/script>/g)];
    assert.equal(matches.length, 1, file);
    return matches[0][1];
  });
  for (const script of scripts) assert.equal(script, scripts[0]);
  const window = new EventTarget();
  window.location = { hash };
  const calls = [];
  const heading = {
    getBoundingClientRect: () => ({ top: y }),
    scrollIntoView: options => calls.push([options.block, options.behavior]),
  };
  const fonts = Promise.withResolvers();
  const frames = [];
  runInNewContext(scripts[0], {
    window, AbortController,
    document: {
      fonts: { ready: fonts.promise },
      querySelector: selector => {
        assert.equal(selector, '.article-body h2:target, .article-body h3:target, .article-body section:target');
        return target ? heading : null;
      },
    },
    performance: { getEntriesByType: () => [{ type }] },
    getComputedStyle: () => ({ scrollMarginTop: '96px' }),
    requestAnimationFrame: fn => frames.push(fn),
  });
  const fire = name => window.dispatchEvent(new Event(name));
  async function settle() {
    fire('load');
    assert.equal(calls.length, 0);
    fonts.resolve();
    await new Promise(resolve => setImmediate(resolve));
    for (const frame of frames) frame();
    return calls;
  }
  return { fire, settle };
}

test('direct links correct a displaced answer once after fonts settle', async () => {
  for (const y of [-78, 27, 208, 355]) {
    assert.deepEqual(await linkVisit({ y }).settle(), [['start', 'instant']]);
  }
  for (const y of [89, 96, 120]) assert.deepEqual(await linkVisit({ y }).settle(), []);
});

test('answer links leave scrolling, history and other fragments alone', async () => {
  for (const options of [{ type: 'back_forward' }, { type: 'reload' }, { hash: '' }, { target: false }]) {
    assert.deepEqual(await linkVisit(options).settle(), []);
  }
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'hashchange', 'pagehide']) {
    const visit = linkVisit();
    visit.fire(event);
    assert.deepEqual(await visit.settle(), [], event);
  }
  const late = linkVisit();
  const pending = late.settle();
  late.fire('wheel');
  assert.deepEqual(await pending, []);
});

const wrap = (body) => `<html><section class="article-body" aria-labelledby="article-title">\n${body}</section><footer><h2>Find your number</h2></footer></html>`;

test('slugs are stable, ascii and bounded', () => {
  assert.equal(slugifyHeading('HDB loan vs bank loan: a 2026 comparison'), 'hdb-loan-vs-bank-loan-a-2026-comparison');
  assert.equal(slugifyHeading('Cash, CPF &amp; grants'), 'cash-cpf-and-grants');
  assert.ok(slugifyHeading('x'.repeat(200)).length <= 60);
});

test('injectToc adds ids only where missing, keeps existing ids, and is idempotent', () => {
  const html = wrap('<h2>First step</h2><p>a</p><h2 id="keep-me">Second</h2><p>b</p><h2>First step</h2><p>c</p>');
  const once = injectToc(html);
  assert.match(once, /<nav class="article-toc" data-jt-article-toc aria-labelledby="article-toc-title">/);
  assert.match(once, /<details>\s*<summary class="article-toc-title" id="article-toc-title">On this page <span>3 sections<\/span><\/summary>\s*<ol>/);
  assert.match(once, /<h2 id="first-step">First step<\/h2>/);
  assert.match(once, /<h2 id="keep-me">Second<\/h2>/);
  assert.match(once, /<h2 id="first-step-2">First step<\/h2>/);
  assert.match(once, /<a href="#keep-me">Second<\/a>/);
  assert.doesNotMatch(once, /Find your number<\/a>/, 'footer headings must not enter the TOC');
  assert.equal(injectToc(once), once);
});

test('injectToc leaves short articles and non-articles alone', () => {
  const short = wrap('<h2>Only</h2><p>a</p><h2>Two</h2>');
  assert.doesNotMatch(injectToc(short), /article-toc/);
  assert.equal(injectToc('<html><body><h2>No article body</h2></body></html>'), '<html><body><h2>No article body</h2></body></html>');
});

test('each guide has a native section menu with an accurate count and working H2 links', () => {
  const guides = fs.readdirSync(INSIGHTS)
    .filter(file => file.endsWith('.html') && file !== 'index.html')
    .map(file => `insights/${file}`);
  for (const file of [...guides, 'zh/insights/ec-vs-private-condo-2027.html', 'zh/insights/hdb-valuation-explained.html', 'zh/new-launches/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const toc = html.match(/<nav class="article-toc"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(toc, `${file}: missing TOC`);
    assert.match(toc, /aria-labelledby="article-toc-title">\s*<details>\s*<summary class="article-toc-title" id="article-toc-title">/);
    assert.match(toc, /<\/summary>\s*<ol>[\s\S]*<\/ol>\s*<\/details>\s*<\/nav>/);
    const links = [...toc.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(links.length >= 3, `${file}: TOC too short`);
    assert.equal(new Set(links).size, links.length, `${file}: duplicate target`);
    const chinese = file.startsWith('zh/');
    const count = chinese ? `共 ${links.length} 节` : `${links.length} sections`;
    assert.ok(toc.includes(`<span>${count}</span></summary>`), `${file}: wrong section count`);
    for (const id of links) assert.ok(html.includes(`<h2 id="${id}"`), `${file}: TOC link #${id} has no H2`);
    if (!chinese) assert.equal(injectToc(html), html, `${file}: TOC is stale — run npm run apply:article-toc`);
  }
});

test('typographic entities in a heading reach the menu as characters, not as escaped code', () => {
  const page = `<section class="article-body" aria-labelledby="article-title">
${['One flat&rsquo;s value', 'Two &ldquo;quoted&rdquo; words', 'Three &mdash; dash', 'Four', 'Five', 'Six', 'Seven', 'Eight'].map((h) => `<h2>${h}</h2><p>${'word '.repeat(200)}</p>`).join('\n')}
</section>`;
  const out = injectToc(page);
  assert.match(out, />One flat’s value<\/a>/);
  assert.match(out, />Two “quoted” words<\/a>/);
  assert.doesNotMatch(out, /&amp;(?:rsquo|ldquo|rdquo|mdash);/);
});
