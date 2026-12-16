import assert from 'node:assert/strict';
import test from 'node:test';
import { compileGatewayMessagesSchema } from '../scripts/fusion-gateway-messages-schema.mjs';
import { createLineEditSchema } from '../scripts/fusion-line-edits.mjs';

const schema = () => ({ type: 'object', required: ['edits'], additionalProperties: false, properties: {
  edits: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'object', required: ['line', 'text'], additionalProperties: false,
    properties: { line: { type: 'integer', minimum: 1, maximum: 5 }, text: { type: 'string', minLength: 1, maxLength: 3 } } } },
} });

test('removes unsupported wire constraints but retains original validation', () => {
  const compiled = compileGatewayMessagesSchema(schema());
  const wire = compiled.wire.properties.edits;
  assert.equal(wire.minItems, 1); assert.equal(wire.maxItems, undefined);
  assert.deepEqual(wire.items.properties.line, {type:'integer',description:'Required constraints: {"minimum":1,"maximum":5}'});
  assert.equal(wire.items.properties.text.maxLength, undefined);
  assert.equal(compiled.accepts({edits:[{line:1,text:'abc'}]}),true);
  for (const value of [{edits:[]},{edits:[{line:0,text:'a'}]},{edits:[{line:6,text:'a'}]},
    {edits:[{line:1.5,text:'a'}]},{edits:[{line:1,text:''}]},{edits:[{line:1,text:'abcd'}]},
    {edits:[{line:1,text:'a',extra:1}]},{edits:[{text:'a'}]}, {edits:[{line:1,text:'a'},{line:2,text:'a'},{line:3,text:'a'}]},
    {edits:[{line:1,text:'a'}],extra:1}]) assert.equal(compiled.accepts(value),false,JSON.stringify(value));
});

test('counts Unicode code points, preserves enum/const and validates primitive types', () => {
  const text = compileGatewayMessagesSchema({type:'string',minLength:1,maxLength:1,description:'symbol'});
  assert.equal(text.accepts('🦊'),true); assert.equal(text.accepts('🦊a'),false);
  const fixed = compileGatewayMessagesSchema({type:'string',enum:['a','b'],const:'a'});
  assert.equal(fixed.accepts('a'),true); assert.equal(fixed.accepts('b'),false);
  assert.equal(compileGatewayMessagesSchema({type:'boolean'}).accepts(1),false);
  assert.equal(compileGatewayMessagesSchema({type:'null'}).accepts(null),true);
  assert.equal(compileGatewayMessagesSchema({type:'number',minimum:0,maximum:1}).accepts(0.5),true);
});

test('snapshots and freezes wire state without exposing validation mutation', () => {
  const input={type:'string',enum:['a']}, compiled=compileGatewayMessagesSchema(input);
  input.enum.push('b');
  assert.throws(()=>compiled.wire.enum.push('b'),TypeError);
  assert.equal(compiled.accepts('b'),false);
});

test('rejects unsupported schema keywords instead of silently dropping them', () => {
  for (const value of [{type:'string',pattern:'a'}, {type:'integer',multipleOf:2}, {$ref:'#/$defs/a'},
    {type:['string','null']}, {type:'object',properties:{},required:[],additionalProperties:true},
    {type:'array',items:{type:'string'},minItems:3,maxItems:2}, {type:'string',maxLength:-1},
    {type:'object',properties:{a:{type:'string'}},required:['b'],additionalProperties:false}]) {
    assert.throws(()=>compileGatewayMessagesSchema(value),/invalid_gateway_schema/);
  }
  let deep={type:'string'}; for(let i=0;i<34;i++)deep={type:'array',items:deep};
  assert.throws(()=>compileGatewayMessagesSchema(deep),/invalid_gateway_schema/);
});

test('compiles the actual scoped line-edit schema and preserves its bounds locally', () => {
  const compiled=compileGatewayMessagesSchema(createLineEditSchema({editPaths:['file.txt']}));
  assert.equal(compiled.wire.properties.edits.maxItems,undefined);
  const row={path:'file.txt',startLine:1,endLine:1,replace:'fixed\n'};
  assert.equal(compiled.accepts({edits:[row]}),true);
  assert.equal(compiled.accepts({edits:[{...row,startLine:0}]}),false);
  assert.equal(compiled.accepts({edits:[{...row,path:'other.txt'}]}),false);
  assert.equal(compiled.accepts({edits:[{...row,replace:'x'.repeat(16001)}]}),false);
});
