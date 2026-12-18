import assert from 'node:assert/strict';
import test from 'node:test';
import { runProbeSelection, probeSelectionRequest, diagnoseProbeSelection } from '../scripts/fusion-probe-selection.mjs';
import { models } from '../scripts/fusion-benchmark-accounting.mjs';

const task = { instruction: 'Repair behavior.', editPaths: ['worker/a.ts'], visibleTests: [] };
const config = { maxTurns: 6, outputTokens: 4096, deadlineMs: 10000 };
const source = content => [{ path: 'worker/a.ts', content }];
const passed = { passed: true, assertionFailed: false, feedback: 'private output' };
const failed = { passed: false, assertionFailed: true, feedback: 'private assertion' };
const invalid = { passed: false, assertionFailed: false, feedback: 'private import error' };

function fixture(results = [failed, failed, passed]) {
  const calls = [], boxes = [], phases = [], pending = [...results];
  let drafts = 0;
  const dependencies = {
    makeSandbox: async () => {
      const box = { files: source('original'), async close() { this.closed = true; } };
      boxes.push(box); return box;
    },
    read: async box => box.files,
    write: async (box, files) => { box.files = files; },
    intact: async (box, files) => JSON.stringify(box.files) === JSON.stringify(files),
    runProbe: async () => pending.shift(),
    draft: async (_task, _image, _strategy, id, settings, invoke, _engine, options) => {
      phases.push({ type: 'draft', task: _task, settings, options });
      await invoke(id, models.strong, { messages: [], max_tokens: 128 }, options.signal);
      return { files: source(`private candidate source ${++drafts}`), outcome: 'draft_submitted', publicPassed: true,
        actions: [{ action: 'draft', status: 'ok' }], toolMs: 0 };
    },
    agent: async (_task, _image, _strategy, id, settings, invoke, _engine, options) => {
      phases.push({ type: 'fallback', task: _task, settings, options });
      await invoke(id, models.cheap, { messages: [], max_tokens: 128 }, options.signal);
      return { files: source('fallback'), outcome: 'submitted', publicPassed: true,
        actions: [{ action: 'finish', status: 'ok' }], toolMs: 0 };
    },
  };
  const invoke = async (id, role, body, signal) => {
    calls.push({ id, role, body, signal });
    return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ probe: 'private probe sentinel' }) } }] };
  };
  return { calls, boxes, phases, dependencies, invoke };
}

test('unique behavioral witness selects a draft without a judge or fallback', async () => {
  const f = fixture();
  const result = await runProbeSelection(task, 'image', 'same-trial', config, f.invoke, f.dependencies);
  assert.equal(result.probeSelection.outcome, 'selected');
  assert.equal(result.probeSelection.selectedCandidate, 2);
  assert.deepEqual(result.files, source('private candidate source 2'));
  assert.equal(result.escalated, false);
  assert.equal(result.turns, 3);
  assert.deepEqual(f.calls.map(c => c.role), [models.cheap, models.cheap, models.cheap]);
  assert.ok(f.calls.every(c => c.id === 'same-trial'));
  assert.ok(f.boxes.every(box => box.closed));
  assert.deepEqual(result.probeSelection.observations.map(item => item.status), ['assertion_failed', 'assertion_failed', 'passed']);
  const { files, ...trace } = result;
  for (const value of ['private probe', 'private output', 'private assertion', 'private candidate source']) assert.ok(!JSON.stringify(trace).includes(value));
});

test('mixed probes compare a cheap and strong draft using the strong author', async () => {
  const f = fixture([failed, passed, failed]);
  const result = await runProbeSelection(task, 'image', 'mixed', config, f.invoke, { ...f.dependencies, mixed: true });
  assert.deepEqual(f.calls.map(c => c.role), [models.cheap, models.strong, models.strong]);
  assert.match(f.calls[2].body.messages[0].content, /where they behave differently/);
  assert.equal(result.probeSelection.selectedCandidate, 1);
  assert.equal(result.probeSelection.retainedStrongDraft, false);
  assert.deepEqual(result.files, source('private candidate source 1'));
});

for (const [label, observations, retained] of [
  ['both pass', [failed, passed, passed], true],
  ['both fail', [failed, failed, failed], false],
  ['no baseline reproduction', [passed, passed, failed], false],
  ['invalid execution', [failed, invalid, passed], false],
]) test(`mixed probe fallback when ${label}`, async () => {
  const f = fixture(observations);
  const result = await runProbeSelection(task, 'image', 'mixed', config, f.invoke, { ...f.dependencies, mixed: true });
  assert.equal(result.probeSelection.selectedCandidate, null);
  assert.equal(result.probeSelection.retainedStrongDraft, retained);
  assert.equal(result.escalated, !retained);
  assert.equal(result.turns, retained ? 3 : 4);
  assert.deepEqual(result.files, source(retained ? 'private candidate source 2' : 'fallback'));
});

