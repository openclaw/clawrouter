import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { archiveReader, Claude, GPT, Llama, panel, readStrength, readVote, verifyPair } from './archive.mjs';

const root = process.argv[2];
if (!root) throw new Error('Usage: node seeded-holdout.mjs /path/to/JudgeBench');
const records = await archiveReader(root, true);
const models = [Claude, GPT, Llama];
const authors = [Claude, GPT];
const subjects = ['mmlu-pro-health', 'mmlu-pro-physics'];
const previous = new Set(['business', 'economics', 'history', 'philosophy', 'psychology', 'law', 'other'].map(s => 'mmlu-pro-' + s));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest();
const normalized = question => question.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
const rows = [], oldQuestions = new Set(), newQuestions = new Set();
const stems = author => 'dataset=judgebench,response_model=' + author;
const schedule = [];

// Fix the whole schedule before loading a judgment file. The seed and subject list are fixed.
for (const author of authors) {
  const data = await records('data/' + stems(author) + '.jsonl');
  for (const sample of data) if (previous.has(sample.source)) oldQuestions.add(normalized(sample.question));
  for (const subject of subjects) {
    const cell = [];
    for (const [i, sample] of data.entries()) {
      if (sample.source !== subject) continue;
      assert.equal(sample.response_model, author);
      assert.ok(sample.response_A !== sample.response_B, 'identical candidates');
      newQuestions.add(normalized(sample.question));
      const key = [author, subject, sample.pair_id];
      cell.push({ i, sample, key, rank: digest(['strength-holdout-v1', 'rank', ...key]) });
    }
    assert.equal(cell.length, 11);
    assert.equal(new Set(cell.map(r => r.sample.pair_id)).size, cell.length);
    cell.sort((a, b) => Buffer.compare(a.rank, b.rank));
    const offset = digest(['strength-holdout-v1', 'offset', author, subject])[0] & 1;
    for (const [rank, row] of cell.entries()) {
      row.start = (rank + offset) % 2;
      schedule.push([...row.key, row.start]);
      rows.push(row);
    }
  }
}
assert.ok([...newQuestions].every(q => !oldQuestions.has(q)), 'earlier selection contains a holdout question');
schedule.sort((a, b) => Buffer.compare(Buffer.from(JSON.stringify(a)), Buffer.from(JSON.stringify(b))));
const scheduleHash = digest(schedule).toString('hex');
assert.equal(scheduleHash, '72eb11fc8bda51cae9b6a68f562e446038ff40a30673313fa896bc7f8ec5b12e');

function direct(label, start) {
  if (label === null) return { decision: null, status: 'unavailable', calls: 1 };
  if (label === 'insufficient') return { decision: null, status: 'insufficient', calls: 1 };
  return { decision: label.endsWith('A') ? start : 1 - start, status: 'selected', calls: 1 };
}

const outcomes = [], shortNames = new Map([[Claude, 'claude'], [GPT, 'gpt'], [Llama, 'llama']]);
for (const author of authors) {
  const archive = new Map();
  for (const model of models) {
    archive.set(model, await records('outputs/' + stems(author) + ',judge_name=arena_hard,judge_model=' + model + '.jsonl'));
  }
  for (const { i, sample, start } of rows.filter(row => row.key[0] === author)) {
    const grades = {}, choices = {};
    for (const model of models) {
      const record = archive.get(model)[i];
      verifyPair(record, sample, model);
      grades[model] = record.judgments.map((j, order) => {
        if (j?.decision == null) return null;
        const prompt = j.judgment.prompt;
        const a = prompt.indexOf(sample.response_A), b = prompt.indexOf(sample.response_B);
        assert.ok(a >= 0 && b >= 0 && (order === 0 ? a < b : b < a), 'recorded presentation mismatch');
        return readStrength(j);
      });
      for (const [name, first] of Object.entries({ assigned: start, original: 0, reversed: 1, opposite: 1 - start })) {
        choices[shortNames.get(model) + '_' + name] = direct(grades[model][first], first);
      }
    }
    for (const [name, peer] of [['self', Claude], ['gpt_peer', GPT], ['llama_peer', Llama]]) {
      choices[name] = await panel(grades, Claude, peer, Boolean(start), true);
    }
    assert.equal(choices.self.calls, choices.gpt_peer.calls);
    assert.equal(choices.self.calls, choices.llama_peer.calls);
    const gold = readVote({ decision: sample.label });
    assert.notEqual(gold, null);
    outcomes.push({ subject: sample.source, question: normalized(sample.question), gold, choices });
  }
}

function summarize(items) {
  const result = {};
  for (const name of Object.keys(items[0].choices)) {
    const counts = { correct: 0, wrong: 0, insufficient: 0, unavailable: 0, calls: 0, versusSelf: [0, 0], versusPrimary: [0, 0] };
    for (const { gold, choices } of items) {
      const { decision, status, calls } = choices[name];
      const correct = decision === gold;
      if (status !== 'selected') counts[status]++;
      else if (correct) counts.correct++;
      else counts.wrong++;
      counts.calls += calls;
      for (const [control, pair] of [[choices.self, counts.versusSelf], [choices.claude_assigned, counts.versusPrimary]]) {
        if (correct && control.decision !== gold) pair[0]++;
        if (!correct && control.decision === gold) pair[1]++;
      }
    }
    result[name] = counts;
  }
  return result;
}

function pairedInterval(peer) {
  const groups = new Map();
  for (const { question, choices, gold } of outcomes) {
    const g = groups.get(question) ?? { n: 0, gain: 0 };
    g.n++;
    g.gain += Number(choices[peer].decision === gold) - Number(choices.self.decision === gold);
    groups.set(question, g);
  }
  const units = [...groups.values()];
  let state = 20261221;
  const replicates = Array.from({ length: 10000 }, () => {
    let n = 0, gain = 0;
    for (let i = 0; i < units.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const group = units[Math.floor(state / 2 ** 32 * units.length)];
      gain += group.gain;
      n += group.n;
    }
    return 100 * gain / n;
  }).sort((a, b) => a - b);
  return [replicates[249], replicates[9749]];
}
console.log(JSON.stringify({
  scheduleHash, pairs: rows.length, firstPresentedCounts: [0, 1].map(s => rows.filter(r => r.start === s).length),
  distinctQuestions: newQuestions.size, previousQuestions: oldQuestions.size, aggregate: summarize(outcomes),
  bySubject: Object.fromEntries(subjects.map(s => [s, summarize(outcomes.filter(r => r.subject === s))])),
  pairedIntervalPointsVsSelf: { gpt_peer: pairedInterval('gpt_peer'), llama_peer: pairedInterval('llama_peer') },
}, null, 2));
