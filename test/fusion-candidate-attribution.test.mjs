import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('an interrupted final verifier preserves delivery failure and independently grades the other proposal', () => {
  const exercise = async scripts => {
    const assert = (await import('node:assert/strict')).default;
    const { mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { mock } = await import('node:test');
    const workloads = new URL('fusion-workloads.mjs', scripts);
    const ensemble = new URL('fusion-candidate-ensemble.mjs', scripts);
    const original = await import(workloads);
    const task = { id: 'fixture' }, files = content => [{ path: 'answer.txt', content }];
    const passed = { valid: true, passed: true, failures: 0, tests: 2, skipped: 0 };
    const verified = [];
    mock.module(workloads, { namedExports: { ...original, loadTasks: async () => [task], verify: async (_task, _image, proposal) => {
      verified.push(proposal[0].content);
      if (verified.length === 1) throw new Error('grader_interrupted');
      return passed;
    } } });
    const ensembleExports = await import(ensemble);
    mock.module(ensemble, { namedExports: { ...ensembleExports, runCandidateEnsemble: (...args) => {
      args.at(-1).onSubmittedCandidates([files('submitted'), files('different')]);
      return { files: files('submitted') };
    } } });
    mock.module(new URL('../worker/fusion.ts', scripts), { namedExports: {} });
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, 'GET');
      return Response.json({ id: url.split('/').at(-1) });
    };
    const { runExperiment, defaultExperiment } = await import(new URL('fusion-agent-benchmark.mjs', scripts));
    const dir = await mkdtemp(join(tmpdir(), 'fusion-parent-grade-'));
    try {
      const qualificationPath = join(dir, 'qualification.json'), out = join(dir, 'run');
      await writeFile(qualificationPath, JSON.stringify({ receipts: [{ taskId: task.id, image: 'fixture', qualified: true,
        taskDigest: original.hash(JSON.stringify(task)), oracle: passed, oracleVisible: passed }] }));
      await runExperiment({ qualificationPath, out, repo: dir, gradeCandidates: true,
        env: { GITHUB_SHA: 'a'.repeat(40), OPENAI_API_KEY: 'fixture', ANTHROPIC_API_KEY: 'fixture' },
        config: { ...defaultExperiment, strategies: ['candidate-ensemble-source'] } });
      const summary = JSON.parse(await readFile(join(out, 'runs.json')));
      const provenance = JSON.parse(await readFile(join(out, 'provenance.json')));
      assert.deepEqual(verified, ['submitted', 'different']);
      assert.equal(summary.records[0].status, 'error');
      assert.equal(summary.records[0].score, 0);
      assert.equal(provenance.details[0].outcome, 'interrupted');
      assert.deepEqual(provenance.details[0].candidateGrading, { verdict: 'unavailable', proposals: [
        { candidate: 1, matchesSubmission: true, verdict: 'unavailable' },
        { candidate: 2, matchesSubmission: false, verdict: 'passed' },
      ] });
    } finally { await rm(dir, { recursive: true, force: true }); }
  };
  const child = spawnSync(process.execPath, ['--experimental-test-module-mocks', '--input-type=module', '--eval',
    `(${exercise.toString()})(${JSON.stringify(new URL('../scripts/', import.meta.url).href)})`],
  { encoding: 'utf8', env: {}, timeout: 30000 });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
});
