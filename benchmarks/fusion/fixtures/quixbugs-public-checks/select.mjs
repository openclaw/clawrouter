import { readFileSync } from 'node:fs';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const policies = {};
for (const first of ['llama', 'qwen']) {
  for (const second of [null, 'llama', 'qwen']) {
    for (const mode of second === null ? ['blind'] : ['blind', 'feedback']) {
      const name = second === null ? first : [first, mode, second].join('/');
      const labels = ['first/' + first];
      if (second) labels.push(mode === 'blind' ? 'second/' + second : 'feedback/' + first + '/' + second);
      const calls = [];
      const result = await runPublicCheckCascade({
        artifact: 'parent', models: second ? [first, second] : [first],
        invoke({ attempt, artifact }) {
          if (artifact !== 'parent') throw new Error('unexpected parent');
          const label = labels[attempt - 1];
          const candidate = rows[label];
          if (!candidate) throw new Error('missing dispatched candidate ' + label);
          calls.push(label);
          return { artifact: candidate.available ? label : null, costMicros: 0 };
        },
        verify: ({ artifact }) => rows[artifact].checks,
      });
      policies[name] = { selected: result.artifact, calls };
    }
  }
}
console.log(JSON.stringify(policies));
