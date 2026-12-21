import test from 'node:test';
import assert from 'node:assert/strict';
import { rankMetricRows, requestMetricPlan } from '../scripts/fusion-ranked-metric.mjs';
const plan={numerator:'power',denominator:'weight',scale:1000,direction:'descending'};
const rows=[{id:'C',values:{power:2,weight:20}}, {id:'A',values:{power:1,weight:10}},{id:'B',values:{power:3,weight:20}}];
const opts={model:'example/reader',instruction:'Rank by power per thousand units of weight.',columns:{power:'power',weight:'weight'}};
const reply=(content,finish_reason='stop',extra={})=>({choices:[{finish_reason,message:{role:'assistant',content,...extra}}]});

test('compiles a ratio with a schema restricted to caller-supplied columns',async()=>{
  const result=await requestMetricPlan({...opts,complete(req){
    assert.equal(req.model,opts.model);
    assert.deepEqual(JSON.parse(req.messages[1].content),{instruction:opts.instruction,columns:opts.columns});
    assert.equal(req.response_format.json_schema.strict,true);
    return reply(JSON.stringify({plan}));
  }});
  assert.deepEqual(result,{status:'ready',plan});
  assert.deepEqual(rankMetricRows(result.plan,rows,2),[{id:'B',score:150},{id:'A',score:100}]);
});

test('leaves incomplete, refused and malformed plans unavailable and distinguishes an explicit abstention',async()=>{
  for(const response of [reply('{}'),reply('{"plan":null}','length'),reply('{"plan":null}','stop',{refusal:'declined'}),
    reply(JSON.stringify({plan:{...plan,numerator:'unknown'}})),reply(JSON.stringify({plan:{...plan,scale:-1}})),
    reply(JSON.stringify({plan:{...plan,expression:'unused'}}))]) {
    assert.equal((await requestMetricPlan({...opts,complete:()=>response})).status,'unavailable');
  }
  assert.equal((await requestMetricPlan({...opts,complete:()=>reply('{"plan":null}')})).status,'unsupported');
});

test('supports reciprocal and unscaled metrics without mutating rows',()=>{
  assert.deepEqual(rankMetricRows({...plan,numerator:null,scale:2,direction:'ascending'},rows,1),[{id:'B',score:.1}]);
  assert.deepEqual(rankMetricRows({...plan,denominator:null,scale:1},rows,1),[{id:'B',score:3}]);
  assert.deepEqual(rows.map(r=>r.id),['C','A','B']);
});

test('rejects invalid rows including inherited operands, zero divisors and duplicate IDs',()=>{
  for(const invalid of [[rows[0],rows[0]], [{id:'A',values:{power:1,weight:0}}], [{id:'A',values:Object.create({power:1,weight:2})}]]) {
    assert.throws(()=>rankMetricRows(plan,invalid,1));
  }
  assert.throws(()=>rankMetricRows(plan,rows,0));
});
