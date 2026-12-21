import assert from 'node:assert/strict';
import { text } from 'node:stream/consumers';
import { createChartReader, fitChartFieldProfile } from '../../../../scripts/fusion-chart-reader.mjs';

// Exercise dispatch with a local transport. Apply the archived grade only after the caller returns.
const { models, rows } = JSON.parse(await text(process.stdin));
const calls = Object.fromEntries(models.map(model => [model, 0]));
let correct = 0;
for (let fold = 0; fold < 5; fold++) {
  const profile = fitChartFieldProfile(models, rows.filter(row => row.fold !== fold));
  const readers = new Map();
  for (const row of rows) {
    if (row.fold !== fold) continue;
    if (!readers.has(row.figure)) {
      const imageUrl = `https://example.org/figures/${row.figure}.jpg`;
      readers.set(row.figure, createChartReader({ ...profile, imageUrl, complete: async body => {
        assert.ok(Object.hasOwn(calls, body.model));
        calls[body.model]++;
        return body.model;
      } }));
    }
    const model = await readers.get(row.figure)(`Read chart field ${row.field}.`, { field: row.field });
    correct += row.scores[model];
  }
}
assert.equal(rows.length, 3990);
assert.equal(correct, 3447);
assert.deepEqual(calls, { 'Claude-3-5-Sonnet': 2249, 'GPT-4o': 1456, 'Gemini-1-5-Pro': 285 });
console.log(JSON.stringify({ questions: rows.length, correct, calls }));
