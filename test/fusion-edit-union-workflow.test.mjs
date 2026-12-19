import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { anchoredSources } from '../scripts/fusion-anchored-edits.mjs';
import { runEditUnionWorkflow } from '../scripts/fusion-edit-union-workflow.mjs';

const task = { editPaths: ['value.js'] };
const originals = [{ path: 'value.js', content: 'a=0;\nb=0;\nc=0;\n' }];
const expectedDigests = Object.fromEntries(anchoredSources(task, originals).map(({ path, sha256 }) => [path, sha256]));
const edit = (line, search, replace) => ({ path: 'value.js', startLine: line, search, replace });
const small = [edit(1, 'a=0;', 'a=1;')];
const large = [edit(2, 'b=0;', 'b=2;'), edit(3, 'c=0;', 'c=-1;')];
const options = overrides => ({ task, originals, expectedDigests, budgetMicros: 10,
  models: [{ id: 'small', model: 'provider/small', maxCostMicros: 3 },
    { id: 'large', model: 'provider/large', maxCostMicros: 7 }],
  invoke: async ({ id }) => ({ edits: id === 'small' ? small : large, costMicros: id === 'small' ? 2 : 5 }),
  verify: async ({ files }) => files[0].content.includes('a=1;') && files[0].content.includes('c=0;'),
  ...overrides });

test('generates an independent pool and charges both candidates before combining their edits', async () => {
  const seen = [], observed = [];
  const result = await runEditUnionWorkflow(options({
    invoke: async request => {
      assert.equal(request.sources[0].sha256, expectedDigests['value.js']);
      assert.equal(request.sources[0].content, '1|a=0;\n2|b=0;\n3|c=0;\n');
      assert.ok(request.signal instanceof AbortSignal);
      assert.deepEqual(Object.keys(request).sort(), ['id', 'maxCostMicros', 'model', 'signal', 'sources', 'task']);
      seen.push(request.id);
      return { edits: request.id === 'small' ? small : large, costMicros: request.id === 'small' ? 2 : 5 };
    },
    verify: async ({ files }) => {
      assert.deepEqual(seen, ['small', 'large']);
      return files[0].content.includes('a=1;') && files[0].content.includes('c=0;');
    },
    onStep: step => observed.push(step),
  }));
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.equal(result.costMicros, 7); assert.equal(result.maximumCostMicros, 10);
  assert.deepEqual(result.calls, observed);
  assert.deepEqual(result.contributors, ['small', 'large']);
  assert.equal(result.checks, 4);
});

test('can combine two failing drafts without another generation or charge', async () => {
  let calls = 0;
  const result = await runEditUnionWorkflow(options({ tryUnionWithoutBase: true,
    invoke: async ({ id }) => {
      calls++;
      return { edits: id === 'small' ? small : [edit(2, 'b=0;', 'b=2;')], costMicros: 2 };
    },
    verify: async ({ files }) => files[0].content === 'a=1;\nb=2;\nc=0;\n',
  }));
  assert.equal(calls, 2);
  assert.equal(result.costMicros, 4);
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.equal(result.checks, 3);
  assert.equal(result.unionAttempt.status, 'accepted');
});

test('rejects stale source and inadmissible model budgets before calling a model', async () => {
  let calls = 0;
  const invoke = async () => { calls++; throw Error('unexpected call'); };
  const changed = [{ ...originals[0], content: originals[0].content.replace('b=0;', 'b=9;') }];
  await assert.rejects(runEditUnionWorkflow(options({ originals: changed, invoke })), /source_digest_mismatch/);
  await assert.rejects(runEditUnionWorkflow(options({ expectedDigests: {}, invoke })), /source_digest_inventory/);
  await assert.rejects(runEditUnionWorkflow(options({ budgetMicros: 9, invoke })), /candidate_pool_over_budget/);
  await assert.rejects(runEditUnionWorkflow(options({ models: [options().models[0], options().models[0]], invoke })), /invalid_candidate_id/);
  await assert.rejects(runEditUnionWorkflow(options({ maxVerifications: 1, invoke })), /invalid_verification_limit/);
  await assert.rejects(runEditUnionWorkflow(options({ tryUnionWithoutBase: 'true', invoke })), /invalid_union_without_base_option/);
  assert.equal(calls, 0);
});

test('charges unusable responses and continues without a repair call', async () => {
  let verified = 0;
  const result = await runEditUnionWorkflow(options({
    invoke: async ({ id }) => ({ edits: id === 'small' ? null : large, costMicros: id === 'small' ? 2 : 5 }),
    verify: async () => { verified++; return true; },
  }));
  assert.equal(result.baseId, 'large'); assert.equal(result.costMicros, 7);
  assert.equal(result.calls.length, 2); assert.equal(result.calls[0].usable, false);
  assert.equal(verified, 1);
});

