import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {recoverGoImportBlankLines} from '../scripts/fusion-go-import-anchors.mjs';
import {applyAnchoredEdits} from '../scripts/fusion-anchored-edits.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');
const source = 'package p\n\nimport (\n\t"io"\n\t"sync"\n)\n\nfunc f() {}\n';
const request = (content=source) => ({files:[{path:'a.go',content}],expectedDigests:{'a.go':hash(content)},inspections:[{path:'a.go',sha256:hash(content),declarations:[{start:Buffer.byteLength(content.slice(0,content.indexOf('import ('))),end:Buffer.byteLength(content.slice(0,content.indexOf(')',content.indexOf('import ('))+1))}]}],edits:[{path:'a.go',startLine:3,search:'import (\n\t"io"\n\n\t"sync"',replace:'import (\n\t"errors"\n\t"io"\n\t"sync"'}]});
test('recovers only the import search and applies remaining edits strictly',()=>{
 const input=request();input.edits.push({path:'a.go',startLine:8,search:'func f() {}',replace:'func f() { println("ok") }'});
 const before=structuredClone(input),recovered=recoverGoImportBlankLines(input);assert.deepEqual(recovered.changedIndexes,[0]);assert.deepEqual(input,before);assert.equal(recovered.edits[0].search,'import (\n\t"io"\n\t"sync"');assert.deepEqual(recovered.edits[1],input.edits[1]);
 const files=applyAnchoredEdits({editPaths:['a.go']},input.files,input.expectedDigests,recovered.edits,{relocateUniqueSearch:true});assert.match(files[0].content,/"errors"/);assert.match(files[0].content,/println\("ok"\)/);
});
test('source blank lines, CRLF and multibyte prefixes retain exact source coordinates',()=>{
 for(const content of [source.replace('\t"io"\n','\t"io"\n\n'),source.replaceAll('\n','\r\n'),'// 日本語\n'+source]){
  const input=request(content);input.edits[0].search=content.includes('\r')?'import (\r\n\t"io"\r\n\r\n\t"sync"':'import (\n\t"io"\n\n\n\t"sync"';
  const result=recoverGoImportBlankLines(input);assert.deepEqual(result.changedIndexes,[0]);assert.ok(content.includes(result.edits[0].search));assert.equal(result.edits[0].startLine,content.slice(0,content.indexOf('import (')).split('\n').length);
 }
});
test('does not repair changed indentation, comments, tokens or literal contents',()=>{
 for(const change of [s=>s.replace('\t"io"','  "io"'),s=>s.replace('"io"','"io2"'),s=>s.replace('\n\n','\n// omitted\n')]){const input=request();input.edits[0].search=change(input.edits[0].search);assert.throws(()=>recoverGoImportBlankLines(input));}
 const commented=request(source.replace('\t"io"','\t"io" // kept'));assert.throws(()=>recoverGoImportBlankLines(commented));
});
test('model text outside parser-supplied declarations cannot be recovered',()=>{
 const input=request();input.inspections[0].declarations=[];assert.throws(()=>recoverGoImportBlankLines(input));
 const literal='package p\nvar text = `import (\n\t"io"\n\t"sync"\n)`\n';const fake=request(literal);fake.inspections[0].declarations=[];assert.throws(()=>recoverGoImportBlankLines(fake));
});
test('changed digests and malformed or duplicate declaration metadata are rejected',()=>{
 const changed=request();changed.inspections[0].sha256='0'.repeat(64);assert.throws(()=>recoverGoImportBlankLines(changed));
 const duplicate=request();duplicate.inspections.push(duplicate.inspections[0]);assert.throws(()=>recoverGoImportBlankLines(duplicate));
 const overlap=request();overlap.inspections[0].declarations.push(overlap.inspections[0].declarations[0]);assert.throws(()=>recoverGoImportBlankLines(overlap));
 const past=request();past.inspections[0].declarations[0].end=10000;assert.throws(()=>recoverGoImportBlankLines(past));
});
test('multiple matching declarations are rejected rather than choosing the nearest line',()=>{
 const content=source.replace('\nfunc f()', '\nimport (\n\t"io"\n\t"sync"\n)\n\nfunc f()'),input=request(content),start=content.indexOf('import (',content.indexOf('import (')+1);input.inspections[0].declarations.push({start,end:content.indexOf(')',start)+1});assert.throws(()=>recoverGoImportBlankLines(input),/nonunique/);
});
test('exact searches remain unchanged and unrelated broken edits still fail admission',()=>{
 const input=request();input.edits[0].search='import (\n\t"io"\n\t"sync"';assert.deepEqual(recoverGoImportBlankLines(input),{edits:input.edits,changedIndexes:[]});
 input.edits.push({path:'a.go',startLine:8,search:'func missing() {}',replace:''});assert.throws(()=>recoverGoImportBlankLines(input));
});
test('blank edges and overlapping edits cannot produce an admitted batch',()=>{
 const blank=request();blank.edits[0].search='\n'+blank.edits[0].search;assert.throws(()=>recoverGoImportBlankLines(blank),/edge_blank/);
 const input=request();input.edits.push({path:'a.go',startLine:4,search:'\t"io"',replace:'\t"os"'});const result=recoverGoImportBlankLines(input);assert.throws(()=>applyAnchoredEdits({editPaths:['a.go']},input.files,input.expectedDigests,result.edits),/overlapping/);
});

test('full import blocks retain their existing closing LF or CRLF',()=>{
 for(const ending of ['\n','\r\n']){
  const content=source.replaceAll('\n',ending),input=request(content);
  input.edits[0].search=['import (','\t"io"','','\t"sync"',')',''].join(ending);
  input.edits[0].replace=input.edits[0].search.replace('\t"io"','\t"errors"'+ending+'\t"io"');
  const result=recoverGoImportBlankLines(input);assert.deepEqual(result.changedIndexes,[0]);
  assert.equal(result.edits[0].search,['import (','\t"io"','\t"sync"',')',''].join(ending));
  assert.equal(result.edits[0].replace,input.edits[0].replace);
  const applied=applyAnchoredEdits({editPaths:['a.go']},input.files,input.expectedDigests,result.edits);
  assert.match(applied[0].content,/"errors"/);
 }
});
