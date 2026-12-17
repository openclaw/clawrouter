import assert from 'node:assert/strict';
import test from 'node:test';
import {parseGoTestRun, assessGoQualification} from '../scripts/fusion-go-qualification.mjs';

const pkg = 'example.test/module/parser';
const event = (Action, Test, Package = pkg) => ({Action, Package, ...(Test ? {Test} : {})});
const encode = events => events.map(value => JSON.stringify(value)).join('\n') + '\n';
function run(names, {failed = [], skipped = [], packageName = pkg} = {}) {
  const events = [event('start', null, packageName)];
  for (const name of names) {
    events.push(event('run', name, packageName), event(failed.includes(name) ? 'fail' : skipped.includes(name) ? 'skip' : 'pass', name, packageName));
  }
  events.push(event(failed.length ? 'fail' : 'pass', null, packageName));
  return {stdout: encode(events), exitCode: failed.length ? 1 : 0};
}
function fixture() {
  return {base: run(['TestOld']), empty: run(['TestOld', 'TestRegression'], {failed: ['TestRegression']}),
    reference: run(['TestOld', 'TestRegression']), original: run(['TestOld']),
    regressionTests: [{package: pkg, test: 'TestRegression'}]};
}

test('qualifies a targeted runtime failure and preserves the original tests', () => {
  const result = assessGoQualification(fixture());
  assert.equal(result.qualified, true);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.originalPassingTests, 1);
  assert.equal(result.referencePassingTests, 2);
});

test('qualifies a target-package build failure with no invented failed-test count', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([
    {Action: 'build-output', ImportPath: `${pkg} [${pkg}.test]`, Output: 'missing field'},
    {Action: 'build-fail', ImportPath: `${pkg} [${pkg}.test]`},
    event('start'), event('fail'),
  ])};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, true);
  assert.equal(result.runs.empty.failed.length, 0);
  assert.deepEqual(result.runs.empty.buildFailures, [pkg]);
});

test('qualifies the exact legacy Go build-failure marker with complete other packages', () => {
  const input = fixture();
  const other = run(['TestOther'], {packageName: 'example.test/other'});
  for (const key of ['base', 'reference', 'original']) input[key].stdout += other.stdout;
  input.empty = {exitCode: 1, stdout: `go version go1.21.13 linux/arm64\nFAIL\t${pkg} [build failed]\n${other.stdout}`};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, true);
  assert.equal(result.runs.empty.failed.length, 0);
  assert.deepEqual(result.runs.empty.buildFailures, [pkg]);
});

test('legacy markers still reject unrelated failures and timeout exits', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: `FAIL\texample.test/other [build failed]\n`};
  assert.equal(assessGoQualification(input).qualified, false);
  input.empty = {exitCode: 124, stdout: `FAIL\t${pkg} [build failed]\n`};
  assert.equal(assessGoQualification(input).qualified, false);
});

test('qualifies JSON-wrapped compiler failures without inventing test results', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([
    event('start'), {...event('output'), Output: `FAIL\t${pkg} [build failed]\n`}, event('fail'),
  ])};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, true);
  assert.deepEqual(result.runs.empty.buildFailures, [pkg]);
  assert.deepEqual(result.runs.empty.failed, []);
  input.empty.exitCode = 124;
  assert.equal(assessGoQualification(input).qualified, false);
});

test('requires matching package and terminal failure for wrapped build markers', () => {
  const marker = {...event('output'), Output: `FAIL\t${pkg} [build failed]\n`};
  assert.equal(parseGoTestRun(encode([event('start'), marker]), 1).complete, false);
  for (const terminal of ['pass', 'skip']) {
    assert.throws(() => parseGoTestRun(encode([event('start'), marker, event(terminal)]), 1), /go_build_result_mismatch/);
  }
  const mismatch = {...marker, Output: 'FAIL\texample.test/other [build failed]\n'};
  assert.throws(() => parseGoTestRun(encode([event('start'), mismatch, event('fail')]), 1), /go_build_package_mismatch/);
});

test('does not promote quoted or approximate output to compiler failure', () => {
  const quoted = encode([
    event('start'), event('run', 'TestQuote'),
    {...event('output', 'TestQuote'), Output: `FAIL\t${pkg} [build failed]\n`},
    event('fail', 'TestQuote'), event('fail'),
  ]);
  assert.deepEqual(parseGoTestRun(quoted, 1).buildFailures, []);
  for (const Output of [`FAIL ${pkg} [build failed]\n`, `FAIL\t${pkg} [build failed] ignored\n`]) {
    assert.deepEqual(parseGoTestRun(encode([event('start'), {...event('output'), Output}, event('fail')]), 1).buildFailures, []);
  }
});

