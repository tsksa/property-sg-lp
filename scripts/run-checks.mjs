#!/usr/bin/env node
// Runs every step of `npm run check` several at a time (JOE-506). package.json's
// `check` script stays the only list, so a check added there runs here too.
// Every step runs even after a failure, and any failure fails the command.
//
//   npm run check:fast

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Starting node directly saves an npm start-up per step. npm's pre/post hooks
// would be skipped, so a script that has one still goes through npm.
export function checkSteps(scripts) {
  return scripts.check.split('&&').map((part) => part.trim()).map((name) => {
    const script = name.match(/^npm run ([\w:.-]+)$/)?.[1];
    if (!script) return { name, command: name };
    if (!scripts[script]) throw new Error(`package.json has no "${script}" script`);
    return { name, command: scripts[`pre${script}`] || scripts[`post${script}`] ? name : scripts[script] };
  });
}

const runStep = ({ command }) => new Promise((resolve) => {
  const env = { ...process.env, PATH: `${path.join(ROOT, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}` };
  const child = spawn(command, { cwd: ROOT, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  child.once('error', (error) => resolve({ ok: false, output: `${output}${error.message}\n` }));
  child.once('close', (code) => resolve({ ok: code === 0, output }));
});

export async function runAll(steps, { limit, run = runStep, report = () => {} }) {
  const failed = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, steps.length) }, async () => {
    while (next < steps.length) {
      const step = steps[next++];
      const started = Date.now();
      const result = await run(step);
      if (!result.ok) failed.push(step.name);
      report(step, result, (Date.now() - started) / 1000);
    }
  }));
  return failed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const steps = checkSteps(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts);
  const limit = Math.min(4, os.availableParallelism());
  const started = Date.now();
  const failed = await runAll(steps, {
    limit,
    report(step, { ok, output }, seconds) {
      const line = `${ok ? 'ok    ' : 'FAILED'} ${step.name} (${seconds.toFixed(1)}s)`;
      if (!ok) console.log(`${line}\n${output}`);
      else if (process.env.GITHUB_ACTIONS) console.log(`::group::${line}\n${output}\n::endgroup::`);
      else console.log(line);
    },
  });
  console.log(`${steps.length - failed.length} of ${steps.length} checks passed in ${Math.round((Date.now() - started) / 1000)}s, ${limit} at a time`);
  if (failed.length) {
    console.error(`${process.env.GITHUB_ACTIONS ? '::error::' : ''}Failed: ${failed.join(', ')}`);
    process.exit(1);
  }
}
