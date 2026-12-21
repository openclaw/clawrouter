import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readCorroborated } from '../../../../scripts/fusion-corroborated-reader.mjs';

function counters() {
  return { calls: 0, turns: 0, input: 0, output: 0, pricedAgentSubtotal: 0, unpriced: 0, userCost: 0 };
}

async function measure(rows, policy) {
  const totals = counters();
  const perSource = Array.from({ length: 3 }, counters);
  for (const { keys, digests, expectedDigest, usage } of rows) {
    const [a, b, c] = keys;
    const reference = b !== null && b === c && a !== b ? 1 : 0;
    let queried;
    if (policy === 'full') {
      queried = [0, 1, 2];
    } else if (policy === 'legacy') {
      queried = a !== null && a === b ? [0, 1] : [0, 1, 2];
    } else {
      queried = [];
      const values = keys.map((key, source) => ({ key, source, digest: digests[source] }));
      const readers = values.map((v, i) => () => { queried.push(i); return v; });
      const result = await readCorroborated({ readers, keyOf: v => v.key, firstPeer: policy });
      assert.equal(result.source, reference);
      assert.equal(result.value, values[reference]);
      assert.match(expectedDigest, /^[a-f0-9]{64}$/);
      assert.equal(result.value.digest, expectedDigest);
      assert.deepEqual(queried, result.observations.map(o => o.source));
    }
    for (const i of queried) {
      const u = usage[i];
      for (const dest of [totals, perSource[i]]) {
        dest.calls++;
        for (const k of ['turns', 'input', 'output', 'userCost']) dest[k] += u[k];
        if (u.agentCost === null) dest.unpriced++;
        else dest.pricedAgentSubtotal += u.agentCost;
      }
    }
  }
  for (const dest of [totals, ...perSource]) dest.agentCost = dest.unpriced ? null : dest.pricedAgentSubtotal;
  return { ...totals, perSource };
}

async function study({ models, calibration, held }) {
  const tokenCounts = [];
  for (const peer of [1, 2]) {
    const u = await measure(calibration, peer);
    tokenCounts.push(u.input + u.output);
  }
  const firstPeer = tokenCounts[0] <= tokenCounts[1] ? 1 : 2;
  const policies = {};
  for (const policy of ['full', 'legacy', 1, 2]) policies[policy] = await measure(held, policy);
  if (new Set(models).size === 1) {
    assert.equal(tokenCounts[0], tokenCounts[1]);
    for (const k of ['calls', 'turns', 'input', 'output', 'unpriced']) {
      assert.equal(policies[1][k], policies[2][k]);
    }
  }
  return { models, firstPeer, calibrationTokens: tokenCounts, decisions: held.length, policies };
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const output = {};
for (const [release, domains] of Object.entries(input)) {
  output[release] = {};
  for (const [domain, panel] of Object.entries(domains)) output[release][domain] = await study(panel);
}
process.stdout.write(JSON.stringify(output, null, 2) + '\n');
