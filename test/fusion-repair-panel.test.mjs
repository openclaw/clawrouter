import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonSummary, repairPanelSchedule, runRepairPanel } from '../scripts/fusion-repair-panel.mjs';

test('fallback is independent, traces precede selection, and all selections precede full grading', async () => {
  const fixtures = ['a', 'b'].map(id => ({ id }));
  const saved = new Set(), requests = [], fullCalls = [];
  const result = await runRepairPanel(fixtures, {
    warm: async () => {}, now: () => 1,
    generate: async (i, role, id) => {
      requests.push({ i, role, id });
      return { files: [{ path: 'source', content: role }], record: { id, costMicros: role === 'cheap' ? 1 : 10, normalizedMicros: role === 'cheap' ? 1 : 10 } };
    },
    measure: async (fixture, files, full) => {
      if (full) { assert.equal([...saved].filter(name => name.startsWith('selection-')).length, 6); fullCalls.push(fixture.id); }
      return { valid: true, passed: files[0].content === 'strong' };
    },
    save: async name => {
      if (name.startsWith('selection-')) assert.ok(saved.has(name.replace('selection-', 'leg-') + '-first'));
      saved.add(name);
    },
  });
  assert.equal(requests.length, 8);
  assert.equal(new Set(requests.map(row => row.id)).size, 8);
  assert.equal(requests.filter(row => row.id.endsWith('/fallback') && row.role === 'strong').length, 2);
  assert.equal(result.summary.fusion.successes, 2);
  assert.equal(result.summary.fusion.costMicros, 22);
  assert.equal(result.developmentLead, false);
  assert.equal(fullCalls.length, 4, 'identical selected candidates share full receipts');
});

test('a public pass stops fusion even when full grading later fails', async () => {
  const requests = [];
  const result = await runRepairPanel([{ id: 'a' }], {
    warm: async () => {}, now: () => 0, save: async () => {},
    generate: async (i, role, id) => { requests.push(id); return { files: [{ path: 'a', content: id }], record: { id, costMicros: 1, normalizedMicros: 1 } }; },
    measure: async (f, files, full) => ({ valid: true, passed: !full }),
  });
  assert.equal(requests.length, 3);
  assert.equal(result.summary.fusion.successes, 0);
  assert.equal(result.preserved, true);
});

test('the summary rejects invalid metrics and mismatched task panels', () => {
  const rows = ['cheap', 'strong', 'fusion'].map(mode => ({ id: 'a', mode, costMicros: 1, normalizedMicros: 1, workflowMs: 0, fullPassed: true }));
  assert.equal(comparisonSummary(rows, ['a']).developmentLead, false);
  assert.throws(() => comparisonSummary(rows, ['b']), /unmatched_panel/);
  assert.throws(() => comparisonSummary(rows.map(row => ({ ...row, costMicros: -1 })), ['a']));
  const overflow = rows.flatMap(row => ['a', 'b'].map(id => ({ ...row, id, costMicros: Number.MAX_SAFE_INTEGER })));
  assert.throws(() => comparisonSummary(overflow, ['a', 'b']), /cost_total_overflow/);
});

test('both costs must meet the ten-percent savings threshold at safe-integer precision', () => {
  const strong = { id: 'a', mode: 'strong', fullPassed: true, workflowMs: 1,
    costMicros: Number.MAX_SAFE_INTEGER, normalizedMicros: Number.MAX_SAFE_INTEGER };
  const cheap = { ...strong, mode: 'cheap', fullPassed: false };
  const qualifies = (costMicros, normalizedMicros) => comparisonSummary([
    cheap, strong, { ...strong, mode: 'fusion', costMicros, normalizedMicros },
  ], ['a']).developmentLead;
  const limit = 8_106_479_329_266_891; // floor(90% of Number.MAX_SAFE_INTEGER)
  assert.equal(qualifies(limit, limit), true);
  assert.equal(qualifies(limit + 1, limit), false);
  assert.equal(qualifies(limit, limit + 1), false);
});

test('a callback failure aborts without retrying or grading uncertain execution', async () => {
  let calls = 0;
  await assert.rejects(runRepairPanel([{ id: 'a' }], {
    warm: async () => {}, save: async () => {},
    generate: async () => { calls++; throw new Error('provider outcome unknown'); },
    measure: async () => assert.fail('must not grade after failed generation'),
  }), /provider outcome unknown/);
  assert.equal(calls, 1);
});

test('invalid evaluation booleans cannot be treated as successful outcomes', async () => {
  for (const receipt of [null, { valid: false }, { valid: 'false', passed: true }, { valid: true, passed: 'false' }, { valid: false, passed: true }]) {
    await assert.rejects(runRepairPanel([{ id: 'a' }], {
      warm: async () => {}, save: async () => {},
      generate: async (i, role, id) => ({ files: [], record: { id, costMicros: 1, normalizedMicros: 1 } }),
      measure: async () => receipt,
    }), /invalid_evaluation/);
  }
});


