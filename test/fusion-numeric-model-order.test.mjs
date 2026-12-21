import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  compareArchives,
  summarizePairs,
} from '../benchmarks/fusion/fixtures/ds1000-numeric-repair/direct-pair.mjs';

const draw = (publicPass, held, time) => ({
  public: publicPass,
  held: [held],
  full: publicPass && held,
  available: true,
  prompt_tokens: 2,
  output_tokens: 3,
  elapsed_ns: time,
});

test('a public-passing wrong lead hides a full peer solution; reversing order avoids it', async () => {
  const row = { id: 1, scores: { qwen: draw(true, false, 7), llama: draw(true, true, 11) } };
  const report = await summarizePairs([row]);
  assert.deepEqual(report.coverage.llamaOnly, [1]);
  assert.deepEqual(report.routes.qwenThenLlama.hiddenFullRescues, [1]);
  assert.equal(report.routes.qwenThenLlama.calls, 1);
  assert.equal(report.routes.llamaThenQwen.full, 1);
});

test('retain a rejected lead until the peer actually passes; charge the attempted peer', async () => {
  const rows = [
    { id: 2, scores: { qwen: draw(false, true, 5), llama: draw(true, false, 6) } },
    { id: 3, scores: { qwen: draw(false, false, 4), llama: draw(false, true, 8) } },
  ];
  const { routes } = await summarizePairs(rows);
  assert.deepEqual(routes.qwenThenLlama.heldLosses, [2]);
  assert.equal(routes.qwenThenLlama.elapsedNs, 23);
  assert.equal(routes.llamaThenQwen.calls, 3);
  assert.equal(routes.llamaThenQwen.held, 1);
});

test('blind pairs reproduce the published comparisons and the original Qwen-led route', () => {
  const fixture = new URL('../benchmarks/fusion/fixtures/ds1000-numeric-repair/', import.meta.url);
  const actual = execFileSync(process.execPath, [fileURLToPath(new URL('direct-pair.mjs', fixture))], {
    encoding: 'utf8',
  });
  assert.equal(actual, readFileSync(new URL('direct-pair-results.json', fixture), 'utf8'));
});

test('an ungradable archived dependency stays unknown in the paired comparison', async () => {
  const anchor = draw(true, true, 2);
  const earlier = [{ id: 9, origin: 9, library: 'Numpy', scores: { anchor } }];
  const archive = [{
    ...earlier[0],
    scores: {
      '4o': { status: 'missing_module', full: null, public: null, held: [null] },
      turbo: draw(true, false, 2),
    },
  }];
  const report = await compareArchives(archive, earlier);
  assert.deepEqual(report['4o'].ungradedFull, [9]);
  assert.deepEqual(report['4o'].ungradedHeld, [9]);
  assert.deepEqual(report['4o'].repairOnlyFull, []);
  assert.deepEqual(report.turbo.repairOnlyFull, [9]);
});

test('the optional SymPy result belongs to the same archived answers and selected local artifact', () => {
  const fixture = new URL('../benchmarks/fusion/fixtures/ds1000-numeric-repair/', import.meta.url);
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixture)));
  const extra = read('archive-sympy.json');
  const archive = read('archive-baselines.json').rows.find((r) => r.id === extra.row.id);
  const study = read('grades.json').rows.find((r) => r.id === extra.row.id);
  assert.equal(study.category, 'pass');
  assert.equal(extra.request, study.scores.anchor.request);
  const pair = read('direct-pair-grades.json').rows.find((r) => r.id === extra.row.id);
  assert.equal(extra.llamaRequest, pair.scores.llama.request);
  for (const model of ['qwen', 'llama']) {
    assert.equal(extra.localAnswers[model], pair.scores[model].answer_sha256);
  }
  for (const model of ['4o', 'turbo']) {
    assert.equal(extra.archiveAnswers[model], archive.scores[model].answer_sha256);
  }
  assert.equal(archive.scores['4o'].status, 'missing_module');
  assert.equal(archive.scores['4o'].full, null);
  assert.equal(extra.row.scores.reference.full, true);
  for (
    const [verified, original] of [[extra.row.scores.local, study.scores.anchor], [
      extra.row.scores.turbo,
      archive.scores.turbo,
    ]]
  ) {
    for (const field of ['full', 'public', 'held']) assert.deepEqual(verified[field], original[field]);
  }
});

test('both archived-lead CLI configurations match the public-only policy on the full panels', () => {
  const fixture = new URL('../benchmarks/fusion/fixtures/ds1000-numeric-repair/', import.meta.url);
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixture)));
  const cli = read('direct-pair-cli.json'), reports = read('direct-pair-results.json');
  assert.deepEqual(Object.keys(cli).sort(), ['Numpy', 'Scipy']);
  for (const [library, rows] of Object.entries(cli)) {
    assert.deepEqual(Object.keys(rows).sort(), ['thenLlama', 'thenQwen']);
    for (const [route, row] of Object.entries(rows)) {
      const src = reports[library].exploratoryGpt4oLead[route];
      assert.equal(row.tasks, reports[library].tasks);
      assert.equal(row.gatewayBodies, src.calls - row.tasks);
      for (const key of ['full', 'held', 'calls']) assert.equal(row[key], src[key]);
    }
  }
});
