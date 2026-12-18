const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const versions = ['0.0.0-0', '0.0.0-alpha', '0.0.0-alpha.0', '0.0.0-beta', '0.0.0',
  '0.0.1-0', '0.0.1', '1.0.0-rc.1', '1.0.0'];
const ranges = ['*', '0.x', '^1.0.0', '<0.0.0-0', '<=0.0.0-0', '<0.0.0', '<=0.0.0', '>0.0.0-0',
  '>=0.0.0-alpha <0.0.0', '>=0.0.0-beta <0.0.1', '>=0.0.1-0 <0.0.1', '>=1.0.0-rc.1 <1.0.0',
  '>=0.0.0-alpha <0.0.0 || ^1.0.0', ...versions];

function capture(call) {
  try {
    const result = call();
    return typeof result === 'boolean' ? result : { invalid: typeof result };
  } catch (error) {
    return { error: error?.name || 'Error' };
  }
}

function snapshot(checkout) {
  const { satisfies, intersects } = require(path.resolve(checkout));
  return { versions, ranges, data: [false, true].map(includePrerelease => {
    const options = { includePrerelease };
    return {
      includePrerelease,
      members: versions.map(v => ranges.map(r => capture(() => satisfies(v, r, options)))),
      intersections: ranges.map(a => ranges.map(b => capture(() => intersects(a, b, options)))),
    };
  }) };
}

function readSnapshot(file) {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(value.versions, versions);
  assert.deepEqual(value.ranges, ranges);
  assert.deepEqual(value.data.map(d => d.includePrerelease), [false, true]);
  for (const { members, intersections } of value.data) {
    assert.equal(members.length, versions.length);
    assert.equal(intersections.length, ranges.length);
    for (const row of [...members, ...intersections]) {
      assert.equal(row.length, ranges.length);
      assert(row.every(x => typeof x === 'boolean' || (x && Object.keys(x).length === 1
        && (typeof x.error === 'string' || typeof x.invalid === 'string'))), 'invalid snapshot cell');
    }
  }
  return value;
}

function compare(original, candidate) {
  const score = { exactChecks: 0, sharedChecks: 0, failed: 0, introduced: 0, fixed: 0, membershipDifferences: 0 };
  for (const [mode, parent] of original.data.entries()) {
    const result = candidate.data[mode];
    for (const [v, name] of versions.entries()) {
      assert(parent.members[v].every(x => typeof x === 'boolean'), 'missing reference membership');
      assert.equal(parent.members[v][ranges.indexOf(name)], true);
      for (const [i, member] of parent.members[v].entries()) {
        if (member !== result.members[v][i]) score.membershipDifferences++;
      }
    }
    for (const [i, a] of ranges.entries()) {
      for (const [j, b] of ranges.entries()) {
        const va = versions.indexOf(a), vb = versions.indexOf(b);
        let expected;
        if (va >= 0 || vb >= 0) {
          expected = va >= 0 ? parent.members[va][j] : parent.members[vb][i];
          score.exactChecks++;
        } else {
          if (!parent.members.some(row => row[i] && row[j])) continue;
          expected = true;
          score.sharedChecks++;
        }
        const oldFailure = parent.intersections[i][j] !== expected;
        const failure = result.intersections[i][j] !== expected;
        if (failure) score.failed++;
        if (failure && !oldFailure) score.introduced++;
        if (!failure && oldFailure) score.fixed++;
      }
    }
  }
  return score;
}

const [mode, ...args] = process.argv.slice(2);
let result;
if (mode === 'snapshot' && args.length === 1) result = snapshot(args[0]);
else if (mode === 'compare' && args.length === 2) result = compare(readSnapshot(args[0]), readSnapshot(args[1]));
else throw new Error('expected snapshot <checkout> or compare <parent.json> <candidate.json>');
console.log(JSON.stringify(result));
