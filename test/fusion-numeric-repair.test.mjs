import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { summarize } from '../benchmarks/fusion/fixtures/ds1000-numeric-repair/score.mjs';

function candidate(publicPass, heldPass, elapsed, available = true) {
  return {
    public: publicPass,
    held: [heldPass],
    full: publicPass && heldPass,
    available,
    prompt_tokens: 5,
    output_tokens: 2,
    elapsed_ns: elapsed,
  };
}

test('an exposed pass stops every writer even on a latent failure', async () => {
  const report = await summarize([{ id: 17, scores: { anchor: candidate(true, false, 8) } }]);
  assert.deepEqual(report.coverage.publicPassHiddenFailure, [17]);
  for (const result of Object.values(report.results)) {
    assert.equal(result.held, 0);
    assert.equal(result.falsePublicPass, 1);
    assert.deepEqual(result.legs, { anchor: 1 });
  }
});

test('cross-model arms use the same triggers and charge an unavailable repair before escalation', async () => {
  const row = {
    id: 18,
    scores: {
      anchor: candidate(false, false, 2),
      qwenBlind: candidate(false, false, 3),
      qwenRepair: candidate(false, false, 4, false),
      llamaBlind: candidate(true, true, 8),
      llamaRepair: candidate(true, false, 9),
    },
  };
  const { results, contrasts, coverage } = await summarize([row]);
  assert.deepEqual(coverage.llamaOnlyRescues, [18]);
  assert.equal(results.repairThenLlamaBlind.elapsedNs, 14);
  assert.equal(results.repairThenLlamaRepair.elapsedNs, 15);
  assert.equal(results.repairThenLlamaBlind.held, 1);
  assert.equal(results.repairThenLlamaRepair.held, 0);
  assert.deepEqual(contrasts['repairThenLlamaRepair vs repairThenLlamaBlind'], { wins: [], losses: [18] });
  assert.equal(results.qwenRepair.calls, results.llamaRepair.calls);
});

test('checked-in grades reproduce the published repair comparisons', async () => {
  const fixture = new URL('../benchmarks/fusion/fixtures/ds1000-numeric-repair/', import.meta.url);
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixture)));
  const { rows, anchorSeal } = read('grades.json');
  const publicStudy = read('public-observations.json');
  const expected = read('results.json');
  const cli = read('cli-qualification.json');
  assert.equal(publicStudy.anchorSeal, anchorSeal);
  assert.deepEqual(rows.map((r) => ({ id: r.id, category: r.category })), publicStudy.rows);
  const arms = ['llamaBlind', 'llamaRepair', 'qwenBlind', 'qwenRepair'];
  const requests = new Set();
  for (const { category, scores } of rows) {
    const expectedArms = category === 'pass' ? ['anchor', 'reference'] : ['anchor', ...arms, 'reference'];
    assert.deepEqual(Object.keys(scores).sort(), expectedArms);
    for (const [arm, score] of Object.entries(scores)) {
      if (arm === 'reference') continue;
      assert.match(score.request, /^[a-f0-9]{64}$/);
      assert.ok(!requests.has(score.request));
      requests.add(score.request);
    }
  }
  assert.equal(requests.size, 156);
  for (const [library, count] of [['Numpy', 54], ['Scipy', 26]]) {
    const panel = rows.filter((r) => r.library === library);
    assert.equal(new Set(panel.map((r) => r.origin)).size, count);
    assert.deepEqual(await summarize(panel), expected[library]);
    assert.deepEqual(Object.keys(cli[library]).sort(), [
      ...arms,
      'repairThenLlamaBlind',
      'repairThenQwenBlind',
    ]);
    for (const [name, qualified] of Object.entries(cli[library])) {
      const outcome = expected[library].results[name];
      assert.equal(qualified.tasks, count);
      for (const field of ['held', 'full', 'calls']) assert.equal(qualified[field], outcome[field]);
    }
  }
});
