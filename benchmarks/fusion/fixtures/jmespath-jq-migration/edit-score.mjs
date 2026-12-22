import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { select } from './score.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const full = (s) => s.public.every(Boolean) && s.held.every(Boolean);
export async function measure(edits, grades, base) {
  assert.equal(grades.parent, base.compilers.qwen.request);
  assert.equal(grades.parent, edits.parent.request);
  assert.equal(grades.editSeal, edits.seal);
  assert.deepEqual(grades.rows.map((r) => [r.panel, r.id]), base.rows.map((r) => [r.panel, r.id]));
  const panels = {};
  for (const [i, { panel, id, scores }] of grades.rows.entries()) {
    const parent = base.rows[i].scores.qwen;
    const report = panels[panel] ??= { queries: 0, parentFull: 0, edits: {} };
    report.queries++;
    report.parentFull += Number(full(parent));
    const caller = report.caller ??= {
      delivered: 0,
      full: 0,
      wrongAmongDelivered: 0,
      abstained: 0,
      firstPassing: {},
    };
    const direct = base.rows[i].scores;
    const order = [
      ['parent', parent],
      ...['qwen', 'llama'].filter((k) => edits.edits[k].accepted).map((k) => [k + '-edit', scores[k]]),
      ['repeat', direct.repeat],
      ['recovered', direct.recovered],
    ];
    const first = order.find(([, s]) => s.available && s.public.every(Boolean));
    if (first) {
      caller.delivered++;
      caller.full += Number(full(first[1]));
      caller.wrongAmongDelivered += Number(!full(first[1]));
      caller.firstPassing[first[0]] = (caller.firstPassing[first[0]] ?? 0) + 1;
    } else caller.abstained++;
    for (const [name, candidate] of Object.entries(scores)) {
      const s = report.edits[name] ??= {
        proposedFull: 0,
        appliedFull: 0,
        checkedHeld: 0,
        checkedFull: 0,
        checkedUses: 0,
        globalGains: [],
        globalLosses: [],
        checkedGains: [],
        checkedLosses: [],
      };
      assert.equal(parent.public.length, candidate.public.length);
      assert.equal(parent.held.length, candidate.held.length);
      const approved = edits.edits[name].accepted;
      const global = approved ? candidate : parent;
      const local = { qwen: parent, edit: candidate };
      const selected = approved ? (await select(local, 4, 'edit')).selected : 'qwen';
      const checked = local[selected];
      s.proposedFull += Number(full(candidate));
      s.appliedFull += Number(full(global));
      s.checkedFull += Number(full(checked));
      s.checkedHeld += Number(checked.held.every(Boolean));
      s.checkedUses += Number(selected === 'edit');
      if (full(global) !== full(parent)) (full(global) ? s.globalGains : s.globalLosses).push(id);
      if (full(checked) !== full(parent)) (full(checked) ? s.checkedGains : s.checkedLosses).push(id);
    }
  }
  const generation = {};
  for (const [name, editor] of Object.entries(edits.edits)) {
    assert.notEqual(editor.request, edits.parent.request);
    const out = { calls: 2 };
    for (const key of ['promptTokens', 'outputTokens', 'elapsedNs']) {
      out[key] = editor[key] + edits.parent[key];
    }
    generation[name] = out;
  }
  return { panels, generation };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(
    JSON.stringify(
      await measure(read('compiler-edits.json'), read('edit-grades.json'), read('compiler-grades.json')),
      null,
      2,
    ),
  );
}
