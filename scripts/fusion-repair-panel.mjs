import assert from 'node:assert/strict';

function passed(result) {
  assert.ok(result && typeof result === 'object', 'invalid_evaluation_receipt');
  assert.equal(typeof result.valid, 'boolean', 'invalid_evaluation_validity');
  assert.equal(typeof result.passed, 'boolean', 'invalid_evaluation_outcome');
  assert.ok(result.valid || !result.passed, 'invalid_evaluation_outcome');
  return result.valid && result.passed;
}

export function comparisonSummary(rows, expectedIds) {
  assert.ok(expectedIds.length > 0 && new Set(expectedIds).size === expectedIds.length);
  assert.equal(rows.length, expectedIds.length * 3);
  const summary = {};
  for (const mode of ['cheap', 'strong', 'fusion']) {
    const selected = rows.filter(row => row.mode === mode);
    assert.deepEqual(selected.map(row => row.id).sort(), [...expectedIds].sort(), 'unmatched_panel');
    for (const row of selected) {
      assert.equal(typeof row.fullPassed, 'boolean');
      for (const key of ['costMicros', 'normalizedMicros']) assert.ok(Number.isSafeInteger(row[key]) && row[key] >= 0);
      assert.ok(Number.isFinite(row.workflowMs) && row.workflowMs >= 0);
    }
    summary[mode] = {
      successes: selected.filter(row => row.fullPassed).length,
      costMicros: selected.reduce((n, row) => n + row.costMicros, 0),
      normalizedMicros: selected.reduce((n, row) => n + row.normalizedMicros, 0),
      workflowMs: selected.reduce((n, row) => n + row.workflowMs, 0),
    };
    for (const key of ['costMicros', 'normalizedMicros']) assert.ok(Number.isSafeInteger(summary[mode][key]), 'cost_total_overflow');
    assert.ok(Number.isFinite(summary[mode].workflowMs), 'workflow_total_overflow');
  }
  const preserved = rows.filter(row => row.mode === 'strong' && row.fullPassed)
    .every(row => rows.some(other => other.id === row.id && other.mode === 'fusion' && other.fullPassed));
  const developmentLead = preserved && summary.strong.successes === expectedIds.length
    && summary.fusion.successes === expectedIds.length && summary.fusion.successes > summary.cheap.successes
    && 10n * BigInt(summary.fusion.costMicros) <= 9n * BigInt(summary.strong.costMicros)
    && 10n * BigInt(summary.fusion.normalizedMicros) <= 9n * BigInt(summary.strong.normalizedMicros)
    && summary.fusion.workflowMs <= 1.2 * summary.strong.workflowMs;
  return { summary, preserved, developmentLead, productionQualified: false };
}

// Rotate repeated source cases as well as distinct tasks. A multiple-of-three
// panel must not give the same source the same first arm on every repeat.
export function repairPanelSchedule(tasks) {
  assert.ok(Array.isArray(tasks) && tasks.length > 0, 'invalid_panel_tasks');
  const ids = new Set(), sources = new Map();
  return Array.from(tasks, task => {
    assert.ok(task && typeof task.id === 'string' && task.id.length > 0, 'invalid_task_id');
    assert.ok(!ids.has(task.id), 'duplicate_task_id'); ids.add(task.id);
    const explicitSource = Object.hasOwn(task, 'sourceId');
    if (explicitSource) assert.ok(typeof task.sourceId === 'string' && task.sourceId.length > 0, 'invalid_source_id');
    const key = JSON.stringify([explicitSource, explicitSource ? task.sourceId : task.id]);
    if (!sources.has(key)) sources.set(key, { offset: sources.size % 3, count: 0 });
    const source = sources.get(key), sourceOccurrence = ++source.count;
    const rotation = (source.offset + sourceOccurrence - 1) % 3;
    const modes = ['cheap', 'strong', 'fusion'];
    modes.push(...modes.splice(0, rotation));
    return { id: task.id, sourceOccurrence, modes };
  });
}

// The callbacks own provider/native execution. Full grading cannot influence selection.
export async function runRepairPanel(tasks, { generate, measure, save, warm, matchedRepair = false, now = () => performance.now() }) {
  assert.equal(typeof matchedRepair, 'boolean', 'invalid_matched_repair');
  const schedule = repairPanelSchedule(tasks), selected = [];
  for (const [i, task] of tasks.entries()) {
    await warm(task, i);
    const { modes, sourceOccurrence } = schedule[i];
    for (const mode of modes) {
      const started = now(), calls = [];
      async function leg(role, suffix, previous) {
        const id = `task-${i + 1}/${mode}/${suffix}`;
        const generated = previous === undefined ? await generate(i, role, id)
          : await generate(i, role, id, structuredClone(previous));
        assert.equal(generated.record.id, id);
        for (const key of ['costMicros', 'normalizedMicros']) assert.ok(Number.isSafeInteger(generated.record[key]) && generated.record[key] >= 0);
        assert.ok(generated.files === null || Array.isArray(generated.files), 'invalid_candidate_files');
        calls.push(generated.record);
        const publicResult = generated.files ? await measure(task, generated.files, false) : null;
        if (generated.files !== null) passed(publicResult);
        const value = { files: generated.files, public: publicResult, call: id };
        await save(`leg-${i + 1}-${mode}-${suffix}`, value);
        return value;
      }
      let chosen = await leg(mode === 'strong' ? 'strong' : 'cheap', 'first');
      if ((mode === 'fusion' || matchedRepair && mode === 'strong') && (chosen.public === null || !passed(chosen.public))) {
        chosen = await leg('strong', mode === 'strong' ? 'repair' : 'fallback', matchedRepair ? chosen : undefined);
      }
      const row = { id: task.id, taskIndex: i, mode, modeOrder: [...modes], sourceOccurrence, files: chosen.files, public: chosen.public,
        ...(matchedRepair ? { matchedRepair: true } : {}),
        calls: calls.map(call => call.id), costMicros: calls.reduce((n, call) => n + call.costMicros, 0),
        normalizedMicros: calls.reduce((n, call) => n + call.normalizedMicros, 0), workflowMs: now() - started };
      await save(`selection-${i + 1}-${mode}`, row); selected.push(row);
    }
  }
  const rows = [], graded = new Map();
  for (const row of selected) {
    const key = JSON.stringify([row.taskIndex, row.files]);
    if (!graded.has(key)) graded.set(key, row.files ? await measure(tasks[row.taskIndex], row.files, true) : null);
    const full = graded.get(key), value = { ...row, full, fullPassed: row.files === null ? false : passed(full) };
    rows.push(value); await save(`grade-${row.taskIndex + 1}-${row.mode}`, value);
  }
  return { rows, ...comparisonSummary(rows, tasks.map(f => f.id)) };
}
