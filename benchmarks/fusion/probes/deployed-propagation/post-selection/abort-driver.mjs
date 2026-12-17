import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createVersionFetch} from '../scripts/smoke-version.mjs';
const baseUrl='https://router.example',versionId='22222222-2222-2222-2222-222222222222',workerName='clawrouter-edge';
if(process.argv[2]==='preabort'){
 const controller=new AbortController();controller.abort(Error('caller stopped'));let calls=0;
 const wrapped=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>{calls++;return new Response(null,{headers:{'x-clawrouter-version-id':versionId}});}});
 await assert.rejects(wrapped(baseUrl+'/v1/health',{signal:controller.signal}),/caller stopped/);
 await new Promise(setImmediate);await new Promise(setImmediate);assert.equal(calls,0);
}else throw Error('invalid scenario');
