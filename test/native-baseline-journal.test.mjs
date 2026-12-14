import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {getStaticTOMLValue,parseTOML} from 'toml-eslint-parser';
import {archiveDeploymentSource} from '../scripts/archive-deployment-source.mjs';
import {verifyLargeHttpRelease} from '../scripts/prepare-large-http-release.mjs';

const require=createRequire(import.meta.resolve('wrangler/package.json')),{Miniflare,convertV4MiniflareOptions}=require('miniflare');
const hash=x=>createHash('sha256').update(x).digest('hex');
test('packaged baseline uses current setup and archived journal and credentials',{timeout:60000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'baseline-journal-')),source=join(root,'repository');let mf;
 t.after(async()=>{await mf?.dispose();await rm(root,{recursive:true,force:true});});
 await mkdir(source);
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 // This deployed source predates usage-ledger-client.ts. Replacing its entire
 // journal with the current journal would import unavailable product modules.
 const baseline='741e18c16200c57c009ac402f58053a77294f5b9';
 archiveDeploymentSource(baseline,source,['worker','runtime','shared','packages/provider-plugin-contract','package.json','wrangler.toml']);
 const statePath=join(source,'worker/native-rehearsal/state.ts'),journal=await readFile(statePath,'utf8');
 assert(journal.includes("if(p==='/snapshot'){"));
 await writeFile(statePath,journal.replace("if(p==='/snapshot'){","if(p==='/snapshot'){return new Response('archived-journal-observer',{status:418});"));
 // The setup routine must be current; all other observations and its product
 // credential operation must stay archived.
 const grantPath=join(source,'worker/grant-credentials.ts'),grant=await readFile(grantPath,'utf8');
 const at=grant.indexOf('\n  return (await ownerCall<OwnerResponse>',grant.indexOf('export async function putGrantCredentials('));
 assert(at>0);await writeFile(grantPath,grant.slice(0,at)+"\n  throw Error('archived-credential-operation');"+grant.slice(at));
 const git=args=>execFileSync('git',args,{cwd:source,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 git(['init','--quiet']);git(['add','.']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','--quiet','-m','Synthetic deployed source']);
 const deployed=git(['rev-parse','HEAD']).trim();await symlink(resolve('node_modules'),join(source,'node_modules'),'dir');
 const worker='clawrouter-native-qualification-abcdef012345',origin='https://'+worker+'.fixture.workers.dev';
 await mkdir(join(root,'assets'));await writeFile(join(root,'assets/index.html'),'synthetic');
 const fixture={schema:1,worker,origin,createdAt:Date.now()-1000,expiresAt:Date.now()+600000,maxStarts:24,maxRequests:8};
 let config=(await readFile('wrangler.toml','utf8')).replace(/^name =.*$/m,'name = '+JSON.stringify(worker)+'\naccount_id = "'+'a'.repeat(32)+'"').replace(/^main =.*$/m,'main = '+JSON.stringify(join(source,'worker/native-rehearsal-entry.ts'))).replace(/^directory =.*$/m,'directory = '+JSON.stringify(join(root,'assets'))).replace(/\n\[\[routes\]\][\s\S]*$/,'');
 const vars={LARGE_HTTP_ORIGIN:origin,CLAWROUTER_PUBLIC_ORIGIN:origin,LARGE_HTTP_TESTING:'1',LARGE_HTTP_CAPACITY:'8',CLAWROUTER_ADMIN_TOKEN_SHA256:hash('synthetic-admin'),NATIVE_REHEARSAL:JSON.stringify(fixture)};
 config+='\n[vars]\n'+Object.entries(vars).map(([k,v])=>k+' = '+JSON.stringify(v)).join('\n')+'\n';
 const configPath=join(root,'source.toml');await writeFile(configPath,config);
 const driver=join(root,'package.mjs');
 await writeFile(driver,`import{prepareNativeBaseline}from ${JSON.stringify(pathToFileURL(resolve('scripts/build-native-baseline.mjs')).href)};console.log(JSON.stringify(await prepareNativeBaseline(${JSON.stringify({controlSource:deployed,runtimeSha:'c'.repeat(64),runtimeBytes:1,configPath,directory:join(root,'release')})})));`);
 const packaged=JSON.parse(execFileSync(process.execPath,[driver],{cwd:source,encoding:'utf8',timeout:45000,maxBuffer:1024*1024}));
 const manifest=await verifyLargeHttpRelease(packaged.path);
 const rendered=getStaticTOMLValue(parseTOML(await readFile(manifest.stages.bootstrap.path,'utf8')));
 mf=new Miniflare(convertV4MiniflareOptions({resourceTmpPath:join(root,'miniflare'),workers:[{name:'baseline',modules:true,script:await readFile(rendered.main,'utf8'),compatibilityDate:'2026-06-05',compatibilityFlags:['enable_request_signal'],bindings:rendered.vars,kvNamespaces:['POLICY_KV'],durableObjects:{NATIVE_REHEARSAL_STATE:{className:'NativeRehearsalState',useSQLite:true}},outboundService:()=>{throw Error('Unexpected external request');}}]}));
 await mf.ready;
 const call=()=>mf.dispatchFetch(origin+'/__native_rehearsal/setup',{method:'POST',headers:{authorization:'Bearer synthetic-admin'},body:JSON.stringify({seedHash:hash('seed'),credentialHash:hash('client')})});
 const r=await call();assert.equal(r.status,500);assert.equal(r.headers.get('x-clawrouter-fixture-setup-stage'),'grant_primary');assert.equal(r.headers.get('x-clawrouter-fixture-setup-error'),'unclassified');
 assert.deepEqual(await r.json(),{error:{code:'synthetic_setup_failed'}});assert.equal((await call()).status,409);
 const observed=await mf.dispatchFetch(origin+'/__native_rehearsal/snapshot',{method:'POST',headers:{authorization:'Bearer synthetic-admin'},body:'{}'});
 assert.equal(observed.status,418);assert.equal(await observed.text(),'archived-journal-observer');
 assert.equal(await readFile(grantPath,'utf8'),grant.slice(0,at)+"\n  throw Error('archived-credential-operation');"+grant.slice(at),'source evidence remains intact');
 t.diagnostic(JSON.stringify({surface:'actual baseline packager and packaged Worker HTTP/DO',source:sha,archivedFrom:baseline,archivedProductSource:deployed,workerSha256:packaged.workerSha256,currentSetup:true,archivedJournalObserved:true,archivedCredentialExecuted:true,setupRequests:2,dependencyAttempts:1,replayed:false,limits:'Local workerd; synthetic old-source sentinels; no Cloudflare mutation or inference'}));
});
