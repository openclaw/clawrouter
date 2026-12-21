import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {evaluatePairs} from './example-replay.mjs';

const round = value => Number(value.toFixed(6));

export async function compare(rows, families) {
  assert.ok(rows.length && new Set(rows.map(row => row.id)).size === rows.length);
  const direct = {}, routes = {}, cache = new Map();
  for (const family of families) {
    let solved = 0, falsePass = 0, falseFail = 0;
    for (const {models, examples} of rows) {
      assert.ok(Number.isInteger(examples) && examples > 0);
      assert.equal(models[family].length,10);
      for (const {full, checks} of models[family]) {
        assert.equal(typeof full,'boolean');
        assert.equal(checks.length,examples);
        assert.ok(checks.every(c => ['pass','wrong','error','timeout'].includes(c)));
        const pass = checks.every(c => c === 'pass');
        solved += Number(full);
        falsePass += Number(pass && !full);
        falseFail += Number(!pass && full);
      }
    }
    direct[family] = {solved:round(solved / (rows.length * 10)), falsePass, falseFail};
  }
  for (const anchor of families) {
    const controls = await Promise.all(rows.map(r => evaluatePairs(r.models,anchor,anchor,cache)));
    for (const peer of families) {
      let score = 0, calls = 0, ceiling = 0;
      const wins = [], losses = [];
      for (const [i,row] of rows.entries()) {
        const route = peer === anchor ? controls[i] : await evaluatePairs(row.models,anchor,peer,cache);
        assert.ok(Math.abs(route.calls - controls[i].calls) < 1e-10);
        score += route.solved;
        calls += route.calls;
        ceiling += route.ceiling;
        const delta = route.solved - controls[i].solved;
        if (delta > 1e-10) wins.push(row.id);
        if (delta < -1e-10) losses.push(row.id);
      }
      routes[anchor+'/'+peer] = {solved:round(score/rows.length),calls:round(calls/rows.length),
        ceiling:round(ceiling/rows.length),wins,losses};
    }
  }
  return {tasks:rows.length,direct,routes};
}

export async function boundIncomplete(rows) {
  let lower = 0, upper = 0, uncertain = 0;
  const cache = new Map();
  for (const row of rows) {
    if (row.models.v3.length) {
      const result = await evaluatePairs(row.models,'gpt4o','v3',cache);
      lower += result.solved;
      upper += result.solved;
    } else {
      for (const draw of row.models.gpt4o) {
        if (draw.checks.every(c => c === 'pass')) {
          lower += Number(draw.full) / 10;
          upper += Number(draw.full) / 10;
        } else {
          upper += 0.1;
          uncertain++;
        }
      }
    }
  }
  return {lower:round(lower/rows.length),upper:round(upper/rows.length),unobservedTriggeredAnchors:uncertain};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = readFileSync(new URL('post-release-grades.jsonl',import.meta.url),'utf8').trimEnd().split('\n').map(s=>JSON.parse(s));
  const complete = rows.filter(r => r.models.v3.length === 10);
  assert.equal(rows.length,27);
  assert.equal(complete.length,11);
  assert.ok(rows.every(r => r.models.v3.length === 0 || r.models.v3.length === 10));
  console.log(JSON.stringify({all:await compare(rows,['gpt4o','claude']),completeIDs:complete.map(r=>r.id),
    complete:await compare(complete,['gpt4o','claude','v3']),gptV3FullPanel:await boundIncomplete(rows)},null,2));
}
