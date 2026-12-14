import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

function jsonValue(value) {
  assert.notEqual(value, undefined, 'missing_outcome');
  assert.ok(isDeepStrictEqual(value, JSON.parse(JSON.stringify(value))), 'outcome_must_be_json');
}

function observations(rows, cases) {
  assert.ok(Array.isArray(rows), 'observations_must_be_array');
  assert.deepEqual(rows.map(row => row.case).sort(), [...cases].sort(), 'incomplete_or_duplicate_cases');
  for (const row of rows) jsonValue(row.outcome);
  return new Map(rows.map(row => [row.case, row.outcome]));
}

/** Compare observed behavior only where the original and reference agree. */
export function summarizeStateConsensus(input) {
  const { cases, original, reference, candidates } = input;
  assert.ok(Array.isArray(cases) && cases.length > 0, 'cases_required');
  assert.ok(cases.every(value => typeof value === 'string' && value.trim()), 'invalid_case');
  assert.equal(new Set(cases).size, cases.length, 'duplicate_case');
  assert.ok(Array.isArray(candidates) && candidates.length > 0, 'candidates_required');
  const before = observations(original, cases), after = observations(reference, cases);
  const preservationCases = cases.filter(name => isDeepStrictEqual(before.get(name), after.get(name)));
  assert.ok(preservationCases.length > 0, 'no_preservation_consensus');
  const disagreements = cases.filter(name => !preservationCases.includes(name)).map(name => ({
    case: name, original: before.get(name), reference: after.get(name),
  }));
  const ids = new Set();
  const outcomes = candidates.map(candidate => {
    assert.ok(typeof candidate.id === 'string' && candidate.id.trim(), 'candidate_id_required');
    assert.ok(!ids.has(candidate.id), 'duplicate_candidate_id'); ids.add(candidate.id);
    const observed = observations(candidate.observations, cases);
    const mismatches = preservationCases.filter(name => !isDeepStrictEqual(before.get(name), observed.get(name)))
      .map(name => ({ case: name, expected: before.get(name), actual: observed.get(name) }));
    return { id: candidate.id, preservesConsensus: mismatches.length === 0, mismatches };
  });
  return { caseCount: cases.length, preservationCases, disagreements, candidates: outcomes,
    rejectedCandidates: outcomes.filter(row => !row.preservesConsensus).length,
    qualifiedProductionGain: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 3, 'usage: node scripts/fusion-state-consensus.mjs input.json');
  console.log(JSON.stringify(summarizeStateConsensus(JSON.parse(await readFile(process.argv[2], 'utf8'))), null, 2));
}
