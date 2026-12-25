#!/usr/bin/env node

/**
 * Per-URL index status from Search Console's URL Inspection API (JOE-448).
 *
 * The page-indexing report in the Search Console UI only gives counts and a
 * 1,000-row sample per reason. This asks Google about every sitemap URL —
 * coverage state, last crawl time, Google-selected canonical — so the weekly
 * report shows which pages Google has never fetched and whether that is
 * shrinking. Read-only: the API cannot request indexing (that stays a manual
 * Search Console action), it only reports what Google already knows.
 */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  ReportError,
  createServiceAccountAccessToken,
  parseServiceAccount,
} from './search-growth-report.mjs';

const INSPECT_ENDPOINT =
  'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
const SITEMAP_URL = new URL('../sitemap.xml', import.meta.url);
const PUBLIC_SITEMAP = 'https://joetay.com/sitemap.xml';
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;
// The API allows 600 inspections a minute per property; five workers with a
// short pause each stay well under it.
// Google takes 5 to 7 seconds per URL, so 15 at once is roughly 150 a minute,
// well inside the 600 a minute URL Inspection allows per property.
const DEFAULT_CONCURRENCY = 15;
const DEFAULT_SPACING_MS = 150;

// Groups follow the site's URL structure, so a template-wide crawl problem
// (every town page, every district page) shows up as one line.
const GROUPS = [
  ['Industrial guides', /^\/industrial\/(?:[^/]+\/)?$/],
  ['HDB town pages', /^\/hdb-prices\/[^/]+\/$/],
  ['HDB prices hub', /^\/hdb-prices\/$/],
  ['Condo district pages', /^\/condo-prices\/[^/]+\/$/],
  ['Condo prices hub', /^\/condo-prices\/$/],
  ['New launch pages', /^\/new-launches\/.+/],
  ['New launches hub', /^\/new-launches\/$/],
  ['Insights', /^\/insights\/.+/],
  ['Chinese pages', /^\/zh\//],
  ['Calculators', /calculator\/$/],
];

export function readSitemapUrls(sitemapXml) {
  const urls = new Set();
  for (const match of String(sitemapXml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    urls.add(match[1]);
  }
  return [...urls];
}

export function groupFor(url) {
  const { pathname } = new URL(url);
  for (const [name, pattern] of GROUPS) {
    if (pattern.test(pathname)) return name;
  }
  return 'Other pages';
}

// Collapse Google's coverage strings into the buckets that matter for crawl
// work. "Discovered" means Google knows the URL but has never fetched it.
export function bucketFor(result) {
  if (result.error) return 'error';
  const coverage = String(result.coverageState || '').toLowerCase();
  if (result.verdict === 'PASS' || coverage.startsWith('submitted and indexed') || coverage.startsWith('indexed')) {
    return 'indexed';
  }
  if (coverage.includes('discovered')) return 'discovered';
  if (coverage.includes('crawled')) return 'crawled';
  if (coverage.includes('unknown to google')) return 'unknown';
  return 'other';
}

export function normalizeInspection(url, payload) {
  const status = payload?.inspectionResult?.indexStatusResult;
  if (!status) {
    return { url, error: 'No indexStatusResult in the API response.' };
  }
  return {
    url,
    verdict: status.verdict ?? null,
    coverageState: status.coverageState ?? null,
    indexingState: status.indexingState ?? null,
    robotsTxtState: status.robotsTxtState ?? null,
    pageFetchState: status.pageFetchState ?? null,
    lastCrawlTime: status.lastCrawlTime ?? null,
    crawledAs: status.crawledAs ?? null,
    googleCanonical: status.googleCanonical ?? null,
    userCanonical: status.userCanonical ?? null,
    referringUrls: Array.isArray(status.referringUrls) ? status.referringUrls : [],
    sitemaps: Array.isArray(status.sitemap) ? status.sitemap : [],
  };
}

function inspectionErrorFor(status) {
  if (status === 401 || status === 403) {
    return `access denied (HTTP ${status})`;
  }
  if (status === 429) return 'quota exceeded (HTTP 429)';
  return `HTTP ${status}`;
}

// The per-page inspection can omit the referring sitemap. Ask Google about
// the exact published file separately, without submitting or modifying it.
export async function readSitemapStatus({ accessToken, siteUrl, fetchImpl = globalThis.fetch }) {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(PUBLIC_SITEMAP)}`;
  const unavailable = reason => ({ path: PUBLIC_SITEMAP, status: 'unavailable', reason });
  let data;
  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 404) return { path: PUBLIC_SITEMAP, status: 'not-found' };
    if (!response.ok) return unavailable(inspectionErrorFor(response.status));
    data = await response.json();
  } catch {
    return unavailable('request failed or returned unreadable data');
  }
  if (data?.path !== PUBLIC_SITEMAP) return unavailable('unexpected sitemap response');
  // Google's int64 counts can be strings. Omitted values are unknown, not zero.
  const count = value => (typeof value === 'string' || typeof value === 'number') &&
    /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const web = Array.isArray(data.contents) ? data.contents.find(row => row?.type === 'web') : null;
  return {
    path: PUBLIC_SITEMAP,
    status: 'reported',
    lastDownloaded: date(data.lastDownloaded),
    lastSubmitted: date(data.lastSubmitted),
    isPending: typeof data.isPending === 'boolean' ? data.isPending : null,
    webUrls: count(web?.submitted),
    warnings: count(data.warnings),
    errors: count(data.errors),
  };
}

function sitemapNote(sitemap) {
  if (!sitemap) return [];
  const label = `**[Sitemap](${sitemap.path})**`;
  if (sitemap.status === 'not-found') {
    return [`${label} Google returned no record for this file on the selected property. Check the Sitemaps report.`, ''];
  }
  if (sitemap.status !== 'reported') {
    return [`${label} Download status unavailable (${sitemap.reason}). The URL inspections below are independent.`, ''];
  }
  const pending = sitemap.isPending == null ? '—' : sitemap.isPending ? 'Yes' : 'No';
  return [
    `${label} A download confirms that Google fetched the file. URL Inspection provides the indexing counts below. Missing values appear as —.`,
    '',
    '| Last download (UTC) | Last submission (UTC) | Pending | Web URLs | Warnings | Errors |',
    '| --- | --- | --- | ---: | ---: | ---: |',
    `| ${cell(sitemap.lastDownloaded)} | ${cell(sitemap.lastSubmitted)} | ${pending} | ${cell(sitemap.webUrls)} | ${cell(sitemap.warnings)} | ${cell(sitemap.errors)} |`,
    '',
  ];
}

export async function inspectUrl({
  accessToken,
  siteUrl,
  url,
  fetchImpl = globalThis.fetch,
  retryBaseDelayMs = RETRY_BASE_DELAY_MS,
}) {
  let lastError = 'request failed';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    timeout.unref?.();
    try {
      const response = await fetchImpl(INSPECT_ENDPOINT, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ inspectionUrl: url, siteUrl, languageCode: 'en-US' }),
        signal: controller.signal,
      });
      if (response.ok) {
        let payload;
        try {
          payload = await response.json();
        } catch {
          return { url, error: 'unreadable API response' };
        }
        return normalizeInspection(url, payload);
      }
      lastError = inspectionErrorFor(response.status);
      const transient = response.status === 429 || response.status >= 500;
      if (!transient) break;
    } catch {
      lastError = 'request failed or timed out';
    } finally {
      globalThis.clearTimeout(timeout);
    }
    if (attempt < MAX_ATTEMPTS - 1) await delay(retryBaseDelayMs * 2 ** attempt);
  }
  return { url, error: lastError };
}

export function summarizeInspections(results, generatedAt) {
  const buckets = { indexed: 0, crawled: 0, discovered: 0, unknown: 0, other: 0, error: 0 };
  const groups = new Map();
  for (const result of results) {
    const bucket = bucketFor(result);
    buckets[bucket] += 1;
    const group = groupFor(result.url);
    if (!groups.has(group)) {
      groups.set(group, { group, total: 0, indexed: 0, crawled: 0, discovered: 0, unknown: 0, other: 0, error: 0 });
    }
    const row = groups.get(group);
    row.total += 1;
    row[bucket] += 1;
  }
  const neverCrawled = results
    .filter((result) => !result.error && !result.lastCrawlTime && bucketFor(result) !== 'indexed')
    .map((result) => result.url)
    .sort();
  const canonicalMismatches = results
    .filter(
      (result) =>
        result.googleCanonical &&
        result.userCanonical &&
        result.googleCanonical !== result.userCanonical,
    )
    .map((result) => ({
      url: result.url,
      userCanonical: result.userCanonical,
      googleCanonical: result.googleCanonical,
    }));
  return {
    generatedAt,
    totalUrls: results.length,
    buckets,
    groups: [...groups.values()].sort((a, b) => a.group.localeCompare(b.group)),
    neverCrawled,
    canonicalMismatches,
    results,
  };
}

function cell(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replace(/\s+/g, ' ');
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function nextIndexCheck(row) {
  if (row.error) return 'Retry the inspection. Coverage is unconfirmed.';
  if (row.robotsTxtState === 'DISALLOWED' || row.indexingState?.startsWith('BLOCKED')) {
    return 'Check robots.txt, robots meta and HTTP headers.';
  }
  if (row.googleCanonical && row.googleCanonical !== row.url) return 'Compare the selected canonical with this sitemap URL.';
  switch (bucketFor(row)) {
    case 'unknown': return 'Verify the live sitemap and links from indexed pages.';
    case 'discovered': return 'Test the live URL and check crawl access.';
    case 'crawled': return 'Review the rendered page for duplicate or missing content.';
    case 'indexed': return 'Track impressions and clicks.';
    default: return 'Review the coverage reason in URL Inspection.';
  }
}

export function renderIndexStatusMarkdown(summary) {
  const { buckets } = summary;
  // Keep recovered and newly published priority pages visible alongside unresolved URLs.
  const priority = summary.results.filter(row => {
    const path = pathOf(row.url);
    return bucketFor(row) !== 'indexed' || path.startsWith('/industrial/') ||
      path === '/buy/' || path === '/new-launches/river-modern.html' ||
      (row.googleCanonical && row.googleCanonical !== row.url);
  }).sort((a, b) => Number(bucketFor(a) === 'indexed') - Number(bucketFor(b) === 'indexed'));
  const lines = [
    '## Index status of every sitemap URL (URL Inspection API)',
    '',
    `Checked ${summary.totalUrls} sitemap URLs on ${summary.generatedAt.slice(0, 10)}. "Discovered" means Google knows the URL but has never fetched it.`,
    '',
    ...sitemapNote(summary.sitemap),
    '| Indexed | Crawled, not indexed | Discovered, never crawled | Unknown to Google | Other | Errors |',
    '| ---: | ---: | ---: | ---: | ---: | ---: |',
    `| ${buckets.indexed} | ${buckets.crawled} | ${buckets.discovered} | ${buckets.unknown} | ${buckets.other} | ${buckets.error} |`,
    '',
    ...(priority.length ? [
      '### Indexing follow-up',
      '',
      '| URL | Coverage | Last crawl | Next check |',
      '| --- | --- | --- | --- |',
      ...priority.map(row =>
        `| ${cell(pathOf(row.url))} | ${cell(row.error ? 'Inspection failed' : row.coverageState)} | ${row.lastCrawlTime?.slice(0, 10) || '—'} | ${nextIndexCheck(row)} |`),
      '',
    ] : []),
    '### By page group',
    '',
    '| Group | URLs | Indexed | Crawled, not indexed | Discovered | Unknown | Other | Errors |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...summary.groups.map(
      (row) =>
        `| ${cell(row.group)} | ${row.total} | ${row.indexed} | ${row.crawled} | ${row.discovered} | ${row.unknown} | ${row.other} | ${row.error} |`,
    ),
    '',
    `### Never crawled (${summary.neverCrawled.length})`,
    '',
    ...(summary.neverCrawled.length
      ? summary.neverCrawled.map((url) => `- ${pathOf(url)}`)
      : ['- None']),
    '',
  ];
  if (summary.canonicalMismatches.length) {
    lines.push(
      `### Google chose a different canonical (${summary.canonicalMismatches.length})`,
      '',
      '| URL | Declared canonical | Google canonical |',
      '| --- | --- | --- |',
      ...summary.canonicalMismatches.map(
        (row) => `| ${cell(pathOf(row.url))} | ${cell(row.userCanonical)} | ${cell(row.googleCanonical)} |`,
      ),
      '',
    );
  }
  lines.push(
    '### Every URL',
    '',
    '| URL | Coverage | Last crawl | Crawled as |',
    '| --- | --- | --- | --- |',
    ...[...summary.results]
      .sort((a, b) => a.url.localeCompare(b.url))
      .map(
        (row) =>
          `| ${cell(pathOf(row.url))} | ${cell(row.error ? `Error: ${row.error}` : row.coverageState)} | ${cell(row.lastCrawlTime?.slice(0, 10))} | ${cell(row.crawledAs)} |`,
      ),
    '',
  );
  return `${lines.join('\n')}\n`;
}

