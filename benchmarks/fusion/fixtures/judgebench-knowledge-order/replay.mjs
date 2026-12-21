import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { reviewPendingChoices, reviewPendingChoicesByStrength } from '../../../../scripts/fusion-action-review.mjs';

const [root, cohort = "initial", mode = "binary"] = process.argv.slice(2);
if (!root) throw new Error('Usage: node replay.mjs /path/to/JudgeBench [initial|confirmation]');
assert.ok(['binary', 'strength'].includes(mode), 'unknown replay mode');
const manifest = JSON.parse(await readFile(new URL('manifest.json', import.meta.url)));
if (mode === 'strength') Object.assign(manifest, JSON.parse(await readFile(new URL('llama-manifest.json', import.meta.url))));
const Llama = 'meta-llama_Meta-Llama-3.1-70B-Instruct';
const GPT = 'gpt-4o-2024-05-13', Claude = 'claude-3-5-sonnet-20240620';
const cohorts = { initial: ['business', 'economics', 'history', 'philosophy', 'psychology'], confirmation: ['law', 'other'] };
if (!Object.hasOwn(cohorts, cohort)) throw new Error('Unknown cohort');
const subjects = new Set(cohorts[cohort].map(s => 'mmlu-pro-' + s));
const choices = new Map([['A>B', 0], ['B>A', 1], ['A=B', null], [null, null]]);
const flip = index => index === null ? null : 1 - index;
const choice = text => ({ finish_reason: 'stop', message: { role: 'assistant', content: text } });

async function records(file) {
  const bytes = await readFile(path.join(root, file));
  const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.deepEqual(manifest[file], { size: bytes.length, sha });
  return bytes.toString('utf8').trimEnd().split('\n').map(line => JSON.parse(line));
}

function readVote(judgment) {
  const raw = judgment === null ? null : judgment.decision;
  assert.ok(choices.has(raw), 'unexpected saved verdict');
  return choices.get(raw);
}

function readStrength(record) {
  const matches = new Set(Array.from(record.judgment.response.matchAll(/\[\[([AB<>=]+)\]\]/g), m => m[1]));
  assert.equal(matches.size, 1, 'ambiguous saved rank');
  const [raw] = matches;
  assert.equal(raw.replace('>>', '>'), record.decision);
  if (raw === 'A=B') return 'insufficient';
  assert.ok(['A>B', 'A>>B', 'B>A', 'B>>A'].includes(raw));
  return (raw.includes('>>') ? 'strong_' : 'slight_') + raw[0];
}

function both(first, reverse) {
  if (first === null) return reverse;
  if (reverse === null || first === reverse) return first;
  return null;
}

// Carry only opaque alternatives through the real caller helper. Its layout selects the saved vote.
async function panel(votes, primary, peer, mirrored, strength = false) {
  const ids = mirrored ? ['second', 'first'] : ['first', 'second'];
  let calls = 0;
  const run = strength ? reviewPendingChoicesByStrength : reviewPendingChoices;
  const result = await run({
    conversation: 'The two saved responses refer to one case.',
    candidates: ids.map(choice), reviewers: [primary, peer], checkOrder: !strength,
    complete(body) {
      const { A, B } = JSON.parse(body.messages[1].content);
      assert.deepEqual([A.text, B.text].sort(), ['first', 'second']);
      calls++;
      assert.equal(body.model, calls === (strength ? 2 : 3) ? peer : primary);
      const position = A.text === 'first' ? 0 : 1;
      const vote = votes[body.model][position];
      const label = strength ? vote : (['A', 'B'][vote] ?? 'insufficient');
      return { choices: [choice(JSON.stringify({ choice: label }))] };
    },
  });
  return { decision: mirrored ? flip(result.index) : result.index, calls: result.calls, peerCalls: Number(calls === (strength ? 2 : 3)) };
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
      assert.equal(row.judge_name, 'arena_hard');
      for (const key of Object.keys(data)) assert.deepEqual(row[key], data[key], 'mismatched source ' + key);
      assert.equal(row.judgments.length, 2);
      assert.ok(row.judgments.every(j => j && j.decision != null), 'missing saved judgment cannot stand in for explicit insufficiency');
      for (const j of row.judgments) assert.equal(j.judgment.judge_model, model.replace('meta-llama_', 'meta-llama/'));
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
