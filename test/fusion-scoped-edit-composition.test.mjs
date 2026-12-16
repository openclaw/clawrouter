import assert from 'node:assert/strict';
import test from 'node:test';
import {hash} from '../scripts/fusion-workloads.mjs';
import {composeScopedEdits} from '../scripts/fusion-verified-edit-union.mjs';
const task={editPaths:['a.js','b.js']};
const originals=[{path:'a.js',content:'a=0;\nkeep();\n'},{path:'b.js',content:'b=0;\nkeep();\n'}];
const digests=files=>Object.fromEntries(files.map(f=>[f.path,hash(f.content)]));
const edit=(path,from,to)=>({path,startLine:1,search:from,replace:to});
const workers=()=>[{id:'a-worker',path:'a.js',edits:[edit('a.js','a=0;','a=1;')]},{id:'b-worker',path:'b.js',edits:[edit('b.js','b=0;','b=1;')]}];
const complete=files=>files.every(f=>f.content.includes('=1;'));
const options=()=>({task,originals,expectedDigests:digests(originals),workers:workers(),verify:async files=>complete(files)});
test('composes individually incomplete workers before one whole-task check',async()=>{
 let checks=0;const result=await composeScopedEdits({...options(),workers:workers().reverse(),verify:async files=>{checks++;return complete(files);}});
 assert.equal(result.passed,true);assert.equal(checks,1);assert.equal(result.checks,1);assert.ok(complete(result.files));assert.deepEqual(result.contributors,['a-worker','b-worker']);
});
test('incomplete output and a failed verifier never expose usable files',async()=>{
 const opts=options();opts.workers[0].edits=null;
 const missing=await composeScopedEdits({...opts,verify:async()=>assert.fail()});assert.equal(missing.reason,'incomplete-workers');assert.equal(missing.files,null);assert.equal(missing.checks,0);
 const failed=await composeScopedEdits({...options(),verify:async()=>false});assert.equal(failed.reason,'verification-failed');assert.equal(failed.files,null);assert.equal(failed.checks,1);assert.deepEqual(failed.contributors,[]);
});
test('worker ownership and frozen source checks precede verification',async()=>{
 for(const alter of [o=>{o.workers[0].edits[0].path='b.js';},o=>{o.workers[1].path='a.js';},o=>{o.workers[1].id='a-worker';},o=>{o.workers.pop();},o=>{delete o.workers[0].edits;},o=>{o.expectedDigests['a.js']='0'.repeat(64);},o=>{o.originals=[o.originals[0]];},o=>{delete o.expectedDigests['b.js'];}]){
  const o=structuredClone({...options(),verify:undefined});alter(o);await assert.rejects(composeScopedEdits({...o,verify:async()=>assert.fail('must validate first')}));
 }
});
test('no-change workers count only actual changed-file contributions',async()=>{
 const o=options();o.workers[1].edits=[edit('b.js','b=0;','b=0;')];const r=await composeScopedEdits({...o,verify:async()=>true});assert.deepEqual(r.contributors,['a-worker']);
 const unchanged=options();unchanged.workers.forEach(w=>w.edits=[]);const s=await composeScopedEdits({...unchanged,verify:async()=>true});assert.deepEqual(s.contributors,[]);assert.deepEqual(s.files,originals);
});
test('relocation is opt-in and uses the original frozen source',async()=>{
 const o=options();o.workers[0].edits[0].startLine=2;
 await assert.rejects(composeScopedEdits(o),/source_anchor_mismatch/);
 const r=await composeScopedEdits({...o,relocateUniqueSearch:true});assert.equal(r.passed,true);assert.equal(r.files[0].content,'a=1;\nkeep();\n');
 await assert.rejects(composeScopedEdits({...options(),relocateUniqueSearch:'true'}),/invalid_anchor_relocation_option/);
});
test('async verifier mutation cannot corrupt inputs or the returned patch',async()=>{
 const o=options(),before=structuredClone({...o,verify:undefined});const r=await composeScopedEdits({...o,verify:async files=>{files[0].content='bad';o.workers[0].edits[0].replace='late';o.originals=[{path:'a.js',content:'late'}];await Promise.resolve();return true;}});
 assert.equal(r.files[0].content,before.originals[0].content.replace('a=0;','a=1;'));assert.equal(r.edits[0].replace,'a=1;');assert.deepEqual(originals,before.originals);
});
test('combined edit limit stops without a verifier call',async()=>{
 const files=['a.js','b.js'].map(path=>({path,content:Array.from({length:5},(_,i)=>`v${i}=0;\n`).join('')}));
 const ws=files.map((f,i)=>({id:String(i),path:f.path,edits:Array.from({length:5},(_,j)=>({path:f.path,startLine:j+1,search:`v${j}=0;`,replace:`v${j}=1;`}))}));
 const r=await composeScopedEdits({task,originals:files,expectedDigests:digests(files),workers:ws,verify:async()=>assert.fail()});assert.equal(r.reason,'edit-limit');assert.equal(r.checks,0);
});
test('verifier errors and non-boolean verdicts propagate without retry',async()=>{
 let calls=0;await assert.rejects(composeScopedEdits({...options(),verify:async()=>{calls++;throw Error('verifier unavailable');}}),/verifier unavailable/);assert.equal(calls,1);
 await assert.rejects(composeScopedEdits({...options(),verify:async()=>({passed:true})}),/invalid_edit_verdict/);
});
