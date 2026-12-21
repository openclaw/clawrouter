import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { native, nativeBatch } from '../live-metric-plans/native-batch.mjs';

const [mode, folder, experiment = 'selection'] = process.argv.slice(2);
assert.ok(['selection', 'presentation'].includes(experiment));
assert.ok(['acquire', 'score'].includes(mode));
const pins = JSON.parse(await readFile(new URL('./pins.json', import.meta.url), 'utf8'));
const raw = await readFile(join(folder, 'visible.json'));
assert.equal(createHash('sha256').update(raw).digest('hex'), pins.visible);
const cases = JSON.parse(raw);
assert.equal(cases.length, pins.cases);

const instruction = 'Infer the text formatting rule from the input-output examples. Each input is an ordered array of text fields. Apply the same rule to every query, preserving exact case, spacing and punctuation. Return a JSON object with one key, values, containing one string per query in the given order.';
const selectionArms = [
  ['qwen', 'limited', 'primary', 20261221],
  ['qwen', 'limited', 'retry', 20261222],
  ['qwen', 'all_labels', 'qwen_full', 20261221],
  ['llama', 'limited', 'peer', 20261221],
  ['llama', 'all_labels', 'llama_full', 20261221],
];

const presentationArms = [
  ['qwen', 'limited_final', 'limited_final', 20261221],
  ['qwen', 'all_mixed', 'all_mixed', 20261221],
];

function viewOf(task, view) {
  if (view === 'limited_final') return { examples: task.limited.examples, queries: task.all_labels.queries };
  if (view === 'all_mixed') return { examples: task.all_labels.examples, queries: task.limited.queries };
  return task[view];
}

function requestFor(name, seed, packet) {
  const count = packet.queries.length;
  const schema = {
    type: 'object',
    properties: { values: { type: 'array', items: { type: 'string' }, minItems: count, maxItems: count } },
    required: ['values'],
    additionalProperties: false,
  };
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify(packet) },
  ];
  const request = native(models[name], { messages, response_format: { json_schema: { schema } } }, 144);
  Object.assign(request.options, { temperature: 0.4, seed });
  return request;
}

function readValues(record, count) {
  if (record.done !== 'stop') return null;
  let reply;
  try {
    reply = JSON.parse(record.text);
  } catch {
    return null;
  }
  if (!reply || Object.keys(reply).length !== 1 || !Array.isArray(reply.values)) return null;
  if (reply.values.length !== count || !reply.values.every(value => typeof value === 'string')) return null;
  return reply.values;
}

const arms = experiment === 'selection' ? selectionArms : presentationArms;
const queue = arms.flatMap(([name, view, stage, seed]) => cases.map(task => {
  const packet = viewOf(task, view);
  return { id: task.id, stage, name, count: packet.queries.length, request: requestFor(name, seed, packet) };
}));
const destination = experiment === 'selection' ? 'calls' : 'presentation-calls';
const result = await nativeBatch(mode, join(folder, destination), queue, arms.length * cases.length);
if (result) {
  const rows = result.records.map((record, index) => {
    const { id, name, stage, count } = queue[index];
    return {
      id, name, stage, values: readValues(record, count),
      input: record.input, output: record.output, finish: record.done,
    };
  });
  process.stdout.write(JSON.stringify({ seal: result.sealed, rows }));
}
