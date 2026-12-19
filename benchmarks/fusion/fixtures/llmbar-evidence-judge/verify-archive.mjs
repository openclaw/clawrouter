// Verify the table, both candidate orientations and the actual evidence-judge messages.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runEvidenceJudge } from '../../../../scripts/fusion-evidence-judge.mjs';
import pins from './sources.json' with { type: 'json' };

const root = process.argv[2];
if (!root) throw new Error('usage: node verify-archive.mjs <pinned-source-root>');
const splits = ['Normal', 'Negation', 'Constraint', 'Base_10', 'Base_9'];
const panels = { gpt: 'GPT-4/CoT', palm: 'PaLM2/CoT', repeat: 'GPT-4/Swap',
  gpt_evidence: 'GPT-4/Metrics_Reference', palm_evidence: 'PaLM2/Metrics_Reference', vanilla: 'GPT-4/Vanilla' };
const hash = data => createHash('sha256').update(data).digest('hex');
async function source(path) {
  const data = await readFile(join(root, path));
  assert.equal(hash(data), pins.sha256[path], 'source digest for ' + path);
  return data.toString('utf8');
}
const readJson = async path => JSON.parse(await source(path));
const identity = r => JSON.stringify([r.input, r.output_1, r.output_2]);
const shapes = {};
for (const [name, path] of Object.entries(panels)) {
  shapes[name] = await readJson('LLMEvaluator/evaluators/config/' + path + '.json');
}
assert.deepEqual(shapes.gpt[0], shapes.repeat[0]);
const { prompt: comparisonPrompt, ...finalSettings } = shapes.gpt_evidence[2];
const { prompt: directPrompt, ...directSettings } = shapes.vanilla[0];
assert.notEqual(comparisonPrompt, directPrompt);
assert.deepEqual(finalSettings, directSettings, 'matched final decoding and parser');

const prompts = {};
for (const module of shapes.gpt_evidence) {
  prompts[module.prompt] = await source('LLMEvaluator/evaluators/prompts/' + module.prompt);
}

// The publisher formats the original prompt and then converts it to role messages.
function nativeMessages(template, fields) {
  const filled = template.replace(/\{(\w+)\}/g, (_, name) => {
    assert.ok(Object.hasOwn(fields, name), 'unknown prompt field');
    return fields[name];
  });
  return filled.trim().split('<|im_start|>').slice(1).map(turn => {
    const endRole = turn.indexOf('\n');
    return { role: turn.slice(0, endRole).trim(),
      content: turn.slice(endRole + 1).split('<|im_end|>', 1)[0].trim() };
  });
}

async function verifyJudge(record, swapped) {
  const pair = { instruction: record.input, candidates: swapped
    ? [record.output_2, record.output_1] : [record.output_1, record.output_2] };
  const [checklist, reference, comparison] = record.results;
  const reply = comparison['swap = ' + (swapped ? 'True' : 'False')];
  const fields = { input: pair.instruction, output_1: pair.candidates[0], output_2: pair.candidates[1],
    auxiliary_input_0: checklist[0], auxiliary_input_1: reference[0] };
  const completions = [checklist[0], reference[0], reply.completion[0]];
  const stages = ['checklist', 'reference', 'comparison'];
  let index = 0;
  const winner = await runEvidenceJudge(pair, (stage, messages) => {
    assert.equal(stage, stages[index]);
    assert.deepEqual(messages, nativeMessages(prompts[shapes.gpt_evidence[index].prompt], fields));
    return completions[index++];
  });
  assert.equal(index, 3);
  const expected = reply.winner === null ? null : ((reply.winner === '1') !== swapped ? 'A' : 'B');
  assert.equal(winner, expected, 'portable pick versus archived semantic winner');
}

const excluded = new Set();
for (const path of Object.keys(pins.sha256).filter(p => p.startsWith('Dataset/LLMBar/') && p.endsWith('/dataset.json'))) {
  for (const item of await readJson(path)) excluded.add(hash(item.input));
}
const kept = new Map();
let rawCount = 0, oldCount = 0;
for (const split of splits) {
  const base = 'Dataset/CaseStudy/' + split;
  const datasets = {};
  for (const [name, panel] of Object.entries(panels)) {
    const rows = await readJson(base + '/evaluators/' + panel + '/result.json');
    datasets[name] = new Map(rows.map(r => [identity(r), r]));
    assert.equal(datasets[name].size, rows.length);
  }
  for (const item of await readJson(base + '/dataset.json')) {
    rawCount++;
    const id = identity(item);
    assert.ok([1, 2].includes(item.label));
    const order = Buffer.compare(Buffer.from(item.output_1), Buffer.from(item.output_2));
    assert.notEqual(order, 0);
    const firstIsA = order < 0;
    const sorted = firstIsA ? [item.output_1, item.output_2] : [item.output_2, item.output_1];
    const key = hash(JSON.stringify([item.input, ...sorted]));
    const semantic = winner => winner === null ? '' : (winner === '1') === firstIsA ? 'A' : 'B';
    const row = { key, instruction: hash(item.input), split, answer: semantic(String(item.label)) };
    for (const name of Object.keys(panels)) {
      const record = datasets[name].get(id);
      assert.equal(record?.label, item.label, 'prediction join for ' + key);
      datasets[name].delete(id);
      const index = name.endsWith('_evidence') ? 2 : 0;
      for (const swapped of [false, true]) {
        const reply = record.results[index]['swap = ' + (swapped ? 'True' : 'False')];
        const parsing = shapes[name][index].parsing;
        const raw = Object.keys(parsing).find(k => new RegExp(parsing[k]).test(reply.completion[0]));
        const original = raw === undefined ? null : swapped ? (raw === '1' ? '2' : '1') : raw;
        assert.equal(original, reply.winner);
        row[name + (firstIsA !== swapped ? '_a' : '_b')] = semantic(original);
        if (name === 'gpt_evidence') await verifyJudge(record, swapped);
      }
    }
    if (excluded.has(row.instruction)) oldCount++;
    else if (kept.has(key)) assert.equal(kept.get(key).answer, row.answer);
    else kept.set(key, row);
  }
  for (const dataset of Object.values(datasets)) assert.equal(dataset.size, 0);
}
const fields = ['key', 'instruction', 'split', 'answer', ...Object.keys(panels).flatMap(k => [k + '_a', k + '_b'])];
const lines = [...kept.keys()].sort().map(k => fields.map(f => kept.get(k)[f]).join(','));
assert.equal([fields.join(','), ...lines, ''].join('\n'), await readFile(new URL('./votes.csv', import.meta.url), 'utf8'));
console.log(JSON.stringify({ rawPairs: rawCount, excludedPriorRows: oldCount, uniquePairs: kept.size,
  judgeReplays: 2 * rawCount }));