test('mixed selection retains the public-passing strong draft on explicit author abstention', async () => {
  const f = fixture();
  const invoke = async (...args) => {
    const response = await f.invoke(...args);
    response.choices[0].message.content = JSON.stringify({ probe: '' });
    return response;
  };
  const result = await runProbeSelection(task, 'image', 'mixed', config, invoke, { ...f.dependencies, mixed: true });
  assert.deepEqual(f.calls.map(c => c.role), [models.cheap, models.strong, models.strong]);
  assert.equal(result.probeSelection.outcome, 'author_abstained');
  assert.equal(result.probeSelection.retainedStrongDraft, true);
  assert.equal(result.probeSelection.selectedCandidate, null);
  assert.deepEqual(result.probeSelection.observations, []);
  assert.deepEqual(result.files, source('private candidate source 2'));
});

test('matching mixed drafts use two calls and malformed abstention still falls back', async () => {
  const duplicate = fixture(), draft = duplicate.dependencies.draft;
  const result = await runProbeSelection(task, 'image', 'mixed', config, duplicate.invoke, {
    ...duplicate.dependencies, mixed: true, draft: async (...args) => ({ ...await draft(...args), files: source('same') }),
  });
  assert.deepEqual(duplicate.calls.map(c => c.role), [models.cheap, models.strong]);
  assert.equal(result.probeSelection.outcome, 'duplicate_candidates');
  assert.equal(result.probeSelection.retainedStrongDraft, true);
  const malformed = fixture();
  const invalid = await runProbeSelection(task, 'image', 'mixed', config, async (...args) => {
    const response = await malformed.invoke(...args);
    response.choices[0].message.content = '{"probe":"","error":"unusable output"}';
    return response;
  }, { ...malformed.dependencies, mixed: true });
  assert.equal(invalid.probeSelection.outcome, 'invalid_probe');
  assert.equal(invalid.probeSelection.retainedStrongDraft, false);
  assert.equal(invalid.turns, 4);
});

test('post-run diagnostics expose a wrong selection without changing it or making calls', async () => {
  const f = fixture();
  const result = await runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies);
  const before = JSON.stringify(result), calls = f.calls.length, graded = [];
  const diagnostic = await diagnoseProbeSelection(result, task, 'image', 'repo', { oracleTests: 4, oracleSkipped: 0 }, {
    ...f.dependencies,
    grade: async (_task, _image, files) => {
      graded.push(files[0].content);
      return { passed: graded.length === 1, tests: 4, skipped: 0, feedback: 'private hidden test sentinel' };
    },
    reference: async () => source('private reference sentinel'),
    runProbe: async box => {
      assert.equal(box.files[0].content, 'private reference sentinel');
      return failed;
    },
  });
  assert.deepEqual(diagnostic.candidates, [
    { candidate: 1, status: 'complete', accepted: true },
    { candidate: 2, status: 'complete', accepted: false },
  ]);
  assert.equal(diagnostic.referenceProbe, 'assertion_failed');
  assert.equal(result.probeSelection.selectedCandidate, 2);
  assert.equal(JSON.stringify(result), before);
  assert.equal(f.calls.length, calls);
  assert.equal(graded.length, 2);
  assert.ok(!JSON.stringify(diagnostic).includes('private'));
  assert.ok(f.boxes.every(box => box.closed));
  assert.equal(await diagnoseProbeSelection(result, task), undefined);
  assert.equal(await diagnoseProbeSelection({ ...result }, task), undefined);
});

test('diagnostic errors stay unknown and a damaged reference cannot pass', async () => {
  const f = fixture();
  const result = await runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies);
  const diagnostic = await diagnoseProbeSelection(result, task, 'image', 'repo', { oracleTests: 4, oracleSkipped: 0 }, {
    ...f.dependencies,
    grade: async () => { throw new Error('private infrastructure error'); },
    reference: async () => source('reference'),
    runProbe: async box => { box.files = source('damaged'); return passed; },
  });
  assert.ok(diagnostic.candidates.every(row => row.status === 'error' && row.accepted === null));
  assert.equal(diagnostic.referenceProbe, 'source_changed');
  assert.equal(result.probeSelection.selectedCandidate, 2);
});

