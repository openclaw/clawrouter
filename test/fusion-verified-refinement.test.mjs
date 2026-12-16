import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runVerifiedRefinement } from '../scripts/fusion-verified-refinement.mjs';

const attempt = (id, maxCostMicros = 10) => ({ id, model: 'small-model', maxCostMicros });
const passed = quality => ({ passed: true, quality });

test('recorded allocation outcomes retain only verified improvements', async () => {
  const report = JSON.parse(await readFile(new URL('../docs/fusion-allocation-refinement-results.json', import.meta.url)));
  const rows = report.uniqueSearchReplay.rows;
  const seed = report.seeds.find(seed => seed.arm === 'cheap-to-cheap-control');
  const result = await runVerifiedRefinement({ artifact: 'seed', initialCostMicros: report.includedHistoricalSeedCostMicros,
    attempts: rows.map(row => ({ id: row.id, model: report.worker, maxCostMicros: row.workerCostMicros })),
    budgetMicros: report.newCostMicros,
    invoke: async ({ id }) => ({ artifact: id, costMicros: rows.find(row => row.id === id).workerCostMicros }),
    verify: async ({ artifact }) => artifact === 'seed' ? passed(seed.metrics.map(row => row.allocations))
      : { passed: rows.find(row => row.id === artifact).fullPassed,
        quality: rows.find(row => row.id === artifact).metrics?.map(row => row.allocations) } });
  assert.equal(result.artifact, 'repeat-0/cheap-to-cheap-control');
  assert.deepEqual(result.quality, [97, 581, 5174]);
  assert.equal(result.costMicros, report.newCostMicros);
  assert.equal(result.totalCostMicros, report.includedGenerationCostMicros);
  assert.equal(result.checks, rows.length + 1);
  assert.deepEqual(result.steps.map(step => step.status), ['accepted', 'accepted', 'not-improved', 'failed-verification', 'failed-verification', 'not-improved']);
});

test('worse, equal, incomparable and failed candidates preserve the passing baseline', async () => {
  const outcomes = { worse: passed([3, 4]), equal: passed([2, 4]), tradeoff: passed([1, 5]), broken: { passed: false }, missing: null };
  const observations = [];
  const result = await runVerifiedRefinement({ artifact: { id: 'seed' }, attempts: Object.keys(outcomes).map(id => attempt(id)), budgetMicros: 50,
    invoke: async ({ id, baseline, feedback }) => {
      assert.deepEqual(baseline.artifact, { id: 'seed' });
      if (id === 'missing') assert.equal(feedback.passed, false);
      return { artifact: outcomes[id] === null ? null : { id }, costMicros: 2 };
    },
    verify: async ({ artifact }) => artifact.id === 'seed' ? passed([2, 4]) : outcomes[artifact.id],
    onStep: step => observations.push(step) });
  assert.deepEqual(result.artifact, { id: 'seed' });
  assert.equal(result.improved, false); assert.equal(result.costMicros, 10);
  assert.deepEqual(observations.map(step => step.status), ['not-improved', 'not-improved', 'not-improved', 'failed-verification', 'unusable']);
});

test('callbacks cannot mutate baseline, accepted artifacts, plans or returned steps', async () => {
  const artifact = { count: 3 }, attempts = [attempt('one'), attempt('two')];
  const result = await runVerifiedRefinement({ artifact, attempts, budgetMicros: 20,
    invoke: async ({ id, baseline }) => {
      assert.equal(baseline.artifact.count, id === 'one' ? 3 : 2);
      baseline.artifact.count = 999; baseline.verification.quality[0] = 999;
      attempts[1].maxCostMicros = 0; artifact.count = 1000;
      return { artifact: { count: id === 'one' ? 2 : 1 }, costMicros: 1 };
    },
    verify: async ({ artifact }) => { const count = artifact.count; artifact.count = 999; return passed([count]); },
    onStep: step => { step.quality[0] = 999; step.status = 'modified'; } });
  assert.deepEqual(result.artifact, { count: 1 }); assert.deepEqual(result.quality, [1]);
  assert.deepEqual(result.baselineQuality, [3]); assert.equal(result.steps[0].status, 'accepted');
});

test('baseline and reservation validation precede every model call', async () => {
  let calls = 0;
  const base = { artifact: 'seed', attempts: [attempt('one')], budgetMicros: 10,
    invoke: async () => { calls++; return { artifact: 'next', costMicros: 1 }; }, verify: async () => passed([1]) };
  for (const change of [{ budgetMicros: 9 }, { initialCostMicros: Number.MAX_SAFE_INTEGER }, { attempts: [attempt('same'), attempt('same')] },
    { attempts: [attempt('one', -1)] }, { attempts: [] }, { verify: async () => ({ passed: false }) },
    { verify: async () => passed([NaN]) }, { verify: async () => passed(Array(2)) },
    { attempts: Array.from({ length: 9 }, (_, i) => attempt(String(i))) }, { artifact: null }, { includePreviousAttempt: 'yes' }])
    await assert.rejects(runVerifiedRefinement({ ...base, ...change }));
  assert.equal(calls, 0);
});