test('returns a charged empty result when no model produces edits', async () => {
  const result = await runEditUnionWorkflow(options({
    invoke: async () => ({ edits: null, costMicros: 1 }),
    verify: () => { throw Error('unexpected verification'); },
  }));
  assert.equal(result.files, null); assert.equal(result.costMicros, 2);
  assert.equal(result.checks, 0); assert.deepEqual(result.verifiedCandidates, []);
});

test('stops on a broken cost or edit contract without invoking another model', async () => {
  for (const generated of [{ edits: small, costMicros: 4 },
    { edits: [edit(1, 'missing', 'replacement')], costMicros: 1 }]) {
    let calls = 0;
    await assert.rejects(runEditUnionWorkflow(options({ invoke: async () => { calls++; return generated; } })),
      /invalid_generation_cost|source_anchor_mismatch/);
    assert.equal(calls, 1);
  }
});

test('isolates source, model and observer mutations from later calls and output', async () => {
  const input = options({ originals: structuredClone(originals), expectedDigests: { ...expectedDigests } });
  input.invoke = async request => {
    assert.equal(request.sources[0].content, '1|a=0;\n2|b=0;\n3|c=0;\n');
    request.sources[0].content = 'changed by adapter';
    input.originals[0].content = 'changed by caller';
    input.expectedDigests['value.js'] = 'changed by caller';
    input.models[1].id = 'changed by caller';
    return { edits: request.id === 'small' ? small : large, costMicros: 1 };
  };
  input.onStep = step => { step.costMicros = 999; };
  const result = await runEditUnionWorkflow(input);
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.deepEqual(result.calls.map(call => call.id), ['small', 'large']);
  assert.deepEqual(result.calls.map(call => call.costMicros), [1, 1]);
  assert.equal(result.costMicros, 2);
});

test('cancellation during generation stops an uncooperative adapter and further calls', async () => {
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(runEditUnionWorkflow(options({ signal: controller.signal,
    invoke: () => { calls++; controller.abort(Error('cancelled generation')); return new Promise(() => {}); },
  })), /cancelled generation/);
  assert.equal(calls, 1);
});

test('cancellation during verification propagates the shared signal', async () => {
  const controller = new AbortController(), signals = [];
  await assert.rejects(runEditUnionWorkflow(options({ signal: controller.signal,
    invoke: async ({ id, signal }) => { signals.push(signal); return { edits: id === 'small' ? small : large, costMicros: 1 }; },
    verify: ({ signal }) => {
      assert.ok(signals.every(seen => seen === signal));
      controller.abort(Error('cancelled verification')); return new Promise(() => {});
    },
  })), /cancelled verification/);
  assert.equal(signals.length, 2);
});

test('deadline rejects an adapter that does not finish', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(runEditUnionWorkflow(options({ deadlineMs: 5,
      invoke: () => new Promise(() => {}),
    })), { name: 'TimeoutError' });
  } finally { clearTimeout(keepAlive); }
});

test('observer failure stops generation without a retry', async () => {
  let calls = 0;
  await assert.rejects(runEditUnionWorkflow(options({
    invoke: async () => { calls++; return { edits: small, costMicros: 1 }; },
    onStep: () => { throw Error('observer unavailable'); },
  })), /observer unavailable/);
  assert.equal(calls, 1);
});

const pairTask = { editPaths: ['regex.js', 'scanner.js'] };
const pairSource = [...pairTask.editPaths].reverse().map(path => ({ path, content: 'old\n' }));
const pairDigests = Object.fromEntries(anchoredSources(pairTask, pairSource).map(file => [file.path, file.sha256]));
function pairOptions(overrides = {}) {
  return options({ task: pairTask, originals: pairSource, expectedDigests: pairDigests,
    tryFilePairsWithoutBase: true,
    invoke: async ({ id }) => ({
      edits: pairTask.editPaths.map((path, index) => ({ path, startLine: 1, search: 'old',
        replace: index === (id === 'small' ? 0 : 1) ? 'correct' : 'broken' })),
      costMicros: id === 'small' ? 2 : 5,
    }),
    verify: async ({ files }) => files.every(file => file.content === 'correct\n'),
    ...overrides });
}

