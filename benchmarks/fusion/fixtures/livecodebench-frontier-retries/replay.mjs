import {partnerDraws} from './ordered-draws.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

import {runPublicCheckCascade} from '../../../../scripts/fusion-verified-workflow.mjs';

const families = ['gpt4o', 'claude'];
const round = n => Number(n.toFixed(6));

async function decisions() {
  const table = new Map();
  for (const anchor of [true, false]) {
    for (const retry of [true, false]) {
      let calls = 1;
      const result = await runPublicCheckCascade({
        artifact: 'anchor', models: ['second'],
        invoke() {
          calls++;
          return {artifact: 'retry', costMicros: null};
        },
        verify: ({artifact}) => ({example: artifact === 'anchor' ? anchor : retry}),
      });
      table.set([anchor, retry].join(), {accepted: result.artifact === 'retry', calls});
    }
  }
  return table;
}

function scorePolicy(models, anchor, second, table) {
  let pairs = 0, solved = 0, calls = 0, switched = 0, ceiling = 0;
  for (const [i, a] of models[anchor].entries()) {
    for (const b of partnerDraws(models, anchor, second, i)) {
      pairs++;
      const decision = table.get([a.example === 'pass', b.example === 'pass'].join());
      solved += Number((decision.accepted ? b : a).full);
      calls += decision.calls;
      switched += Number(decision.accepted);
      ceiling += Number(a.full || b.full);
    }
  }
  return {solved: solved / pairs, calls: calls / pairs, switched: switched / pairs, ceiling: ceiling / pairs};
}

export async function summarize(rows) {
  assert.ok(rows.length > 0);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  const table = await decisions();
  const results = {};
  for (const name of families) {
    const peer = families.find(f => f !== name);
    const totals = {direct: 0, falseAccept: 0, falseReject: 0};
    const pairs = {};
    const wins = [], losses = [];
    for (const {id, models} of rows) {
      const a = models[name];
      assert.equal(a.length, 10);
      for (const draw of a) {
        assert.equal(typeof draw.full, 'boolean');
        assert.ok(['pass','wrong','error','timeout'].includes(draw.example));
        totals.direct += Number(draw.full) / a.length;
        totals.falseAccept += Number(!draw.full && draw.example === 'pass') / a.length;
        totals.falseReject += Number(draw.full && draw.example !== 'pass') / a.length;
      }
      const same = scorePolicy(models, name, name, table);
      const mixed = scorePolicy(models, name, peer, table);
      assert.ok(Math.abs(same.calls - mixed.calls) < 1e-12);
      const delta = mixed.solved - same.solved;
      if (delta > 1e-12) wins.push(id);
      if (delta < -1e-12) losses.push(id);
      for (const [key, value] of Object.entries({same, mixed})) {
        pairs[key] ??= {};
        for (const [k,v] of Object.entries(value)) pairs[key][k] = (pairs[key][k] ?? 0) + v;
      }
    }
    const avg = obj => Object.fromEntries(Object.entries(obj).map(([k,v]) => [k,round(v/rows.length)]));
    results[name] = {...avg(totals), same: avg(pairs.same), mixed: avg(pairs.mixed), wins, losses};
  }
  return {tasks: rows.length, ...results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? new URL('./observations.json', import.meta.url);
  const {rows} = JSON.parse(readFileSync(file, 'utf8'));
  const report = {};
  for (const panel of ['pilot','transfer']) report[panel] = await summarize(rows.filter(r => r.panel === panel));
  console.log(JSON.stringify(report,null,2));
}
