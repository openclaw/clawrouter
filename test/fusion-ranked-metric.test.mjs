import test from 'node:test';
import assert from 'node:assert/strict';
import { rankMetricAgreement, rankMetricRows, requestMetricPlan } from '../scripts/fusion-ranked-metric.mjs';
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

test('request-side schema and catalog mutation cannot change validation or later calls',async()=>{
  const columns={...opts.columns};
  const complete = body => {
    const shape=body.response_format.json_schema.schema.properties.plan.anyOf[0];
    shape.required.splice(0);
    shape.properties.direction.enum.splice(0);
    shape.properties.numerator.anyOf[0].enum.push('missing');
    columns.missing='added during request';
    return reply(JSON.stringify({plan:{...plan,numerator:'missing'}}));
  };
  assert.equal((await requestMetricPlan({...opts,columns,complete})).status,'unavailable');
  assert.deepEqual(rankMetricRows(plan,rows,1),[{id:'B',score:150}]);
  assert.throws(()=>rankMetricRows(plan,new Array(1),1));
  const single=reply(JSON.stringify({plan}));
  assert.equal((await requestMetricPlan({...opts,complete:()=>({choices:[...single.choices,...single.choices]})})).status,'unavailable');
});

test('computes representable results across intermediate overflow and underflow',()=>{
  const evaluate = (scale,power,weight) => rankMetricRows({...plan,scale},[{id:'A',values:{power,weight}}],1)[0].score;
  assert.equal(evaluate(2,1e308,1e308),2);
  assert.equal(evaluate(1e-50,1e-300,1e-300),1e-50);
  assert.equal(evaluate(1e-50,0,1e-300),0);
  assert.throws(()=>evaluate(1e-300,1e-300,1));
});

test('requires two completed matching interpretations on each table at the requested precision',()=>{
  const result=p=>({status:'ready',plan:p});
  assert.deepEqual(rankMetricAgreement([result(plan),result({...plan,scale:1000.01})],rows,2,1),{
    status:'agreed',rows:[{id:'B',value:'150.0'},{id:'A',value:'100.0'}],
  });
  for (const peer of [result({...plan,scale:1100}),result({...plan,direction:'ascending'}),{status:'unsupported'},{status:'unavailable'}]) {
    assert.deepEqual(rankMetricAgreement([result(plan),peer],rows,2,1),{status:'unresolved'});
  }
  assert.deepEqual(rankMetricAgreement([result(plan),result(plan)],[],2,1),{status:'unresolved'});
  assert.throws(()=>rankMetricAgreement([result(plan),result(plan)],rows,2,101));
});

test('keeps distinct representable subnormal scores in numeric order',()=>{
  const smallRows=[{id:'A',values:{power:Number.MIN_VALUE,weight:1.7}}, {id:'B',values:{power:Number.MIN_VALUE,weight:1.3}}];
  const ordered=rankMetricRows({...plan,scale:1e12},smallRows,2);
  assert.deepEqual(ordered.map(r=>r.id),['B','A']);
  assert.ok(ordered[0].score > ordered[1].score && ordered[1].score > 0);
});

test('normalizes the numeric unit only after checking its wire representation',async()=>{
  const unitPlan={...plan,numerator:1};
  const read=(unitOperand,value)=>requestMetricPlan({...opts,unitOperand,complete:()=>reply(JSON.stringify({plan:value}))});
  assert.deepEqual(await read('one',unitPlan),{status:'ready',plan:{...plan,numerator:null}});
  assert.deepEqual(await read('one',{...plan,numerator:null}),{status:'unavailable'});
  assert.deepEqual(await read('null',unitPlan),{status:'unavailable'});
  assert.deepEqual(await read('null',{...plan,numerator:null}),{status:'ready',plan:{...plan,numerator:null}});
  assert.deepEqual(await read('one',{...plan,denominator:2}),{status:'unavailable'});
});
