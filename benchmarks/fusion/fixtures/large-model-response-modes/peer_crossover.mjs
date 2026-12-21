/** Substitute Qwen for Llama on the already sealed anonymous reviews. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { addRoute, compareAnswers } from './peer_metrics.mjs';
import { hash, pinnedJson } from './live_store.mjs';
import { agrees, ballot, keysPin, openBallots, peers, study, tokens } from './peer_vote.mjs';

const [mode, folder] = process.argv.slice(2);
if (!['acquire', 'score'].includes(mode) || !folder || process.argv.length !== 4) {
  throw new Error('usage: node peer_crossover.mjs acquire|score RUN_DIRECTORY');
}
const primary = await study(folder, false);
const book = await openBallots(join(folder, 'reciprocal'), mode === 'acquire');
assert.equal(book.inventoryDigest, primary.binding.inventory);
const stages = ['blind', 'labels', 'evidence', 'labelsReverse', 'evidenceReverse'];
const cross = new Map();
for (const item of primary.items.filter(q => primary.slots.has(q.id))) {
  const slot = primary.slots.get(item.id), row = primary.rows.get(item.id);
  const result = {};
  for (const stage of stages) {
    const inputs = stage === 'blind' ? null : peers(row, stage.startsWith('evidence'), slot.swap !== stage.endsWith('Reverse'));
    const source = ballot(item, 'llama', inputs, 96);
    assert.equal(hash(JSON.stringify(source)), row[stage].binding.requestHash);
    result[stage] = await book.record(stage, item, ballot(item, 'qwen', inputs, 96));
  }
  cross.set(item.id, result);
  if (book.live) console.log('reciprocal', cross.size, '/', primary.slots.size);
}
const binding = await book.finish({ primary: primary.binding });
if (mode === 'score') {
  const keys = await pinnedJson(join(folder, 'keys.json'), keysPin);
  const results = {}, acquired = {};
  for (const item of primary.items) {
    const row = primary.rows.get(item.id), other = cross.get(item.id), gold = keys[item.id];
    assert.ok(item.choices.includes(gold));
    if (other) for (const [stage, r] of Object.entries(other)) {
      const t = acquired[stage] ??= { calls: 0, tokens: 0, elapsedMs: 0, invalid: 0 };
      t.calls++; t.tokens += tokens(r); t.elapsedMs += r.elapsedMs; t.invalid += Number(r.status !== 'complete');
    }
    for (const group of ['all', item.task]) {
      const out = results[group] ??= { routes: {}, paired: {}, reviewers: {} };
      const decisions = {};
      function add(name, answer, calls) {
        decisions[name] = addRoute(out.routes, name, calls, gold, answer);
      }
      function compare(a, b) {
        compareAnswers(out.paired, a + '_vs_' + b, decisions[a], decisions[b], gold);
      }
      add('qwen', row.qwen.answer, [row.qwen]);
      add('budgeted', row.budgeted.answer, [row.budgeted]);
      for (const stage of stages) {
        const pair = [row.qwen, row.llama];
        if (agrees(row)) {
          for (const policy of ['qwenJudge', 'llamaJudge', 'confirmed']) add(policy + '_' + stage, row.qwen.answer, pair);
        } else {
          const l = row[stage], q = other[stage], anchor = row.qwen.answer;
          add('qwenJudge_' + stage, q.answer, [...pair, q]);
          add('llamaJudge_' + stage, l.answer, [...pair, l]);
          const needsConfirmation = anchor !== null && l.answer !== null && l.answer !== anchor;
          let answer = l.answer ?? anchor;
          if (needsConfirmation && q.answer !== l.answer) answer = anchor;
          add('confirmed_' + stage, answer, needsConfirmation ? [...pair, l, q] : [...pair, l]);
        }
        if (other) {
          const stratum = agrees(row) ? 'agreementAudit' : 'disagreement';
          const byStratum = out.reviewers[stratum] ??= {};
          const t = byStratum[stage] ??= { cases: 0, sameFinal: 0, bothRetainOwn: 0, bothSwitchToPeer: 0,
            qwenCorrect: 0, llamaCorrect: 0, qwenRetainsOwn: 0, llamaRetainsOwn: 0 };
          const q = other[stage].answer, l = row[stage].answer;
          t.cases++; t.qwenCorrect += Number(q === gold); t.llamaCorrect += Number(l === gold);
          t.sameFinal += Number(q !== null && q === l);
          t.qwenRetainsOwn += Number(q !== null && q === row.qwen.answer);
          t.llamaRetainsOwn += Number(l !== null && l === row.llama.answer);
          if (!agrees(row)) {
            const byInitial = t.byInitial ??= {};
            for (const [judge, final] of [['qwen', q], ['llama', l]]) {
              const initial = row[judge].answer;
              const state = initial === null ? 'abstained' : initial === gold ? 'correct' : 'wrong';
              const counts = byInitial[judge] ??= {};
              const cell = counts[state] ??= { cases: 0, retained: 0, finalCorrect: 0 };
              cell.cases++;
              cell.retained += Number(initial !== null && final === initial);
              cell.finalCorrect += Number(final === gold);
            }
            t.bothRetainOwn += Number(q !== null && l !== null && q === row.qwen.answer && l === row.llama.answer);
            t.bothSwitchToPeer += Number(q !== null && l !== null && q === row.llama.answer && l === row.qwen.answer);
          }
        }
      }
      for (const suffix of ['', 'Reverse']) {
        for (const policy of ['qwenJudge', 'llamaJudge', 'confirmed']) {
          compare(policy + '_evidence' + suffix, policy + '_labels' + suffix);
        }
        for (const base of ['qwen', 'budgeted', 'qwenJudge_evidence' + suffix, 'llamaJudge_evidence' + suffix]) {
          compare('confirmed_evidence' + suffix, base);
        }
      }
    }
  }
  console.log(JSON.stringify({ binding, acquired, results }, null, 2));
}
