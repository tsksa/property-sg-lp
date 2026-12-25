import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildPublishDir, DEPLOY_MARKER } from '../scripts/build-publish-dir.mjs';
import { checkSteps, runAll } from '../scripts/run-checks.mjs';
import { isPublished, waitForDeploy } from '../scripts/wait-for-deploy.mjs';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const { scripts } = JSON.parse(read('package.json'));
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

test('the parallel runner covers every step of npm run check', () => {
  const steps = checkSteps(scripts);
  assert.deepEqual(steps.map((step) => step.name), scripts.check.split(' && '));
  for (const { name, command } of steps) assert.ok(command && !/\|\||;/.test(command), name);
  assert.match(read('.github/workflows/validate.yml'), /run: npm run check:fast\n/);
  assert.equal(scripts['check:fast'], 'node scripts/run-checks.mjs');
});

test('a missing script stops the runner, and npm hooks are kept', () => {
  assert.throws(() => checkSteps({ check: 'npm run gone' }), /no "gone" script/);
  assert.equal(checkSteps({ check: 'npm run a', a: 'node a.mjs', prea: 'node b.mjs' })[0].command, 'npm run a');
});

test('one failure is reported after every step has run, within the limit', async () => {
  const seen = [];
  let active = 0;
  let peak = 0;
  const steps = ['1', '2', '3', '4', '5', '6'].map((name) => ({ name }));
  const failed = await runAll(steps, {
    limit: 2,
    async run({ name }) {
      peak = Math.max(peak, ++active);
      await new Promise(setImmediate);
      active -= 1;
      seen.push(name);
      return { ok: name !== '2', output: '' };
    },
  });
  assert.deepEqual(failed, ['2']);
  assert.deepEqual(seen.sort(), ['1', '2', '3', '4', '5', '6']);
  assert.equal(peak, 2);
});

test('only this commit or a later one counts as live', () => {
  const older = () => true;
  const newer = () => false;
  assert.equal(isPublished(A, A, older), true);
  assert.equal(isPublished(B, A, older), false, 'an earlier deploy is still live');
  assert.equal(isPublished(B, A, newer), true, 'a later deploy contains this commit');
  assert.equal(isPublished('', A, newer), false);
  assert.equal(isPublished('<!DOCTYPE html>', A, newer), false);
});

test('waiting ends when the commit goes live, or at the limit', async () => {
  const answers = ['', B, A];
  assert.equal(await waitForDeploy(A, { maxMs: 5000, everyMs: 1, ancestor: () => true, read: async () => answers.shift() }), true);
  assert.equal(answers.length, 0);
  assert.equal(await waitForDeploy(A, { maxMs: 5, everyMs: 1, ancestor: () => true, read: async () => B }), false);
});

test('a Netlify build records its commit; any other build does not', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-marker-'));
  try {
    buildPublishDir(tmp, undefined, A);
    assert.equal(fs.readFileSync(path.join(tmp, DEPLOY_MARKER), 'utf8'), `${A}\n`);
    buildPublishDir(tmp, undefined, 'HEAD');
    assert.ok(!fs.existsSync(path.join(tmp, DEPLOY_MARKER)));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