test('opt-in repair context keeps rejected proposals separate from the verified baseline', async () => {
  const broken = { id: 'broken' };
  const result = await runVerifiedRefinement({ artifact: { id: 'seed' }, includePreviousAttempt: true,
    attempts: [attempt('draft'), attempt('repair')], budgetMicros: 20,
    invoke: async ({ id, baseline, previousAttempt }) => {
      assert.equal(baseline.artifact.id, 'seed');
      if (id === 'draft') { assert.equal(previousAttempt, null); return { artifact: broken, costMicros: 1 }; }
      assert.equal(previousAttempt.status, 'failed-verification');
      assert.equal(previousAttempt.artifact.id, 'broken');
      assert.deepEqual(previousAttempt.verification, { passed: false, feedback: { expected: 'new', observed: 'old' } });
      previousAttempt.artifact.id = 'mutated'; previousAttempt.verification.feedback.expected = 'mutated';
      assert.equal(baseline.artifact.id, 'seed');
      return { artifact: { id: 'fixed' }, costMicros: 2 };
    },
    verify: async ({ artifact }) => artifact.id === 'broken'
      ? { passed: false, feedback: { expected: 'new', observed: 'old' } } : passed([artifact.id === 'seed' ? 10 : 5]),
  });
  assert.deepEqual(broken, { id: 'broken' });
  assert.equal(result.artifact.id, 'fixed'); assert.equal(result.costMicros, 3);
  assert.deepEqual(result.steps.map(step => step.status), ['failed-verification', 'accepted']);
});

test('repair context represents unusable and non-improving proposals without promoting them', async () => {
  const result = await runVerifiedRefinement({ artifact: 'seed', includePreviousAttempt: true,
    attempts: [attempt('empty'), attempt('worse'), attempt('last')], budgetMicros: 30,
    invoke: async ({ id, baseline, previousAttempt }) => {
      assert.equal(baseline.artifact, 'seed');
      if (id === 'empty') return { artifact: null, costMicros: 1, feedback: 'invalid edits' };
      if (id === 'worse') {
        assert.equal(previousAttempt.status, 'unusable'); assert.equal(previousAttempt.artifact, null);
        return { artifact: 'worse', costMicros: 1 };
      }
      assert.equal(previousAttempt.status, 'not-improved'); assert.equal(previousAttempt.artifact, 'worse');
      assert.deepEqual(previousAttempt.verification.quality, [12]);
      return { artifact: 'seed', costMicros: 1 };
    }, verify: async ({ artifact }) => passed([artifact === 'worse' ? 12 : 10]),
  });
  assert.equal(result.artifact, 'seed'); assert.equal(result.improved, false);
});

test('previous proposal artifacts are omitted from callback arguments by default', async () => {
  await runVerifiedRefinement({ artifact: 'seed', attempts: [attempt('one'), attempt('two')], budgetMicros: 20,
    invoke: async args => {
      assert.equal(Object.hasOwn(args, 'previousAttempt'), false);
      return { artifact: 'candidate', costMicros: 1 };
    }, verify: async () => passed([1]),
  });
});

test('bad generation or verification receipts and callback errors stop without fallback', async () => {
  const cases = [
    { output: { artifact: 'next', costMicros: 11 } },
    { output: { costMicros: 1 } },
    { output: { artifact: 'next', costMicros: -1 } },
    { output: { artifact: 'next', costMicros: 1 }, verdict: passed([1, 2]) },
    { output: { artifact: 'next', costMicros: 1 }, verdict: passed([-1]) },
    { error: new Error('provider failure') },
    { output: { artifact: 'next', costMicros: 1 }, verifyError: new Error('verifier failure') },
    { output: { artifact: 'next', costMicros: 1 }, observeError: new Error('observer failure') },
  ];
  for (const row of cases) {
    let calls = 0;
    await assert.rejects(runVerifiedRefinement({ artifact: 'seed', attempts: [attempt('one'), attempt('two')], budgetMicros: 20,
      invoke: async () => { calls++; if (row.error) throw row.error; return row.output; },
      verify: async ({ stage }) => { if (stage === 'baseline') return passed([2]); if (row.verifyError) throw row.verifyError; return row.verdict ?? passed([1]); },
      onStep: () => { if (row.observeError) throw row.observeError; } }));
    assert.equal(calls, 1);
  }
});

