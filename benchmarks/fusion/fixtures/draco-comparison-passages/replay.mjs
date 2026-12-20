import { readFileSync } from 'node:fs';
import { selectComparisonPassages } from '../../../../scripts/fusion-comparison-passages.mjs';

const data = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url), 'utf8'));
const results = {};
for (const [task, { subjects, rankings, passageSubjects }] of Object.entries(data.cases)) {
  for (const peer of ['B', 'C']) {
    results[`${task}-A${peer}`] = selectComparisonPassages({
      subjects, rankings: [rankings.A, rankings[peer]], passageSubjects, limit: 6,
    });
  }
}
console.log(JSON.stringify(results, null, 2));
