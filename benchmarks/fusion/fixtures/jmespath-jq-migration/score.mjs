import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

const direct = ['qwen', 'llama', 'gemma'];
const peers = ['qwenBlind', 'llama', 'gemma', 'qwenRepair', 'llamaRepair', 'gemmaRepair'];

export async function select(scores, width, peer) {
  const visible = Object.fromEntries(
    Object.entries(scores).map(([name, score]) => [name, {
      available: score.available,
      checks: Object.fromEntries(score.public.slice(0, width).map((v, i) => ['public-' + i, v])),
    }]),
  );
  const choice = await runPublicCheckCascade({
    artifact: 'qwen',
    models: [peer],
    verify: ({ artifact }) => visible[artifact].checks,
    invoke: ({ model }) => ({ artifact: visible[model].available ? model : null, costMicros: null }),
  });
  return { selected: choice.artifact, charged: ['qwen', ...choice.steps.map((step) => step.model)] };
}

function accumulate(out, scores, selected, charged) {
  const chosen = scores[selected];
  const held = chosen.held.every(Boolean);
  const full = held && chosen.public.every(Boolean);
  out.held += Number(held);
  out.full += Number(full);
  out.calls += charged.length;
  for (const key of charged) {
    const s = scores[key];
    out.promptTokens += s.promptTokens;
    out.outputTokens += s.outputTokens;
    out.elapsedNs += s.elapsedNs;
  }
  return { held, full };
}

function empty() {
  return { held: 0, full: 0, calls: 0, promptTokens: 0, outputTokens: 0, elapsedNs: 0 };
}

async function evaluate(rows) {
  assert.ok(rows.length && new Set(rows.map((r) => r.id)).size === rows.length);
  const baselines = Object.fromEntries(direct.map((k) => [k, empty()]));
  const gates = {};
  for (const row of rows) for (const k of direct) accumulate(baselines[k], row.scores, k, [k]);
  for (const [name, width] of [['example', 1], ['panel', 4]]) {
    const policies = Object.fromEntries(
      peers.map(
        (k) => [k, { ...empty(), accepted: 0, fullWins: [], fullLosses: [], heldWins: [], heldLosses: [] }],
      ),
    );
    const triggers = [], hiddenHeldFailure = [];
    for (const { id, scores } of rows) {
      const q = scores.qwen, leadHeld = q.held.every(Boolean), leadFull = leadHeld && q.public.every(Boolean);
      assert.equal(q.public.length, 4);
      assert.ok(q.held.length >= 4);
      const passed = q.public.slice(0, width).every(Boolean);
      if (!passed) triggers.push(id);
      if (passed && !leadHeld) hiddenHeldFailure.push(id);
      for (const peer of peers) {
        const { selected, charged } = await select(scores, width, peer);
        assert.equal(charged.length, passed ? 1 : 2);
        const out = policies[peer];
        const { held, full } = accumulate(out, scores, selected, charged);
        out.accepted += Number(selected !== 'qwen');
        if (full !== leadFull) (full ? out.fullWins : out.fullLosses).push(id);
        if (held !== leadHeld) (held ? out.heldWins : out.heldLosses).push(id);
      }
    }
    gates[name] = { triggers, hiddenHeldFailure, policies };
  }
  const paired = {};
  for (const [name, { policies }] of Object.entries(gates)) {
    const q = policies.qwenRepair;
    paired[name] = {};
    for (const peer of peers) {
      const b = policies[peer];
      assert.equal(q.calls, b.calls);
      const won = new Set(q.fullWins), other = new Set(b.fullWins);
      paired[name][peer] = {
        qwenRepairOnly: [...won].filter((id) => !other.has(id)),
        peerOnly: [...other].filter((id) => !won.has(id)),
      };
      // A full-solution lead always passes the exposed tests and stops.
      assert.equal(q.fullLosses.length + b.fullLosses.length, 0);
    }
  }
  return { tasks: rows.length, baselines, gates, paired };
}

export async function summarize(grades) {
  const result = {};
  for (const split of ['A', 'B', 'both']) {
    result[split] = await evaluate(grades.rows.filter((r) => split === 'both' || r.split === split));
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(
    JSON.stringify(
      await summarize(JSON.parse(readFileSync(new URL('grades.json', import.meta.url)))),
      null,
      2,
    ),
  );
}
