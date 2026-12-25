#!/usr/bin/env node
// Waits until joetay.com serves a commit, or a later one (JOE-506). The Netlify
// build writes the commit it published to DEPLOY_MARKER. If the marker never
// moves, this gives up quietly after the limit, which is the fixed wait it replaced.
//
//   node scripts/wait-for-deploy.mjs <sha> [max-seconds]

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEPLOY_MARKER } from './build-publish-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const isAncestor = (older, newer) =>
  spawnSync('git', ['merge-base', '--is-ancestor', older, newer], { cwd: ROOT, stdio: 'ignore' }).status === 0;

// Only main is published, so a live commit that is not behind this one is newer:
// Netlify skipped ahead, and that deploy contains this commit.
export function isPublished(live, sha, ancestor = isAncestor) {
  if (!/^[0-9a-f]{40}$/.test(live)) return false;
  return live === sha || !ancestor(live, sha);
}

async function liveCommit() {
  try {
    const response = await fetch(`https://joetay.com/${DEPLOY_MARKER}?t=${Date.now()}`, { signal: AbortSignal.timeout(10_000) });
    return response.ok ? (await response.text()).trim() : '';
  } catch { return ''; }
}

export async function waitForDeploy(sha, { maxMs, everyMs = 5000, read = liveCommit, ancestor } = {}) {
  const deadline = Date.now() + maxMs;
  for (;;) {
    if (isPublished(await read(), sha, ancestor)) return true;
    const left = deadline - Date.now();
    if (left <= 0) return false;
    await delay(Math.min(everyMs, left));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [sha, seconds = '300'] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(sha ?? '') || !(Number(seconds) > 0)) {
    console.error('Usage: node scripts/wait-for-deploy.mjs <sha> [max-seconds]');
    process.exit(1);
  }
  const started = Date.now();
  const live = await waitForDeploy(sha, { maxMs: Number(seconds) * 1000 });
  const waited = Math.round((Date.now() - started) / 1000);
  console.log(live ? `${sha.slice(0, 8)} is live after ${waited}s` : `::warning::No sign of ${sha.slice(0, 8)} on the live site after ${waited}s; carrying on`);
}
