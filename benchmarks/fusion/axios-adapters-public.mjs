import assert from 'node:assert/strict';
import {test, after} from 'node:test';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const root=process.env.FUSION_SOURCE_ROOT;
assert(root,'FUSION_SOURCE_ROOT required');
const previous=globalThis.XMLHttpRequest;
const requests=[];
class FakeXHR {
  onloadend=null;
  status=200;
  statusText='OK';
  responseText='{"adapter":"xhr"}';
  constructor(){this.headers={};}
  open(method,url){this.method=method;this.url=url;}
  setRequestHeader(name,value){this.headers[name]=value;}
  getAllResponseHeaders(){return 'content-type: application/json\r\n';}
  send(body){requests.push({method:this.method,url:this.url,body});queueMicrotask(()=>this.onloadend?.());}
  abort(){}
}
globalThis.XMLHttpRequest=FakeXHR;
const {default:axios}=await import(pathToFileURL(path.join(root,'index.js')));
const {default:adapters}=await import(pathToFileURL(path.join(root,'lib/adapters/adapters.js')));
const registry=adapters.adapters, saved={...registry};
after(()=>{Object.assign(registry,saved);if(previous===undefined)delete globalThis.XMLHttpRequest;else globalThis.XMLHttpRequest=previous;});
const withRegistry=(http,xhr,fn)=>{const old={...registry};try{registry.http=http;registry.xhr=xhr;return fn();}finally{Object.assign(registry,old);}};
function rejection(fn,pattern){assert.throws(fn,error=>error?.isAxiosError===true&&error.code==='ERR_NOT_SUPPORT'&&pattern.test(error.message));}

test('default request uses an available XHR interceptor even in Node',async()=>{
 const response=await axios.get('http://127.0.0.1:9/fusion',{timeout:500});
 assert.equal(response.data.adapter,'xhr');assert.equal(requests.length,1);
 assert.equal(requests[0].url,'http://127.0.0.1:9/fusion');
});
test('default selection falls back to HTTP when XHR is unsupported',()=>{
 withRegistry(saved.http,false,()=>assert.equal(adapters.getAdapter(axios.defaults.adapter),saved.http));
});
test('custom adapter functions are preserved without executing them',()=>{
 let calls=0;const fn=()=>{calls++;};assert.equal(adapters.getAdapter(fn),fn);assert.equal(calls,0);
});
test('named adapters are case-insensitive and honor requested order',()=>{
 withRegistry(saved.http,saved.xhr,()=>{
  assert.equal(adapters.getAdapter(['XhR','http']),saved.xhr);
  assert.equal(adapters.getAdapter(['HTTP','xhr']),saved.http);
 });
});
test('false and null entries can precede a usable custom adapter',()=>{
 const fn=()=>{};assert.equal(adapters.getAdapter([false,null,fn]),fn);
});
test('all unavailable choices report both names and their different causes',()=>{
 withRegistry(false,null,()=>{
  assert.throws(()=>adapters.getAdapter(['xhr','http']),error=>error?.isAxiosError===true&&error.code==='ERR_NOT_SUPPORT'
   &&/xhr/i.test(error.message)&&/http/i.test(error.message)&&/build/i.test(error.message)&&/support|environment/i.test(error.message));
 });
});
test('an unknown named adapter is reported instead of silently bypassed',()=>{
 assert.throws(()=>adapters.getAdapter(['missing-fusion-adapter',saved.http]),error=>
  /unknown|unrecogni[sz]ed/i.test(error.message)&&error.message.includes('missing-fusion-adapter'));
});
test('empty choices report an unsupported-adapter error',()=>{
 rejection(()=>adapters.getAdapter([]),/adapter/i);
});
test('a known unsupported adapter reports an environment cause',()=>{
 withRegistry(saved.http,false,()=>rejection(()=>adapters.getAdapter('xhr'),/support|environment/i));
});
test('a known omitted adapter reports a build cause',()=>{
 withRegistry(null,saved.xhr,()=>rejection(()=>adapters.getAdapter('HTTP'),/build/i));
});
test('failed resolution leaves the requested choices unchanged',()=>{
 const choices=['missing-fusion-adapter',false];const snapshot=[...choices];
 assert.throws(()=>adapters.getAdapter(choices));assert.deepEqual(choices,snapshot);
});
