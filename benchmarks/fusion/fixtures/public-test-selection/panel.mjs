import assert from 'node:assert/strict';

export const entries = ['top','nested','array','all','clone','classify'];
export const kinds = ['box','plain','array','date','regexp','text'];
const outputs = ['true','false','same','both','copy','other'];

export function qualify(task, proposals) {
  assert.ok(Array.isArray(proposals) && proposals.length <= 4);
  const seen = new Set(), result = [];
  for (const row of proposals) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    let test;
    if (task === 'merge') {
      const {entry, kind, custom, expected} = row;
      if (!entries.includes(entry) || !kinds.includes(kind) || typeof custom !== 'boolean' || !outputs.includes(expected)) continue;
      test = {entry, kind, custom, expected};
    } else {
      const {format, values, indirect, expected} = row;
      if (typeof format !== 'string' || !/^[%a-zA-Z0-9 :|.,_-]{1,40}$/.test(format) || typeof indirect !== 'boolean' ||
          typeof expected !== 'string' || expected.length > 160 || !Array.isArray(values) || values.length > 4 ||
          !values.every(v => v === null || typeof v === 'boolean' || Number.isSafeInteger(v) && Math.abs(v) <= 999 ||
            typeof v === 'string' && /^[a-zA-Z0-9 _-]{0,16}$/.test(v))) continue;
      test = {format, values, indirect, expected};
    }
    const {expected, ...input} = test;
    const id = JSON.stringify(input);
    if (!seen.has(id)) { seen.add(id); result.push(test); }
  }
  return result;
}

export function hiddenCases(task) {
  const cases = [];
  if (task === 'merge') {
    for (const entry of entries) for (const kind of kinds) for (const custom of [false,true]) cases.push({entry, kind, custom});
  } else {
    const tokens = ['%s','%d','%j','%o','%%','%q'];
    for (const a of tokens) for (const b of tokens) for (const sep of ['', ':']) {
      for (const values of [['x', 9], [2, false, 'tail'], [null], []]) {
        for (const indirect of [false,true]) cases.push({format: 'x' + a + sep + b + 'y', values, indirect});
      }
    }
  }
  return cases;
}
