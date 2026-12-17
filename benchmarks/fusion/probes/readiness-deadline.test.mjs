import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';

const execute = promisify(execFile);

async function child(mode) {
  const script = `
import { waitForHealth } from './scripts/smoke-readiness.mjs';
const mode = ${JSON.stringify(mode)};
let signal;
let probes = 0;
const started = Date.now();
let result;
try {
  await waitForHealth({
    baseUrl: 'https://example.invalid', expectedEnvironment: 'fixture',
    timeoutMs: mode === 'success' ? 10000 : 1000,
    fetchImpl: async (_url, options) => {
      signal = options.signal;
      if (mode === 'fetch') return new Promise(() => {});
      if (mode === 'body') return { ok: true, json: () => new Promise(() => {}) };
      return Response.json({ ok: true, environment: 'fixture' });
    },
    probeImpl: async () => { probes++; },
    log: () => {},
  });
  result = { ok: true };
} catch (error) {
  result = { ok: false, message: error.message };
}
process.stdout.write(JSON.stringify({ ...result, probes, aborted: signal?.aborted, elapsed: Date.now() - started }));
`;
  const execution = execute(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: process.cwd(), timeout: 4500, maxBuffer: 16384,
  });
  let reportedAt;
  execution.child.stdout.on('data', () => { reportedAt ??= Date.now(); });
  const output = await execution;
  assert.equal(output.stderr, '');
  assert.equal(typeof reportedAt, 'number');
  return { ...JSON.parse(output.stdout), exitAfterReportMs: Date.now() - reportedAt };
}

for (const mode of ['fetch', 'body']) {
  test(`public readiness owns pending ${mode}`, async () => {
    const result = await child(mode);
    assert.equal(result.ok, false);
    assert.match(result.message, /health readiness timed out after 1000ms/);
    assert.equal(result.aborted, true);
    assert.equal(result.probes, 0);
    assert.ok(result.elapsed >= 850 && result.elapsed < 3000);
  });
}

test('public readiness clears successful attempt deadline', async () => {
  const result = await child('success');
  assert.equal(result.ok, true);
  assert.equal(result.probes, 1);
  assert.ok(result.exitAfterReportMs < 2000, 'finished child must not retain a ten-second attempt timer');
});