test('diagnostics require exact acceptance counts and skip a missing probe', async () => {
  const f = fixture(), draft = f.dependencies.draft;
  f.dependencies.draft = async (...args) => ({ ...await draft(...args), files: source('same') });
  const result = await runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies);
  let grades = 0;
  const diagnostic = await diagnoseProbeSelection(result, task, 'image', 'repo', { oracleTests: 4, oracleSkipped: 0 }, {
    grade: async () => ({ passed: true, tests: ++grades === 1 ? 3 : 4, skipped: grades === 1 ? 0 : 1 }),
    reference: async () => { assert.fail('no probe was generated'); },
  });
  assert.ok(diagnostic.candidates.every(row => row.accepted === false));
  assert.equal(diagnostic.referenceProbe, 'not_generated');
});

for (const [name, outcomes, reason] of [
  ['vacuous', [passed, failed, passed], 'baseline_not_reproduced'],
  ['original import failure', [invalid, failed, passed], 'baseline_not_reproduced'],
  ['candidate import failure', [failed, invalid, passed], 'invalid_comparison'],
  ['both pass', [failed, passed, passed], 'ambiguous'],
  ['both fail', [failed, failed, failed], 'ambiguous'],
]) test(`${name} evidence abstains and preserves strong fallback allowance`, async () => {
  const f = fixture(outcomes);
  const result = await runProbeSelection(task, 'image', 'same-trial', config, f.invoke, f.dependencies);
  assert.equal(result.probeSelection.outcome, reason);
  assert.equal(result.probeSelection.selectedCandidate, null);
  assert.equal(result.escalated, true);
  assert.deepEqual(result.files, source('fallback'));
  assert.equal(result.turns, 4);
  assert.deepEqual(f.calls.map(c => c.role), [models.cheap, models.cheap, models.cheap, models.strong]);
  const fallback = f.phases.at(-1);
  assert.equal(fallback.settings.maxTurns, 3);
  assert.equal(fallback.task, task);
  assert.ok(f.boxes.every(box => box.closed));
});

test('a probe that rewrites source cannot manufacture a passing comparison', async () => {
  const f = fixture(); let index = 0;
  f.dependencies.runProbe = async box => {
    if (++index === 3) box.files = source('mutated');
    return index === 3 ? passed : failed;
  };
  const result = await runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies);
  assert.equal(result.probeSelection.outcome, 'invalid_comparison');
  assert.equal(result.probeSelection.observations[2].status, 'source_changed');
  assert.equal(result.escalated, true);
});

test('integrity infrastructure failures propagate instead of accepting or falling back', async () => {
  const f = fixture();
  f.dependencies.intact = async () => { throw new Error('command_timeout'); };
  await assert.rejects(runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies), /command_timeout/);
  assert.equal(f.phases.filter(p => p.type === 'fallback').length, 0);
  assert.ok(f.boxes.every(box => box.closed));
});

test('duplicate or incomplete drafts skip the author call', async () => {
  for (const incomplete of [false, true]) {
    const f = fixture(), draft = f.dependencies.draft;
    f.dependencies.draft = async (...args) => ({ ...await draft(...args), files: source('same'),
      ...(incomplete ? { outcome: 'draft_rejected' } : {}) });
    const result = await runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies);
    assert.equal(result.probeSelection.outcome, incomplete ? 'incomplete_candidates' : 'duplicate_candidates');
    assert.deepEqual(f.calls.map(c => c.role), [models.cheap, models.cheap, models.strong]);
    assert.equal(f.phases.at(-1).settings.maxTurns, 4);
  }
});

test('uncertain provider failures stop the trial without changing provider', async () => {
  for (const failAt of [1, 3, 4]) {
    const f = fixture([failed, passed, passed]);
    await assert.rejects(runProbeSelection(task, 'image', 'trial', config, async (...args) => {
      const response = await f.invoke(...args);
      if (f.calls.length === failAt) throw new Error('unknown_cost');
      return response;
    }, f.dependencies), /unknown_cost/);
    assert.equal(f.calls.length, failAt);
    assert.ok(f.boxes.every(box => box.closed));
  }
});

test('one shared deadline prevents another phase after a slow draft', async () => {
  const f = fixture(), draft = f.dependencies.draft;
  f.dependencies.draft = async (...args) => {
    const result = await draft(...args);
    await new Promise(resolve => setTimeout(resolve, 15));
    return result;
  };
  await assert.rejects(runProbeSelection(task, 'image', 'trial', { ...config, deadlineMs: 5 }, f.invoke, f.dependencies), /command_timeout/);
  assert.equal(f.calls.length, 1);
});

