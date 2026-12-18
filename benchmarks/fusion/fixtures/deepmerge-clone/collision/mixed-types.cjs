'use strict';
const assert = require('node:assert/strict');

class Item {
  constructor(value) { this.value = value; }
}

const values = {
  null: () => null, number: n => n, record: n => ({field: n}), array: n => [n],
  buffer: n => Buffer.from([n]), bytes: n => new Uint8Array([n]),
  map: n => new Map([['field', n]]), item: n => new Item(n), date: n => new Date(n),
  regexp: n => new RegExp('v' + n, 'i'),
};

function observe(make, left, right, hook, depth) {
  const a = values[left](3), b = values[right](8), marker = {copied: true}, calls = [];
  function describe(value) {
    if (value === null || typeof value !== 'object') return [typeof value, value];
    const identity = value === a ? 'left' : value === b ? 'right' : value === marker ? 'marker' : null;
    let contents;
    if (value instanceof Date) contents = value.valueOf();
    else if (value instanceof RegExp) contents = [value.source, value.flags];
    else if (value instanceof Map) contents = [...value.entries()];
    else contents = Object.keys(value).sort().map(key => [key, describe(value[key])]);
    return [value.constructor?.name ?? 'object', identity, contents];
  }
  const options = hook === 'absent' ? {} : {cloneProtoObject(value) {
    calls.push(describe(value));
    return hook === 'identity' ? value : marker;
  }};
  const wrap = value => depth === 1 ? {data: value} : {inner: {data: value}};
  try {
    return {result: describe(make(options)(wrap(a), wrap(b))), calls};
  } catch (error) {
    return {error: error.name, calls};
  }
}

const reference = require(process.argv[2]);
let candidate;
try { candidate = require(process.argv[3]); } catch (error) {
  console.log(JSON.stringify({loadError: error.name}));
  process.exit(0);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const counts = {total: 0, valuesPassed: 0, tracePassed: 0, bothPassed: 0, byHook: {}, example: null};
for (const left of Object.keys(values)) for (const right of Object.keys(values)) {
  for (const hook of ['absent', 'identity', 'replace']) for (const depth of [1, 2]) {
    const expected = observe(reference, left, right, hook, depth);
    const actual = observe(candidate, left, right, hook, depth);
    assert.ok(!expected.error, 'upstream control threw');
    const output = !actual.error && same(expected.result, actual.result);
    const trace = same(expected.calls, actual.calls);
    counts.total++;
    counts.valuesPassed += output;
    counts.tracePassed += trace;
    counts.bothPassed += output && trace;
    const group = counts.byHook[hook] ??= {total: 0, values: 0, both: 0};
    group.total++;
    group.values += output;
    group.both += output && trace;
    if (!output && !counts.example) counts.example = {left, right, hook, depth};
  }
}
console.log(JSON.stringify(counts));
