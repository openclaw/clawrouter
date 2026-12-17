import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
const root=process.env.FUSION_SOURCE_ROOT;
assert(root,'FUSION_SOURCE_ROOT required');
const {default:axios}=await import(pathToFileURL(path.join(root,'index.js')));
const {default:AxiosHeaders}=await import(pathToFileURL(path.join(root,'lib/core/AxiosHeaders.js')));
const cookies=['session=one; Path=/','theme=dark; Expires=Wed, 21 Oct 2030 07:28:00 GMT'];

test('constructor retains multiple cookie values',()=>{
 const h=new AxiosHeaders({'Set-Cookie':cookies});assert.deepEqual(h.get('set-cookie'),cookies);
});
test('normalize retains array shape and cookie commas',()=>{
 const h=new AxiosHeaders({'set-cookie':cookies});h.normalize();assert.deepEqual(h.get('Set-Cookie'),cookies);
});
test('formatted normalization retains header arrays',()=>{
 const h=new AxiosHeaders({'set-cookie':cookies});h.normalize(true);assert.deepEqual(h['Set-Cookie'],cookies);
});
test('raw repeated cookie headers survive normalization',()=>{
 const h=AxiosHeaders.from('Set-Cookie: '+cookies[0]+'\r\nSet-Cookie: '+cookies[1]+'\r\n');h.normalize();assert.deepEqual(h.get('set-cookie'),cookies);
});
test('JSON export retains header arrays by default',()=>{
 const h=new AxiosHeaders({'set-cookie':cookies});assert.deepEqual(h.toJSON()['set-cookie'],cookies);
});
test('case-insensitive set replaces arrays without flattening',()=>{
 const h=new AxiosHeaders({'Set-Cookie':['old=1']});h.set('set-cookie',cookies);h.normalize();assert.deepEqual(h.get('SET-COOKIE'),cookies);
});
test('non-cookie header arrays retain element boundaries',()=>{
 const h=new AxiosHeaders({Accept:['text/html','application/json']});h.normalize();assert.deepEqual(h.get('accept'),['text/html','application/json']);
});
test('array element normalization preserves scalar conversion rules',()=>{
 const h=new AxiosHeaders({'X-Count':[1,2]});h.normalize();assert.deepEqual(h.get('x-count'),['1','2']);
});
test('false and null headers are still omitted from JSON',()=>{
 const h=new AxiosHeaders({Hidden:false,Absent:null,Present:'yes'});assert.deepEqual({...h.toJSON()},{Present:'yes'});
});
test('normalizing and exporting does not mutate caller array',()=>{
 const input=[...cookies];const h=new AxiosHeaders({'Set-Cookie':input});h.normalize();h.toJSON();assert.deepEqual(input,cookies);
});
test('explicit scalar header values remain scalar',()=>{
 const h=new AxiosHeaders({'Set-Cookie':'single=1'});h.normalize();assert.equal(h.get('set-cookie'),'single=1');
});
async function roundTrip(values){
 const server=http.createServer((_,res)=>{res.setHeader('Set-Cookie',values);res.end('ok');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const client=axios.create({proxy:false});let observed;
 client.interceptors.response.use(response=>{observed=response.headers.get('set-cookie');return response;});
 try{
  const response=await client.get(`http://127.0.0.1:${server.address().port}/`,{timeout:1000});
  assert.deepEqual(observed,values);assert.deepEqual(response.headers.get('set-cookie'),values);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('single cookie reaches HTTP response interceptor as an array',async()=>{await roundTrip([cookies[0]]);});
test('multiple cookies reach HTTP response interceptor without comma splitting',async()=>{await roundTrip(cookies);});
