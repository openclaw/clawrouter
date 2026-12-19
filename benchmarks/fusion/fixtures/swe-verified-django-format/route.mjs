import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runNativeCascade } from '../../../../scripts/fusion-native-cascade.mjs';

const [folder, receipts, draft, fallback, gate = 'public'] = process.argv.slice(2);
const models = { mini: 'openai/gpt-5-mini', opus: 'anthropic/claude-opus-4.6', gpt: 'openai/gpt-5.2-high' };
assert.ok(folder && receipts && Object.hasOwn(models, draft) && Object.hasOwn(models, fallback) && draft !== fallback);
assert.ok(['public', 'suite', 'properties', 'combined'].includes(gate));
const inputs = JSON.parse(await readFile(new URL('inputs.json', import.meta.url), 'utf8'));
const observations = JSON.parse(await readFile(receipts, 'utf8'));
const trace = [];
const predictions = [];

for (const [id, pin] of Object.entries(inputs)) {
  const attempts = [];
  // One verdict for each named consumer probe, and one for each requested extra gate.
  const extra = { public: 0, suite: 1, properties: 1, combined: 2 }[gate];
  const expectedTests = Object.values(pin.probes).reduce((n, group) => n + Object.keys(group).length, extra);
  const result = await runNativeCascade({
    draftModel: models[draft], fallbackModel: models[fallback], expectedTests,
    invokeAndVerify: async ({ phase }) => {
      const model = phase === 'initial' ? draft : fallback;
      attempts.push(model);
      const row = observations[id][model];
      const patch = await readFile(join(folder, id + '.' + model + '.diff'));
      const digest = createHash('sha256').update(patch).digest('hex');
      assert.equal(digest, pin.patches[model], 'incorrect patch');
      assert.equal(digest, row.patchSha256, 'receipt belongs to a different patch');
      const checks = [];
      for (const group of ['target', 'control']) {
        assert.deepEqual(Object.keys(row[group]).sort(), Object.keys(pin.probes[group]).sort());
        checks.push(...Object.values(row[group]).map(value => value === 'pass'));
      }
      if (gate === 'suite' || gate === 'combined') {
        const passed = gate === 'suite' ? row.originalSuite : row.correctedSuite;
        assert.equal(typeof passed, 'boolean');
        checks.push(passed);
      }
      if (gate === 'properties' || gate === 'combined') {
        assert.ok(Number.isInteger(row.propertiesPassed) && row.propertiesPassed >= 0 && row.propertiesPassed <= pin.properties);
        checks.push(row.propertiesPassed === pin.properties);
      }
      return {
        artifact: { patch: new TextDecoder('utf-8', { fatal: true }).decode(patch) }, costMicros: 0,
        tests: { valid: true, passed: checks.every(Boolean), assertions: checks.length },
      };
    },
  });
  trace.push({ id, attempts, selected: result.passed ? attempts.at(-1) : null });
  predictions.push({ instance_id: id, model_name_or_path: [draft, fallback, gate].join('-'),
    model_patch: result.passed ? result.artifact.patch : '' });
}
process.stderr.write(JSON.stringify(trace) + '\n');
process.stdout.write(predictions.map(row => JSON.stringify(row)).join('\n') + '\n');