test('recovers a passing file pair from two failing complete drafts and charges each generation once', async () => {
  const attempted = new Set();
  const result = await runEditUnionWorkflow(pairOptions({ verify: async ({ files }) => {
    const key = JSON.stringify(files);
    assert(!attempted.has(key));
    attempted.add(key);
    const passed = files.every(file => file.content === 'correct\n');
    files[0].content = 'mutated by verifier';
    return passed;
  } }));
  assert.equal(result.verifiedCandidates.filter(c => c.passed).length, 0);
  assert.deepEqual(result.filePairAttempt, { status: 'accepted' });
  assert.deepEqual(result.contributors, ['small', 'large']);
  assert.deepEqual(result.files, pairSource.map(file => ({ ...file, content: 'correct\n' })));
  assert.equal(result.costMicros, 7);
  assert.equal(result.calls.length, 2);
  assert.equal(result.checks, attempted.size);
  const off = await runEditUnionWorkflow(pairOptions({ tryFilePairsWithoutBase: false }));
  assert.equal(off.files, null);
  assert.equal(off.checks, 2);
});

test('recovers one changed file with its original sibling and enforces the complete verification budget', async () => {
  const verify = async ({ files }) => files.find(f => f.path === 'regex.js').content === 'correct\n'
    && files.find(f => f.path === 'scanner.js').content === 'old\n';
  const recovered = await runEditUnionWorkflow(pairOptions({ verify }));
  assert.deepEqual(recovered.contributors, ['small']);
  const exhausted = await runEditUnionWorkflow(pairOptions({ verify, maxVerifications: 2 }));
  assert.equal(exhausted.checks, 2);
  assert.equal(exhausted.budgetExhausted, true);
  assert.equal(exhausted.files, null);
  assert.deepEqual(exhausted.filePairAttempt, { status: 'budget-exhausted' });
  const rejected = await runEditUnionWorkflow(pairOptions({ verify: async () => false }));
  assert.equal(rejected.checks, 8);
  assert.deepEqual(rejected.filePairAttempt, { status: 'no-passing-pair' });
});

test('rejects invalid file-pair recovery configuration before model dispatch', async () => {
  let calls = 0;
  const invoke = async () => { calls++; throw Error('unexpected invocation'); };
  for (const [input, reason] of [
    [options({ tryFilePairsWithoutBase: true }), /file_pair_requires_two_paths/],
    [pairOptions({ tryFilePairsWithoutBase: 'yes' }), /invalid_file_pair_option/],
    [pairOptions({ tryUnionWithoutBase: true }), /conflicting_edit_recovery_options/],
    [pairOptions({ originals: pairSource.slice(1) }), /source_file_inventory/],
  ]) await assert.rejects(runEditUnionWorkflow({ ...input, invoke }), reason);
  assert.equal(calls, 0);
});

function candidatePanel(patches, overrides) {
  return options({
    models: Object.keys(patches).map(id => ({ id, model: 'provider/model', maxCostMicros: 1 })),
    invoke: async ({ id }) => ({ edits: patches[id], costMicros: 1 }),
    verify: async ({ files }) => files[0].content === 'a=1;\nb=2;\nc=0;\n',
    tryCandidatePairsWithoutBase: true,
    ...overrides,
  });
}

test('recovers a complete pair when a third candidate breaks the full union', async () => {
  const patches = { lead: small, distractor: [edit(2, 'b=0;', 'b=-1;')], worker: [large[0]] };
  const pooled = await runEditUnionWorkflow(candidatePanel(patches, {
    tryCandidatePairsWithoutBase: false, tryUnionWithoutBase: true,
  }));
  assert.equal(pooled.unionAttempt.status, 'overlap');
  const result = await runEditUnionWorkflow(candidatePanel(patches));
  assert.equal(result.candidatePairAttempt.status, 'accepted');
  assert.deepEqual(result.contributors, ['lead', 'worker']);
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.deepEqual(result.verifiedCandidates.map(row => row.passed), [false, false, false]);
  assert.equal(result.costMicros, 3);
  assert.equal(result.checks, 5);
});

test('skips conflicting and byte-identical pair programs within the verification allowance', async () => {
  const patches = {
    first: small, conflicting: [edit(1, 'a=0;', 'a=2;')], duplicate: small, last: [large[0]],
  };
  const verify = async () => false;
  const done = await runEditUnionWorkflow(candidatePanel(patches, { verify, maxVerifications: 6 }));
  assert.equal(done.checks, 6);
  assert.equal(done.files, null);
  assert.deepEqual(done.candidatePairAttempt, { status: 'no-passing-pair' });
  assert.equal(done.budgetExhausted, false);
  const capped = await runEditUnionWorkflow(candidatePanel(patches, { verify, maxVerifications: 5 }));
  assert.equal(capped.checks, 5);
  assert.equal(capped.files, null);
  assert.equal(capped.candidatePairAttempt.status, 'budget-exhausted');
  assert.equal(capped.budgetExhausted, true);
});

