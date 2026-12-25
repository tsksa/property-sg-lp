import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VALIDATE_WORKFLOW = path.join(ROOT, '.github', 'workflows', 'validate.yml');
const workflow = fs.readFileSync(VALIDATE_WORKFLOW, 'utf8');
const NODE_WORKFLOWS = [
  'canary.yml',
  'data-freshness.yml',
  'refresh-estate-pages.yml',
  'search-growth-report.yml',
  'validate.yml',
];

// The bug this pins: validate.yml hand-picked a handful of check/test scripts
// (check-consistency, check-new-launches, sitemap-lastmod, JSON-LD/feed lint)
// instead of running `npm run check`. That left 11 of the 13 check:*/test:*
// scripts in package.json — including tests/calculator-rules.test.mjs and
// tests/stamp-duty-rules.test.mjs, which pin the exact money-figure regression
// that previously overstated a buyer's max budget by ~$64k — never executed in
// CI. A PR could reintroduce that bug, break the shared header/footer
// injection, or corrupt a generated page and still show a green Validate check.
//
// This asserts the workflow actually invokes the full suite rather than trying
// to enumerate every individual script it must cover — cheap to keep true, and
// it fails today (pre-fix) with npm run check absent from validate.yml.
test('CI runs the full npm run check suite, not a hand-picked subset', () => {
  assert.match(
    workflow,
    /\bnpm run check\b|\bnpm test\b/,
    'validate.yml must run `npm run check` (or `npm test`) so every check:*/test:* ' +
      'script in package.json — not just the ones hand-picked into this workflow — ' +
      'runs on every PR',
  );
});

test('production canary is read-only and delegates form checks to the tested script', () => {
  const canary = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'canary.yml'), 'utf8');

  assert.match(canary, /node scripts\/production-form-health\.mjs/);
  assert.doesNotMatch(canary, /-X\s+POST|--request\s+POST/, 'production canary must never submit a lead payload');
});

test('homepage canary accepts the current page and rejects missing contracts', () => {
  const canary = fs.readFileSync(path.join(ROOT, '.github/workflows/canary.yml'), 'utf8');
  const step = canary.split('      - name: Homepage serves current content (not a stale/error shell)')[1]
    .split('      - name:')[0].split('        run: |\n')[1]
    .split('\n').map(line => line.replace(/^          /, '')).join('\n');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  // Stream large fixtures over stdin to avoid Linux's per-environment-variable limit.
  const run = (body, failure = '0') => {
    const result = spawnSync('bash', ['-e', '-c',
      'curl() { cat; return "$CURL_FAILURE"; };\n' + step],
      { encoding: 'utf8', input: body, env: { ...process.env, CURL_FAILURE: failure } });
    assert.ifError(result.error);
    assert.notEqual(result.status, null, 'canary process must exit normally');
    return result;
  };
  assert.equal(run(html).status, 0);
  assert.equal(run(html + ' '.repeat(256 * 1024)).status, 0, 'large fixtures must work');
  assert.doesNotMatch(step, /heroValuationLink/);
  for (const marker of ['id="heroEstimate"', 'id="heroPostal"', 'id="heroTalkLink"',
    'rel="canonical" href="https://joetay.com/"']) {
    assert.notEqual(run(html.replaceAll(marker, '')).status, 0, marker);
  }
  assert.notEqual(run('<html>Service unavailable</html>').status, 0);
  assert.notEqual(run(html, '22').status, 0, 'HTTP failures must fail even with a valid-looking body');
});

test('CI validates every pull request and push to main without fragile path filters', () => {
  const permissionsIndex = workflow.indexOf('\npermissions:');
  assert.notEqual(permissionsIndex, -1, 'validate.yml has no permissions block after its triggers');
  const triggers = workflow.slice(0, permissionsIndex);

  assert.match(
    triggers,
    /\n  pull_request:\n    branches: \[main\](?:\n|$)/,
    'Validate must run for pull requests targeting main',
  );
  assert.match(
    triggers,
    /\n  push:\n    branches: \[main\](?:\n|$)/,
    'Validate must run for pushes to main',
  );
  assert.doesNotMatch(
    triggers,
    /^\s+(?:paths|paths-ignore):/m,
    'Validate must not use path filters: they previously let script-only merges bypass the full suite',
  );
});

test('Netlify builds and every Node workflow use the Node 22 runtime required by dependencies', () => {
  const nvmVersion = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim();
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  assert.equal(nvmVersion, '22', '.nvmrc must pin Netlify builds and Functions to Node 22');
  assert.equal(
    packageJson.engines?.node,
    '>=22.12.0',
    'package.json must reject Node versions below the @netlify/blobs v11 minimum',
  );

  for (const filename of NODE_WORKFLOWS) {
    const contents = fs.readFileSync(path.join(ROOT, '.github', 'workflows', filename), 'utf8');
    assert.match(contents, /node-version: ["']22["']/, `${filename} must run on Node 22`);
    assert.doesNotMatch(contents, /node-version: ["']20["']/, `${filename} still declares Node 20`);
  }
});

// GitHub blocks pull_request_target on public repositories by default, which
// stopped every pull request reaching the Notion log in December 2026 (JOE-507).
test('the Notion log listens to pull requests and skips only events without its key', (t) => {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/notion-sync.yml'), 'utf8');
  assert.match(yml, /\n  pull_request:\n/);
  assert.doesNotMatch(yml, /^  pull_request_target:/m);
  const script = yml.split("<<'PYTHON'\n")[1].split('\n          PYTHON')[0].replace(/^ {10}/gm, '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notion-sync-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const eventPath = path.join(dir, 'event.json');
  const run = (repo, actor) => {
    fs.writeFileSync(eventPath, JSON.stringify({ action: 'opened', pull_request: {
      number: 1, state: 'open', html_url: 'https://github.com/o/r/pull/1', head: { ref: 'b', sha: 'c', repo: { full_name: repo } } } }));
    // No key and no network: a run that tries to record must stop with an error.
    return spawnSync('python3', ['-'], { input: script, encoding: 'utf8', env: { PATH: process.env.PATH, NOTION_TOKEN: '',
      GITHUB_EVENT_PATH: eventPath, GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '1', GITHUB_ACTOR: actor } });
  };
  for (const skipped of [run('o/r', 'dependabot[bot]'), run('someone/r', 'someone')]) {
    assert.equal(skipped.status, 0, skipped.stderr);
    assert.match(skipped.stdout, /Not recorded in Notion/);
  }
  const missingKey = run('o/r', 'tsksa');
  assert.notEqual(missingKey.status, 0, 'a missing key must still fail for this repository');
  assert.match(missingKey.stderr, /Set the NOTION_TOKEN Actions secret/);
});
