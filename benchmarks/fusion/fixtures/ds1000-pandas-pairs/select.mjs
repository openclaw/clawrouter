import { readFileSync } from 'node:fs';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const selected = {};
for (const [id, publicCase] of Object.entries(rows)) {
  selected[id] = {};
  for (const [anchor, peer] of [['4o', 'turbo'], ['turbo', '4o']]) {
    const reads = [anchor];
    const result = await runPublicCheckCascade({
      artifact: anchor, models: [peer],
      invoke({ model }) {
        reads.push(model);
        return { artifact: model, costMicros: null };
      },
      verify: ({ artifact }) => ({ 'upstream-case-1': publicCase[artifact] }),
    });
    selected[id][anchor] = { choice: result.artifact, reads };
  }
}
console.log(JSON.stringify(selected));