test('rejects wrapped build failures mixed with executed tests in either order', () => {
  const marker = {...event('output'), Output: `FAIL\t${pkg} [build failed]\n`};
  for (const middle of [
    [marker, event('run', 'TestOther'), event('fail', 'TestOther')],
    [event('run', 'TestOther'), event('fail', 'TestOther'), marker],
  ]) {
    assert.throws(() => parseGoTestRun(encode([event('start'), ...middle, event('fail')]), 1), /go_build_with_test_events/);
  }
});

test('rejects approximate and duplicate legacy build markers', () => {
  for (const stdout of [`FAIL ${pkg} [build failed]\n`, `FAIL\t${pkg} [build failed] ignored\n`, `FAIL\t${pkg}\n`,
    `FAIL\t${pkg} [build failed]\nFAIL\t${pkg} [build failed]\n`,
    `${encode([event('start')])}FAIL\t${pkg} [build failed]\n`]) {
    assert.throws(() => parseGoTestRun(stdout, 1));
  }
});

test('counts subtests separately and accepts skipped tests without inventing passes', () => {
  const value = run(['TestOld', 'TestOld/one', 'TestSkip'], {skipped: ['TestSkip']});
  value.stdout = 'go version go1.27.3 linux/arm64\n' + value.stdout;
  const result = parseGoTestRun(value.stdout, 0);
  assert.equal(result.passedRun, true);
  assert.equal(result.passed.length, 2);
  assert.equal(result.skipped.length, 1);
});

test('accepts a no-test-files package alongside a real test package', () => {
  const value = run(['TestOld']);
  value.stdout += encode([event('start', null, 'example.test/empty'), event('skip', null, 'example.test/empty')]);
  assert.equal(parseGoTestRun(value.stdout, 0).passedRun, true);
});

test('rejects omitted or newly skipped original tests', () => {
  for (const replacement of [run(['TestRegression']), run(['TestOld', 'TestRegression'], {skipped: ['TestOld']})]) {
    const input = fixture();
    input.reference = replacement;
    assert.ok(assessGoQualification(input).reasons.includes('original_tests_missing'));
  }
  const input = fixture();
  input.original = run(['TestReplacement']);
  assert.ok(assessGoQualification(input).reasons.includes('original_tests_missing'));
});

test('requires the reference to run every named regression in the right package', () => {
  const input = fixture();
  input.reference = run(['TestOld', 'TestRegression'], {packageName: 'example.test/other'});
  assert.ok(assessGoQualification(input).reasons.includes('regression_tests_missing'));
});

test('does not qualify an unrelated failure or an empty patch that passes', () => {
  for (const empty of [run(['TestRegression']), run(['TestOther'], {failed: ['TestOther'], packageName: 'example.test/other'})]) {
    const input = fixture();
    input.empty = empty;
    assert.equal(assessGoQualification(input).qualified, false);
  }
});

test('rejects a passing regression suite with every original test preserved', () => {
  const input = fixture();
  input.empty = run(['TestOld', 'TestRegression']);
  const result = assessGoQualification(input);
  assert.equal(result.runs.empty.passedRun, true);
  assert.equal(result.qualified, false);
  assert.equal(result.strictQualified, false);
  assert.deepEqual(result.reasons, ['empty_patch_did_not_isolate_regression']);
});

test('requires a target failure even when another test in the package fails', () => {
  const input = fixture();
  input.empty = run(['TestOld', 'TestRegression'], {failed: ['TestOld']});
  assert.ok(assessGoQualification(input).reasons.includes('empty_patch_did_not_isolate_regression'));
});

test('accepts an interrupted target only when its package reports failure', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([event('start'), event('run', 'TestRegression'), event('fail')])};
  assert.equal(assessGoQualification(input).qualified, true);
  input.empty.stdout = encode([event('start'), event('run', 'TestRegression')]);
  assert.equal(assessGoQualification(input).qualified, false);
});

