import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compareCandidatePairs } from '../../compare-candidate-pairs.mjs';

const { originals, edits, programs } = JSON.parse(readFileSync(0, 'utf8'));
const sha = content => createHash('sha256').update(content).digest('hex');
const key = files => files.map(file => sha(file.content)).join('');
const digests = Object.fromEntries(originals.map(file => [file.path, sha(file.content)]));
const lead = programs.lead.checks;
const required = Object.keys(lead).filter(name => lead[name]);
const missing = Object.keys(lead).filter(name => name.startsWith('adapter_probe/') && !lead[name]);
assert.equal(required.length, 39);
assert.equal(missing.length, 3);
const observations = new Map(Object.values(programs).map(row => [row.key, row.checks]));
const result = await compareCandidatePairs({
  options: { task: { editPaths: originals.map(file => file.path) }, originals, expectedDigests: digests,
    invoke: ({ id, maxCostMicros }) => ({ edits: edits[id], costMicros: maxCostMicros }) },
  models: [
    { id: 'lead', model: 'openai/gpt-6.3-astra', maxCostMicros: 13080 },
    { id: 'same', model: 'openai/gpt-6.3-astra', maxCostMicros: 11560 },
    { id: 'cross', model: 'deepseek/deepseek-v4-pro', maxCostMicros: 2660 },
  ],
  verifyChecks: files => {
    const checks = observations.get(key(files));
    assert.ok(checks, 'materialized program has no measured probe outcomes');
    return { ...Object.fromEntries(required.map(name => [name, checks[name]])),
      additionalAdapter: missing.some(name => checks[name]) };
  },
  checkSelected: files => assert.equal(key(files), programs.lead_same.key),
});
console.log(JSON.stringify(result));