test('cancellation stops waiting on an uncooperative callback and prevents another call', async () => {
  const controller = new AbortController(); let calls = 0;
  const pending = runVerifiedRefinement({ artifact: 'seed', attempts: [attempt('one'), attempt('two')], budgetMicros: 20,
    signal: controller.signal, verify: async () => passed([1]),
    invoke: async () => { calls++; controller.abort(new Error('cancelled')); return new Promise(() => {}); } });
  await assert.rejects(pending, /cancelled/); assert.equal(calls, 1);
  await assert.rejects(runVerifiedRefinement({ artifact: 'seed', attempts: [attempt('one')], budgetMicros: 10,
    signal: controller.signal, verify: async () => { throw new Error('must not run'); }, invoke: async () => { throw new Error('must not run'); } }), /cancelled/);
});

test('the shared deadline covers baseline verification before spending', async () => {
  let calls = 0;
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(runVerifiedRefinement({ artifact: 'seed', attempts: [attempt('one')], budgetMicros: 10,
      deadlineMs: 5, verify: () => new Promise(() => {}),
      invoke: async () => { calls++; return { artifact: 'next', costMicros: 1 }; } }), error => error.name === 'TimeoutError');
  } finally { clearTimeout(keepAlive); }
  assert.equal(calls, 0);
});

test('a verified target skips later calls in the recorded Mergo sequence', async () => {
  const report = JSON.parse(await readFile(new URL('../docs/fusion-mergo-qualified-results.json', import.meta.url)));
  assert.equal(report.expandedChecksPassed, true);
  const quality = report.rows[0].publicQuality;
  let calls = 0;
  const result = await runVerifiedRefinement({ artifact: 'baseline', targetQuality: quality,
    attempts: report.steps.map((step, i) => ({ id: String(i), model: step.model, maxCostMicros: step.costMicros })),
    budgetMicros: report.newCostMicros,
    invoke: async ({ id }) => { calls++; return { artifact: id, costMicros: report.steps[Number(id)].costMicros }; },
    verify: async ({ artifact }) => passed(artifact === 'baseline' ? [30, 114] : quality),
  });
  assert.equal(calls, 1); assert.equal(result.artifact, '0');
  assert.equal(result.costMicros, report.steps[0].costMicros);
  assert.equal(report.newCostMicros - result.costMicros, 3660);
  assert.equal(result.maximumCostMicros, report.newCostMicros);
  assert.equal(result.stopReason, 'target-reached'); assert.equal(result.skippedAttempts, 1);
});

test('targets use every verified dimension and cannot be changed by callbacks', async () => {
  const target = [2, 4], seen = [];
  const result = await runVerifiedRefinement({ artifact: 'seed', targetQuality: target,
    attempts: ['broken', 'partial', 'met', 'unused'].map(id => attempt(id)), budgetMicros: 40,
    invoke: async ({ id }) => { seen.push(id); target[0] = 999; target[1] = 999; return { artifact: id, costMicros: 1 }; },
    verify: async ({ artifact }) => artifact === 'broken' ? { passed: false, quality: [0, 0] }
      : passed(artifact === 'seed' ? [5, 6] : artifact === 'partial' ? [2, 5] : [2, 4]),
  });
  assert.deepEqual(seen, ['broken', 'partial', 'met']);
  assert.deepEqual(result.quality, [2, 4]); assert.equal(result.skippedAttempts, 1);
});

test('a baseline meeting the target still requires verification and full plan validation', async () => {
  let calls = 0;
  const options = { artifact: 'seed', attempts: [attempt('unused')], budgetMicros: 10, initialCostMicros: 7,
    targetQuality: [2], invoke: async () => { calls++; throw new Error('must not call'); }, verify: async () => passed([1]) };
  const result = await runVerifiedRefinement(options);
  assert.equal(result.checks, 1); assert.equal(result.costMicros, 0); assert.equal(result.totalCostMicros, 7);
  assert.equal(result.improved, false); assert.deepEqual(result.steps, []); assert.equal(result.skippedAttempts, 1);
  await assert.rejects(runVerifiedRefinement({ ...options, budgetMicros: 9 }), /refinement_over_budget/);
  await assert.rejects(runVerifiedRefinement({ ...options, verify: async () => ({ passed: false }) }), /unverified_refinement_baseline/);
  for (const targetQuality of [[], [NaN], [-1], [1, 2], Array(1), '1'])
    await assert.rejects(runVerifiedRefinement({ ...options, targetQuality }));
  assert.equal(calls, 0);
});

test('unmet targets exhaust attempts and omitted targets retain the existing result shape', async () => {
  const options = { artifact: 'seed', attempts: [attempt('one')], budgetMicros: 10,
    invoke: async () => ({ artifact: 'equal', costMicros: 1 }), verify: async () => passed([2]) };
  const targeted = await runVerifiedRefinement({ ...options, targetQuality: [1] });
  assert.equal(targeted.stopReason, 'attempts-exhausted'); assert.equal(targeted.skippedAttempts, 0);
  const existing = await runVerifiedRefinement(options);
  assert.equal(Object.hasOwn(existing, 'stopReason'), false); assert.equal(Object.hasOwn(existing, 'skippedAttempts'), false);
});
