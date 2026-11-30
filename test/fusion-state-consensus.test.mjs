import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { summarizeStateConsensus } from '../scripts/fusion-state-consensus.mjs';

const rows = values => values.map((outcome, index) => ({ case: ['present', 'deleted', 'unpublished'][index], outcome }));
function fixture() {
  return { cases: ['present', 'deleted', 'unpublished'], original: rows([false, true, true]),
    reference: rows([false, true, false]), candidates: [
      { id: 'regressed', observations: rows([false, false, false]) },
      { id: 'preserved', observations: rows([false, true, false]) },
    ] };
}

test('scores consensus cases and reports intentional changes separately', () => {
  const result = summarizeStateConsensus(fixture());
  assert.deepEqual(result.preservationCases, ['present', 'deleted']);
  assert.deepEqual(result.disagreements, [{ case: 'unpublished', original: true, reference: false }]);
  assert.equal(result.rejectedCandidates, 1);
  assert.deepEqual(result.candidates[0].mismatches, [{ case: 'deleted', expected: true, actual: false }]);
  assert.equal(result.candidates[1].preservesConsensus, true);
  assert.equal(result.qualifiedProductionGain, false);
});

test('compares structured outcomes independent of object key and observation order', () => {
  const input = { cases: ['a'], original: [{ case: 'a', outcome: { error: false, head: 'unchanged' } }],
    reference: [{ case: 'a', outcome: { head: 'unchanged', error: false } }],
    candidates: [{ id: 'ok', observations: [{ case: 'a', outcome: { error: false, head: 'unchanged' } }] }] };
  assert.equal(summarizeStateConsensus(input).rejectedCandidates, 0);
  input.candidates[0].observations[0].outcome.head = 'changed';
  assert.equal(summarizeStateConsensus(input).rejectedCandidates, 1);
  const reordered = fixture(); reordered.reference.reverse(); reordered.candidates[0].observations.reverse();
  assert.equal(summarizeStateConsensus(reordered).rejectedCandidates, 1);
});

test('rejects missing, repeated and foreign observations in every role', () => {
  for (const role of ['original', 'reference', 'candidate']) {
    for (const mutation of [rows => rows.pop(), rows => rows.push(rows[0]), rows => { rows[0].case = 'foreign'; }]) {
      const input = fixture(); mutation(role === 'candidate' ? input.candidates[0].observations : input[role]);
      assert.throws(() => summarizeStateConsensus(input), /incomplete_or_duplicate_cases/);
    }
  }
});

test('rejects ambiguous declarations and non-JSON outcomes', () => {
  for (const mutation of [input => input.cases.push('present'), input => { input.cases[0] = ''; },
    input => { input.candidates[1].id = input.candidates[0].id; }, input => { input.candidates = []; },
    input => { input.candidates[0].id = ''; }, input => { delete input.original[0].outcome; },
    input => { input.reference[0].outcome = NaN; }]) {
    const input = fixture(); mutation(input); assert.throws(() => summarizeStateConsensus(input));
  }
  const input = fixture(); input.reference = rows([true, false, false]);
  assert.throws(() => summarizeStateConsensus(input), /no_preservation_consensus/);
});

test('published mirror evidence reproduces all twelve rejected drafts', async () => {
  const data = JSON.parse(await readFile(new URL('../docs/fusion-state-consensus.json', import.meta.url), 'utf8'));
  const result = summarizeStateConsensus(data.input);
  assert.deepEqual(result, data.result);
  assert.equal(result.caseCount, 8); assert.equal(result.preservationCases.length, 6);
  assert.equal(result.disagreements.length, 2); assert.equal(result.rejectedCandidates, 12);
  assert.ok(result.candidates.every(row => row.mismatches.length === 2));
});
