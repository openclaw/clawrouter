import assert from 'node:assert/strict';
import test from 'node:test';
import {createGoBaselineFailureContract, assessGoBaselinePreservation} from '../scripts/fusion-go-baseline-contract.mjs';

const pkg = 'example.test/date', core = 'example.test/core';
const event = (Action, Test, extra = {}) => ({Action, Package: pkg, ...(Test ? {Test} : {}), ...extra});
const encode = events => events.map(value => JSON.stringify(value)).join('\n') + '\n';
function fixture({date = 'five years ago', duration = '0.01', extra = []} = {}) {
  return {exitCode: 1, stdout: encode([
    event('start'), event('run', 'TestDate'), event('output', 'TestDate', {Output: '=== RUN   TestDate\n'}),
    event('run', 'TestDate/table'), event('output', 'TestDate/table', {Output: `=== RUN   TestDate/table\nexpected two years ago; got ${date}\n    --- FAIL: TestDate/table (${duration}s)\n`}),
    event('fail', 'TestDate/table'), event('output', 'TestDate', {Output: `--- FAIL: TestDate (${duration}s)\n`}), event('fail', 'TestDate'),
    event('run', 'TestOther'), event('pass', 'TestOther'), ...extra,
    event('output', null, {Output: `FAIL\nFAIL\t${pkg}\t${duration}s\n`}), event('fail'),
    event('start', null, {Package: core}), event('run', 'TestCore', {Package: core}),
    event('pass', 'TestCore', {Package: core}), event('pass', null, {Package: core}),
  ])};
}
const assess = candidate => {
  const baseline = fixture();
  return assessGoBaselinePreservation({baseline, candidate, contract: createGoBaselineFailureContract(baseline)});
};

test('preserves known assertion failures without claiming qualification or passing', () => {
  const result = assess(fixture({duration: '12.34'}));
  assert.equal(result.baselinePreserved, true);
  assert.equal(result.strictQualified, false);
  assert.equal(result.candidatePassed, false);
  assert.equal(result.preservedFailureCount, 2);
});

test('stores fingerprints rather than raw assertions and pins the complete baseline', () => {
  const baseline = fixture(), contract = createGoBaselineFailureContract(baseline);
  assert.equal(JSON.stringify(contract).includes('five years ago'), false);
  assert.throws(() => assessGoBaselinePreservation({baseline: fixture({date: 'six years ago'}), candidate: baseline, contract}), /baseline_contract_mismatch/);
  const altered = structuredClone(contract); altered.failures[0].diagnosticSha256 = '0'.repeat(64);
  assert.throws(() => assessGoBaselinePreservation({baseline, candidate: baseline, contract: altered}), /baseline_contract_mismatch/);
});

test('does not normalize assertion values or user-printed runner-looking lines', () => {
  assert.ok(assess(fixture({date: 'six years ago'})).reasons.includes('baseline_diagnostics_changed'));
  const candidate = fixture();
  candidate.stdout = candidate.stdout.replace('expected two years ago;', '=== RUN   TestDate/table\\nexpected two years ago;');
  assert.ok(assess(candidate).reasons.includes('baseline_diagnostics_changed'));
});

test('requires every original pass and unchanged skips while allowing extra passes', () => {
  const extra = [event('run', 'TestNew'), event('pass', 'TestNew')];
  assert.equal(assess(fixture({extra})).baselinePreserved, true);
  const candidate = fixture();
  candidate.stdout = candidate.stdout.replace('"Action":"pass","Package":"example.test/date","Test":"TestOther"', '"Action":"skip","Package":"example.test/date","Test":"TestOther"');
  const result = assess(candidate);
  assert.ok(result.reasons.includes('baseline_passing_tests_missing'));
  assert.ok(result.reasons.includes('baseline_skips_changed'));
});

test('rejects new failures and new package-level exit failures', () => {
  const result = assess(fixture({extra: [event('run', 'TestNew'), event('fail', 'TestNew')]}));
  assert.ok(result.reasons.includes('baseline_failures_changed'));
  const candidate = fixture();
  candidate.stdout = candidate.stdout.replace('"Action":"pass","Package":"example.test/core"}', '"Action":"fail","Package":"example.test/core"}');
  assert.ok(assess(candidate).reasons.includes('package_results_changed'));
  assert.throws(() => createGoBaselineFailureContract(candidate), /baseline_unexplained_package_failure/);
});

test('retains package diagnostics even when the package already has a failed test', () => {
  const candidate = fixture();
  candidate.stdout = candidate.stdout.replace('{"Action":"fail","Package":"example.test/date"}',
    encode([event('output', null, {Output: 'TestMain cleanup failed\n'})]).trim() + '\n' + '{"Action":"fail","Package":"example.test/date"}');
  assert.ok(assess(candidate).reasons.includes('package_diagnostics_changed'));
  const printedFail = fixture();
  printedFail.stdout = printedFail.stdout.replace('{"Action":"fail","Package":"example.test/date"}',
    encode([event('output', null, {Output: 'FAIL\n'})]).trim() + '\n' + '{"Action":"fail","Package":"example.test/date"}');
  assert.ok(assess(printedFail).reasons.includes('package_diagnostics_changed'));
});

test('rejects timeout, interrupted, build and panic baselines', () => {
  const timeout = fixture(); timeout.exitCode = 124;
  assert.throws(() => createGoBaselineFailureContract(timeout), /baseline_not_complete_assertion_failure/);
  const interrupted = fixture(); interrupted.stdout = interrupted.stdout.replace('"Action":"fail","Package":"example.test/date","Test":"TestDate/table"', '"Action":"pause","Package":"example.test/date","Test":"TestDate/table"');
  assert.throws(() => createGoBaselineFailureContract(interrupted), /baseline_runtime_failure/);
  const panic = fixture({date: 'bad\npanic: escaped runtime failure'});
  assert.throws(() => createGoBaselineFailureContract(panic), /baseline_runtime_failure/);
  const build = fixture(); build.stdout += `FAIL\texample.test/broken [build failed]\n`;
  assert.throws(() => createGoBaselineFailureContract(build), /baseline_runtime_failure/);
});

test('rejects unexplained leaf failures and incomplete candidates', () => {
  const baseline = {exitCode: 1, stdout: encode([event('start'), event('run', 'TestSilent'), event('fail', 'TestSilent'), event('fail')])};
  assert.throws(() => createGoBaselineFailureContract(baseline), /baseline_failure_without_diagnostics/);
  const candidate = fixture();
  candidate.stdout = candidate.stdout.slice(0, candidate.stdout.lastIndexOf('{"Action":"pass","Package":"example.test/core"}'));
  assert.ok(assess(candidate).reasons.includes('candidate_incomplete'));
});
