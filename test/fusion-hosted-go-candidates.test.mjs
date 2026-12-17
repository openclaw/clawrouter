import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {validateCandidateManifest, assessCandidateRuns, normalizeCandidateRun} from '../scripts/fusion-hosted-go-candidates.mjs';
const config = {instanceId: 'task', baseCommit: 'base', requiredRegressions: [{package: 'p', test: 'TestRegression'}],
  publicContract: {id: 'public', requiredTests: [{package: 'p', test: 'TestPublic'}]}};
const artifact = () => {
  const files = [{path: 'rest/handler/tracinghandler.go', content: 'package handler\n'}];
  return {files, filesSha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'), publicPassed: true};
};
const manifest = () => {
  const artifacts = {cheap: artifact(), control: artifact()};
  return {schema: 'fusion.sealed-go-pair.v1', instanceId: 'task', baseCommit: 'base', artifacts,
    selectionSha256: createHash('sha256').update(JSON.stringify(artifacts)).digest('hex')};
};
const stream = (names, fail = false) => ({exitCode: fail ? 1 : 0, stdout: [
  {Action: 'start', Package: 'p'}, ...names.flatMap(Test => [{Action: 'run', Package: 'p', Test},
    {Action: fail && Test !== 'TestOriginal' ? 'fail' : 'pass', Package: 'p', Test}]),
  {Action: fail ? 'fail' : 'pass', Package: 'p'}].map(JSON.stringify).join('\n')});

test('both sealed passing public artifacts are bound to the exact task and file', () => {
  assert.equal(validateCandidateManifest(manifest(), config).artifacts.cheap.publicPassed, true);
  for (const mutate of [m => m.baseCommit = 'other', m => delete m.artifacts.control,
    m => m.artifacts.cheap.publicPassed = false, m => m.artifacts.cheap.files[0].path = '../escape',
    m => m.artifacts.cheap.files[0].content += 'changed', m => m.artifacts.cheap.files.push(m.artifacts.cheap.files[0])]) {
    const value = manifest(); mutate(value); assert.throws(() => validateCandidateManifest(value, config));
  }
});

test('canonical failure or lost originals cannot be hidden by a passing public probe', () => {
  const input = {base: stream(['TestOriginal']), empty: stream(['TestOriginal', 'TestRegression'], true),
    original: stream(['TestOriginal']), canonical: stream(['TestOriginal', 'TestRegression']),
    negative: stream(['TestPublic'], true), reference: stream(['TestPublic']), candidate: stream(['TestPublic']), config};
  assert.equal(assessCandidateRuns(input).accepted, true);
  assert.equal(assessCandidateRuns({...input, canonical: stream(['TestOriginal', 'TestRegression'], true)}).accepted, false);
  assert.equal(assessCandidateRuns({...input, original: stream(['TestOther'])}).accepted, false);
  assert.equal(assessCandidateRuns({...input, candidate: stream(['TestPublic'], true)}).accepted, false);
});


test('driver preserves failed entropy and compile streams for rejection without requiring a passing map', () => {
  const entropyFailure = stream(['TestRandom/unstable'], true);
  const compileFailure = {stdout: 'FAIL\tp [build failed]\n', exitCode: 1};
  for (const run of [entropyFailure, compileFailure]) {
    assert.equal(normalizeCandidateRun(run, null, null), run);
  }
  assert.throws(() => normalizeCandidateRun({stdout: '{"Action":"start","Package":"p"}', exitCode: 1}, null, null), /candidate_run_incomplete/);
  assert.throws(() => normalizeCandidateRun({...entropyFailure, exitCode: 124}, null, null), /candidate_run_incomplete/);
  // A passing stream still requires its source-bound identity proof.
  assert.throws(() => normalizeCandidateRun(stream(['TestRandom/unstable']), null, null));
});
