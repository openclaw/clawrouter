import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNativeCascade } from '../../../../scripts/fusion-native-cascade.mjs';

const [folder, draft, fallback, python39 = 'python3.9', driver = 'python3.12'] = process.argv.slice(2);
const models = { mini: 'openai/gpt-5-mini', opus: 'anthropic/claude-opus-4.6', gpt: 'openai/gpt-5.2-high' };
assert.ok(folder && Object.hasOwn(models, draft) && Object.hasOwn(models, fallback) && draft !== fallback);
const pins = JSON.parse(readFileSync(new URL('inputs.json', import.meta.url)));
const observer = fileURLToPath(new URL('observe.py', import.meta.url));

function observe(issue, model) {
  return JSON.parse(execFileSync(driver, ['-B', observer, resolve(folder), issue, model, python39],
    { encoding: 'utf8', timeout: 180_000 }));
}

const predictions = [];
const traces = [];
for (const [issue, pin] of Object.entries(pins)) {
  const parent = observe(issue, 'parent');
  const expectedTests = pin.probes.target + pin.probes.control;
  const attempts = [];
  const result = await runNativeCascade({
    draftModel: models[draft], fallbackModel: models[fallback], expectedTests,
    invokeAndVerify: async ({ phase }) => {
      const model = phase === 'initial' ? draft : fallback;
      attempts.push(model);
      const patch = readFileSync(resolve(folder, issue + '.' + model + '.diff'));
      assert.equal(createHash('sha256').update(patch).digest('hex'), pin.patches[model]);
      const observed = observe(issue, model);
      for (const group of ['target', 'control']) {
        assert.deepEqual(Object.keys(observed[group]).sort(), Object.keys(parent[group]).sort());
      }
      const checks = [...Object.values(observed.target), ...Object.values(observed.control)];
      return {
        artifact: { patch: new TextDecoder('utf8', { fatal: true }).decode(patch) }, costMicros: 0,
        tests: { valid: true, passed: checks.every(v => v === 'pass'), assertions: checks.length },
      };
    },
  });
  traces.push({ id: issue, attempts, selected: result.passed ? attempts.at(-1) : null });
  predictions.push({ instance_id: issue, model_name_or_path: draft + '-then-' + fallback,
    model_patch: result.passed ? result.artifact.patch : '' });
}
process.stderr.write(JSON.stringify(traces) + '\n');
process.stdout.write(predictions.map(v => JSON.stringify(v)).join('\n') + '\n');
