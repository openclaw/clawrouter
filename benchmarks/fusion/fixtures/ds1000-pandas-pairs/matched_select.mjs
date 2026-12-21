import {readFileSync} from 'node:fs';
import {runPublicCheckCascade} from '../../../../scripts/fusion-verified-workflow.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const result = {};
for (const [id, options] of Object.entries(rows)) {
  result[id] = {};
  for (const family of ['qwen', 'llama']) {
    for (const second of ['qwen', 'llama']) {
      const anchor = family + '/first', retry = second + '/second', reads = [anchor];
      const selection = await runPublicCheckCascade({
        artifact: anchor, models: [second],
        invoke() {
          reads.push(retry);
          return {artifact: options[retry].available ? retry : null, costMicros: null};
        },
        verify: ({artifact}) => ({'upstream-case-1': options[artifact].public}),
      });
      result[id][family + '/' + second] = {choice: selection.artifact, reads};
    }
  }
}
console.log(JSON.stringify(result));
