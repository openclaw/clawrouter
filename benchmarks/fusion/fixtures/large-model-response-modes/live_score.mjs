/** Grade sealed local responses with independently pinned official answer keys. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { keysDigest, pinnedJson, replayPanel, runStudy } from './live_vote.mjs';

const folder = process.argv[2];
if (process.argv.length !== 3) throw new Error('usage: node live_score.mjs RUN_DIRECTORY');
const { inputs, rows, binding } = await runStudy(folder, false);
const keys = await pinnedJson(join(folder, 'keys.json'), keysDigest);
assert.deepEqual(Object.keys(keys).sort(), inputs.map(item => item.id).sort());

const tasks = {};
const paired = {};
const errorLocations = {};
const acquired = {};
for (const [i, item] of inputs.entries()) {
  const row = rows[i];
  const gold = keys[item.id];
  assert.ok(item.choices.includes(gold));
  const routes = {};
  for (const id of ['qwen', 'llama', 'review']) routes[id] = { answer: row[id].answer, calls: [id] };
  routes.reviewPanel = await replayPanel(item, row, 'review');
  routes.repeatPanel = await replayPanel(item, row, 'repeat');
  assert.equal(routes.reviewPanel.calls.length, routes.repeatPanel.calls.length);
  for (const group of [item.task, 'all']) {
    const totals = tasks[group] ??= {};
    for (const [name, { answer, calls }] of Object.entries(routes)) {
      const t = totals[name] ??= { correct: 0, wrong: 0, abstained: 0, calls: 0, promptTokens: 0, completionTokens: 0 };
      t[answer === null ? 'abstained' : answer === gold ? 'correct' : 'wrong']++;
      for (const id of calls) {
        t.calls++;
        t.promptTokens += row[id].usage.promptTokens;
        t.completionTokens += row[id].usage.completionTokens;
      }
    }
    const p = paired[group] ??= {};
    for (const [candidate, baseline] of [['reviewPanel', 'repeatPanel'], ['reviewPanel', 'qwen'],
      ['reviewPanel', 'llama'], ['reviewPanel', 'review'], ['review', 'llama']]) {
      const d = p[candidate + '_vs_' + baseline] ??= { rescued: 0, lost: 0, answerChanged: 0 };
      const a = routes[candidate].answer, b = routes[baseline].answer;
      if (a !== b) d.answerChanged++;
      if (a === gold && b !== gold) d.rescued++;
      if (a !== gold && b === gold) d.lost++;
    }
    const strata = errorLocations[group] ??= {};
    const status = routes.reviewPanel.calls.length === 2 ? 'agreement' : 'escalation';
    const stratum = strata[status] ??= { cases: 0, qwenCorrect: 0, llamaCorrect: 0, reviewCorrect: 0, repeatChanged: 0,
      reviewedPanelCorrect: 0, eitherDirectCorrect: 0 };
    stratum.cases++;
    if (row.qwen.answer === gold) stratum.qwenCorrect++;
    if (row.llama.answer === gold) stratum.llamaCorrect++;
    if (row.review.answer === gold) stratum.reviewCorrect++;
    if (row.repeat && row.repeat.answer !== row.llama.answer) stratum.repeatChanged++;
    if (routes.reviewPanel.answer === gold) stratum.reviewedPanelCorrect++;
    if ([row.qwen.answer, row.llama.answer].includes(gold)) stratum.eitherDirectCorrect++;
  }
  for (const [id, r] of Object.entries(row)) {
    const t = acquired[id] ??= { calls: 0, promptTokens: 0, completionTokens: 0, elapsed: [] };
    t.calls++;
    t.promptTokens += r.usage.promptTokens;
    t.completionTokens += r.usage.completionTokens;
    t.elapsed.push(r.elapsedMs);
  }
}
for (const t of Object.values(acquired)) {
  const sorted = t.elapsed.sort((a, b) => a - b);
  t.elapsedMs = { sum: sorted.reduce((a, b) => a + b, 0), p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] };
  delete t.elapsed;
}
console.log(JSON.stringify({ binding, acquired, tasks, paired, errorLocations }, null, 2));
