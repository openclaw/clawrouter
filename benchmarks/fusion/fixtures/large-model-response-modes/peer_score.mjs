/** Score sealed ballots against the separately pinned official keys. No requests or writes. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { addRoute, compareAnswers } from './peer_metrics.mjs';
import { pinnedJson } from './live_store.mjs';
import { agrees, keysPin, study, tokens } from './peer_vote.mjs';

const folder = process.argv[2];
if (process.argv.length !== 3) throw new Error('usage: node peer_score.mjs RUN_DIRECTORY');
const { items, rows, slots, binding } = await study(folder, false);
const keys = await pinnedJson(join(folder, 'keys.json'), keysPin);
assert.deepEqual(Object.keys(keys).sort(), items.map(item => item.id).sort());

const previous = await pinnedJson(new URL('./live-observations.json', import.meta.url),
  '745d01ac15a85ac4229e36002530b6ecd6d2cd6a73e2ebd51dc0b0b098245b93');
const results = {}, acquired = {};
for (const item of items) {
  const row = rows.get(item.id), gold = keys[item.id], slot = slots.get(item.id);
  assert.ok(item.choices.includes(gold));
  for (const [stage, receipt] of Object.entries(row)) {
    const t = acquired[stage] ??= { calls: 0, invalid: 0, promptTokens: 0, completionTokens: 0, elapsedMs: 0 };
    t.calls++;
    t.invalid += Number(receipt.status !== 'complete');
    t.promptTokens += receipt.usage.prompt;
    t.completionTokens += receipt.usage.completion;
    t.elapsedMs += receipt.elapsedMs;
  }
  for (const group of ['all', item.task]) {
    const out = results[group] ??= { routes: {}, paired: {}, reviewed: {}, agreement: { cases: 0, wrong: 0 },
      conflicts: { cases: 0, eitherDirectCorrect: 0, bothWrong: 0 }, singleBudget: { allowance: 0, used: 0, excess: 0 } };
    const answers = {};
    for (const id of ['qwen', 'llama', 'budgeted']) answers[id] = addRoute(out.routes, id, [row[id]], gold);
    const prior = previous.tasks[item.task];
    const calibrated = prior.qwen.correct >= prior.llama.correct ? 'qwen' : 'llama';
    answers.taskRouted = addRoute(out.routes, 'taskRouted', [row[calibrated]], gold);
    compareAnswers(out.paired, 'task_routed_vs_qwen', answers.taskRouted, answers.qwen, gold);
    if (agrees(row)) {
      out.agreement.cases++;
      if (row.qwen.answer !== gold) out.agreement.wrong++;
    } else {
      out.conflicts.cases++;
      if ([row.qwen.answer, row.llama.answer].includes(gold)) out.conflicts.eitherDirectCorrect++;
      else out.conflicts.bothWrong++;
      const source = row.qwen.answer === gold ? 'qwenOnly' : row.llama.answer === gold ? 'llamaOnly' : 'neither';
      const bySource = out.conflicts.byCorrectSource ??= {};
      const bucket = bySource[source] ??= { cases: 0, reviewerCorrect: {} };
      bucket.cases++;
      for (const stage of ['blind', 'labels', 'evidence', 'labelsReverse', 'evidenceReverse']) {
        bucket.reviewerCorrect[stage] = (bucket.reviewerCorrect[stage] ?? 0) + Number(row[stage].answer === gold);
      }
    }
    const first = [row.qwen, row.llama];
    for (const route of ['blind', 'labels', 'evidence', 'labelsReverse', 'evidenceReverse']) {
      answers[route] = addRoute(out.routes, route, agrees(row) ? first : [...first, row[route]], gold);
    }
    for (const route of ['labels', 'evidence']) {
      let calls = first, decision = row.qwen.answer;
      if (!agrees(row)) {
        const forward = row[route], reverse = row[route + 'Reverse'];
        calls = [...first, forward, reverse];
        if (forward.answer !== null && forward.answer === reverse.answer) decision = forward.answer;
      }
      answers[route + 'Stable'] = addRoute(out.routes, route + 'Stable', calls, gold, decision);
    }
    compareAnswers(out.paired, 'stable_evidence_vs_labels', answers.evidenceStable, answers.labelsStable, gold);
    compareAnswers(out.paired, 'stable_evidence_vs_qwen', answers.evidenceStable, answers.qwen, gold);
    const allowance = first.reduce((sum, r) => sum + tokens(r), 0) + (agrees(row) ? 0 : tokens(row.evidence));
    out.singleBudget.allowance += allowance;
    out.singleBudget.used += tokens(row.budgeted);
    out.singleBudget.excess += Number(tokens(row.budgeted) > allowance);
    for (const base of ['labels', 'blind', 'qwen', 'llama', 'budgeted', 'taskRouted', 'evidenceReverse']) {
      compareAnswers(out.paired, 'evidence_vs_' + base, answers.evidence, answers[base], gold);
    }
    compareAnswers(out.paired, 'reverse_evidence_vs_labels', answers.evidenceReverse, answers.labelsReverse, gold);
    if (slot) {
      const stratum = slot.audit ? 'agreementAudit' : 'disagreement';
      const counts = out.reviewed[stratum] ??= { reviewers: {}, paired: {}, firstPosition: { qwen: 0, llama: 0 } };
      counts.firstPosition[slot.swap ? 'llama' : 'qwen']++;
      for (const stage of ['llama', 'qwen', 'blind', 'labels', 'evidence', 'labelsReverse', 'evidenceReverse']) {
        addRoute(counts.reviewers, stage, [row[stage]], gold);
      }
      for (const [a, b] of [['evidence', 'labels'], ['evidenceReverse', 'labelsReverse'],
        ['evidence', 'evidenceReverse'], ['labels', 'labelsReverse'], ['blind', 'llama']]) {
        compareAnswers(counts.paired, a + '_vs_' + b, row[a].answer, row[b].answer, gold);
      }
    }
  }
}
console.log(JSON.stringify({ binding, acquired, results }, null, 2));
