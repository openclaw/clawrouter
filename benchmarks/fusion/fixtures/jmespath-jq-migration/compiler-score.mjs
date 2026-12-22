import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { applySpan } from './format-sensitivity.mjs';
import { select } from './score.mjs';

const families = ['qwen', 'repeat', 'llama', 'recovered'];
const policies = {
  repeat: ['qwen', 'repeat'],
  llama: ['qwen', 'llama'],
  recovered: ['qwen', 'llama', 'recovered'],
};
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
function counts() {
  return { emitted: 0, public: 0, held: 0, full: 0 };
}
function add(count, draw) {
  const held = draw.held.every(Boolean), pub = draw.public.every(Boolean);
  count.emitted += Number(draw.available);
  count.held += Number(held);
  count.public += Number(pub);
  count.full += Number(pub && held);
  return pub && held;
}
function usage(receipts) {
  const total = {
    calls: receipts.length,
    missingReceipts: 0,
    knownPromptTokens: 0,
    knownOutputTokens: 0,
    knownElapsedNs: 0,
  };
  for (const s of receipts) {
    if (s.status === 'read-timeout') {
      assert.ok(!('outputTokens' in s));
      total.missingReceipts++;
      continue;
    }
    for (const k of ['promptTokens', 'outputTokens', 'elapsedNs']) {
      assert.ok(Number.isSafeInteger(s[k]) && s[k] >= 0);
      total['known' + k[0].toUpperCase() + k.slice(1)] += s[k];
    }
  }
  return total;
}

export async function compareCompilers(data, original, transfer, aws, informed) {
  const ids = [...original, ...transfer, ...aws].map((row) => row.id);
  assert.deepEqual(data.rows.map((r) => r.id), ids);
  assert.equal(new Set(ids).size, ids.length);
  const controls = new Map(data.controls.map((s) => [s.id + '/' + s.family, s]));
  assert.equal(controls.size, 2 * transfer.length);
  assert.equal(
    new Set([...Object.values(data.compilers), ...data.controls].map((s) => s.request)).size,
    families.length + 2 * transfer.length,
  );
  assert.deepEqual(informed.rows.map((r) => r.id), transfer.map((r) => r.id));
  const distinct = new Set(
    [...Object.values(data.compilers), ...data.controls, ...informed.rows].map((r) => r.request),
  );
  assert.equal(distinct.size, families.length + 3 * transfer.length);
  const panels = {};
  for (const [label, manifest] of [['original', original], ['transfer', transfer], ['aws', aws]]) {
    const single = Object.fromEntries(families.map((f) => [f, counts()]));
    const paired = Object.fromEntries(
      Object.keys(policies).map((f) => [f, { ...counts(), accepted: 0, wins: [], losses: [] }]),
    );
    const direct = label === 'transfer' ? { qwen: counts(), llama: counts() } : null;
    const rows = data.rows.filter((r) => r.panel === label);
    assert.deepEqual(rows.map((r) => r.id), manifest.map((t) => t.id));
    for (const [i, { id, scores }] of rows.entries()) {
      for (const s of Object.values(scores)) {
        assert.equal(s.public.length, manifest[i].public);
        assert.equal(s.held.length, manifest[i].held);
        assert.ok([...s.public, ...s.held].every((b) => typeof b === 'boolean'));
      }
      for (const f of families) add(single[f], scores[f]);
      for (const [f, out] of Object.entries(paired)) {
        const choice = await select(scores, 4, f);
        out.accepted += Number(choice.selected !== 'qwen');
        const full = add(out, scores[choice.selected]);
        const lead = scores.qwen.public.every(Boolean) && scores.qwen.held.every(Boolean);
        if (full !== lead) (full ? out.wins : out.losses).push(id);
      }
      if (direct) {
        for (const f of Object.keys(direct)) {
          const { request } = controls.get(id + '/' + f);
          const raw = { ...scores['direct-' + f], request }, span = scores['span-' + f];
          add(direct[f], span ? applySpan(raw, { ...span, request }) : raw);
        }
      }
    }
    if (direct) {
      direct.informed = counts();
      for (const [i, entry] of informed.rows.entries()) {
        const { raw, span } = entry.scores;
        for (const score of Object.values(entry.scores)) {
          assert.equal(score.public.length, manifest[i].public);
          assert.equal(score.held.length, manifest[i].held);
          assert.ok([...score.public, ...score.held].every((v) => typeof v === 'boolean'));
        }
        const rawScore = { ...raw, request: entry.request };
        add(direct.informed, span ? applySpan(rawScore, { ...span, request: entry.request }) : rawScore);
      }
    }
    panels[label] = { queries: rows.length, single, paired, direct };
  }
  return {
    panels,
    compilerGeneration: Object.fromEntries(families.map((f) => [f, usage([data.compilers[f]])])),
    portfolioGeneration: Object.fromEntries(
      Object.entries(policies).map(([name, legs]) => [name, usage(legs.map((leg) => data.compilers[leg]))]),
    ),
    informedDirectGeneration: usage(informed.rows),
    transferDirectGeneration: Object.fromEntries(
      ['qwen', 'llama'].map((f) => [f, usage(data.controls.filter((s) => s.family === f))]),
    ),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(
    JSON.stringify(
      await compareCompilers(
        read('compiler-grades.json'),
        read('panel.json'),
        read('compiler-panel.json'),
        read('compiler-aws-panel.json'),
        read('compiler-informed.json'),
      ),
      null,
      2,
    ),
  );
}
