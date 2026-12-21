import assert from 'node:assert/strict';
import { archiveReader, Claude, flip, GPT, Llama, panel, readStrength, readVote, verifyPair } from './archive.mjs';

const [root, cohort = "initial", mode = "binary"] = process.argv.slice(2);
if (!root) throw new Error('Usage: node replay.mjs /path/to/JudgeBench [initial|confirmation]');
assert.ok(['binary', 'strength'].includes(mode), 'unknown replay mode');
const records = await archiveReader(root, mode === 'strength');
const cohorts = { initial: ['business', 'economics', 'history', 'philosophy', 'psychology'], confirmation: ['law', 'other'] };
if (!Object.hasOwn(cohorts, cohort)) throw new Error('Unknown cohort');
const subjects = new Set(cohorts[cohort].map(s => 'mmlu-pro-' + s));
function both(first, reverse) {
  if (first === null) return reverse;
  if (reverse === null || first === reverse) return first;
  return null;
}

const questions = new Set();
const results = {};
for (const author of [Claude, GPT]) {
  const stem = 'dataset=judgebench,response_model=' + author;
  const cases = await records('data/' + stem + '.jsonl');
  const judges = {};
  const models = mode === 'strength' ? [GPT, Claude, Llama] : [GPT, Claude];
  for (const model of models) {
    judges[model] = await records('outputs/' + stem + ',judge_name=arena_hard,judge_model=' + model + '.jsonl');
    assert.equal(judges[model].length, cases.length);
  }
  const totals = {}, pairIds = new Set(), cohortQuestions = new Set();
  let sharedQuestions = 0;
  for (const [i, data] of cases.entries()) {
    if (!subjects.has(data.source)) continue;
    assert.ok(!pairIds.has(data.pair_id));
    pairIds.add(data.pair_id);
    assert.notEqual(data.response_A, data.response_B);
    assert.equal(data.response_model, author);
    sharedQuestions += questions.has(data.question);
    cohortQuestions.add(data.question);
    const votes = {}, grades = {};
    for (const model of models) {
      const row = judges[model][i];
      verifyPair(row, data, model);
      assert.ok(row.judgments.every(j => j && j.decision != null), 'missing saved judgment cannot stand in for explicit insufficiency');
      votes[model] = row.judgments.map(readVote);
      if (mode === 'strength') grades[model] = row.judgments.map(readStrength);
    }
    const [g, gReverse] = votes[GPT], [c, cReverse] = votes[Claude];
    const gr = flip(gReverse), cr = flip(cReverse);
    const policies = {};
    function add(name, decision, calls) { policies[name] = { decision, calls, peerCalls: 0 }; }
    add('always_A', 0, 0);
    add('gpt', g, 1); add('claude', c, 1);
    add('gpt_reversed', gr, 1); add('claude_reversed', cr, 1);
    add('gpt_published', both(g, gr), 2); add('claude_published', both(c, cr), 2);
    add('gpt_keep', both(g, gr) ?? g, 2); add('claude_keep', both(c, cr) ?? c, 2);
    add('mixed', both(g, cr), 2); add('mixed_keep', both(g, cr) ?? g, 2);
    for (const [name, a, b] of [['gpt_panel', GPT, Claude], ['claude_panel', Claude, GPT]]) {
      policies[name] = await panel(votes, a, b, false);
      policies[name + '_mirrored'] = await panel(votes, a, b, true);
    }
    if (mode === 'strength') {
      add('llama', votes[Llama][0], 1);
      add('llama_reversed', flip(votes[Llama][1]), 1);
      for (const mirror of [false, true]) {
        const suffix = mirror ? '_reversed' : '';
        for (const [name, peer] of [['self', Claude], ['gpt', GPT], ['llama', Llama]]) {
          policies['strength_' + name + suffix] = await panel(grades, Claude, peer, mirror, true);
        }
      }
    }
    const gold = readVote({ decision: data.label });
    assert.notEqual(gold, null);
    for (const [name, { decision, calls, peerCalls }] of Object.entries(policies)) {
      const s = totals[name] ??= { correct: 0, abstained: 0, calls: 0, peerCalls: 0, versus: {} };
      s.correct += Number(decision === gold);
      s.abstained += Number(decision === null);
      s.calls += calls;
      s.peerCalls += peerCalls;
      const controls = ['gpt', 'claude', 'gpt_reversed', 'claude_reversed', 'gpt_keep', 'claude_keep'];
      if (mode === 'strength') controls.push('strength_self', 'strength_self_reversed', 'llama', 'llama_reversed');
      for (const base of controls) {
        const ref = policies[base].decision;
        const pair = s.versus[base] ??= { wins: 0, losses: 0 };
        pair.wins += Number(decision === gold && ref !== gold);
        pair.losses += Number(decision !== gold && ref === gold);
      }
    }
  }
  for (const q of cohortQuestions) questions.add(q);
  results[author] = { pairs: pairIds.size, distinctQuestions: cohortQuestions.size, sharedWithPrevious: sharedQuestions, totals };
}
console.log(JSON.stringify({ cohort, distinctQuestions: questions.size, results }, null, 2));
