import {readFileSync} from 'node:fs';
import {runPublicCheckCascade} from '../../../../scripts/fusion-verified-workflow.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const choices = {};
for (const {id, anchor, peers} of rows) {
  choices[id] = {};
  for (const [arm, candidate] of Object.entries(peers)) {
    const result = await runPublicCheckCascade({
      artifact: 'anchor', models: [arm],
      verify: ({artifact}) => ({firstCase: artifact === 'anchor' ? anchor : candidate.public}),
      invoke: () => {
        if (candidate === null) throw new Error('missing triggered candidate');
        return {artifact: candidate.available ? 'candidate' : null, costMicros: null};
      },
    });
    choices[id][arm] = {retry: result.steps.length === 1, replace: result.selectedAttempt === 1};
  }
}
console.log(JSON.stringify(choices));
