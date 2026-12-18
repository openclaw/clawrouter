// Run with: node intersection.cjs /path/to/node-semver
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const semver = require(path.resolve(process.argv[2] || process.cwd()));
const { Comparator, intersects, satisfies } = semver;
const enabled = { includePrerelease: true };
const disabled = { includePrerelease: false };

for (const [name, left, right, options, expected] of [
  ['empty stable range', '<0.0.0', '0.x', disabled, false],
  ['empty prerelease range', '<0.0.0-0', '0.x', enabled, false],
  ['disjoint stable ranges', '<1.0.0', '1.0.0', disabled, false],
  ['prerelease overlap', '<0.0.0', '0.x', enabled, true],
  ['stable overlap', '^1.0.0', '1.x', disabled, true],
]) {
  test(name, () => assert.equal(intersects(left, right, options), expected));
}

const range = '>=0.0.0-alpha <0.0.0';
test('prerelease witness belongs to the range', () => {
  assert.equal(satisfies('0.0.0-beta', range), true);
});
test('range containing the witness intersects itself', () => {
  assert.equal(intersects(range, range), true);
});
test('explicit prerelease witness belongs to both ranges', () => {
  assert.equal(satisfies('0.0.0-0', '<0.0.0', enabled), true);
  assert.equal(satisfies('0.0.0-0', '*', enabled), true);
});

for (const [left, right] of [['<0.0.0', '*'], ['*', '<0.0.0']]) {
  test(`explicit options for strings ${left} and ${right}`, () => {
    assert.equal(intersects(left, right, enabled), true);
  });
  test(`explicit options for comparators ${left} and ${right}`, () => {
    // Comparator spells the wildcard as the empty string.
    const make = value => new Comparator(value === '*' ? '' : value);
    assert.equal(intersects(make(left), make(right), enabled), true);
  });
}

test('constructor options preserve intersection symmetry', () => {
  const bound = new Comparator('<0.0.0', enabled);
  const any = new Comparator('');
  const forward = bound.intersects(any);
  assert.equal(typeof forward, 'boolean');
  assert.equal(forward, any.intersects(bound));
});
