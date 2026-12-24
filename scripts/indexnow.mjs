#!/usr/bin/env node
// Tells IndexNow (Bing, and engines that share its feed) which pages changed.
// Google does not use IndexNow. Only pages whose title, description or visible
// text changed are sent, so a shared header edit does not announce every page.
//
//   node scripts/indexnow.mjs <before-sha> <after-sha>          # print the list
//   node scripts/indexnow.mjs <before-sha> <after-sha> --send   # submit it
//
// The key is public by design: IndexNow checks that <key>.txt is on the site.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileFor, plain, sitemapPages } from './aeo-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'joetay.com';
export const keyFile = () => fs.readdirSync(ROOT).find((name) => /^[0-9a-f]{32}\.txt$/.test(name));

const strings = (html) => [html.match(/<title>([^<]*)/)?.[1], html.match(/<meta name="description" content="([^"]*)/)?.[1],
  plain((html.match(/<body\b[\s\S]*<\/body>/i)?.[0] || html).replace(/<header class="jt-sh"[\s\S]*?<\/header>/gi, ' ').replace(/<(nav|footer|dialog)\b[\s\S]*?<\/\1>/gi, ' '))].join('\n');
export const contentChanged = (before, after) => before == null || strings(before) !== strings(after);

export function payload(urls, key) {
  return { host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList: urls };
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const at = (sha, file) => { try { return git('show', `${sha}:${file}`); } catch { return null; } };

// A page that left the sitemap is announced too, so Bing learns it is gone.
export const removedUrls = (beforeXml, afterXml) => {
  const now = new Set(sitemapPages(afterXml).map((p) => p.url));
  return sitemapPages(beforeXml).map((p) => p.url).filter((url) => !now.has(url));
};

export function changedUrls(before, after) {
  const afterXml = at(after, 'sitemap.xml') ?? '';
  const touched = new Set(git('diff', '--name-only', before, after).split('\n').filter(Boolean));
  const changed = sitemapPages(afterXml).map((p) => p.url).filter((url) => {
    const file = fileFor(url);
    if (!touched.has(file)) return false;
    const now = at(after, file);
    return now != null && contentChanged(at(before, file), now);
  });
  return [...changed, ...removedUrls(at(before, 'sitemap.xml') ?? '', afterXml)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [before, after] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!before || !after) { console.error('Usage: node scripts/indexnow.mjs <before-sha> <after-sha> [--send]'); process.exit(1); }
  const urls = changedUrls(before, after);
  console.log(urls.length ? urls.join('\n') : 'No page content changed');
  if (urls.length && process.argv.includes('--send')) {
    const key = keyFile().replace('.txt', '');
    const live = await fetch(`https://${HOST}/${key}.txt`);
    if (!live.ok || (await live.text()).trim() !== key) { console.error('::error::IndexNow key file is not live'); process.exit(1); }
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload(urls, key)),
    });
    console.log(`IndexNow replied ${res.status} for ${urls.length} page(s)`);
    if (![200, 202].includes(res.status)) process.exit(1);
  }
}
