import assert from 'node:assert/strict';
import test from 'node:test';
import {calibrate,score} from './partner-replay.mjs';

const pass = {checks:['pass','pass'],full:true};
const fail = {checks:['wrong','wrong'],full:false};
const partial = {checks:['wrong','pass'],full:false};
function task(id, original, better) {
  const models = Object.fromEntries(['gpt4o','claude','v3','r1'].map(n => [n,Array(10).fill(n === better ? pass : fail)]));
  models.gpt4o = Array(10).fill(original);
  return {id,models};
}

test('calibrate only on supported public-check groups and count exact same-call rescue',async () => {
  const train = [...Array.from({length:5},(_,i) => task('n'+i,fail,'v3')),
    ...Array.from({length:5},(_,i) => task('p'+i,partial,'claude'))];
  const fit = await calibrate(train);
  assert.equal(fit.global.best,'claude');
  assert.deepEqual(fit.choices,{allPass:'claude',nonePass:'v3',partialPass:'claude'});
  const out = await score([task('transfer',fail,'v3')],fit);
  assert.equal(out.chosen.byCheck.solved,1);
  assert.equal(out.chosen.global.solved,0);
  assert.equal(out.chosen.byCheck.calls,out.same.gpt4o.calls);
  assert.deepEqual(out.chosen.byCheck.wins,['transfer']);
  const scarce = await calibrate(train.slice(1));
  assert.equal(scarce.choices.nonePass,'claude');
});

test('recompute published calibration and score held data with the frozen fit', async () => {
  const {execFileSync} = await import('node:child_process');
  const {fileURLToPath} = await import('node:url');
  const {readFileSync} = await import('node:fs');
  const script = fileURLToPath(new URL('./partner-replay.mjs', import.meta.url));
  for (const [action,path] of [['fit','partner-fit.json'],['score','large-results.json']]) {
    assert.deepEqual(JSON.parse(execFileSync(process.execPath, [script, action])),
      JSON.parse(readFileSync(new URL(path,import.meta.url))));
  }
});
