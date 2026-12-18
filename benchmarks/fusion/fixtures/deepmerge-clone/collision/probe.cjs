'use strict';
const make = require(require('node:path').resolve(process.argv[2], 'index.js'));
const mode = process.argv[3];
function probe(left, right, key, depth, policy, all) {
  const a = Buffer.from(left), b = Buffer.from(right), marker = {copied: true}, seen = [];
  const merge = make({symbols: typeof key === 'symbol', all, cloneProtoObject(value) {
    seen.push(value);
    return policy === 'identity' ? value : marker;
  }});
  const wrap = value => depth === 1 ? {[key]: value} : {entry: {[key]: value}};
  const target = wrap(a), source = wrap(b);
  const result = merge(target, source);
  const field = depth === 1 ? result[key] : result.entry[key];
  return seen.length === 1 && seen[0] === b && field === (policy === 'identity' ? b : marker)
    && result !== target && result !== source && (depth === 1 || (result.entry !== target.entry && result.entry !== source.entry));
}
if (mode === 'public') {
  console.log(JSON.stringify({passed: probe([1], [2], 'data', 1, 'identity', false), total: 1}));
} else if (mode === 'matrix') {
  let total = 0, passed = 0;
  for (const [left,right] of [[[], [2,4,9]], [[9,4], []], [[7,3,1], [4,1]], [[6], [8,3,2,9]]]) {
    for (const key of ['payload', Symbol('payload')]) for (const depth of [1, 2]) {
      for (const policy of ['identity', 'replace']) for (const all of [false, true]) {
        total++;
        try { if (probe(left, right, key, depth, policy, all)) passed++; } catch {}
      }
    }
  }
  console.log(JSON.stringify({passed, total}));
} else { throw Error('unknown collision mode'); }