test('accepts a target panic with a fail event when it stops later package tests', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([
    event('start'), event('run', 'TestRegression'),
    {...event('output', 'TestRegression'), Output: 'panic: bounds out of range [recovered, repanicked]\n'},
    {...event('output', 'TestRegression'), Output: 'goroutine 7 [running]:\n'},
    {...event('output', 'TestRegression'), Output: 'testing.tRunner.func1.2({0x123, 0x456})\n'},
    {...event('output', 'TestRegression'), Output: '\t/toolchain/src/testing/testing.go:100 +0x12\n'},
    event('fail', 'TestRegression'), event('fail'),
  ])};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, true);
  assert.deepEqual(result.runs.empty.panicked, [{package: pkg, test: 'TestRegression'}]);
  input.empty.exitCode = 137;
  assert.equal(assessGoQualification(input).qualified, false);
});

test('panic text from a passing test cannot excuse missing original tests', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([
    event('start'), event('run', 'TestRegression'),
    {...event('output', 'TestRegression'), Output: 'panic: quoted diagnostic\n'},
    event('pass', 'TestRegression'), event('fail'),
  ])};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, false);
  assert.deepEqual(result.runs.empty.panicked, []);
  assert.ok(result.reasons.includes('empty_original_tests_missing'));
});

test('a failed test merely printing panic text cannot excuse missing original tests', () => {
  const input = fixture();
  input.empty = {exitCode: 1, stdout: encode([
    event('start'), event('run', 'TestRegression'),
    {...event('output', 'TestRegression'), Output: 'panic: reported error [recovered]\n'},
    event('fail', 'TestRegression'), event('fail'),
  ])};
  const result = assessGoQualification(input);
  assert.equal(result.qualified, false);
  assert.deepEqual(result.runs.empty.panicked, []);
  assert.ok(result.reasons.includes('empty_original_tests_missing'));
});

test('rejects timeouts, truncated streams and inconsistent package results', () => {
  assert.equal(parseGoTestRun('', 0).passedRun, false);
  assert.equal(parseGoTestRun(encode([event('start'), event('run', 'TestOld')]), 124).complete, false);
  assert.equal(parseGoTestRun(run(['TestOld']).stdout, 124).passedRun, false);
  const input = fixture();
  input.empty.stdout = encode([event('start'), event('run', 'TestRegression'), event('fail', 'TestRegression'), event('pass')]);
  assert.equal(assessGoQualification(input).qualified, false);
  for (const exitCode of [124, 137, -9, 2]) {
    const timed = fixture();
    timed.empty.exitCode = exitCode;
    assert.equal(assessGoQualification(timed).qualified, false);
  }
});

test('rejects missing package streams even when their tests are absent from the baseline', () => {
  const input = fixture();
  const extra = encode([event('start', null, 'example.test/empty'), event('skip', null, 'example.test/empty')]);
  input.base.stdout += extra;
  input.reference.stdout += extra;
  input.original.stdout += extra;
  const result = assessGoQualification(input);
  assert.equal(result.qualified, false);
  assert.deepEqual(result.missingPackages, [{run: 'empty', package: 'example.test/empty'}]);
});

test('requires unaffected baseline tests to pass in the empty run', () => {
  const input = fixture();
  input.empty = run(['TestRegression'], {failed: ['TestRegression']});
  const result = assessGoQualification(input);
  assert.equal(result.qualified, false);
  assert.deepEqual(result.missingEmptyTests, [[pkg, 'TestOld']]);
});

test('requires unaffected packages alongside a target build failure', () => {
  const input = fixture();
  const other = run(['TestOther'], {packageName: 'example.test/other'});
  for (const key of ['base', 'reference', 'original']) input[key].stdout += other.stdout;
  input.empty = {exitCode: 1, stdout: encode([
    {Action: 'build-fail', ImportPath: pkg}, event('start'), event('fail'),
  ])};
  assert.equal(assessGoQualification(input).qualified, false);
  input.empty.stdout += other.stdout;
  assert.equal(assessGoQualification(input).qualified, true);
});

test('rejects duplicate, out-of-order and malformed events', () => {
  const bad = [
    [event('start'), event('start')],
    [event('start'), event('pass', 'TestMissing')],
    [event('start'), event('run', 'TestOld'), event('run', 'TestOld')],
    [event('start'), event('pass'), event('output')],
    [{Action: 'start'}], [{Action: 'invented', Package: pkg}],
    [{Action: 'build-fail', Package: pkg}],
  ];
  for (const events of bad) assert.throws(() => parseGoTestRun(encode(events), 0));
  assert.throws(() => parseGoTestRun('arbitrary text\n', 1), /invalid_go_event_json/);
});

