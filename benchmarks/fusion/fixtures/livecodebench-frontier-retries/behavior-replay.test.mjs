import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeBehavior,vote} from './behavior-replay.mjs';

test('a complete independent quorum is required to change an answer', () => {
  assert.deepEqual(vote('a',null,null),{index:0,calls:2});
  assert.deepEqual(vote('a','a','b'),{index:0,calls:2});
  assert.deepEqual(vote(null,'b','b'),{index:2,calls:3});
  assert.deepEqual(vote('a','b',null),{index:0,calls:3});
  assert.deepEqual(vote('a','b','c'),{index:0,calls:3});
});

test('the same-checkpoint tiebreaker must use a different draw index', () => {
  const wrong = {signature:'bad',full:false}, right = {signature:'ok',full:true};
  const rows = [{id:'1', models:{r1:[...Array(9).fill(right),wrong],
    claude:Array(10).fill(right), gpt4o:Array(10).fill(wrong)}}];
  const results = summarizeBehavior(rows).policies;
  assert.equal(results['r1/claude/r1'].solved,1);
  assert.equal(results['r1/r1/r1'].solved,1);
  assert.equal(results['r1/claude/r1'].earlyCalls,2.1);
  assert.equal(results['gpt4o/claude/r1'].solved,0.9);
});

test('published signatures reproduce the complete three-draw report', async () => {
  const {execFileSync} = await import('node:child_process');
  const {fileURLToPath} = await import('node:url');
  const {readFileSync} = await import('node:fs');
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./behavior-replay.mjs',import.meta.url))])),
    JSON.parse(readFileSync(new URL('./behavior-results.json',import.meta.url))));
});

test('the disjoint transfer reproduces the stored behavior comparison', async () => {
  const {execFileSync} = await import('node:child_process');
  const {fileURLToPath} = await import('node:url');
  const {readFileSync} = await import('node:fs');
  const script = fileURLToPath(new URL('./behavior-replay.mjs',import.meta.url));
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[script,'--confirmation'])),
    JSON.parse(readFileSync(new URL('./confirmation-results.json',import.meta.url))));
});
