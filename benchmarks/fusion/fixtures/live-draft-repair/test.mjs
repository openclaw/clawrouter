import assert from 'node:assert/strict';
import test from 'node:test';
import { grade, importable } from './cases.mjs';

const item = { expected: [{id:'R012',number:12.32},{id:'R310',number:10},{id:'R120',number:5.65}] };
const score = (text, done='stop') => grade({text,done},item);
const good = 'R012 | 12.3\nR310 | 10.0\nR120 | 5.7';

test('checks useful facts separately from import syntax and finish status', () => {
  assert.deepEqual(score(good), {facts:true,format:true,joint:true});
  assert.deepEqual(score('1. R012: 12.32 hp\n2. r310: 10\n3. R120: 5.65'), {facts:true,format:false,joint:false});
  assert.deepEqual(score(good.replace('12.3','13.2')), {facts:false,format:true,joint:false});
  assert.deepEqual(score(good,'length'), {facts:false,format:false,joint:false});
});

test('requires each ID in rank order with its own positive measured value', () => {
  for (const text of [good.replace('12.3','-12.3'),good.replace('12.3',''),good.replace('R310','R111'),
    good.replace('R012','R310'),good.split('\n').reverse().join('\n'),good+'\nR022 | 7.0']) {
    assert.equal(score(text).facts,false);
  }
});

test('allows a final line ending and rejects an extra blank, duplicate, heading or missing decimal', () => {
  assert.ok(importable(good+'\r\n'));
  for (const text of [good+'\n\n',good.replace('R012','R310'),'Inventory\n'+good,good.replace('10.0','10')]) assert.ok(!importable(text));
});

test('does not give a factual pass to a thousands separator or an unsupported exponent', () => {
  for (const value of ['10,000','10e3','10.0,000']) {
    assert.equal(score(good.replace('10.0',value)).facts,false);
  }
});

test('recognizes an explicit plain-text decline before another call can use it', async () => {
  const { explicitDecline } = await import('./cases.mjs');
  for (const text of ["This content can't be shown","I can’t help with that request.","Sorry, I cannot comply.","I am unable to complete the request."]) {
    assert.ok(explicitDecline(text));
  }
  assert.ok(!explicitDecline('The draft is correct.'));
});
