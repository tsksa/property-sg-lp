// Copies the public site, and nothing else, into the directory Netlify deploys
// (netlify.toml: publish = "_site").
//
// Why this exists (JOE-450): Netlify used to publish the repository root, so
// AGENTS.md, CLAUDE.md, package.json, linear-triage.csv, every build script,
// every test and the Netlify Functions source were public URLs. Forced 404s in
// _redirects did not close it: on the deploy preview /AGENTS.md returned 404 but
// /agents.md, /Scripts/... and /scripts%2F... still served the files, because
// redirect rules match case-sensitively while Netlify serves files
// case-insensitively. An allowlist copy means internal files are never uploaded.
//
// Add a new top-level page, folder or asset to SITE_ENTRIES or it will not be
// deployed. tests/private-tooling-not-published.test.mjs fails until every
// tracked top-level entry is classified as site or internal.
//
// Run: node scripts/build-publish-dir.mjs <out-dir>

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Written into every directory this script builds, so a rerun may replace it.
// Dot-prefixed, so Netlify does not deploy it.
const MARKER = '.publish-dir';
// Names the commit a Netlify build published, so scripts/wait-for-deploy.mjs can
// tell when it is live. The repository is public, so the commit id is too.
export const DEPLOY_MARKER = '.well-known/deployed-commit.txt';

export const SITE_ENTRIES = [
  '404.html', 'index.html', 'privacy-policy.html', 'valuation.html',
  '_redirects', '003f644aecac117b3d719b7b9750e5eb.txt', 'humans.txt', 'llms.txt', 'robots.txt', 'sitemap.xml', 'site.webmanifest', 'sw.js',
  '.well-known', 'about-joe', 'assets', 'bto-calculator', 'buy', 'calculator', 'condo-prices',
  'downloads', 'faq', 'glossary', 'hdb-prices', 'img', 'industrial', 'insights', 'js', 'neighbour-prices',
  'new-launches', 'renovation-loan-calculator', 'rent', 'rent-out', 'sell', 'sell-hdb',
  'stamp-duty-calculator', 'zh',
];
// Favicons, the social preview and Joe's portrait sit at the root.
export const SITE_ROOT_IMAGE = /^[\w.-]+\.(?:jpe?g|png|webp|ico|svg)$/;

export function siteEntries(root = ROOT) {
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => SITE_ENTRIES.includes(entry.name) || (entry.isFile() && SITE_ROOT_IMAGE.test(entry.name)))
    .map((entry) => entry.name)
    .sort();
}

// Keep the shared files as the source of truth. Embed first-paint dependencies
// at their original cascade positions on the two valuation entry points.
function inlineFirstPaintAssets(target, page, marker, assets) {
  const file = path.join(target, page);
  let html = fs.readFileSync(file, 'utf8');
  for (const name of assets) {
    const js = name.endsWith('.js');
    const tag = js ? 'script' : 'style';
    const original = js ? `<script src="/assets/${name}"></script>`
      : `<link rel="stylesheet" href="/assets/${name}"${name === 'mobile-header.css' ? ' data-jt-mobile-header-assets' : ''}>`;
    const content = fs.readFileSync(path.join(target, 'assets', name), 'utf8');
    if (html.split(original).length !== 2 || /<\/(?:style|script)\b/i.test(content) ||
        (!js && /@import|url\(\s*["']?(?!["']|data:|\/|https?:)/i.test(content))) {
      throw new Error(`Check ${page} embedding for ${name}`);
    }
    html = html.replace(original, () => `<${tag} data-${marker}-asset="${name}">${content}</${tag}>`);
  }
  fs.writeFileSync(file, html);
}

// Ship the shared scripts without their comments. conversion-tracking.js alone
// carries over 2KB of them, which fails the Lighthouse unminified-javascript gate
// on every page. Only whole-line // comments go, and a
// script that no longer parses stops the build. Scripts with template literals
// are left alone, since a line inside one could start with //.
export function stripLineComments(source, name = 'script') {
  if (source.includes('`')) return source;
  const out = source.replace(/^[ \t]*\/\/.*(?:\r?\n|$)/gm, '');
  try { new vm.Script(out, { filename: name }); } catch (error) {
    throw new Error(`Comment removal broke ${name}: ${error.message}`);
  }
  return out;
}

// Only the two modules named below opt in. Preserve line numbers, inline
// comments and literal contents, including the town list's \u00a0 spacer.
export function compactBrowserModule(source, name) {
  const lines = source.split(/\r?\n/);
  const out = lines.map((line, i) => {
    const text = line.replace(/^[ \t]+/, '');
    if (text.startsWith('//')) return '';
    // Multi-line strings can contain significant indentation and // text.
    // Reject continuations and any template outside this file's simple subset.
    const rest = text.replace(/`(?:[^`\\$]|\\u[\da-fA-F]{4}|\$(?!\{)|\$\{[^{}`]*\})*`/g, '');
    if (rest.includes('`') || /\\$/.test(text) || /\/\*(?!.*\*\/)/.test(text)) {
      throw new Error(`${name}:${i + 1}: check for multi-line literals or comments before compacting`);
    }
    return text;
  }).join('\n');
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: out, stdio: 'pipe' });
  return out;
}

function stripAssetComments(target) {
  for (const dir of ['assets', 'js']) {
    for (const name of fs.readdirSync(path.join(target, dir))) {
      const compact = dir === 'assets' && (name === 'block-estimate.js' || name === 'town-sales.mjs');
      if (!compact && !name.endsWith('.js')) continue;
      const file = path.join(target, dir, name);
      const source = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(file, compact
        ? compactBrowserModule(source, name)
        : stripLineComments(source, name));
    }
  }
}

export function buildPublishDir(out, root = ROOT, commit = process.env.COMMIT_REF) {
  const target = path.resolve(root, out);
  if (!path.relative(target, root).startsWith('..')) {
    throw new Error(`${target} is the repository or one of its parents`);
  }
  const missing = SITE_ENTRIES.filter((name) => !fs.existsSync(path.join(root, name)));
  if (missing.length) throw new Error(`site entries missing from the checkout: ${missing.join(', ')}`);
  if (fs.existsSync(target)) {
    if (fs.readdirSync(target).length && !fs.existsSync(path.join(target, MARKER))) {
      throw new Error(`${target} is not empty and was not built by this script; refusing to replace it`);
    }
    fs.rmSync(target, { recursive: true, force: true });
  }
  fs.mkdirSync(target, { recursive: true });
  const entries = siteEntries(root);
  for (const name of entries) {
    fs.cpSync(path.join(root, name), path.join(target, name), { recursive: true });
  }
  stripAssetComments(target);
  const shared = ['site-theme.css', 'site-theme.js', 'mobile-header.css'];
  inlineFirstPaintAssets(target, 'index.html', 'home', ['block-estimate.css', ...shared]);
  inlineFirstPaintAssets(target, 'valuation.html', 'valuation', ['block-estimate.css', 'block-alert.css', ...shared]);
  fs.writeFileSync(path.join(target, MARKER), '');
  if (/^[0-9a-f]{40}$/.test(commit ?? '')) fs.writeFileSync(path.join(target, DEPLOY_MARKER), `${commit}\n`);
  return entries;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) {
    console.error('Usage: node scripts/build-publish-dir.mjs <out-dir>');
    process.exit(1);
  }
  const entries = buildPublishDir(out);
  console.log(`publish dir ${out}: copied ${entries.length} site entries`);
}
