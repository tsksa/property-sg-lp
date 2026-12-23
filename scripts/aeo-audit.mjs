#!/usr/bin/env node
// Checks every indexable page for what AI search engines and assistants read:
// raw HTML, not what appears after JavaScript runs. The daily AEO review uses it.
//
//   node scripts/aeo-audit.mjs          # summary by finding
//   node scripts/aeo-audit.mjs --json   # one record per page
//   node scripts/aeo-audit.mjs --check  # exit 1 on an error-level finding

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://joetay.com';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
export const plain = (html) => html
  .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&(?:rsquo|#39|#x27);/g, '’').replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ').trim();
const norm = (s) => plain(s).replace(/['‘’"“”]/g, '').replace(/\s+/g, ' ').toLowerCase();
const words = (s) => (s.match(/[\p{Script=Han}]|[\p{L}\p{N}$%.,’'-]+/gu) || []).length;

export function sitemapPages(xml = read('sitemap.xml')) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, block]) => ({
    url: block.match(/<loc>([^<]+)/)[1].trim(), lastmod: block.match(/<lastmod>([^<]+)/)?.[1],
  }));
}
export const fileFor = (url) => {
  const p = url.replace(ORIGIN, '') || '/';
  return p.endsWith('/') ? `${p.slice(1)}index.html` : p.slice(1);
};

function flatten(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => flatten(n, out));
  else if (node && typeof node === 'object') {
    if (node['@type']) out.push(node);
    Object.values(node).forEach((v) => { if (v && typeof v === 'object') flatten(v, out); });
  }
  return out;
}

export function auditPage(url, html, { llms = '', lastmod } = {}) {
  const errors = []; const gaps = [];
  // Some pages put the hero and h1 above <main>, so read the body without the
  // shared header, navigation, footer and cookie notice.
  const main = (html.match(/<body\b[\s\S]*<\/body>/i)?.[0] || '')
    .replace(/<header class="jt-sh"[\s\S]*?<\/header>/gi, ' ').replace(/<(nav|footer|dialog)\b[\s\S]*?<\/\1>/gi, ' ');
  const text = plain(main);
  let nodes = [];
  for (const [, json] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try { flatten(JSON.parse(json), nodes); } catch { errors.push('invalid-json-ld'); }
  }
  const types = new Set(nodes.flatMap((n) => [n['@type']].flat()));
  const meta = (name) => html.match(new RegExp(`<meta[^>]*name="${name}"[^>]*content="([^"]*)"`, 'i'))?.[1];
  const canonical = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
  const h1 = [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => plain(m[1]));
  const h2 = [...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => plain(m[1]));

  if (/noindex|nosnippet|max-snippet:0/i.test(meta('robots') || '')) errors.push('robots-blocks-quoting');
  if (canonical !== url) errors.push('canonical-mismatch');
  if (h1.length !== 1) errors.push(`h1-count-${h1.length}`);
  if (!meta('description')) errors.push('no-description');
  if (words(text) < 200) gaps.push('thin-without-javascript');
  if (!types.has('BreadcrumbList') && url !== `${ORIGIN}/`) gaps.push('no-breadcrumb-schema');

  // Marked-up questions must be readable on the page.
  const seen = norm(html.match(/<body\b[\s\S]*<\/body>/i)?.[0] || '');
  for (const q of nodes.filter((n) => n['@type'] === 'Question')) {
    if (!seen.includes(norm(q.name || ''))) errors.push('faq-schema-question-not-visible');
    else if (q.acceptedAnswer?.text && !seen.includes(norm(q.acceptedAnswer.text))) gaps.push('faq-schema-answer-differs');
  }
  const dated = nodes.find((n) => n.dateModified);
  const modified = dated?.dateModified?.slice(0, 10);
  if (!modified) gaps.push('no-dateModified');
  const visibleDate = /<time\b/i.test(main) || /(?:updated|reviewed|checked|verified|data to|as (?:of|at)|更新|核实|核对)[^.]{0,60}20\d\d/i.test(text);
  if (!visibleDate) gaps.push('no-visible-date');
  if (!/Joe Tay|郑/.test(text)) gaps.push('joe-not-named-in-content');
  if (!/R009618D/.test(html)) gaps.push('no-cea-number');
  if (!nodes.some((n) => String(n['@id'] || '').includes('#joe-tay') || String(n['@id'] || '').includes('#agent'))) gaps.push('schema-not-linked-to-joe');
  if (!/href="https?:\/\/[^"]*(?:\.gov\.sg|cea\.gov|data\.gov)/i.test(main)) gaps.push('no-official-source-link');
  const afterH1 = main.split(/<\/h1>/i)[1] || '';
  // The first real sentence near the h1; short location lines do not count.
  const lead = [...afterH1.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].slice(0, 3).map((m) => plain(m[1])).find((t) => words(t) >= 12) || '';
  if (!lead) gaps.push('no-opening-summary');
  if (llms && !llms.includes(url)) gaps.push('not-in-llms-txt');
  const imgs = [...main.matchAll(/<img\b[^>]*>/gi)].filter(([t]) => !/\balt=/.test(t));
  if (imgs.length) gaps.push('image-without-alt');

  return { url, words: words(text), types: [...types], h1: h1[0], h2, lead, modified, lastmod, errors: [...new Set(errors)], gaps: [...new Set(gaps)] };
}

export function audit() {
  const llms = read('llms.txt');
  return sitemapPages().map(({ url, lastmod }) => {
    const file = fileFor(url);
    if (!fs.existsSync(path.join(ROOT, file))) return { url, errors: ['sitemap-page-missing'], gaps: [] };
    return auditPage(url, read(file), { llms, lastmod });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pages = audit();
  if (process.argv.includes('--json')) console.log(JSON.stringify(pages, null, 1));
  else {
    for (const kind of ['errors', 'gaps']) {
      const by = new Map();
      for (const p of pages) for (const f of p[kind]) by.set(f, [...(by.get(f) || []), p.url.replace(ORIGIN, '')]);
      console.log(`\n${kind.toUpperCase()} across ${pages.length} pages`);
      for (const [f, urls] of [...by].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(urls.length).padStart(4)}  ${f}: ${urls.slice(0, 6).join(' ')}${urls.length > 6 ? ' …' : ''}`);
      if (!by.size) console.log('   0');
    }
  }
  if (process.argv.includes('--check') && pages.some((p) => p.errors.length)) process.exitCode = 1;
}
