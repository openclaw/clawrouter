import { readFileSync } from 'node:fs';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

const { candidates, count } = JSON.parse(readFileSync(0, 'utf8'));
const result = {};
for (const first of ['llama', 'qwen']) {
  for (const second of [null, 'llama', 'qwen']) {
    const families = second ? [first, second] : [first];
    const calls = [];
    const run = await runPublicCheckCascade({
      artifact: 'parent',
      models: families,
      invoke({ attempt, model }) {
        const label = [attempt === 1 ? 'first' : 'second', model].join('/');
        const row = candidates[label];
        calls.push(label);
        return { artifact: row.available ? label : null, costMicros: 0 };
      },
      verify({ artifact }) {
        return Object.fromEntries(candidates[artifact].public.slice(0, count).map((v, i) => ['probe-' + i, v]));
      },
    });
    result[families.join('/')] = { selected: run.artifact, calls };
  }
}
console.log(JSON.stringify(result));
