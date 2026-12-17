import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function run(mode, entry, action) {
  const root = mkdtempSync(path.resolve('.artifacts/lifecycle-'));
  const receipt = path.join(root, 'receipt.json');
  const summary = path.join(root, 'summary.md');
  const stats = path.join(root, 'stats.json');
  const plan = path.join(root, 'plan.json');
  writeFileSync(plan, mode === 'train-failure' ? 'invalid-json' : JSON.stringify({ noop: true }));
  const args = ['--import', path.resolve('test/lifecycle-preload.mjs'), ...entry];
  try {
    const result = spawnSync(process.execPath, args, {
      cwd: process.cwd(), timeout: 40_000, killSignal: 'SIGKILL', maxBuffer: 131072, encoding: 'utf8',
      env: { ...process.env, FUSION_LIFECYCLE_CASE: mode, FUSION_LIFECYCLE_STATS: stats,
        QUEUE_RECEIPT_PATH: receipt, GITHUB_STEP_SUMMARY: summary, TRAIN_PLAN_PATH: plan,
        CLOUDFLARE_ACCOUNT_ID: 'fixture', CLOUDFLARE_API_TOKEN: 'fixture-token' },
    });
    assert.equal(result.error, undefined, `CLI did not finish within 40 seconds: ${result.error?.code}`);
    assert.equal(result.signal, null, 'CLI was terminated by a signal');
    action({ ...result, receipt, summary, events: JSON.parse(readFileSync(stats, 'utf8')) });
  } finally { rmSync(root, { recursive: true }); }
}

test('lifecycle: importing existing CLIs neither runs nor exits', () => {
  run('import', ['--input-type=module', '--eval', "await import('./scripts/observe-deploy-queue.mjs'); await import('./scripts/deploy-train.mjs'); console.log('imports-complete');"], result => {
    assert.equal(result.status, 0);
    assert.match(result.stdout, /imports-complete/);
    assert.deepEqual(result.events, []);
  });
});

test('lifecycle: observer exits after success despite a remaining handle', () => {
  run('success', ['scripts/observe-deploy-queue.mjs'], result => {
    assert.equal(result.status, 0, result.stderr.slice(0, 600));
    const state = JSON.parse(readFileSync(result.receipt, 'utf8'));
    assert.equal(state.percentage, 50);
    assert.match(readFileSync(result.summary, 'utf8'), /Queue/i);
    assert.equal(result.events.filter(value => value === 'socket-close').length, 1);
    assert.equal(result.events.filter(value => value.startsWith('DELETE ')).length, 1);
  });
});

test('lifecycle: stalled tail deletion is bounded and remains unconfirmed', () => {
  run('stalled', ['scripts/observe-deploy-queue.mjs'], result => {
    assert.equal(result.status, 0, result.stderr.slice(0, 600));
    const evidence = readFileSync(result.receipt, 'utf8') + readFileSync(result.summary, 'utf8') + result.stdout + result.stderr;
    assert.match(evidence, /unconfirmed|unavailable|timed? ?out|timeout|expiry/i);
    assert.equal(result.events.filter(value => value === 'socket-close').length, 1);
    assert.equal(result.events.filter(value => value.startsWith('DELETE ')).length, 1);
  });
});

test('lifecycle: rejected tail deletion preserves its cleanup warning', () => {
  run('rejected', ['scripts/observe-deploy-queue.mjs'], result => {
    assert.equal(result.status, 0, result.stderr.slice(0, 600));
    assert.match(readFileSync(result.receipt, 'utf8'), /unconfirmed|expiry/i);
    assert.equal(result.events.filter(value => value.startsWith('DELETE ')).length, 1);
  });
});

test('lifecycle: no-op train exits successfully despite a remaining handle', () => {
  run('train-noop', ['scripts/deploy-train.mjs'], result => {
    assert.equal(result.status, 0, result.stderr.slice(0, 600));
    assert.deepEqual(result.events, []);
  });
});

test('lifecycle: failed entry points retain a failing exit status', () => {
  for (const [mode, entry] of [['failure', 'scripts/observe-deploy-queue.mjs'], ['train-failure', 'scripts/deploy-train.mjs']]) {
    run(mode, [entry], result => assert.notEqual(result.status, 0));
  }
});
