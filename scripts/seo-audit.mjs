#!/usr/bin/env node
// Checks every sitemap page against the SEO rules that can be tested in code.
// The daily SEO review uses it. Search data and links need Search Console.
//
//   node scripts/seo-audit.mjs          # summary by finding
//   node scripts/seo-audit.mjs --json   # one record per page

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileFor, plain, sitemapPages } from './aeo-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://joetay.com';
const decode = (s = '') => s.replace(/&amp;/g, '&').replace(/&(?:#39|#x27|rsquo);/g, '’').replace(/&quot;/g, '"').trim();
// Rough width: Chinese characters take about two Latin characters.
const width = (s) => [...s].reduce((n, c) => n + (/\p{Script=Han}|[，。：、（）？]/u.test(c) ? 2 : 1), 0);

export function resolveLink(href, from) {
  let url; try { url = new URL(decode(href), from); } catch { return null; }
  if (!/^(www\.)?joetay\.com$/.test(url.hostname) || !/^https?:$/.test(url.protocol)) return null;
  return `${ORIGIN}${url.pathname.replace(/index\.html$/, '')}`;
}

const shingles = (text) => { const w = text.toLowerCase().match(/[\p{L}\p{N}$.%,-]+/gu) || []; const s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' ')); return s; };
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.max(1, Math.min(a.size, b.size)); };

export function audit() {
  const pages = sitemapPages().map(({ url, lastmod }) => {
    const html = fs.readFileSync(path.join(ROOT, fileFor(url)), 'utf8');
    const body = (html.match(/<body\b[\s\S]*<\/body>/i)?.[0] || '').replace(/<header class="jt-sh"[\s\S]*?<\/header>/gi, ' ').replace(/<(nav|footer|dialog)\b[\s\S]*?<\/\1>/gi, ' ');
    const links = [...body.matchAll(/<a\b[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ to: resolveLink(m[1], url), text: plain(m[2]) }));
    return {
      url, lastmod, html, body, text: plain(body), links,
      title: decode(html.match(/<title>([^<]*)/)?.[1]),
      description: decode(html.match(/<meta[^>]*name="description"[^>]*content="([^"]*)"/i)?.[1]),
      h1: plain(body.match(/<h1\b[\s\S]*?<\/h1>/i)?.[0] || ''),
      findings: [],
    };
  });
  const known = new Map(pages.map((p) => [p.url, p]));
  const count = (key) => pages.reduce((m, p) => m.set(p[key], (m.get(p[key]) || 0) + 1), new Map());
  const titles = count('title'); const descriptions = count('description'); const h1s = count('h1');
  const inbound = new Map(pages.map((p) => [p.url, new Set()]));
  for (const p of pages) for (const l of p.links) if (l.to !== p.url && inbound.has(l.to)) inbound.get(l.to).add(p.url);

  for (const p of pages) {
    const f = (name) => p.findings.push(name);
    if (titles.get(p.title) > 1) f('duplicate-title');
    if (descriptions.get(p.description) > 1) f('duplicate-description');
    if (h1s.get(p.h1) > 1) f('duplicate-h1');
    if (width(p.title) > 65) f('title-long');
    if (width(p.title) < 25) f('title-short');
    if (width(p.description) > 165) f('description-long');
    if (width(p.description) < 70) f('description-short');
    if (!/<html[^>]*\blang="/.test(p.html)) f('no-lang');
    if (!/<meta[^>]*name="viewport"/.test(p.html)) f('no-viewport');
    if (!/property="og:image"/.test(p.html)) f('no-og-image');
    if (Buffer.byteLength(p.html) > 1_000_000) f('html-over-1mb');
    if (inbound.get(p.url).size < 3) f(`few-inbound-links`);
    for (const m of p.body.matchAll(/<img\b[^>]*>/gi)) {
      if (!/\bwidth=/.test(m[0]) || !/\bheight=/.test(m[0])) { f('image-without-size'); break; }
    }
    const heads = [...p.body.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
    if (heads.some((h, i) => i && h > heads[i - 1] + 1)) f('heading-level-skipped');
    if (p.links.some((l) => /^(?:click here|here|read more|learn more|more)$/i.test(l.text))) f('vague-link-text');
    if (p.links.some((l) => l.to && l.to.startsWith(ORIGIN) && !known.has(l.to) && /\.html$|\/$/.test(l.to) && !fs.existsSync(path.join(ROOT, fileFor(l.to))))) f('broken-internal-link');
    const ids = new Set([...p.html.matchAll(/\bfor="([^"]+)"/g)].map((m) => m[1]));
    const outsideLabels = p.body.replace(/<label\b[\s\S]*?<\/label>/gi, ' ');
    if ([...outsideLabels.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)].some(([t]) => !/type="(?:hidden|submit|button)"|aria-label(?:ledby)?=|tabindex="-1"/i.test(t) && !ids.has(t.match(/\bid="([^"]+)"/)?.[1]))) f('field-without-label');
    for (const [, lang, href] of p.html.matchAll(/hreflang="([^"]+)"\s+href="([^"]+)"/g)) {
      const other = known.get(href);
      if (href !== p.url && lang !== 'x-default' && (!other || !other.html.includes(`href="${p.url}"`))) f('hreflang-not-returned');
    }
  }
  for (const prefix of ['/hdb-prices/', '/condo-prices/', '/new-launches/']) {
    const group = pages.filter((p) => p.url.startsWith(ORIGIN + prefix) && p.url !== ORIGIN + prefix).map((p) => ({ p, s: shingles(p.text) }));
    for (const a of group) {
      const best = group.filter((b) => b !== a).map((b) => [overlap(a.s, b.s), b.p.url]).sort((x, y) => y[0] - x[0])[0];
      a.p.closest = best && { share: Number(best[0].toFixed(2)), url: best[1] };
      if (best?.[0] > 0.6) a.p.findings.push('mostly-same-text-as-sibling');
    }
  }
  return pages.map(({ html, body, text, links, ...p }) => ({ ...p, inbound: inbound.get(p.url).size, findings: [...new Set(p.findings)] }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pages = audit();
  if (process.argv.includes('--json')) console.log(JSON.stringify(pages, null, 1));
  else {
    const by = new Map();
    for (const p of pages) for (const f of p.findings) by.set(f, [...(by.get(f) || []), p.url.replace(ORIGIN, '')]);
    console.log(`SEO findings across ${pages.length} pages`);
    for (const [f, urls] of [...by].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(urls.length).padStart(4)}  ${f}: ${urls.slice(0, 8).join(' ')}${urls.length > 8 ? ' …' : ''}`);
  }
}
