import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreservationPrecheck, verifyPublicCandidate } from '../scripts/fusion-public-verification.mjs';

const passed = { valid: true, passed: true, skipped: 0, tests: 3 };
const preservation = {...passed, testsSha256: 'a'.repeat(64), failed: 0, cancelled: 0};
const preservationOptions = test => ({testsSha256: preservation.testsSha256, expectedTests: 3,
  baseline: {...preservation}, reference: {...preservation}, test});
function fixture(verdict = passed, compilation = { passed: true }) {
  const calls = [], box = { close: async () => { calls.push('close'); } };
  return { calls, options: { expectedTests: 3,
    open: async () => { calls.push('open'); return { box, runtime: 'pinned' }; },
    test: async opened => { assert.equal(opened.box, box); calls.push('test'); return verdict; },
    compile: async received => { assert.equal(received, box); calls.push('compile'); return compilation; } } };
}

test('every qualified public test and the compiler must pass before acceptance', async () => {
  for (const compiler of [{ passed: true }, { passed: false }]) {
    const f = fixture(passed, compiler), result = await verifyPublicCandidate(f.options);
    assert.deepEqual(f.calls, ['open', 'test', 'compile', 'close']);
    assert.equal(result.runtimePassed, true);
    assert.equal(result.compiler.passed, compiler.passed);
    assert.equal(result.runtime, 'pinned'); assert.ok(result.totalMs >= 0);
  }
});

test('failed, malformed, incomplete and skipped test runs cannot reach the compiler', async () => {
  for (const verdict of [null, {}, { ...passed, passed: false }, { ...passed, valid: false },
    { ...passed, passed: 1 }, { ...passed, tests: 2 }, { ...passed, tests: 4 },
    { ...passed, skipped: 1 }, { ...passed, tests: undefined }]) {
    const f = fixture(verdict), result = await verifyPublicCandidate(f.options);
    assert.deepEqual(f.calls, ['open', 'test', 'close']);
    assert.equal(result.tests, verdict);
    assert.equal(result.runtimePassed, false);
    assert.deepEqual(result.compiler, { passed: false, skipped: true, reason: 'public_tests_failed' });
  }
});

test('checker errors propagate after closing the owned sandbox', async () => {
  for (const stage of ['test', 'compile']) {
    const f = fixture(); f.options[stage] = async () => { f.calls.push(stage); throw Error(stage); };
    await assert.rejects(verifyPublicCandidate(f.options), new RegExp(stage));
    assert.deepEqual(f.calls, stage === 'test' ? ['open', 'test', 'close'] : ['open', 'test', 'compile', 'close']);
  }
});

test('invalid expected counts fail before opening a sandbox', async () => {
  for (const expectedTests of [0, -1, 1.5, undefined]) {
    const f = fixture(); await assert.rejects(verifyPublicCandidate({ ...f.options, expectedTests }), /invalid_expected_tests/);
    assert.deepEqual(f.calls, []);
  }
});

test('a failed or malformed precheck skips expensive checks and closes the sandbox', async () => {
  for (const preliminary of [null, undefined, {}, { passed: false }, { passed: 1 }]) {
    const f = fixture();
    const result = await verifyPublicCandidate({ ...f.options, precheck: async opened => {
      assert.equal(opened.runtime, 'pinned'); f.calls.push('precheck'); return preliminary;
    } });
    assert.deepEqual(f.calls, ['open', 'precheck', 'close']);
    assert.equal(result.precheck, preliminary);
    assert.equal(result.runtimePassed, false);
    assert.equal(result.tests.valid, false);
    assert.equal(result.tests.reason, 'precheck_failed');
    assert.deepEqual(result.compiler, { passed: false, skipped: true, reason: 'precheck_failed' });
  }
});

test('a successful precheck never replaces full public tests or compilation', async () => {
  for (const [tests, compiler] of [[passed, { passed: true }], [passed, { passed: false }],
    [{ ...passed, tests: 2 }, { passed: true }]]) {
    const f = fixture(tests, compiler), preliminary = { passed: true, marker: 'smoke' };
    const result = await verifyPublicCandidate({ ...f.options,
      precheck: async () => { f.calls.push('precheck'); return preliminary; } });
    assert.deepEqual(f.calls, ['open', 'precheck', 'test', ...(tests.tests === 3 ? ['compile'] : []), 'close']);
    assert.equal(result.precheck, preliminary);
    assert.equal(result.tests, tests);
    assert.equal(result.runtimePassed, tests.tests === 3);
    assert.equal(result.compiler.passed, tests.tests === 3 && compiler.passed);
  }
});

test('precheck errors close the owned sandbox and invalid callbacks never open one', async () => {
  const f = fixture();
  await assert.rejects(verifyPublicCandidate({ ...f.options,
    precheck: async () => { throw Error('precheck broke'); } }), /precheck broke/);
  assert.deepEqual(f.calls, ['open', 'close']);
  for (const precheck of [null, true, {}, 'callback']) {
    const invalid = fixture();
    await assert.rejects(verifyPublicCandidate({ ...invalid.options, precheck }), /invalid_precheck/);
    assert.deepEqual(invalid.calls, []);
  }
});

