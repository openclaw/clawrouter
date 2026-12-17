import assert from 'node:assert/strict';
import {parseGoTestRun} from './fusion-go-qualification.mjs';

const key = item => JSON.stringify([item.package, item.test]);
const keys = items => new Set(items.map(key));
const equal = (a, b) => a.size === b.size && [...a].every(item => b.has(item));
const packages = run => new Set(run.packageResults.map(item => item.package));
const parse = run => parseGoTestRun(run?.stdout, run?.exitCode);
const ancestor = (item, descendants) => descendants.some(child => child.package === item.package
  && child.test.startsWith(item.test + '/'));

/** Evaluate source-bound public contracts alongside the unchanged original suite.
 * Callers own runner/source authenticity and keep all canonical evidence separate. */
export function assessGoPublicContracts({baseline, candidate, contracts}) {
  const base = parse(baseline), current = parse(candidate);
  assert.ok(base.passedRun, 'public_baseline_not_passing');
  assert.ok(Array.isArray(contracts) && contracts.length > 0 && contracts.length <= 16,
    'invalid_public_contracts');
  const names = new Set();
  const qualified = contracts.map(contract => {
    assert.ok(contract && typeof contract.id === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(contract.id)
      && !names.has(contract.id), 'invalid_public_contract_id');
    names.add(contract.id);
    const required = contract.requiredTests;
    assert.ok(Array.isArray(required) && required.length > 0 && required.length <= 64
      && required.every(item => item && typeof item.package === 'string' && item.package.length <= 256
        && item.package.length > 0 && typeof item.test === 'string' && item.test.length > 0
        && item.test.length <= 512 && !/[\r\n\0]/.test(item.package + item.test)), 'invalid_public_contract_tests');
    const requiredKeys = keys(required);
    assert.equal(requiredKeys.size, required.length, 'duplicate_public_contract_test');
    const reference = parse(contract.reference), negative = parse(contract.negative);
    const referenceKeys = keys(reference.passed), negativeKeys = keys([...negative.passed, ...negative.failed]);
    const requiredFailures = negative.failed.filter(item => requiredKeys.has(key(item)));
    assert.ok(reference.passedRun && reference.skipped.length === 0
      && [...requiredKeys].every(item => referenceKeys.has(item))
      && reference.passed.every(item => requiredKeys.has(key(item)) || ancestor(item, required)),
    'public_contract_reference_not_passing');
    assert.ok(negative.exitCode === 1 && negative.complete && negative.interrupted.length === 0
      && negative.buildFailures.length === 0 && negative.skipped.length === 0
      && requiredFailures.length > 0 && equal(referenceKeys, negativeKeys)
      && equal(packages(reference), packages(negative))
      && negative.failed.every(item => requiredKeys.has(key(item)) || ancestor(item, requiredFailures))
      && negative.packageFailures.every(pkg => requiredFailures.some(item => item.package === pkg)),
    'public_contract_negative_not_isolated');
    return {id: contract.id, required, reference, candidate: contract.candidate};
  });
  const expected = keys(base.passed), observed = keys([...current.passed, ...current.failed]);
  const buildFailures = new Set(current.buildFailures);
  const baselinePackages = packages(base), currentPackages = packages(current);
  const testedPackages = new Set([...base.passed, ...base.skipped].map(item => item.package));
  const unobservedTestlessPackages = [...baselinePackages].filter(pkg => !currentPackages.has(pkg) && !testedPackages.has(pkg));
  const compileCoverage = [...currentPackages].every(pkg => baselinePackages.has(pkg))
    && [...baselinePackages].every(pkg => currentPackages.has(pkg) || !testedPackages.has(pkg));
  const unaffected = items => items.filter(item => !buildFailures.has(item.package));
  const compileFailed = current.exitCode === 1 && current.complete && buildFailures.size > 0
    && compileCoverage && current.interrupted.length === 0 && current.failed.length === 0
    && [...buildFailures].every(pkg => packages(base).has(pkg))
    && current.packageFailures.every(pkg => buildFailures.has(pkg))
    && equal(keys(current.passed), keys(unaffected(base.passed)))
    && equal(keys(current.skipped), keys(unaffected(base.skipped)));
  if (compileFailed) return {valid: true, passed: false, kind: 'compile-failed', assertions: 0,
    baselineSkipped: base.skipped.length, unobservedTestlessPackages, contracts: []};
  const originalValid = current.complete && current.interrupted.length === 0 && current.buildFailures.length === 0
    && [0, 1].includes(current.exitCode) && equal(expected, observed)
    && equal(keys(current.skipped), keys(base.skipped)) && equal(packages(current), packages(base));
  if (!originalValid) return {valid: false, passed: false, assertions: 0, originalPassed: false,
    baselineSkipped: base.skipped.length, contracts: []};
  const outcomes = qualified.map(contract => {
    const run = parse(contract.candidate), seen = keys([...run.passed, ...run.failed]);
    const valid = run.complete && run.interrupted.length === 0 && run.buildFailures.length === 0
      && run.skipped.length === 0 && [0, 1].includes(run.exitCode)
      && equal(seen, keys(contract.reference.passed)) && equal(packages(run), packages(contract.reference));
    const passed = keys(run.passed);
    return {id: contract.id, valid, passed: valid && run.passedRun
      && contract.required.every(item => passed.has(key(item))),
      failedTests: contract.required.filter(item => !passed.has(key(item)))};
  });
  const valid = originalValid && outcomes.every(outcome => outcome.valid);
  return {valid, passed: valid && current.passedRun && outcomes.every(outcome => outcome.passed),
    assertions: base.passed.length + qualified.reduce((sum, contract) => sum + contract.required.length, 0),
    baselineSkipped: base.skipped.length, originalPassed: current.passedRun,
    missingOriginalTests: [...expected].filter(item => !observed.has(item)).length,
    unexpectedOriginalTests: [...observed].filter(item => !expected.has(item)).length, contracts: outcomes};
}
