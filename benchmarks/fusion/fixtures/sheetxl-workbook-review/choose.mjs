import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { native, nativeBatch } from '../live-metric-plans/native-batch.mjs';

const [mode, root, output] = process.argv.slice(2);
assert.ok(['acquire','score'].includes(mode));
const raw = await readFile(path.join(root,'packet.json'));
const packet = createHash('sha256').update(raw).digest('hex');
assert.equal(packet, '26c25dca4dc4c098b790a8730bf6c313c31d9e6bc214ed459f4ae64ff278f3fd');
const {choices, ...facts} = JSON.parse(raw);
const options = ['A', 'B', 'insufficient'];
const schema = { type: 'object', properties: { choice: { type: 'string', enum: options } },
  required: ['choice'], additionalProperties: false };
const queue = Object.entries(models).flatMap(([name, model]) => [0,1].map(first => {
  const messages = [{role:'system',content:'Compare two candidate workbooks for the original spreadsheet instruction. Both use the same monthly reporting dates and count from the hire date. Pick the better interpretation given the supplied evidence. Use insufficient if both choices are equally consistent with the request.'},
    {role:'user',content:JSON.stringify({...facts, A:choices[first], B:choices[1-first]})}];
  return {name, id:'59129', stage:'choice-'+first, first, request:native(model,{messages,response_format:{json_schema:{schema}}},32)};
}));
const result = await nativeBatch(mode, path.join(root,'choices'), queue, 4);
if (result) {
  const rows = result.records.map((r,i) => {
    let choice;
    try { choice = JSON.parse(r.text); } catch { choice = null; }
    const valid = r.done === 'stop' && choice && Object.keys(choice).length === 1 && options.includes(choice.choice);
    const label = valid ? choice.choice : 'unavailable';
    const first = queue[i].first;
    const index = label === 'A' ? first : label === 'B' ? 1-first : null;
    return { model:queue[i].name, first, request:r.key, input:r.input, output:r.output, finish:r.done,
      choice:label, pick:index === null ? label : ['original','alternative'][index] };
  });
  const selected = rows.every(r => r.pick === 'alternative') ? 'alternative' : 'original';
  await writeFile(output,JSON.stringify({packet,receipts:result.sealed,rows,selected},null,2)+'\n',{flag:'wx'});
}
