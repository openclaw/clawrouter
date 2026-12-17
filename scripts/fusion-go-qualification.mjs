import assert from 'node:assert/strict';

const actions = new Set(['start', 'run', 'pause', 'cont', 'pass', 'fail', 'skip', 'output', 'bench', 'build-output', 'build-fail']);
const identity = (pkg, test) => JSON.stringify([pkg, test]);
const name = value => typeof value === 'string' && value.length > 0 && !/[\r\n\0]/.test(value);

/** Assess go test -json output, not the authenticity of its source or runner. */
export function parseGoTestRun(stdout, exitCode) {
  assert.ok(typeof stdout === 'string' && Number.isInteger(exitCode), 'invalid_go_run');
  const packages = new Map(), tests = new Map(), buildFailures = new Set(), panicTraces = new Map();
  const wrappedBuildFailures = new Set(), testedPackages = new Set();
  let preamble = false;
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    if (!packages.size && !tests.size && !preamble && /^go version go\S+ \S+\/\S+$/.test(line)) {
      preamble = true;
      continue;
    }
    const legacyBuildFailure = /^FAIL\t(\S+) \[build failed\]$/.exec(line);
    if (legacyBuildFailure) {
      const pkg = legacyBuildFailure[1];
      assert.ok(!packages.has(pkg), 'duplicate_go_package_result');
      packages.set(pkg, 'fail');
      buildFailures.add(pkg);
      continue;
    }
    let event;
    try { event = JSON.parse(line); } catch { throw new Error('invalid_go_event_json'); }
    assert.ok(event && !Array.isArray(event) && actions.has(event.Action), 'invalid_go_event');
    if (event.Action.startsWith('build-')) {
      assert.ok(name(event.ImportPath) && event.Package === undefined && event.Test === undefined, 'invalid_go_build_event');
      if (event.Action === 'build-fail') {
        buildFailures.add(event.ImportPath.replace(/ \[[^\]]+\]$/, ''));
      }
      continue;
    }
    assert.ok(name(event.Package) && (event.Test === undefined || name(event.Test)), 'invalid_go_event_identity');
    const pkg = event.Package;
    if (event.Action === 'start') {
      assert.ok(event.Test === undefined && !packages.has(pkg), 'duplicate_go_package_start');
      packages.set(pkg, null);
      continue;
    }
    assert.ok(packages.has(pkg) && packages.get(pkg) === null, 'go_event_outside_package');
    if (event.Test === undefined) {
      assert.ok(['output', 'pass', 'fail', 'skip'].includes(event.Action), 'invalid_go_package_action');
      if (event.Action === 'output' && typeof event.Output === 'string') {
        const marker = /^FAIL\t(\S+) \[build failed\]\n?$/.exec(event.Output);
        if (marker) {
          assert.equal(marker[1], pkg, 'go_build_package_mismatch');
          assert.ok(!testedPackages.has(pkg), 'go_build_with_test_events');
          wrappedBuildFailures.add(pkg);
        }
      }
      if (event.Action !== 'output' && wrappedBuildFailures.has(pkg)) {
        assert.equal(event.Action, 'fail', 'go_build_result_mismatch');
        buildFailures.add(pkg);
      }
      if (event.Action !== 'output') packages.set(pkg, event.Action);
      continue;
    }
    assert.ok(!wrappedBuildFailures.has(pkg), 'go_build_with_test_events');
    testedPackages.add(pkg);
    const key = identity(pkg, event.Test);
    if (event.Action === 'run') {
      assert.ok(!tests.has(key), 'duplicate_go_test_run');
      tests.set(key, null);
    } else {
      assert.ok(tests.has(key) && tests.get(key) === null, 'go_event_outside_test');
      assert.ok(['pause', 'cont', 'output', 'bench', 'pass', 'fail', 'skip'].includes(event.Action), 'invalid_go_test_action');
      if (event.Action === 'output' && typeof event.Output === 'string') {
        const output = event.Output;
        if (/^panic: .+ \[recovered(?:, repanicked)?\]\n$/.test(output)) panicTraces.set(key, 1);
        else if (panicTraces.get(key) === 1 && /^goroutine [1-9]\d* \[running\]:\n$/.test(output)) panicTraces.set(key, 2);
        else if (panicTraces.get(key) === 2 && /^testing\.tRunner\.func1(?:\.\d+)?\(.*\)\n$/.test(output)) panicTraces.set(key, 3);
        else if (panicTraces.get(key) === 3 && /^\t[^\n]*\/src\/testing\/testing\.go:\d+(?: \+0x[0-9a-f]+)?\n$/.test(output)) panicTraces.set(key, 4);
      }
      if (['pass', 'fail', 'skip'].includes(event.Action)) tests.set(key, event.Action);
    }
  }
  const passed = [], failed = [], skipped = [], interrupted = [];
  for (const [key, action] of tests) {
    const [pkg, test] = JSON.parse(key), item = {package: pkg, test};
    if (action === 'pass') passed.push(item);
    else if (action === 'fail') failed.push(item);
    else if (action === 'skip') skipped.push(item);
    else interrupted.push(item);
  }
  const packageFailures = [...packages].filter(([, action]) => action === 'fail').map(([pkg]) => pkg);
  const complete = packages.size > 0 && [...packages.values()].every(action => action !== null)
    && interrupted.every(item => packageFailures.includes(item.package))
    && failed.every(item => packageFailures.includes(item.package));
  const passedRun = exitCode === 0 && complete && passed.length > 0 && failed.length === 0
    && interrupted.length === 0 && packageFailures.length === 0 && buildFailures.size === 0;
  return {exitCode, complete, passedRun, passed, failed, skipped, interrupted,
    panicked: [...panicTraces].filter(([key, stage]) => stage === 4 && (tests.get(key) === 'fail' || tests.get(key) === null))
      .map(([key]) => key)
      .map(key => { const [pkg, test] = JSON.parse(key); return {package: pkg, test}; }),
    packageFailures, buildFailures: [...buildFailures],
    packageResults: [...packages].map(([pkg, status]) => ({package: pkg, status}))};
}