async function writeAtomic(filePath, content) {
  const temporary = `${filePath}.tmp`;
  await writeFile(temporary, content);
  await rename(temporary, filePath);
}

function parseArguments(argv) {
  let outputDirectory = 'reports/index-status';
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--output-dir' && argv[index + 1]) {
      outputDirectory = argv[index + 1];
      index += 1;
    } else {
      throw new ReportError(
        `Unknown or incomplete argument: ${argv[index]}. Supported option: --output-dir <path>.`,
      );
    }
  }
  return { outputDirectory };
}

export async function main({
  env = process.env,
  argv = process.argv.slice(2),
  fetchImpl = globalThis.fetch,
  now = new Date(),
  sitemapXml = null,
  spacingMs = DEFAULT_SPACING_MS,
  concurrency = DEFAULT_CONCURRENCY,
  retryBaseDelayMs = RETRY_BASE_DELAY_MS,
  log = console.log,
} = {}) {
  const { outputDirectory } = parseArguments(argv);
  const siteUrl = env.GSC_SITE_URL;
  if (!siteUrl) {
    throw new ReportError('Missing GSC_SITE_URL. Set it to the Search Console property identifier.');
  }
  const urls = readSitemapUrls(sitemapXml ?? (await readFile(SITEMAP_URL, 'utf8')));
  const credentials = parseServiceAccount(env.GSC_SERVICE_ACCOUNT_JSON);
  const accessToken = await createServiceAccountAccessToken(credentials, { fetchImpl, now });

  const results = new Array(urls.length);
  const startedAt = Date.now();
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < urls.length) {
      const index = next;
      next += 1;
      results[index] = await inspectUrl({ accessToken, siteUrl, url: urls[index], fetchImpl, retryBaseDelayMs });
      done += 1;
      if (done === 1 || done % 20 === 0 || done === urls.length) {
        log(`Inspected ${done}/${urls.length} URLs in ${Math.round((Date.now() - startedAt) / 1000)}s`);
      }
      if (spacingMs > 0) await delay(spacingMs);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, urls.length)) }, worker));
  // Every URL failing the same way is a configuration problem, not data.
  if (results.length && results.every((result) => result.error)) {
    throw new ReportError(
      `URL Inspection failed for every URL (${results[0].error}). Check that the service account has access to ${siteUrl} and the Search Console API is enabled.`,
    );
  }

  const summary = summarizeInspections(results, now.toISOString());
  summary.sitemap = await readSitemapStatus({ accessToken, siteUrl, fetchImpl });
  await rm(outputDirectory, { recursive: true, force: true });
  await mkdir(outputDirectory, { recursive: true });
  const markdownPath = path.join(outputDirectory, 'index-status.md');
  const jsonPath = path.join(outputDirectory, 'index-status.json');
  await writeAtomic(markdownPath, renderIndexStatusMarkdown(summary));
  await writeAtomic(jsonPath, `${JSON.stringify(summary, null, 2)}\n`);
  log(
    `Inspected ${summary.totalUrls} URLs: ${summary.buckets.indexed} indexed, ${summary.buckets.discovered} discovered but never crawled, ${summary.buckets.error} errors.`,
  );
  return { summary, markdownPath, jsonPath };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((error) => {
    console.error(
      `::error::${error instanceof ReportError ? error.message : 'Unexpected index-status failure; no report was produced.'}`,
    );
    process.exitCode = 1;
  });
}
