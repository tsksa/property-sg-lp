import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { SLUG, article, load, missing, problems, render, signed } from '../scripts/generate-flash-estimates.mjs';

const data = load();
const text = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
// Made-up fourth-quarter values, used only to test the wording and the checks.
const sample = (over = {}) => {
  const d = structuredClone(data);
  d.q4 = {
    releaseDate: '2027-01-04',
    hdb: { index: 202.1, change: -0.2, sales: 6000, salesUpTo: '2026-12-30', salesSamePeriod2025: 5129, url: 'https://www.hdb.gov.sg/test' },
    ura: { all: 0.4, landed: 0.8, nonLanded: 0.3, ccr: -0.5, rcr: 0.0, ocr: 0.6, year: 3.2, finalReleaseDate: '2027-01-22', url: 'https://www.ura.gov.sg/test' },
  };
  Object.assign(d.q4.hdb, over.hdb); Object.assign(d.q4.ura, over.ura);
  return d;
};

test('no page exists until HDB and URA have published every figure', () => {
  const page = new URL(`../insights/${SLUG}.html`, import.meta.url);
  if (missing(data).length) assert.ok(!fs.existsSync(page), 'page published without official figures');
  else assert.deepEqual(problems(data), []);
});

// HDB releases of 23 Jan, 24 Apr, 24 Jul and 23 Oct 2026; URA pr26-05, pr26-31 and pr26-73 with annexes.
test('the baselines are the published figures and agree with each other', () => {
  assert.deepEqual(data.hdb.final, { '2025-Q3': 203.7, '2025-Q4': 203.6, '2026-Q1': 203.4, '2026-Q2': 202.8, '2026-Q3': 202.5 });
  assert.deepEqual(data.hdb.flash, { '2025-Q4': 203.6, '2026-Q1': 203.4, '2026-Q2': 202.7, '2026-Q3': 202.4 });
  assert.deepEqual(data.ura.final['2026-Q3'], { all: 1.4, landed: 2.9, nonLanded: 1.0, ccr: 0.3, rcr: 0.0, ocr: 2.3 });
  assert.deepEqual(data.ura.flash['2026-Q1'], { all: 0.3, landed: -1.8, nonLanded: 1.0, ccr: 0.4, rcr: 0.9, ocr: 1.3 });
  for (const k of Object.keys(data.ura.index['2026-Q3'])) {
    const fromIndex = (data.ura.index['2026-Q3'][k] / data.ura.index['2025-Q4'][k] - 1) * 100;
    const compounded = (['2026-Q1', '2026-Q2', '2026-Q3'].reduce((v, q) => v * (1 + data.ura.final[q][k] / 100), 1) - 1) * 100;
    assert.ok(Math.abs(fromIndex - compounded) < 0.2, `${k}: ${fromIndex} against ${compounded}`);
  }
});

test('the wording follows the direction of the figures', () => {
  const down = text(article(sample()).body);
  assert.match(down, /HDB resale prices fell 0\.2% in the fourth quarter of 2026 and private home prices rose 0\.4%/);
  assert.match(down, /Over the whole of 2026, HDB prices fell 0\.7% and private prices rose 3\.2%/);
  assert.match(down, /did not move together this quarter/);
  assert.match(down, /in 1Q 2026 it went from \+0\.3% to \+0\.9%/);
  const flat = text(article(sample({ hdb: { index: 202.5, change: 0 } })).body);
  assert.match(flat, /HDB resale prices did not change in the fourth quarter/);
  const up = text(article(sample({ hdb: { index: 203.1, change: 0.3 } })).body);
  assert.match(up, /HDB resale prices rose 0\.3%[\s\S]*moved the same way this quarter/);
  assert.equal(signed(-0.5), '−0.5%');
  for (const body of [down, flat, up]) assert.doesNotMatch(body, /undefined|null|NaN/);
});

test('a typing slip or a wrong source stops the build', () => {
  assert.deepEqual(problems(sample()), []);
  assert.match(problems(sample({ hdb: { change: 0.2 } })).join(), /implies/);
  assert.match(problems(sample({ ura: { all: 4 } })).join(), /between landed and non-landed/);
  assert.match(problems(sample({ ura: { year: 6 } })).join(), /compound/);
  assert.match(problems(sample({ ura: { url: 'https://example.com/' } })).join(), /ura\.gov\.sg/);
});

test('the title and description fit search results', () => {
  const a = article(sample());
  assert.ok(a.title.length <= 60, a.title);
  assert.ok(a.description.length >= 110 && a.description.length <= 160, `${a.description.length}`);
  assert.match(render(sample()), /<h1 id="article-title">HDB and private home prices in Q4 2026/);
});
