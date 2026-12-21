import test from 'node:test';
import assert from 'node:assert/strict';
import {boundIncomplete,compare} from './post-release-replay.mjs';

test('missing peer bounds only relax triggered anchors and keep observed strata', async () => {
  const passing = {checks:['pass'],full:true}, failing = {checks:['wrong'],full:false};
  const draw = [passing,passing,passing,passing,passing,passing,failing,failing,failing,failing];
  const missing = {id:'one',examples:1,models:{gpt4o:draw,v3:[]}};
  const complete = {id:'two',examples:1,models:{gpt4o:draw,v3:Array(10).fill(passing)}};
  assert.deepEqual(await boundIncomplete([missing,complete]),{lower:0.8,upper:1,unobservedTriggeredAnchors:4});
  const result = await compare([complete],['gpt4o','v3']);
  assert.equal(result.routes['gpt4o/v3'].calls,1.4);
  assert.deepEqual(result.routes['gpt4o/v3'].wins,['two']);
  assert.equal(result.routes['gpt4o/gpt4o'].solved,0.866667);
  await assert.rejects(compare([missing],['gpt4o','v3']));
});