/** Compare four independent runs whose inputs the caller has already bound. */
export function assessGoQualification({base, empty, reference, original, regressionTests, originalContract}) {
  assert.ok(Array.isArray(regressionTests) && regressionTests.length > 0, 'missing_go_regressions');
  const regressions = new Set();
  for (const item of regressionTests) {
    assert.ok(item && name(item.package) && name(item.test), 'invalid_go_regression');
    const key = identity(item.package, item.test);
    assert.ok(!regressions.has(key), 'duplicate_go_regression');
    regressions.add(key);
  }
  const runs = Object.fromEntries(Object.entries({base, empty, reference, original}).map(([key, run]) => {
    assert.ok(run && typeof run.stdout === 'string' && Number.isInteger(run.exitCode), 'invalid_go_run');
    return [key, parseGoTestRun(run.stdout, run.exitCode)];
  }));
  const asSet = items => new Set(items.map(item => identity(item.package, item.test)));
  const before = asSet(runs.base.passed), after = asSet(runs.reference.passed), originals = asSet(runs.original.passed);
  const superseded = new Set(), preserved = new Set();
  if (originalContract !== undefined) {
    assert.ok(originalContract && typeof originalContract === 'object' && !Array.isArray(originalContract)
      && JSON.stringify(Object.keys(originalContract).sort()) === JSON.stringify(['preserved', 'superseded']), 'invalid_go_original_contract');
    for (const [field, target] of [['superseded', superseded], ['preserved', preserved]]) {
      assert.ok(Array.isArray(originalContract[field]), 'invalid_go_original_contract');
      for (const item of originalContract[field]) {
        assert.ok(item && name(item.package) && name(item.test), 'invalid_go_original_contract');
        const key = identity(item.package, item.test);
        assert.ok(!target.has(key), 'duplicate_go_original_contract_test');
        target.add(key);
      }
    }
    assert.ok([...superseded].every(key => regressions.has(key) && before.has(key) && !preserved.has(key)), 'invalid_go_superseded_test');
  }
  const originalFailures = asSet(runs.original.failed);
  const originalAccepted = runs.original.passedRun || (runs.original.exitCode === 1 && runs.original.complete
    && originalFailures.size > 0 && [...originalFailures].every(key => superseded.has(key))
    && runs.original.interrupted.length === 0 && runs.original.panicked.length === 0 && runs.original.buildFailures.length === 0
    && runs.original.packageFailures.every(pkg => runs.original.failed.some(item => item.package === pkg)));
  const emptyPassed = asSet(runs.empty.passed), emptyFailed = asSet(runs.empty.failed);
  const strictMissingOriginal = [...before].filter(key => !after.has(key) || !originals.has(key)).map(key => JSON.parse(key));
  const missingOriginal = [...before].filter(key => !after.has(key)
    || !originals.has(key) && !(superseded.has(key) && originalFailures.has(key))).map(key => JSON.parse(key));
  const missingPreserved = [...preserved].filter(key => !before.has(key) || !after.has(key) || !originals.has(key)).map(key => JSON.parse(key));
  const missingRegression = [...regressions].filter(key => !after.has(key)).map(key => JSON.parse(key));
  const targetPackages = new Set(regressionTests.map(item => item.package));
  const failingPackages = new Set([...runs.empty.packageFailures, ...runs.empty.buildFailures,
    ...runs.empty.failed.map(item => item.package), ...runs.empty.interrupted.map(item => item.package)]);
  const targetFailure = runs.empty.failed.some(item => regressions.has(identity(item.package, item.test)))
    || runs.empty.interrupted.some(item => regressions.has(identity(item.package, item.test)))
    || runs.empty.buildFailures.some(pkg => targetPackages.has(pkg));
  const validEmptyFailure = runs.empty.exitCode === 1 && runs.empty.complete && targetFailure
    && failingPackages.size > 0 && [...failingPackages].every(pkg => targetPackages.has(pkg));
  const stoppedPackages = new Set([...runs.empty.buildFailures,
    ...[...runs.empty.interrupted, ...runs.empty.panicked]
      .filter(item => regressions.has(identity(item.package, item.test))).map(item => item.package)]);
  const missingEmptyTests = [...before].filter(key => {
    const [pkg] = JSON.parse(key);
    return !emptyPassed.has(key) && !(regressions.has(key) && emptyFailed.has(key)) && !stoppedPackages.has(pkg);
  }).map(key => JSON.parse(key));
  const missingPackages = [];
  for (const run of ['empty', 'reference', 'original']) {
    const seen = new Set(runs[run].packageResults.map(item => item.package));
    for (const item of runs.base.packageResults) {
      if (!seen.has(item.package)) missingPackages.push({run, package: item.package});
    }
  }
  const reasons = [];
  if (!runs.base.passedRun) reasons.push('base_not_passing');
  if (!runs.reference.passedRun) reasons.push('reference_not_passing');
  if (!originalAccepted) reasons.push('original_tests_not_passing');
  if (!validEmptyFailure) reasons.push('empty_patch_did_not_isolate_regression');
  if (missingOriginal.length) reasons.push('original_tests_missing');
  if (missingEmptyTests.length) reasons.push('empty_original_tests_missing');
  if (missingPackages.length) reasons.push('base_packages_missing');
  if (missingRegression.length) reasons.push('regression_tests_missing');
  if (missingPreserved.length) reasons.push('preserved_tests_missing');
  const strictQualified = runs.base.passedRun && runs.reference.passedRun && runs.original.passedRun
    && validEmptyFailure && strictMissingOriginal.length === 0 && missingEmptyTests.length === 0
    && missingPackages.length === 0 && missingRegression.length === 0;
  return {qualified: reasons.length === 0, reasons, originalPassingTests: before.size,
    referencePassingTests: after.size, regressionTests: regressions.size,
    strictQualified, originalAccepted, supersededFailures: [...originalFailures].filter(key => superseded.has(key))
      .map(key => { const [pkg, test] = JSON.parse(key); return {package: pkg, test}; }),
    missingOriginal, missingEmptyTests, missingPackages, missingRegression, missingPreserved, runs};
}
