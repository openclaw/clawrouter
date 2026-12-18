'use strict';

function mergeCase(api, {entry, kind, custom}) {
  class Box { constructor() { this.data = 2; } }
  const source = {box: new Box(), plain: {data: 2}, array: [2], date: new Date(0), regexp: /x/, text: 'x'}[kind];
  if (entry === 'classify') return String(api.isMergeableObject(source));
  const options = {};
  if (custom) options.isMergeableObject = value => api.isMergeableObject(value) && !(value instanceof Box);
  if (entry === 'all' || entry === 'clone') options.all = true;
  const merge = api(options);
  const prior = {oldFlag: 1};
  let out;
  if (entry === 'top') out = merge(prior, source);
  if (entry === 'nested' || entry === 'all') out = merge({slot: prior}, {slot: source}).slot;
  if (entry === 'array') out = merge([], [source])[0];
  if (entry === 'clone') out = merge({slot: source}).slot;
  if (out === source) return 'same';
  if (out?.oldFlag === 1 && out?.data === 2) return 'both';
  if (out?.data === 2 || (Array.isArray(out) && out[0] === 2)) return 'copy';
  return 'other';
}

function observe(api, task, row) {
  try {
    const value = task === 'merge' ? mergeCase(api, row) : row.indirect
      ? api(null, [row.format, ...row.values]) : api(row.format, row.values);
    return {value};
  } catch (err) {
    return {error: err?.name || 'Error'};
  }
}
module.exports = {observe};

if (require.main === module) {
  const fs = require('node:fs');
  const {task, cases} = JSON.parse(fs.readFileSync(0, 'utf8'));
  const api = require(require('node:path').resolve(process.argv[2], 'index.js'));
  console.log(JSON.stringify(cases.map(row => observe(api, task, row))));
}
