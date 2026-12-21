import {readFileSync} from 'node:fs';
import {runPublicCheckCascade} from '../../../../scripts/fusion-verified-workflow.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const choices = {};
for (const {id, anchor, peers} of rows) {
  const routes = Object.fromEntries(Object.keys(peers).map(arm => [arm, [arm]]));
  routes.repairThenLlama = ['repair', 'blindLlama'];
  routes.repairThenQwen = ['repair', 'blindQwen'];
  choices[id] = {};
  for (const [name, models] of Object.entries(routes)) {
    const result = await runPublicCheckCascade({
      artifact: 'anchor', models,
      verify: ({artifact}) => ({firstCase: artifact === 'anchor' ? anchor : peers[artifact].public}),
      invoke: ({model}) => {
        const candidate = peers[model];
        if (candidate === null) throw new Error('missing triggered candidate');
        return {artifact: candidate.available ? model : null, costMicros: null};
      },
    });
    choices[id][name] = {reads: result.steps.map(s => s.model), choice: result.artifact};
  }
}
console.log(JSON.stringify(choices));
