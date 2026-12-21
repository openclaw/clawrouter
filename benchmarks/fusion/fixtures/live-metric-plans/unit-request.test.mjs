import assert from 'node:assert/strict';
import test from 'node:test';
import { requestUnitComparison } from './unit-request.mjs';

const base = {model:'demo',instruction:'Smallest ratio first',columns:{fuel:'fuel'}};
function read(unitOperand, numerator, finish_reason = 'stop') {
  return requestUnitComparison({...base,unitOperand,complete(body){
    const operand = body.response_format.json_schema.schema.properties.plan.anyOf[0].properties.numerator;
    assert.deepEqual(operand.anyOf[1],unitOperand==='one'?{type:'number',enum:[1]}:{type:'null'});
    return {choices:[{finish_reason, message:{role:'assistant',content:JSON.stringify({
      plan:{numerator,denominator:'fuel',scale:5,direction:'ascending'},
    })}}]};
  }});
}
test('accepts only the assigned representation of the unit and preserves the public normalized plan',async()=>{
  const legacy=await read('null',null);
  assert.equal(legacy.status,'ready');
  assert.deepEqual(await read('one',1),legacy);
  assert.deepEqual(await read('one',null),{status:'unavailable'});
  assert.deepEqual(await read('null',1),{status:'unavailable'});
  assert.deepEqual(await read('one',2),{status:'unavailable'});
  assert.deepEqual(await read('one',1,'length'),{status:'unavailable'});
});