test('the coordinator enforces phase caps even if a draft asks for another call', async () => {
  const f = fixture(), draft = f.dependencies.draft;
  f.dependencies.draft = async (...args) => {
    await draft(...args);
    await args[5]('trial', models.cheap, {}, args[7].signal);
  };
  await assert.rejects(runProbeSelection(task, 'image', 'trial', config, f.invoke, f.dependencies), /trial_budget/);
  assert.equal(f.calls.length, 1);
  await assert.rejects(runProbeSelection(task, 'image', 'trial', { ...config, maxTurns: 3 }, f.invoke), /four_calls/);
});

test('author sees declared context and bounded previews, never acceptance tests', () => {
  const request = probeSelectionRequest({ ...task, hiddenTests: ['private-hidden-test'] }, source('original'),
    source('declared-context'), [source('first'), source('second')], 8192);
  assert.equal(request.max_tokens, 4096);
  assert.match(JSON.stringify(request), /declared-context/);
  assert.ok(!JSON.stringify(request).includes('private-hidden-test'));
});

for (const [name, response, reason] of [
  ['malformed', { choices: [{ finish_reason: 'stop', message: { content: '{}' } }] }, 'invalid_probe'],
  ['truncated', { choices: [{ finish_reason: 'length', message: { content: '{}' } }] }, 'provider_truncated'],
]) test(`${name} author response falls back within the same call cap`, async () => {
  const f = fixture();
  const result = await runProbeSelection(task, 'image', 'trial', { ...config, maxTurns: 4 }, async (...args) => {
    const normal = await f.invoke(...args);
    return f.calls.length === 3 ? response : normal;
  }, f.dependencies);
  assert.equal(result.probeSelection.outcome, reason);
  assert.equal(f.phases.at(-1).settings.maxTurns, 1);
  assert.equal(result.turns, 4);
  assert.ok(f.boxes.every(box => box.closed));
});

test('native sandbox selects the independently accepted repair with the supplied behavioral probe', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks, command, sandbox, readSource, verify } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(row => row.taskId === task.id);
  assert.equal(receipt.qualified, true);
  const box = await sandbox(receipt.image);
  let original;
  try { original = await readSource(box, task.editPaths); } finally { await box.close(); }
  const repaired = await Promise.all(task.editPaths.map(async path => ({ path,
    content: (await command('git', ['show', `${task.oracle}:${path}`])).stdout.toString() })));
  const candidates = [original, repaired]; let drafts = 0, calls = 0;
  const result = await runProbeSelection(task, receipt.image, 'native-selection',
    { ...config, deadlineMs: 120000 }, async () => {
      calls++;
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ probe: task.reproducer }) } }] };
    }, {
      draft: async (_task, _image, _strategy, id, _config, invoke, _engine, { signal }) => {
        await invoke(id, models.cheap, {}, signal);
        return { files: candidates[drafts++], outcome: 'draft_submitted', publicPassed: true, actions: [], toolMs: 0 };
      },
      agent: async () => { assert.fail('valid unique witness must not fall back'); },
    });
  assert.equal(result.probeSelection.selectedCandidate, 2);
  assert.equal(calls, 3);
  const verdict = await verify(task, receipt.image, result.files, process.cwd());
  assert.equal(verdict.passed, true);
  assert.equal(verdict.tests, receipt.oracle.tests);
  const diagnostic = await diagnoseProbeSelection(result, task, receipt.image, process.cwd(), {
    oracleTests: receipt.oracle.tests, oracleSkipped: receipt.oracle.skipped,
  });
  assert.deepEqual(diagnostic.candidates.map(row => row.accepted), [false, true]);
  assert.equal(diagnostic.referenceProbe, 'passed');
  assert.equal(calls, 3);

  let maliciousDraft = 0;
  const damaged = await runProbeSelection(task, receipt.image, 'native-source-damage',
    { ...config, deadlineMs: 120000 }, async () => ({ choices: [{ finish_reason: 'stop', message: {
      content: JSON.stringify({ probe: `import { unlinkSync } from 'node:fs'; import assert from 'node:assert/strict'; unlinkSync(${JSON.stringify(task.editPaths[0])}); assert.fail('invalid probe deleted source');` }),
    } }] }), {
      draft: async (_task, _image, _strategy, id, _config, invoke, _engine, { signal }) => {
        await invoke(id, models.cheap, {}, signal);
        return { files: candidates[maliciousDraft++], outcome: 'draft_submitted', publicPassed: true, actions: [], toolMs: 0 };
      },
      agent: async () => ({ files: original, publicPassed: true, outcome: 'submitted', actions: [], toolMs: 0 }),
    });
  assert.equal(damaged.escalated, true);
  assert.equal(damaged.probeSelection.selectedCandidate, null);
  assert.ok(damaged.probeSelection.observations.every(item => item.status === 'source_changed'));
});