test('six repeated source cases cycle all three arm orders within each source', async () => {
  const tasks = Array.from({ length: 3 }, (_, repeat) => Array.from({ length: 6 }, (_, source) => ({
    id: `${source}/${repeat}`, sourceId: `source-${source}`,
  }))).flat();
  const schedule = repairPanelSchedule(tasks);
  for (let source = 0; source < 6; source++) {
    const repeats = [schedule[source], schedule[source + 6], schedule[source + 12]];
    assert.deepEqual(repeats.map(row => row.sourceOccurrence), [1, 2, 3]);
    assert.equal(new Set(repeats.map(row => row.modes.join(','))).size, 3);
    for (let position = 0; position < 3; position++) {
      assert.deepEqual(repeats.map(row => row.modes[position]).sort(), ['cheap', 'fusion', 'strong']);
    }
  }
  const observed = [];
  const result = await runRepairPanel(tasks, {
    warm: async () => {}, now: () => 0, save: async () => {},
    generate: async (i, role, id) => {
      observed.push(id.split('/')[1]);
      return { files: [], record: { id, costMicros: 1, normalizedMicros: 1 } };
    },
    measure: async () => ({ valid: true, passed: true }),
  });
  assert.deepEqual(observed, schedule.flatMap(row => row.modes));
  for (const row of result.rows) {
    assert.deepEqual(row.modeOrder, schedule[row.taskIndex].modes);
    assert.equal(row.sourceOccurrence, schedule[row.taskIndex].sourceOccurrence);
  }
});

test('unique tasks keep their prior rotation and explicit sources do not alias task IDs', () => {
  assert.deepEqual(repairPanelSchedule(['a', 'b', 'c'].map(id => ({ id }))).map(row => row.modes), [
    ['cheap', 'strong', 'fusion'], ['strong', 'fusion', 'cheap'], ['fusion', 'cheap', 'strong'],
  ]);
  assert.deepEqual(repairPanelSchedule([{ id: 'shared' }, { id: 'other', sourceId: 'shared' }])
    .map(row => row.sourceOccurrence), [1, 1]);
});

test('the entire source schedule is validated before any callback runs', async () => {
  const missingTask = [{ id: 'a' }];
  missingTask.length = 2;
  for (const tasks of [
    missingTask,
    [{ id: 'a' }, { id: 'a' }],
    [{ id: 'a' }, { id: 'b', sourceId: '' }],
    [{ id: 'a', sourceId: null }],
  ]) {
    let calls = 0;
    await assert.rejects(runRepairPanel(tasks, {
      warm: async () => { calls++; }, generate: async () => { calls++; },
      measure: async () => { calls++; }, save: async () => { calls++; },
    }));
    assert.equal(calls, 0);
  }
});

test('matched repair gives both adaptive arms one own-public-feedback retry', async () => {
  const saved = new Map(), calls = [];
  const result = await runRepairPanel([{ id: 'a' }], {
    matchedRepair: true, warm: async () => {}, now: () => 0,
    save: async (name, value) => { saved.set(name, value); },
    generate: async (...args) => {
      const [, role, id, previous] = args;
      calls.push({ role, id, arity: args.length, previous: structuredClone(previous) });
      if (previous) { assert.equal(previous.public.passed, false); previous.public.passed = true; }
      return { files: [{ path: 'a', content: previous ? 'fixed' : 'bad' }],
        record: { id, costMicros: 1, normalizedMicros: 2 } };
    },
    measure: async (_task, files, full) => {
      if (full) assert.equal([...saved.keys()].filter(name => name.startsWith('selection-')).length, 3);
      return { valid: true, passed: files[0].content === 'fixed' };
    },
  });
  assert.equal(calls.length, 5);
  const repairs = calls.filter(call => call.previous);
  assert.deepEqual(repairs.map(call => call.id), ['task-1/strong/repair', 'task-1/fusion/fallback']);
  for (const call of repairs) {
    assert.equal(call.role, 'strong'); assert.equal(call.arity, 4);
    assert.equal(call.previous.call, call.id.replace(/\/(repair|fallback)$/, '/first'));
  }
  assert.ok(calls.filter(call => !call.previous).every(call => call.arity === 3));
  assert.equal(saved.get('leg-1-strong-first').public.passed, false, 'callback cannot mutate the saved receipt');
  assert.equal(saved.get('leg-1-fusion-first').public.passed, false);
  assert.deepEqual(result.rows.map(row => row.calls.length), [1, 2, 2]);
  assert.ok(result.rows.every(row => row.matchedRepair));
  assert.equal(result.summary.strong.costMicros, 2); assert.equal(result.summary.fusion.costMicros, 2);
});

test('matched repair stops on public success and repairs missing artifacts only once', async () => {
  for (const missing of [false, true]) {
    const calls = [];
    const result = await runRepairPanel([{ id: 'a' }], {
      matchedRepair: true, warm: async () => {}, now: () => 0, save: async () => {},
      generate: async (_i, role, id, previous) => {
        calls.push(id);
        return { files: missing && !previous ? null : [], record: { id, costMicros: 1, normalizedMicros: 1 } };
      },
      measure: async () => ({ valid: true, passed: true }),
    });
    assert.equal(calls.length, missing ? 5 : 3);
    assert.deepEqual(result.rows.map(row => row.fullPassed), missing ? [false, true, true] : [true, true, true]);
  }
});

test('matched repair settings are validated before callbacks', async () => {
  let calls = 0;
  await assert.rejects(runRepairPanel([{ id: 'a' }], {
    matchedRepair: 'true', warm: async () => { calls++; }, generate: async () => { calls++; },
  }), /invalid_matched_repair/);
  assert.equal(calls, 0);
});
