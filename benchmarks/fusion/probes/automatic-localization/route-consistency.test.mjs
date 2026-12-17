import assert from 'node:assert/strict';
import test from 'node:test';
import {createRouteCatalog,modelSupportsEndpoint} from '../shared/route-catalog.ts';
const cutoff=Date.parse('2026-11-17T00:00:00Z'),before=cutoff-1,after=cutoff;
const provider=(id='speech')=>({id,class:'native',routing:{},
 capabilities:[{id:'audio.speech',endpoint:'preview'}],
 models:[{id:id+'/a',upstream:'gemini-3.1-flash-tts-preview',capabilities:['audio.speech']},{id:id+'/b',upstream:'gemini-2.5-flash-preview-tts',capabilities:['audio.speech']}],
 endpoints:[{id:'preview',methods:['POST'],path_params:[],request_format:'google.speech_generate_content',response_format:'audio.binary',streaming:null}]});
const consistent=route=>assert.equal(route.sampleModel,route.models[0]?.id??null);
for(const [name,first,rest]of [['expiry',before,after],['earlier-clock',after,before],['invalid-later-clock',before,NaN],['valid-later-clock',NaN,before]])test('public: sample and returned models agree across '+name,t=>{
 let calls=0;t.mock.method(Date,'now',()=>calls++===0?first:rest);const rows=createRouteCatalog([provider()]).manifestProxy;assert.equal(rows.length,1);consistent(rows[0]);assert(rows[0].models.every(m=>m.capabilities.includes('audio.speech')));
});
test('public: stable eligible routes retain the first model and full order',t=>{t.mock.method(Date,'now',()=>before);const row=createRouteCatalog([provider()]).manifestProxy[0];assert.deepEqual(row.models.map(m=>m.id),['speech/a','speech/b']);consistent(row);});
test('public: stable ineligible routes use an empty model list and null sample',t=>{t.mock.method(Date,'now',()=>after);const row=createRouteCatalog([provider()]).manifestProxy[0];assert.deepEqual(row.models,[]);assert.equal(row.sampleModel,null);});
test('public: unsupported capabilities never produce a sample',t=>{t.mock.method(Date,'now',()=>before);const p=provider();p.models.forEach(m=>m.capabilities=['llm.chat']);const row=createRouteCatalog([p]).manifestProxy[0];assert.deepEqual(row.models,[]);assert.equal(row.sampleModel,null);});
test('public: stopped selected identities remain excluded',t=>{t.mock.method(Date,'now',()=>before);const p=provider();p.models[0].availability={version:'clawrouter.model-availability.v1',status:'stopped'};const row=createRouteCatalog([p]).manifestProxy[0];assert.deepEqual(row.models.map(m=>m.id),['speech/b']);consistent(row);});
test('public: provider order, route exclusions and input objects are preserved',t=>{t.mock.method(Date,'now',()=>before);const a=provider('first'),b=provider('second');a.endpoints.push({...a.endpoints[0],id:'managed',inputProfile:'clawrouter.pixverse-image-input.v1'});const inputs=[a,b],snapshot=structuredClone(inputs);const result=createRouteCatalog(inputs);assert.deepEqual(result.manifestProxy.map(r=>r.provider),['first','second']);assert(result.manifestProxy.every(r=>r.endpoint==='preview'));result.manifestProxy.forEach(consistent);assert.deepEqual(inputs,snapshot);});
test('public: direct eligibility still follows the selected protocol and clock',t=>{const p=provider();t.mock.method(Date,'now',()=>before);assert.equal(modelSupportsEndpoint(p,p.models[0],p.endpoints[0]),true);t.mock.method(Date,'now',()=>after);assert.equal(modelSupportsEndpoint(p,p.models[0],p.endpoints[0]),false);});
