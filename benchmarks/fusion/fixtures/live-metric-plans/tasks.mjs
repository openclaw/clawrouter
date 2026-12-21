import assert from 'node:assert/strict';
import { cases, catalogRows } from '../live-draft-repair/cases.mjs';

export const columns = { hp:'horsepower', lb:'curb weight in pounds', mpg:'miles per US gallon', cu_in:'engine displacement in cubic inches', cyl:'number of cylinders' };
const transfer = [
  ['Rank by horsepower per US short ton of curb weight, most first.', r=>2000*r.hp/r.lb, -1],
  ['Which cars would use the least fuel on a 360-mile trip? Show the gallons needed, least first.', r=>360/r.mpg, 1],
  ['Which models deliver the most horsepower per 100 cubic inches of displacement? Show that figure, highest first.', r=>100*r.hp/r.cu_in, -1],
  ['Compare cubic inches of engine displacement per cylinder. The smallest value comes first.', r=>r.cu_in/r.cyl, 1],
];
export const unsupported = ['Rank by median auction price, highest first.', 'Rank by the sum of horsepower and curb weight, lowest first.'];

export async function taskSet(file) {
  const old = await cases(file), rows = await catalogRows(file);
  assert.ok(rows.length >= 224);
  const casesById = [], instructions = [];
  for (let id=0; id<32; id++) {
    const group=rows.slice(id*7,id*7+7);
    const instruction = id<16 ? old[id].request.split('\n')[1].split(' Compare before rounding.')[0] : transfer[id%4][0];
    const metric=(id<16 ? 0 : 4)+id%4;
    if (instructions[metric]) assert.equal(instructions[metric],instruction);
    else instructions[metric]=instruction;
    const request = id<16 ? old[id].request : [
      'Prepare a three-row vehicle shortlist for a spreadsheet import from the seven historical measurements below.',
      instruction+' Compare before rounding. Break exact ties by ascending row ID.',
      'Return exactly three lines as R000 | 12.3, replacing the example ID and value. Include one decimal place on every value and no other text.',
      'id\tname\thp\tlb\tmpg\tcu_in\tcyl', ...group.map(r=>[r.id,r.name,r.hp,r.lb,r.mpg,r.cu_in,r.cyl].join('\t')),
    ].join('\n');
    const [,value,direction]=transfer[id%4];
    const expected = id<16 ? old[id].expected : group.map(r=>({id:r.id, number:value(r)}))
      .sort((a,b)=>direction*(a.number-b.number)||a.id.localeCompare(b.id)).slice(0,3);
    casesById.push({id,metric,request,expected,rows:group.map(r=>({id:r.id,values:Object.fromEntries(Object.keys(columns).map(k=>[k,r[k]]))}))});
  }
  assert.equal(new Set(casesById.flatMap(x=>x.rows.map(r=>r.id))).size,224);
  return { items:casesById, instructions:[...instructions,...unsupported] };
}
