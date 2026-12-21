import { readFileSync } from 'node:fs';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

// The grading process passes only these public checks and response availability.
const tasks = JSON.parse(readFileSync(0, 'utf8'));
const result = {};
for (const [task, rows] of Object.entries(tasks)) {
  const policies = {};
  for (const first of ['llama', 'qwen']) {
    for (const second of [null, 'llama', 'qwen']) {
      for (const view of second ? ['repeat', 'trace'] : ['first']) {
        const labels = ['first/' + first];
        if (second) labels.push(view + '/' + second);
        const calls = [];
        const replay = await runPublicCheckCascade({
          artifact: 'parent', models: second ? [first, second] : [first], reportCheckChanges: true,
          invoke({ attempt, artifact }) {
            if (artifact !== 'parent') throw new Error('retry requires original method');
            const label = labels[attempt - 1];
            calls.push(label);
            return { artifact: rows[label].available ? label : null, costMicros: 0 };
          },
          verify: ({ artifact }) => rows[artifact].checks,
        });
        const name = second ? [first, view, second].join('/') : first;
        policies[name] = { labels, calls, selected: replay.artifact, steps: replay.steps };
      }
    }
  }
  result[task] = policies;
}
console.log(JSON.stringify(result));
