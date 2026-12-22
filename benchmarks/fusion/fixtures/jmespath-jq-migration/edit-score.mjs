import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { select } from './score.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const full = (s) => s.public.every(Boolean) && s.held.every(Boolean);
function firstPassing(order, probe) {
  return order.find(([name, s]) => {
    if (!s?.available || !s.public.every(Boolean)) return false;
    if (!probe) return true;
    const bits = probe.checks[name];
    assert.equal(bits.length, probe.fresh);
    assert.ok(bits.every((v) => typeof v === 'boolean'));
    return bits.every(Boolean);
  });
}

function delivery() {
  return {
    calls: 0,
    promptTokens: 0,
    outputTokens: 0,
    elapsedNs: 0,
    delivered: 0,
    full: 0,
    wrongAmongDelivered: 0,
    abstained: 0,
    firstPassing: {},
  };
}

function count(out, chosen, billed) {
  if (billed) {
    out.calls++;
    for (const k of ['promptTokens', 'outputTokens', 'elapsedNs']) out[k] += billed[k];
  }
  if (!chosen) {
    out.abstained++;
    return;
  }
  const [name, s] = chosen;
  out.delivered++;
  out.full += Number(full(s));
  out.wrongAmongDelivered += Number(!full(s));
  out.firstPassing[name] = (out.firstPassing[name] ?? 0) + 1;
}

export async function measure(edits, grades, base, resolved, revised, informed, probes) {
  assert.equal(grades.parent, base.compilers.qwen.request);
  assert.equal(grades.parent, edits.parent.request);
  assert.equal(grades.editSeal, edits.seal);
  assert.deepEqual(grades.rows.map((r) => [r.panel, r.id]), base.rows.map((r) => [r.panel, r.id]));
  assert.equal(revised.parent, grades.parent);
  assert.equal(resolved.parentRequest, grades.parent);
  assert.equal(resolved.editSeal, grades.editSeal);
  assert.equal(revised.editSeal, grades.editSeal);
  assert.deepEqual(revised.rows.map((r) => [r.panel, r.id]), grades.rows.map((r) => [r.panel, r.id]));
  const controls = new Map(informed.rows.map((r) => [r.id, r]));
  assert.deepEqual([...controls.keys()], base.rows.filter((r) => r.panel === 'transfer').map((r) => r.id));
  const allowed = Object.fromEntries(
    ['qwen', 'llama'].flatMap((
      k,
    ) => [[k, edits.edits[k].accepted], [k + '-resolved', resolved.variants[k].selected !== null]]),
  );
  assert.deepEqual(probes.map((r) => r.id), base.rows.map((r) => r.id));
  const panels = {};
  for (const [i, { panel, id, scores }] of grades.rows.entries()) {
    const parent = base.rows[i].scores.qwen;
    const report = panels[panel] ??= { queries: 0, parentFull: 0, edits: {} };
    report.queries++;
    report.parentFull += Number(full(parent));
    const direct = base.rows[i].scores;
    const order = [
      ['qwen', parent],
      ...['qwen', 'llama'].filter((k) => edits.edits[k].accepted).map((k) => [k + '-edit', scores[k]]),
      ...['qwen', 'llama'].filter((k) => allowed[k + '-resolved']).map((
        k,
      ) => [k + '-resolved', revised.rows[i].scores[k]]),
      ['repeat', direct.repeat],
      ['recovered', direct.recovered],
    ];
    for (const [mode, probe] of [['examples', null], ['stress', probes[i]]]) {
      const outcome = report[mode] ??= { caller: delivery(), extraCases: 0 };
      outcome.extraCases += probe?.fresh ?? 0;
      const first = firstPassing(order, probe);
      count(outcome.caller, first, null);
      if (panel === 'transfer') {
        const record = controls.get(id);
        const standalone = firstPassing([['direct-raw', record.scores.raw], [
          'direct-span',
          record.scores.span,
        ]], probe);
        const delivered = first ?? standalone;
        count(outcome.directOnly ??= delivery(), standalone, record);
        count(outcome.compiledThenDirect ??= delivery(), delivered, first ? null : record);
        const a = Boolean(standalone && full(standalone[1])), b = Boolean(delivered && full(delivered[1]));
        outcome.wins ??= [];
        outcome.losses ??= [];
        if (a !== b) (b ? outcome.wins : outcome.losses).push(id);
      }
    }
    const variants = {
      ...scores,
      ...Object.fromEntries(Object.entries(revised.rows[i].scores).map(([k, v]) => [k + '-resolved', v])),
    };
    for (const [name, candidate] of Object.entries(variants)) {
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
      const approved = allowed[name];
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
      await measure(
        read('compiler-edits.json'),
        read('edit-grades.json'),
        read('compiler-grades.json'),
        read('compiler-resolved.json'),
        read('resolved-grades.json'),
        read('compiler-informed.json'),
        read('delivery-probe-grades.json'),
      ),
      null,
      2,
    ),
  );
}
