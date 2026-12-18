'use strict';

const assert = require('node:assert/strict');

class Item {
  constructor(n) { this.n = n; }
}
const factories = {
  record: n => ({left: n}),
  array: n => [n],
  buffer: n => Buffer.from([n]),
  item: n => new Item(n),
  number: n => n,
};

function observe(makeMerge, types, depth, policy) {
  const inputs = types.map((type, i) => factories[type](i + 1));
  const marker = {cloned: true};
  const calls = [];
  function describe(value) {
    if (value === null || typeof value !== 'object') return [typeof value, value];
    const identity = value === marker ? 'marker' : inputs.indexOf(value);
    const fields = Object.keys(value).sort().map(key => [key, describe(value[key])]);
    return [value.constructor?.name, identity, fields];
  }
  const wrap = value => depth === 1 ? {data: value} : {inner: {data: value}};
  try {
    const merge = makeMerge({
      all: true,
      cloneProtoObject(value) {
        calls.push(describe(value));
        return policy === 'identity' ? value : marker;
      },
    });
    return {result: describe(merge(...inputs.map(wrap))), calls};
  } catch (error) {
    return {error: error.name, calls};
  }
}

const reference = require(process.argv[2]);
const candidate = require(process.argv[3]);
const paired = {values: '', both: ''};
const types = Object.keys(factories);
for (const left of types) for (const middle of types) for (const right of types) {
  for (const depth of [1, 2]) for (const policy of ['identity', 'replace']) {
    const args = [[left, middle, right], depth, policy];
    const expected = observe(reference, ...args);
    const actual = observe(candidate, ...args);
    assert.ok(!expected.error, 'upstream control threw');
    const value = !actual.error && JSON.stringify(actual.result) === JSON.stringify(expected.result);
    const trace = JSON.stringify(actual.calls) === JSON.stringify(expected.calls);
    paired.values += Number(value);
    paired.both += Number(value && trace);
  }
}
console.log(JSON.stringify(paired));
