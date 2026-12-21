import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

async function compare(row, first, second) {
  const initial = row.scores[first];
  let selected = first;
  const charged = [first];
  if (second) {
    const peer = row.scores[second];
    const result = await runPublicCheckCascade({
      artifact: first,
      models: [second],
      verify: ({ artifact }) => ({ 'case-1': row.scores[artifact].public }),
      invoke: ({ model }) => ({ artifact: row.scores[model].available ? model : null, costMicros: null }),
    });
    charged.push(...result.steps.map((step) => step.model));
    selected = result.artifact;
    assert.equal(charged.length, initial.public ? 1 : 2);
    assert.equal(selected, !initial.public && peer.public ? second : first);
  }
  return { selected, charged };
}

async function scoreRoutes(rows, policies, measuredUsage) {
  const routes = {};
  for (const row of rows) {
    for (const [route, [first, second]] of Object.entries(policies)) {
      const out = routes[route] ??= {
        held: 0,
        full: 0,
        calls: 0,
        ...(measuredUsage ? { promptTokens: 0, outputTokens: 0, elapsedNs: 0 } : {}),
        hiddenFullRescues: [],
        heldWins: [],
        heldLosses: [],
        fullWins: [],
      };
      const { selected, charged } = await compare(row, first, second);
      const lead = row.scores[first], choice = row.scores[selected];
      assert.ok(choice.held.length);
      const held = choice.held.every(Boolean);
      assert.equal(choice.full, choice.public && held);
      out.full += Number(choice.full);
      out.held += Number(held);
      if (held !== lead.held.every(Boolean)) (held ? out.heldWins : out.heldLosses).push(row.id);
      if (choice.full && !lead.full) out.fullWins.push(row.id);
      if (second && lead.public && !lead.full && row.scores[second].full) out.hiddenFullRescues.push(row.id);
      out.calls += charged.length;
      if (!measuredUsage) continue;
      for (const model of charged) {
        const draw = row.scores[model];
        out.promptTokens += draw.prompt_tokens;
        out.outputTokens += draw.output_tokens;
        out.elapsedNs += draw.elapsed_ns;
      }
    }
  }
  return routes;
}

export async function summarizePairs(rows) {
  assert.ok(rows.length && new Set(rows.map((row) => row.id)).size === rows.length);
  const coverage = { both: [], qwenOnly: [], llamaOnly: [], neither: [] };
  for (const { id, scores: { qwen, llama } } of rows) {
    const category = qwen.full ? (llama.full ? 'both' : 'qwenOnly') : (llama.full ? 'llamaOnly' : 'neither');
    coverage[category].push(id);
  }
  const routes = await scoreRoutes(rows, {
    qwen: ['qwen'],
    llama: ['llama'],
    qwenThenLlama: ['qwen', 'llama'],
    llamaThenQwen: ['llama', 'qwen'],
  }, true);
  return { tasks: rows.length, coverage, routes };
}

export async function compareArchives(archives, earlier) {
  assert.deepEqual(
    archives.map((r) => [r.id, r.origin, r.library]),
    earlier.map((r) => [r.id, r.origin, r.library]),
  );
  const result = {};
  for (const [i, row] of archives.entries()) {
    const trial = earlier[i];
    const { selected } = await compare(trial, 'anchor', 'llamaRepair');
    const repair = trial.scores[selected];
    for (const model of ['4o', 'turbo']) {
      const s = row.scores[model];
      assert.ok(s.held.length && s.held.length === repair.held.length);
      const out = result[model] ??= {
        held: 0,
        full: 0,
        ungradedHeld: [],
        ungradedFull: [],
        repairOnlyFull: [],
        archiveOnlyFull: [],
      };
      const uncertainHeld = s.held.includes(null) && !s.held.includes(false);
      if (uncertainHeld) out.ungradedHeld.push(row.id);
      else out.held += Number(s.held.every(Boolean));
      if (s.full === null) {
        assert.equal(s.status, 'missing_module');
        out.ungradedFull.push(row.id);
        continue;
      }
      if (s.public !== null && !uncertainHeld) assert.equal(s.full, s.public && s.held.every(Boolean));
      out.full += Number(s.full);
      if (s.full !== repair.full) (repair.full ? out.repairOnlyFull : out.archiveOnlyFull).push(row.id);
    }
  }
  return result;
}

export async function scoreArchivedLead(local, archived, supplement) {
  assert.deepEqual(
    local.map((r) => [r.id, r.origin, r.library]),
    archived.map((r) => [r.id, r.origin, r.library]),
  );
  const panel = local.map((row, index) => {
    const historical = archived[index].scores;
    if (historical['4o'].full === null) {
      assert.equal(row.id, supplement.row.id);
      assert.equal(row.scores.qwen.request, supplement.request);
      assert.equal(row.scores.llama.request, supplement.llamaRequest);
      for (const model of ['qwen', 'llama']) {
        assert.equal(row.scores[model].answer_sha256, supplement.localAnswers[model]);
      }
      for (const model of ['4o', 'turbo']) {
        assert.equal(historical[model].answer_sha256, supplement.archiveAnswers[model]);
      }
      const extra = supplement.row.scores;
      return {
        id: row.id,
        scores: { gpt4o: extra['4o'], turbo: extra.turbo, qwen: extra.local, llama: extra.llama },
      };
    }
    return {
      id: row.id,
      scores: {
        qwen: row.scores.qwen,
        llama: row.scores.llama,
        gpt4o: { ...historical['4o'], available: true },
        turbo: { ...historical.turbo, available: true },
      },
    };
  });
  return scoreRoutes(panel, {
    direct: ['gpt4o'],
    thenQwen: ['gpt4o', 'qwen'],
    thenLlama: ['gpt4o', 'llama'],
    thenTurbo: ['gpt4o', 'turbo'],
  }, false);
}

function file(name) {
  return JSON.parse(readFileSync(new URL(name, import.meta.url)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = file('direct-pair-grades.json'), earlier = file('grades.json');
  const firstStudy = file('results.json');
  const archives = file('archive-baselines.json');
  const supplement = file('archive-sympy.json');
  assert.equal(current.seals.anchor, earlier.anchorSeal);
  assert.equal(current.seals.retries, earlier.retrySeal);
  assert.deepEqual(current.rows.map((r) => r.id), earlier.rows.map((r) => r.id));
  for (const [i, row] of current.rows.entries()) {
    const old = earlier.rows[i];
    assert.equal(row.library, old.library);
    assert.equal(row.origin, old.origin);
    assert.deepEqual(row.scores.qwen, old.scores.anchor);
    if (old.scores.llamaBlind) assert.deepEqual(row.scores.llama, old.scores.llamaBlind);
  }
  const result = {};
  for (const library of ['Numpy', 'Scipy']) {
    const report = await summarizePairs(current.rows.filter((row) => row.library === library));
    for (const [route, original] of [['qwen', 'direct'], ['qwenThenLlama', 'llamaBlind']]) {
      for (const field of ['held', 'full', 'calls', 'promptTokens', 'outputTokens', 'elapsedNs']) {
        assert.equal(report.routes[route][field], firstStudy[library].results[original][field]);
      }
    }
    report.archivedBaselines = await compareArchives(
      archives.rows.filter((r) => r.library === library),
      earlier.rows.filter((r) => r.library === library),
    );
    report.exploratoryGpt4oLead = await scoreArchivedLead(
      current.rows.filter((r) => r.library === library),
      archives.rows.filter((r) => r.library === library),
      supplement,
    );
    result[library] = report;
  }
  console.log(JSON.stringify(result, null, 2));
}