test('rejects empty, duplicate and malformed expected regressions', () => {
  for (const regressionTests of [[], [{package: pkg, test: ''}], [...fixture().regressionTests, ...fixture().regressionTests]]) {
    assert.throws(() => assessGoQualification({...fixture(), regressionTests}));
  }
});

function changedContractFixture() {
  const input = fixture();
  input.base = run(['TestOld', 'TestRegression']);
  input.original = run(['TestOld', 'TestRegression'], {failed: ['TestRegression']});
  input.originalContract = {
    superseded: [{package: pkg, test: 'TestRegression'}],
    preserved: [{package: pkg, test: 'TestOld'}],
  };
  return input;
}

test('opt-in canonical contract changes retain the strict-gate result', () => {
  const input = changedContractFixture();
  assert.equal(assessGoQualification({...input, originalContract: undefined}).qualified, false);
  const result = assessGoQualification(input);
  assert.equal(result.qualified, true);
  assert.equal(result.strictQualified, false);
  assert.equal(result.originalAccepted, true);
  assert.deepEqual(result.supersededFailures, [{package: pkg, test: 'TestRegression'}]);
});

test('contract exceptions cannot excuse unrelated original failures', () => {
  const input = changedContractFixture();
  input.original = run(['TestOld', 'TestRegression'], {failed: ['TestOld', 'TestRegression']});
  const result = assessGoQualification(input);
  assert.equal(result.qualified, false);
  assert.ok(result.reasons.includes('preserved_tests_missing'));
  assert.ok(result.reasons.includes('original_tests_not_passing'));
});

test('superseded tests must still occur and cannot be skipped', () => {
  for (const original of [run(['TestOld']), run(['TestOld', 'TestRegression'], {skipped: ['TestRegression']})]) {
    const result = assessGoQualification({...changedContractFixture(), original});
    assert.equal(result.qualified, false);
    assert.ok(result.reasons.includes('original_tests_missing'));
  }
});

test('rejects exceptions outside the regression contract or overlapping preservation', () => {
  for (const originalContract of [
    {superseded: [{package: pkg, test: 'TestOther'}], preserved: []},
    {superseded: [{package: pkg, test: 'TestRegression'}], preserved: [{package: pkg, test: 'TestRegression'}]},
    {superseded: [{package: pkg, test: 'TestRegression'}, {package: pkg, test: 'TestRegression'}], preserved: []},
    {superseded: []},
  ]) assert.throws(() => assessGoQualification({...changedContractFixture(), originalContract}));
  const input = changedContractFixture();
  input.base = run(['TestOld']);
  assert.throws(() => assessGoQualification(input), /invalid_go_superseded_test/);
});

test('contract exceptions do not excuse timeouts, builds or panics', () => {
  const timed = changedContractFixture();
  timed.original.exitCode = 137;
  assert.equal(assessGoQualification(timed).qualified, false);
  const built = changedContractFixture();
  built.original = {exitCode: 1, stdout: `FAIL\t${pkg} [build failed]\n`};
  assert.equal(assessGoQualification(built).qualified, false);
  const panicked = changedContractFixture();
  panicked.original = {exitCode: 1, stdout: encode([
    event('start'), event('run', 'TestOld'), event('pass', 'TestOld'), event('run', 'TestRegression'),
    {...event('output', 'TestRegression'), Output: 'panic: bounds error [recovered]\n'},
    {...event('output', 'TestRegression'), Output: 'goroutine 7 [running]:\n'},
    {...event('output', 'TestRegression'), Output: 'testing.tRunner.func1.2({0x123})\n'},
    {...event('output', 'TestRegression'), Output: '\t/toolchain/src/testing/testing.go:100 +0x12\n'},
    event('fail', 'TestRegression'), event('fail'),
  ])};
  assert.equal(assessGoQualification(panicked).qualified, false);
});

test('canonical reference and every explicitly preserved test must pass', () => {
  const input = changedContractFixture();
  input.reference = run(['TestOld', 'TestRegression'], {failed: ['TestRegression']});
  assert.equal(assessGoQualification(input).qualified, false);
  const missing = changedContractFixture();
  missing.originalContract.preserved.push({package: pkg, test: 'TestAbsent'});
  assert.ok(assessGoQualification(missing).reasons.includes('preserved_tests_missing'));
});