test('preservation suites must pass both implementations before opening candidates', () => {
  for (const role of ['baseline', 'reference']) {
    for (const patch of [{passed: false, failed: 1}, {valid: false}, {testsSha256: 'b'.repeat(64)},
      {tests: 2}, {skipped: 1}, {cancelled: 1}, {failed: undefined}, {failed: -1},
      {failed: 4}, {failed: 0.5}, {passed: false}, {failed: 1}]) {
      const options = preservationOptions(() => assert.fail('unexpected test'));
      Object.assign(options[role], patch);
      assert.throws(() => createPreservationPrecheck(options), /preservation/);
    }
  }
  for (const patch of [{testsSha256: ''}, {testsSha256: 'not-a-digest'},
    {expectedTests: 0}, {expectedTests: 1.5}, {test: null}]) {
    assert.throws(() => createPreservationPrecheck({...preservationOptions(() => preservation), ...patch}),
      /invalid_preservation_precheck/);
  }
});

test('a preservation regression skips the full suite and compilation', async () => {
  const f = fixture();
  const precheck = createPreservationPrecheck(preservationOptions(async opened => {
    assert.equal(opened.runtime, 'pinned'); f.calls.push('preservation');
    return {...preservation, passed: false, failed: 1};
  }));
  const result = await verifyPublicCandidate({...f.options, precheck});
  assert.deepEqual(f.calls, ['open', 'preservation', 'close']);
  assert.equal(result.precheck.failed, 1);
  assert.equal(result.runtimePassed, false);
  assert.equal(result.compiler.skipped, true);
});

test('a passing preservation suite still requires the complete task suite and compiler', async () => {
  const f = fixture();
  const options = preservationOptions(async () => {f.calls.push('preservation'); return {...preservation};});
  const precheck = createPreservationPrecheck(options);
  options.testsSha256 = 'b'.repeat(64);
  options.expectedTests = 99;
  options.baseline.passed = false;
  options.reference.testsSha256 = options.testsSha256;
  const result = await verifyPublicCandidate({...f.options, precheck});
  assert.deepEqual(f.calls, ['open', 'preservation', 'test', 'compile', 'close']);
  assert.deepEqual(result.precheck, preservation);
  assert.equal(result.runtimePassed, true);
  assert.equal(result.compiler.passed, true);
});

test('incomplete preservation receipts propagate after closing the candidate', async () => {
  for (const receipt of [null, {}, {...preservation, tests: 2}, {...preservation, testsSha256: 'b'.repeat(64)},
    {...preservation, skipped: 1}, {...preservation, cancelled: 1}, {...preservation, passed: true, failed: 1}]) {
    const f = fixture();
    const precheck = createPreservationPrecheck(preservationOptions(async () => receipt));
    await assert.rejects(verifyPublicCandidate({...f.options, precheck}), /invalid_preservation_receipt/);
    assert.deepEqual(f.calls, ['open', 'close']);
  }
});

test('preservation validation reads each receipt field once before trusting its verdict', async () => {
  for (const role of ['baseline', 'reference', 'candidate']) {
    const counts = {}, receipt = {};
    for (const [key, value] of Object.entries({...preservation, passed: false, failed: 1})) {
      Object.defineProperty(receipt, key, {get() {
        counts[key] = (counts[key] ?? 0) + 1;
        return key === 'passed' && counts[key] > 1 ? true : value;
      }});
    }
    const options = preservationOptions(async () => receipt);
    if (role === 'candidate') {
      const precheck = createPreservationPrecheck(options);
      assert.equal((await precheck({})).passed, false);
    } else {
      options[role] = receipt;
      assert.throws(() => createPreservationPrecheck(options), /preservation_.*_failed/);
    }
    assert.deepEqual(counts, Object.fromEntries(Object.keys(preservation).map(key => [key, 1])));
  }
});

test('the actual cascade falls back after runtime rejection and compiles the accepted fallback', async () => {
  const { runVerifiedWorkflow } = await import('../scripts/fusion-verified-workflow.mjs');
  const calls = [];
  const result = await runVerifiedWorkflow({ strategy: 'cascade', models: { draft: 'small', repair: 'strong' },
    invoke: async ({ stage }) => { calls.push(stage); return { artifact: stage, costMicros: 1 }; },
    verify: async ({ artifact }) => {
      const checked = await verifyPublicCandidate({ expectedTests: 3,
        open: async () => ({ box: { close: async () => { calls.push(`close:${artifact}`); } } }),
        test: async () => ({ ...passed, passed: artifact !== 'draft' }),
        compile: async () => { calls.push(`compile:${artifact}`); return { passed: true }; } });
      return { runtimePassed: checked.runtimePassed, compilerPassed: checked.compiler.passed };
    } });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 2);
  assert.deepEqual(calls, ['draft', 'close:draft', 'strong-fallback', 'compile:strong-fallback', 'close:strong-fallback']);
  assert.deepEqual(result.steps.map(s => [s.runtimePassed, s.compilerPassed]), [[false, false], [true, true]]);
});

test('an incomplete passing receipt cannot request a paid compiler repair', async () => {
  const { runVerifiedWorkflow } = await import('../scripts/fusion-verified-workflow.mjs');
  for (const rejected of [{ ...passed, tests: 2 }, { ...passed, skipped: 1 }, { ...passed, valid: false }]) {
    const stages = [];
    const result = await runVerifiedWorkflow({ models: { draft: 'small', repair: 'strong', compiler: 'compiler' },
      invoke: async ({ stage }) => { stages.push(stage); return { artifact: stage, costMicros: 1 }; },
      verify: async ({ artifact }) => {
        const f = fixture(artifact === 'draft' ? rejected : passed);
        const checked = await verifyPublicCandidate(f.options);
        return { runtimePassed: checked.runtimePassed, compilerPassed: checked.compiler.passed };
      } });
    assert.equal(result.passed, true);
    assert.deepEqual(stages, ['draft', 'semantic-repair']);
  }
});
