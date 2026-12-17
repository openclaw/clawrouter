import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseGoTestRun} from './fusion-go-qualification.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const key = test => JSON.stringify([test.package, test.test]);
const keys = tests => tests.map(key).sort();
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const packages = run => run.packageResults.map(value => JSON.stringify(value)).sort();

function evidence(stdout) {
  const outputs = new Map(), packageOutputs = new Map();
  let runtimeFailure = false;
  for (const line of stdout.split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.Action !== 'output' || typeof event.Output !== 'string') continue;
    if (/^\s*(?:panic:|fatal error:)/m.test(event.Output)) runtimeFailure = true;
    if (event.Test !== undefined) {
      const id = key({package: event.Package, test: event.Test});
      outputs.set(id, (outputs.get(id) ?? '') + event.Output);
    } else packageOutputs.set(event.Package, (packageOutputs.get(event.Package) ?? '') + event.Output);
  }
  return {runtimeFailure, packageDiagnostic(pkg) {
    const lines = (packageOutputs.get(pkg) ?? '').split('\n');
    if (lines.at(-1) === '') lines.pop();
    const summary = new RegExp(`^FAIL\\t${escape(pkg)}\\t[0-9]+(?:\\.[0-9]+)?s$`).test(lines.at(-1) ?? '');
    if (summary) lines.pop();
    if (summary && lines.at(-1) === 'FAIL') lines.pop();
    return lines.join('\n');
  }, diagnostic(test) {
    const lines = (outputs.get(key(test)) ?? '').split('\n');
    if (lines.at(-1) === '') lines.pop();
    const name = escape(test.test);
    // Only remove the outer runner framing; identical text printed inside stays hashed.
    if (new RegExp(`^\\s*=== RUN\\s+${name}$`).test(lines[0] ?? '')) lines.shift();
    if (new RegExp(`^\\s*--- FAIL: ${name} \\([0-9]+(?:\\.[0-9]+)?s\\)$`).test(lines.at(-1) ?? '')) lines.pop();
    return lines.join('\n');
  }};
}

/** Freeze ordinary baseline assertion failures, without granting test acceptance. */
export function createGoBaselineFailureContract(baseline) {
  const run = parseGoTestRun(baseline.stdout, baseline.exitCode), proof = evidence(baseline.stdout);
  assert.ok(run.complete && run.exitCode === 1 && run.failed.length > 0, 'baseline_not_complete_assertion_failure');
  assert.ok(!run.buildFailures.length && !run.interrupted.length && !run.panicked.length && !proof.runtimeFailure,
    'baseline_runtime_failure');
  const failingPackages = new Set(run.failed.map(test => test.package));
  assert.ok(run.packageFailures.every(pkg => failingPackages.has(pkg)), 'baseline_unexplained_package_failure');
  const failures = run.failed.map(test => {
    const diagnostic = proof.diagnostic(test);
    const hasFailedChild = run.failed.some(child => child.package === test.package && child.test.startsWith(test.test + '/'));
    assert.ok(diagnostic.trim() || hasFailedChild, 'baseline_failure_without_diagnostics');
    return {...test, diagnosticSha256: hash(diagnostic)};
  }).sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  return {schema: 'fusion.go-baseline-failures.v1',
    baselineSha256: hash(JSON.stringify([baseline.exitCode, baseline.stdout])),
    failures, packageDiagnostics: [...failingPackages].sort().map(pkg => ({package: pkg, diagnosticSha256: hash(proof.packageDiagnostic(pkg))})),
    passingTests: keys(run.passed), skippedTests: keys(run.skipped), packageResults: packages(run)};
}

/** Check preservation only. A separate target-test gate and source/runtime binding are still required. */
export function assessGoBaselinePreservation({baseline, candidate, contract}) {
  assert.deepEqual(contract, createGoBaselineFailureContract(baseline), 'baseline_contract_mismatch');
  const run = parseGoTestRun(candidate.stdout, candidate.exitCode), proof = evidence(candidate.stdout), reasons = [];
  if (!run.complete) reasons.push('candidate_incomplete');
  if (run.exitCode !== 1) reasons.push('candidate_exit_not_failure');
  if (run.buildFailures.length || run.interrupted.length || run.panicked.length || proof.runtimeFailure) reasons.push('candidate_runtime_failure');
  if (JSON.stringify(keys(run.failed)) !== JSON.stringify(keys(contract.failures))) reasons.push('baseline_failures_changed');
  const failed = new Set(keys(run.failed));
  const preserved = contract.failures.filter(test => failed.has(key(test)) && hash(proof.diagnostic(test)) === test.diagnosticSha256);
  if (preserved.length !== contract.failures.length) reasons.push('baseline_diagnostics_changed');
  const passed = new Set(keys(run.passed));
  if (!contract.passingTests.every(test => passed.has(test))) reasons.push('baseline_passing_tests_missing');
  if (JSON.stringify(keys(run.skipped)) !== JSON.stringify(contract.skippedTests)) reasons.push('baseline_skips_changed');
  if (JSON.stringify(packages(run)) !== JSON.stringify(contract.packageResults)) reasons.push('package_results_changed');
  if (contract.packageDiagnostics.some(pkg => hash(proof.packageDiagnostic(pkg.package)) !== pkg.diagnosticSha256)) reasons.push('package_diagnostics_changed');
  return {baselinePreserved: reasons.length === 0, strictQualified: false, candidatePassed: run.passedRun,
    reasons, baselineFailureCount: contract.failures.length, preservedFailureCount: preserved.length};
}
