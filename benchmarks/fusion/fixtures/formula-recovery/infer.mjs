import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { native, nativeBatch } from '../live-metric-plans/native-batch.mjs';

const [mode, folder, cohort = 'pilot'] = process.argv.slice(2);
const cohorts = JSON.parse(await readFile(new URL('./cohorts.json', import.meta.url), 'utf8'));
assert.ok(Object.hasOwn(cohorts, cohort));
const expected = cohorts[cohort];
assert.ok(['acquire', 'score'].includes(mode));
const raw = await readFile(join(folder, 'visible.json'));
assert.equal(createHash('sha256').update(raw).digest('hex'), expected.visible);
const cases = JSON.parse(raw);
assert.equal(cases.length, expected.requests ?? expected.cases);
if (cases.length === 0) {
  const existing = await stat(join(folder, 'calls')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  assert.equal(existing, null, 'reconcile existing run before reporting zero requests');
  if (mode === 'score') process.stdout.write(JSON.stringify({ seal: null, rows: [] }));
  else console.log('No requests in frozen queue');
  process.exit(0);
}
const schema = { type: 'object', properties: { formula: { type: 'string' } },
  required: ['formula'], additionalProperties: false };
const instruction = 'Recover a reusable spreadsheet formula from three value-only example rows. Each example gives named numeric fields and the computed value as decimal strings. Infer one scalar expression that will work on further rows. Use field letters without row numbers, numeric literals, parentheses, + - * /, or SUM, AVERAGE, MIN, MAX, ROUND, ABS functions. Decimal point is a period. Output a JSON object with the formula string, or ABSTAIN if you cannot infer a plausible rule. Do not fit a polynomial to the examples or list row-specific constants.';
const arms = [
  { stage: 'primary', name: 'qwen', seed: 20261221 },
  { stage: 'retry', name: 'qwen', seed: 20261222 },
  { stage: 'peer', name: 'llama', seed: 20261221 },
];
const requestedStages = expected.stages ?? (expected.primary_only ? ['primary'] : null);
const stages = expected.repair_only
  ? [{ stage: 'repair', name: 'llama', seed: 20261223 }]
  : arms.filter(arm => requestedStages === null || requestedStages.includes(arm.stage));
if (requestedStages) assert.deepEqual(stages.map(arm => arm.stage), requestedStages);
const systemMessage = expected.repair_only
  ? instruction.replace('three value-only', 'the supplied value-only')
  : instruction;
const queue = stages.flatMap(({ stage, name, seed }) => cases.map(({ id, packet }) => {
  const messages = [{ role: 'system', content: systemMessage }, { role: 'user', content: JSON.stringify(packet) }];
  const request = native(models[name], { messages, response_format: { json_schema: { schema } } }, 96);
  Object.assign(request.options, { temperature: 0.4, seed });
  return { stage, name, id, request };
}));
const result = await nativeBatch(mode, join(folder, 'calls'), queue, cases.length * stages.length);
if (result) {
  const rows = result.records.map((r, i) => {
    const { id, stage, name, request } = queue[i];
    assert.ok(r.output <= request.options.num_predict && r.input + request.options.num_predict <= request.options.num_ctx);
    let formula = null;
    if (r.done === 'stop') {
      try {
        const reply = JSON.parse(r.text);
        if (reply && Object.keys(reply).length === 1 && typeof reply.formula === 'string') formula = reply.formula;
      } catch { /* malformed replies stay unavailable */ }
    }
    return { id, stage, name, formula, request: r.key, input: r.input, output: r.output, finish: r.done };
  });
  process.stdout.write(JSON.stringify({ seal: result.sealed, rows }));
}
