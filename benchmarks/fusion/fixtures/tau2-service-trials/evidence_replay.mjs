import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCorroborated } from '../../../../scripts/fusion-corroborated-reader.mjs';

const answers = [];
for (const values of JSON.parse(readFileSync(0, 'utf8'))) {
  const pair = {};
  for (const policy of ['corroborated', 'hybrid', 'same_calls']) {
    const called = [];
    const { source, value, observations } = await readCorroborated({
      readers: values.map((v, i) => () => { called.push(i); return v; }),
      keyOf: v => v.proposal,
      scoreUnmatched: policy === 'corroborated' ? undefined : v => v.score,
      keepOnProbeAbstention: policy === 'same_calls',
    });
    assert.equal(value, values[source]);
    assert.deepEqual(observations.map(o => o.source), called);
    pair[policy] = { source, digest: value.digest, called };
  }
  assert.deepEqual(pair.same_calls.called, pair.corroborated.called);
  answers.push(pair);
}
process.stdout.write(JSON.stringify(answers));