test('validates candidate-pair recovery before dispatch', async () => {
  let calls = 0;
  const invoke = async () => { calls++; throw Error('unexpected invocation'); };
  for (const [input, reason] of [
    [options({ candidatePairOrder: 'public-coverage' }), /invalid_candidate_pair_order/],
    [options({ tryCandidatePairsWithoutBase: true, candidatePairOrder: 'shuffle' }), /invalid_candidate_pair_order/],
    [options({ tryCandidatePairsWithoutBase: 'true' }), /invalid_candidate_pair_option/],
    [options({ tryCandidatePairsWithoutBase: true, tryUnionWithoutBase: true }), /conflicting_edit_recovery_options/],
    [pairOptions({ tryCandidatePairsWithoutBase: true }), /conflicting_edit_recovery_options/],
  ]) await assert.rejects(runEditUnionWorkflow({ ...input, invoke }), reason);
  assert.equal(calls, 0);
});

test('public coverage spends the last verification on complementary edits', async () => {
  const patches = { lead: small, distractor: [edit(2, 'b=0;', 'b=-1;')], worker: [large[0]] };
  const checks = ({ files }) => ({ a: files[0].content.includes('a=1;'), b: files[0].content.includes('b=2;') });
  const inputOrder = await runEditUnionWorkflow(candidatePanel(patches, {
    maxVerifications: 4, verify: proposal => Object.values(checks(proposal)).every(Boolean),
  }));
  assert.equal(inputOrder.files, null);
  const ranked = await runEditUnionWorkflow(candidatePanel(patches, {
    candidatePairOrder: 'public-coverage', maxVerifications: 4, verify: checks,
  }));
  assert.equal(ranked.checks, inputOrder.checks);
  assert.equal(ranked.costMicros, inputOrder.costMicros);
  assert.deepEqual(ranked.contributors, ['lead', 'worker']);
  assert.equal(ranked.files[0].content, 'a=1;\nb=2;\nc=0;\n');
});

test('equal coverage retains input order and the joined program must pass independently', async () => {
  const patches = { a: small, b: [large[0]], c: [edit(3, 'c=0;', 'c=3;')] };
  const checked = [];
  const result = await runEditUnionWorkflow(candidatePanel(patches, {
    candidatePairOrder: 'public-coverage', maxVerifications: 5,
    verify: ({ files }) => {
      const content = files[0].content;
      checked.push(content);
      // A and B pass different tests on their own, but break together.
      const conflict = content.includes('a=1;') && content.includes('b=2;');
      return { left: content.includes('a=1;') && !conflict, right: content.includes('b=2;') || content.includes('c=3;') };
    },
  }));
  assert.deepEqual(checked.slice(3), ['a=1;\nb=2;\nc=0;\n', 'a=1;\nb=0;\nc=3;\n']);
  assert.deepEqual(result.contributors, ['a', 'c']);
  assert.equal(result.checks, 5);
});

test('public checks require a stable nonempty boolean inventory through the final verification', async () => {
  const patches = { a: small, b: [large[0]] };
  for (const invalid of [true, null, {}, [], { a: 1 }, { '': false }, { a: true, [Symbol('hidden')]: false }]) {
    await assert.rejects(runEditUnionWorkflow(candidatePanel(patches, {
      candidatePairOrder: 'public-coverage', verify: () => invalid,
    })), /invalid_public_check_verdict/);
  }
  let calls = 0;
  await assert.rejects(runEditUnionWorkflow(candidatePanel(patches, {
    candidatePairOrder: 'public-coverage', verify: () => {
      calls++;
      if (calls === 1) return { a: false, b: true };
      if (calls === 2) return { b: false, a: true };
      return { a: true };
    },
  })), /public_check_inventory_mismatch/);
  assert.equal(calls, 3);
});

test('named outcomes verify the cheapest passing base and every donor edit', async () => {
  const patches = { base: small, donor: [large[0]] };
  const result = await runEditUnionWorkflow(candidatePanel(patches, {
    candidatePairOrder: 'public-coverage', verify: ({ files }) => ({
      required: files[0].content.includes('a=1;'), preserved: files[0].content.includes('b=0;'),
    }),
  }));
  assert.equal(result.baseId, 'base');
  assert.deepEqual(result.contributors, ['base']);
  assert.equal(result.decisions[0].status, 'rejected');
});

test('a verifier in another realm can return named outcomes', async () => {
  const result = await runEditUnionWorkflow(candidatePanel({ a: small, b: [large[0]] }, {
    candidatePairOrder: 'public-coverage',
    verify: () => runInNewContext('({ roundTrip: true })'),
  }));
  assert.ok(result.files);
});
