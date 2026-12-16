import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {selectVerifiedEditSubset} from '../scripts/fusion-verified-edit-subset.mjs';
const setup = () => ({task: {editPaths: ['file.go']}, originals: [{path: 'file.go', content: 'a\nb\nc\n'}],
  expectedDigests: {'file.go': createHash('sha256').update('a\nb\nc\n').digest('hex')},
  edits: ['a', 'b', 'c'].map((s, i) => ({path: 'file.go', startLine: i + 1, search: s, replace: s.toUpperCase()}))});
test('keeps a passing full proposal and only removes edits after failure', async () => {
  const full = await selectVerifiedEditSubset({...setup(), verify: async () => true});
  assert.deepEqual(full.retainedIndices, [0, 1, 2]); assert.equal(full.attempts.length, 1);
  const subset = await selectVerifiedEditSubset({...setup(), verify: async files => files[0].content === 'A\nb\nC\n'});
  assert.deepEqual(subset.retainedIndices, [0, 2]);
  assert.deepEqual(subset.attempts.map(a => a.retainedIndices), [[0, 1, 2], [0, 1], [0, 2]]);
});
test('budgets and removal limits fail without a synthetic success', async () => {
  const budget = await selectVerifiedEditSubset({...setup(), verify: async () => false, maxVerifications: 2});
  assert.equal(budget.files, null); assert.equal(budget.budgetExhausted, true); assert.equal(budget.attempts.length, 2);
  const noRemoval = await selectVerifiedEditSubset({...setup(), verify: async () => false, maxRemovedEdits: 0});
  assert.equal(noRemoval.budgetExhausted, false); assert.equal(noRemoval.attempts.length, 1);
  const all = await selectVerifiedEditSubset({...setup(), verify: async () => false, maxRemovedEdits: 2});
  assert.equal(all.attempts.length, 7); assert.equal(all.budgetExhausted, false);
});
test('source mismatches and infrastructure failures never become false verdicts', async () => {
  let calls = 0; await assert.rejects(selectVerifiedEditSubset({...setup(), expectedDigests: {'file.go': 'bad'}, verify: async () => {calls++; return true;}})); assert.equal(calls, 0);
  const error = new Error('infrastructure'); await assert.rejects(selectVerifiedEditSubset({...setup(), verify: async () => {throw error;}}), e => e === error);
  await assert.rejects(selectVerifiedEditSubset({...setup(), verify: async () => 'pass'}), /invalid_subset_verdict/);
});
test('the verifier cannot mutate the retained artifact or later candidates', async () => {
  const input = setup(), saved = structuredClone(input);
  const result = await selectVerifiedEditSubset({...input, verify: async files => {files[0].content = 'changed'; input.edits[0].replace = 'mutated'; return true;}});
  assert.equal(result.files[0].content, 'A\nB\nC\n'); assert.deepEqual(input.originals, saved.originals);
});

test('later trials use the original snapshot after caller and verifier mutation', async () => {
  const input = setup(); let calls = 0;
  const result = await selectVerifiedEditSubset({...input, verify: async files => {
    calls++; input.edits[0].replace = 'mutated'; files[0].content = 'discarded'; return calls === 2;
  }});
  assert.equal(result.files[0].content, 'A\nB\nc\n'); assert.deepEqual(result.retainedIndices, [0, 1]);
});

test('native recovery evidence preserves the fixed search and baseline comparison', async () => {
  const {readFile} = await import('node:fs/promises');
  const {createHash} = await import('node:crypto');
  const read = name => readFile(new URL('../docs/' + name, import.meta.url));
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const data = JSON.parse(await read('fusion-edit-subset-results.json'));
  const control = JSON.parse(await read(data.sourceControl.file));
  assert.equal(hash(await read(data.sourceControl.file)), data.sourceControl.sha256);
  assert.equal(data.rows.length, 4); assert.equal(data.summary.baselinePasses, 0); assert.equal(data.summary.fullPasses, 4);
  assert.equal(data.newModelCalls, 0); assert.equal(data.newCostMicros, 0); assert.equal(data.newNativeRuns, 16); assert.equal(data.reusedChecks, 4);
  assert.equal(data.productionQualified, false); assert.equal(data.heldOutEligible, false);
  for (const row of data.rows) {
    assert.deepEqual(row.retainedIndices, [0, 2, 3]); assert.deepEqual(row.droppedIndices, [1]);
    assert.deepEqual(row.attempts.map(a => a.retainedIndices), [[0, 1, 2, 3], [0, 1, 2], [0, 1, 3], [0, 2, 3]]);
    assert.deepEqual(row.attempts.map(a => a.passed), [false, false, false, true]);
    assert.equal(row.fullPassed, true); assert.equal(row.fullReceipt.topLevelTests, 921); assert.equal(row.fullReceipt.tests, 2777);
    assert.deepEqual(row.fullReceipt.skipped, ['FuzzUnmarshal/seed#0']);
    assert.equal(row.costMicros, control.candidates.find(c => c.id === row.id).costMicros);
    assert.equal(hash(await read(row.patch)), row.patchSha256);
  }
  assert.equal(data.defaultApiProof.matched, true); assert.equal(data.defaultApiProof.newNativeRuns, 0);
  assert.deepEqual(data.defaultApiProof.rows.map(r => r.retainedIndices), data.rows.map(r => r.retainedIndices));
  assert.equal(data.summary.attributedModelCostMicros, data.rows.reduce((n, r) => n + r.costMicros, 0));
});

test('large allowed search stops at the callback cap without empty or duplicate candidates', async () => {
  const {createHash} = await import('node:crypto');
  const content = Array.from({length: 8}, (_, i) => String(i) + '\n').join('');
  const edits = Array.from({length: 8}, (_, i) => ({path: 'file.go', startLine: i + 1, search: String(i), replace: 'x'}));
  let calls = 0;
  const result = await selectVerifiedEditSubset({task: {editPaths: ['file.go']}, originals: [{path: 'file.go', content}],
    expectedDigests: {'file.go': createHash('sha256').update(content).digest('hex')}, edits,
    maxRemovedEdits: 7, maxVerifications: 128, verify: async () => {calls++; return false;}});
  assert.equal(calls, 128); assert.equal(result.budgetExhausted, true); assert.equal(result.files, null);
  assert.equal(new Set(result.attempts.map(a => a.retainedIndices.join(','))).size, 128);
  assert.ok(result.attempts.every(a => a.retainedIndices.length > 0));
});
