import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

export const routes = {
  direct: [],
  qwenBlind: ['qwenBlind'],
  qwenRepair: ['qwenRepair'],
  llamaBlind: ['llamaBlind'],
  llamaRepair: ['llamaRepair'],
  repairThenQwenBlind: ['qwenRepair', 'qwenBlind'],
  repairThenLlamaBlind: ['qwenRepair', 'llamaBlind'],
  repairThenLlamaRepair: ['qwenRepair', 'llamaRepair'],
};

async function decide(models, publicRows) {
  if (!models.length) return { choice: 'anchor', reads: ['anchor'] };
  const result = await runPublicCheckCascade({
    artifact: 'anchor',
    models,
    invoke: ({ model }) => {
      assert.ok(publicRows[model], 'missing triggered attempt');
      return { artifact: publicRows[model].available ? model : null, costMicros: null };
    },
    verify: ({ artifact }) => ({ 'case-1': publicRows[artifact].public }),
  });
  return { choice: result.artifact, reads: ['anchor', ...result.steps.map((s) => s.model)] };
}

// Retrospective upper bounds. These labels are never supplied to decide().
function coverage(rows) {
  const report = {
    anchorFull: [],
    publicPassHiddenFailure: [],
    triggeredNoFullAnswer: [],
    qwenOnlyRescues: [],
    llamaOnlyRescues: [],
    sharedRescues: [],
  };
  for (const { id, scores } of rows) {
    if (scores.anchor.public) {
      report[scores.anchor.full ? 'anchorFull' : 'publicPassHiddenFailure'].push(id);
      continue;
    }
    const qwen = scores.qwenBlind.full || scores.qwenRepair.full;
    const llama = scores.llamaBlind.full || scores.llamaRepair.full;
    let category = 'triggeredNoFullAnswer';
    if (qwen && llama) category = 'sharedRescues';
    else if (qwen) category = 'qwenOnlyRescues';
    else if (llama) category = 'llamaOnlyRescues';
    report[category].push(id);
  }
  return report;
}

export async function summarize(rows) {
  assert.ok(rows.length && new Set(rows.map((r) => r.id)).size === rows.length);
  const results = {};
  for (const [name, models] of Object.entries(routes)) {
    const out = {
      held: 0,
      full: 0,
      falsePublicPass: 0,
      calls: 0,
      promptTokens: 0,
      outputTokens: 0,
      elapsedNs: 0,
      legs: {},
      wins: [],
      losses: [],
      solves: [],
    };
    for (const { id, scores } of rows) {
      const evidence = Object.fromEntries(
        Object.entries(scores).filter(([k]) => k !== 'reference').map((
          [k, v],
        ) => [k, { public: v.public, available: v.available }]),
      );
      const plan = await decide(models, evidence);
      const selected = scores[plan.choice], held = selected.held.every(Boolean);
      assert.ok(selected.held.length);
      assert.equal(selected.full, selected.public && held);
      if (held) out.solves.push(id);
      if (held !== scores.anchor.held.every(Boolean)) (held ? out.wins : out.losses).push(id);
      out.held += Number(held);
      out.full += Number(selected.full);
      out.falsePublicPass += Number(selected.public && !held);
      for (const arm of plan.reads) {
        out.calls++;
        out.legs[arm] = (out.legs[arm] ?? 0) + 1;
        const s = scores[arm];
        out.promptTokens += s.prompt_tokens;
        out.outputTokens += s.output_tokens;
        out.elapsedNs += s.elapsed_ns;
      }
    }
    results[name] = out;
  }
  const contrasts = {};
  for (
    const [a, b] of [
      ['qwenRepair', 'qwenBlind'],
      ['llamaRepair', 'llamaBlind'],
      ['llamaRepair', 'qwenRepair'],
      ['repairThenLlamaBlind', 'repairThenQwenBlind'],
      ['repairThenLlamaRepair', 'repairThenLlamaBlind'],
    ]
  ) {
    assert.equal(results[a].calls, results[b].calls);
    const left = new Set(results[a].solves), right = new Set(results[b].solves);
    contrasts[a + ' vs ' + b] = {
      wins: [...left].filter((id) => !right.has(id)),
      losses: [...right].filter((id) => !left.has(id)),
    };
  }
  return { tasks: rows.length, results, contrasts, coverage: coverage(rows) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { rows } = JSON.parse(readFileSync(new URL('grades.json', import.meta.url)));
  const result = {};
  for (const library of ['Numpy', 'Scipy']) {
    result[library] = await summarize(rows.filter((r) => r.library === library));
  }
  console.log(JSON.stringify(result, null, 2));
}
