import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { reviewPendingChoices } from '../../../../scripts/fusion-action-review.mjs';

const root = process.argv[2];
if (!root) throw new Error('Usage: node replay.mjs /path/to/LLMBar');
const manifest = JSON.parse(await readFile(new URL('manifest.json', import.meta.url)));
const models = ['GPT-4', 'LLaMA2', 'Falcon'];
const subsets = ['Natural', 'Adversarial/GPTInst', 'Adversarial/GPTOut', 'Adversarial/Manual', 'Adversarial/Neighbor'];
const pairs = [[models[0], models[1]], [models[0], models[2]], [models[1], models[0]], [models[2], models[0]]];
const candidate = content => ({ finish_reason: 'stop', message: { role: 'assistant', content } });

async function read(file) {
  const bytes = await readFile(path.join(root, file));
  const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.deepEqual(manifest[file], { size: bytes.length, sha });
  return JSON.parse(bytes);
}

function stages(row, source) {
  for (const key of Object.keys(source)) assert.ok(isDeepStrictEqual(row[key], source[key]), 'unpaired saved row');
  return row.results.map(stage => ['swap = False', 'swap = True'].map(key => {
    const { winner, completion } = stage[key];
    assert.ok([null, '1', '2'].includes(winner), 'unexpected saved winner');
    // The open-weight producer leaves its finish field empty. Keep only published parsed votes.
    if (winner === null || !['', 'stop'].includes(completion[1])) return null;
    return Number(winner) - 1; // Both publisher winners already point to the ORIGINAL array.
  }));
}

async function review(primary, primaryVotes, peer, peerVotes, start, peerFirst) {
  const consulted = [];
  const result = await reviewPendingChoices({
    conversation: 'Compare two archived answers to one instruction.', candidates: [candidate('0'), candidate('1')],
    reviewers: [primary, peer], firstPresentedIndex: start, checkOrder: peerFirst ? 'peer-first' : true,
    complete(body) {
      consulted.push(body.model);
      const { A, B } = JSON.parse(body.messages[1].content);
      assert.deepEqual([A.text, B.text].sort(), ['0', '1']);
      const first = Number(A.text);
      const original = (body.model === primary ? primaryVotes : peerVotes)[first];
      if (original === null) return { choices: [] };
      return { choices: [candidate(JSON.stringify({ choice: original === first ? 'A' : 'B' }))] };
    },
  });
  return { index: result.index, primary: consulted.filter(m => m === primary).length,
    peer: consulted.filter(m => m === peer).length };
}

function add(counts, name, deltas) {
  const total = counts[name] ??= {};
  for (const [key, value] of Object.entries(deltas)) total[key] = (total[key] ?? 0) + Number(value);
}

const aggregate = {}, bySubset = {};
for (const subset of subsets) {
  const prefix = 'Dataset/LLMBar/' + subset + '/';
  const data = await read(prefix + 'dataset.json');
  const vanilla = {};
  for (const model of models) vanilla[model] = await read(prefix + 'evaluators/' + model + '/Vanilla/result.json');
  const swap = await read(prefix + 'evaluators/GPT-4/Swap/result.json');
  for (const saved of [...Object.values(vanilla), swap]) assert.equal(saved.length, data.length);

  const assignment = data.map((_, i) => ({ i, digest: createHash('sha256').update(JSON.stringify(['llmbar-order-v1', subset, i])).digest() }))
    .sort((a, b) => Buffer.compare(a.digest, b.digest));
  const counts = {};
  for (const [rank, { i }] of assignment.entries()) {
    const start = rank % 2, sample = data[i];
    const gold = sample.label - 1;
    assert.ok([0, 1].includes(gold) && sample.output_1 !== sample.output_2);
    const votes = {};
    for (const model of models) {
      const stage = stages(vanilla[model][i], sample);
      assert.equal(stage.length, 1);
      votes[model] = stage[0];
      add(counts, 'single_' + model, { correct: votes[model][start] === gold, missing: votes[model][start] === null, calls: 1 });
    }
    for (const [primary, peer] of pairs) {
      const p = votes[primary], solo = p[start];
      const reread = p.includes(null) ? null : solo; // On a binary conflict, keep the initial selection.
      const standard = await review(primary, p, peer, votes[peer], start, false);
      const early = await review(primary, p, peer, votes[peer], start, true);
      for (const [name, x] of [['repeat_first', standard], ['peer_first', early]]) {
        const correct = x.index === gold;
        add(counts, primary + '+' + peer + '/' + name, { correct, missing: x.index === null, primary: x.primary, peer: x.peer,
          changedIndexVsRepeatFirst: x.index !== standard.index, winsVsSingle: correct && solo !== gold,
          lossesVsSingle: !correct && solo === gold, winsVsReread: correct && reread !== gold, lossesVsReread: !correct && reread === gold });
      }
    }

    const [first, deciding] = stages(swap[i], sample);
    const conflict = first[0] !== null && first[1] !== null && first[0] !== first[1];
    assert.equal(deciding !== undefined, conflict);
    const self = conflict ? deciding[start] : first[0] === first[1] ? first[0] : null;
    add(counts, 'swap_self', { correct: self === gold, missing: self === null, calls: 2 + Number(conflict),
      conflicts: conflict, differingFirstStages: !isDeepStrictEqual(first, votes['GPT-4']), primarySingleCorrect: first[start] === gold });
    for (const peer of models.slice(1)) {
      const x = await review('GPT-4', first, peer, votes[peer], start, false);
      add(counts, 'swap_' + peer, { correct: x.index === gold, missing: x.index === null, calls: x.primary + x.peer,
        winsVsSelf: x.index === gold && self !== gold, lossesVsSelf: x.index !== gold && self === gold });
    }
  }
  bySubset[subset] = { rows: data.length, counts };
  for (const [name, values] of Object.entries(counts)) add(aggregate, name, values);
}
console.log(JSON.stringify({ bySubset, aggregate }, null, 2));
