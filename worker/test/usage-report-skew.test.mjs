import './typescript-setup.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {completeFixture,complete} from './usage-complete-fixture.mjs';
import {sqliteFixture} from './sqlite-storage.mjs';
const {UsageLedgerObject}=await import('../ledgers.ts');
import {requireBaselineCommit} from '../../test/helpers/personal-usage-baseline.mjs';

// The deployed complete-usage engine before report cells; gradual rollout mixes it with this one.
const baseline='fcdf6900c94ca71fa29411c3b239da8029c98321';
// The deployed ledger with report cells, which still writes every shard's projection.
const cellsRelease='ee02a155e0c3dbec3769ec5beb52fd792745aefc';
async function previous(t,commit=baseline){
 const scratch=resolve('.openclaw/tmp');await mkdir(scratch,{recursive:true});
 const dir=await mkdtemp(join(scratch,'usage-skew-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 execFileSync('tar',['-xf','-','-C',dir],{input:execFileSync('git',['archive',commit,'package.json','worker','shared','packages/provider-plugin-contract/src'],{maxBuffer:64*1024*1024})});
 return {Ledger:(await import(join(dir,'worker/ledgers.ts'))).UsageLedgerObject,read:(await import(join(dir,'worker/usage-report.ts'))).readCompleteUsage};
}
const ttl=15*60000;
/** Two retained shards with folded cells, each servable by the current or the previous ledger code. */
async function mixed(t){
 let at=Date.now();const start=at;t.mock.method(Date,'now',()=>at);
 const old=await previous(t),f=await completeFixture(t,2),shards=[...f.shards.values()];
 for(let i=0;i<24;i++)await f.ingest(i%2,f.event('e'+i,{occurred_at_ms:at-2*3600000+i*271000,model:'m'+i%3,principal_id:'u'+i%2+'@example.com'}));
 for(const s of shards){s.sql.exec('UPDATE usage_report_events SET report_format_version = 1');
  const storage={storage:{sql:s.sql,transactionSync:s.transactionSync,getAlarm:async()=>null,setAlarm:async()=>{}}};
  s.current=s.ledger;s.previous=new old.Ledger(storage);
  for(let i=0;i<4;i++){await s.current.alarm();at+=ttl+1;}}
 const query={...f.query,from:start-3*3600000,to:at,groupBy:'model'};
 return {f,shards,old,query,use:(s,which)=>{s.ledger=s[which];}};
}
const strip=({coverage,cut,...rest})=>rest;

test('either service version reads shards of either version with identical totals',{timeout:60000},async t=>{
 if(!requireBaselineCommit(t,baseline))return;
 const {f,shards,old,query,use}=await mixed(t);
 const expected=complete(await f.read({query}));assert.equal(expected.metrics.calls,24);
 assert.ok(f.calls.filter(c=>c.body.action==='groups').every(c=>c.body.allowance.plan==='cells'));
 // Previous service, current shards: no negotiation, so shards answer with the legacy measure.
 f.calls.length=0;const legacy=complete(await old.read(f.env,f.verify,{kind:'report',intent:'summary',query}));
 assert.deepEqual(strip(legacy),strip(expected));assert.ok(f.calls.filter(c=>c.path==='/complete-usage').every(c=>c.body.allowance?.plan===undefined));
 // Current service, previous shards (one or both): legacy pages, same exact report.
 use(shards[0],'previous');f.calls.length=0;assert.deepEqual(strip(complete(await f.read({query}))),strip(expected));
 use(shards[1],'previous');assert.deepEqual(strip(complete(await f.read({query}))),strip(expected));
});

test('a shard that changes version between capture and pages fails closed or stays legacy',{timeout:60000},async t=>{
 if(!requireBaselineCommit(t,baseline))return;
 const {f,shards,query,use}=await mixed(t);
 // Negotiated capture on current code, then the previous version serves groups: no plan echo.
 f.hook=(call,response)=>{if(call.body.action==='capture'&&call.name===[...f.shards.keys()][0])use(shards[0],'previous');return response;};
 assert.deepEqual(await f.read({query}),{kind:'unavailable',reason:'source'});
 // Legacy capture on previous code, then current code serves its legacy allowance unchanged.
 use(shards[0],'previous');
 f.hook=(call,response)=>{if(call.body.action==='capture')use(shards[0],'current');return response;};
 f.calls.length=0;const r=complete(await f.read({query}));assert.equal(r.metrics.calls,24);
 assert.equal(f.calls.find(c=>c.body.action==='groups'&&c.name===[...f.shards.keys()][0]).body.allowance.plan,undefined);
 // A forged plan echo from a current shard is also rejected.
 f.hook=async(call,response)=>{if(call.body.action!=='groups')return response;const body=await response.json();body.value.work.plan='raw';return Response.json(body);};
 assert.deepEqual(await f.read({query}),{kind:'unavailable',reason:'source'});
});

test('rollback writer inserts and retention deletes keep folded cells exact; roll-forward folds them',{timeout:60000},async t=>{
 if(!requireBaselineCommit(t,baseline))return;
 const {f,shards,query,use}=await mixed(t),s=shards[0],cells=()=>s.sql.exec('SELECT COALESCE(SUM(calls),0) AS n FROM usage_report_cells')[0].n;
 let at=Date.now();t.mock.method(Date,'now',()=>at);const step=async()=>{for(let i=0;i<4;i++){await s.ledger.alarm();at+=15*60000+1;}};
 // A folded row close to retention, so the rollback writer's own cleanup deletes it below every cut floor.
 // (It is not the newest rowid: deleting that one would make the next insert reuse it and flag the cells.)
 await f.ingest(s,f.event('near-expiry',{occurred_at_ms:at-30*86400000+2*3600000}));await f.ingest(s,f.event('recent',{occurred_at_ms:query.from+7200000}));await step();
 const folded=cells();assert.equal(folded,14);
 use(s,'previous');at+=2*3600000;
 for(let i=0;i<5;i++)await f.ingest(s,f.event('rollback-'+i,{occurred_at_ms:query.from+3600000+i,model:'m'+i%2}));
 assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM usage_events WHERE id = 'near-expiry'")[0].n,0);
 assert.equal(s.sql.exec('SELECT healthy FROM usage_report_cell_state')[0].healthy,1);assert.equal(cells(),folded);
 use(s,'current');const later={...query,to:at};
 f.calls.length=0;const r=complete(await f.read({query:later}));assert.equal(r.metrics.calls,24+1+5);
 assert.ok(f.calls.filter(c=>c.body.action==='groups').every(c=>c.body.allowance.plan==='cells'));
 await step();assert.equal(cells(),folded+5-1,'roll-forward folds the rollback rows and prunes the expired cell');
 assert.equal(complete(await f.read({query:later})).metrics.calls,30);
});

test('upgrade from a previous-version shard keeps its rows, rollups and open continuation, then folds cells',{timeout:60000},async t=>{
 if(!requireBaselineCommit(t,baseline))return;
 let at=Date.now();t.mock.method(Date,'now',()=>at);
 const old=await previous(t),f=await completeFixture(t,1),[name]=[...f.shards.keys()],prior=f.shards.get(name);
 // The shard's schema and history are written by the previous ledger only.
 const storage=sqliteFixture(t),durable={storage:{...storage,getAlarm:async()=>null,setAlarm:async()=>{}}};
 const s={...storage,tenantId:prior.tenantId,policyId:prior.policyId,ledger:new old.Ledger(durable)};f.shards.set(name,s);
 for(let i=0;i<12;i++)await f.ingest(0,f.event('old'+i,{occurred_at_ms:at-3600000+i*60000,model:'m'+i%3}));
 s.sql.exec('UPDATE usage_report_events SET report_format_version = 1');
 assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'usage_report_cells'")[0].n,0);
 const query={...f.query,from:at-2*3600000,to:at,groupBy:'model'};
 const browse=complete(await old.read(f.env,f.verify,{kind:'report',intent:'browse',query}));assert.equal(browse.metrics.calls,12);
 const ledger=()=>s.sql.exec('SELECT COUNT(*) AS n, TOTAL(json_extract(event_json, \'$.input_tokens\')) AS input FROM usage_events')[0];
 const rollups=()=>s.sql.exec('SELECT TOTAL(request_count) AS n, TOTAL(input_tokens) AS input FROM usage_rollups')[0];
 const [rows,rolled]=[ledger(),rollups()];
 // Upgrade: the current ledger opens the same storage.
 s.ledger=new UsageLedgerObject(durable);
 assert.deepEqual([ledger(),rollups()],[rows,rolled]);
 // The continuation opened before the upgrade still reads the same cut.
 const continued=complete(await f.continuation({kind:'report',intent:'browse',cut:browse.cut,query}));
 assert.deepEqual(strip(continued),strip(browse));
 // New traffic and the alarm fold the old history; reports use cells and stay exact.
 await f.ingest(0,f.event('new0',{occurred_at_ms:at-1000}));
 for(let i=0;i<4;i++){await s.ledger.alarm();at+=ttl+1;}
 assert.equal(s.sql.exec('SELECT COALESCE(SUM(calls),0) AS n FROM usage_report_cells')[0].n,13);
 f.calls.length=0;const later={...query,to:at};const r=complete(await f.read({query:later}));
 assert.equal(r.metrics.calls,13);assert.ok(f.calls.filter(c=>c.body.action==='groups').every(c=>c.body.allowance.plan==='cells'));
 assert.equal(rollups().n,rolled.n+1);
});

test('history that predates the projection: upgrade stops extending its unread projection and reclaims it; rollback and migration stay exact',{timeout:120000},async t=>{
 if(!requireBaselineCommit(t,cellsRelease))return;
 let at=Date.now();const start=at;t.mock.method(Date,'now',()=>at);
 const old=await previous(t,cellsRelease),f=await completeFixture(t,1),[name]=[...f.shards.keys()],prior=f.shards.get(name);
 // Canonical rows written before the reporting projection existed (the pre-projection ledger schema).
 const storage=sqliteFixture(t),alarms=[],logs=[];
 storage.sql.exec('CREATE TABLE usage_events (id TEXT PRIMARY KEY, occurred_at_ms INTEGER NOT NULL, tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL, status_code INTEGER, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, actual_cost_micros INTEGER NOT NULL, event_json TEXT NOT NULL)');
 for(let i=0;i<300;i++){const e={...f.event('pre'+i,{occurred_at_ms:start-3600000+i*1000,model:'m'+i%3}),tenant_id:prior.tenantId,policy_id:prior.policyId};
  storage.sql.exec('INSERT INTO usage_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',e.id,e.occurred_at_ms,e.tenant_id,e.policy_id,e.provider,e.status,e.status_code,e.input_tokens,e.output_tokens,e.total_tokens,e.actual_cost_micros,JSON.stringify(e));}
 const durable={storage:{...storage,getAlarm:async()=>null,setAlarm:async next=>{alarms.push(next-at);}}};
 const s={...storage,tenantId:prior.tenantId,policyId:prior.policyId,ledger:new old.Ledger(durable)};f.shards.set(name,s);
 const count=table=>s.sql.exec('SELECT COUNT(*) AS n FROM '+table)[0].n;
 const canonical=()=>({...s.sql.exec("SELECT COUNT(*) AS n, TOTAL(json_extract(event_json, '$.input_tokens')) AS input FROM usage_events")[0]});
 const truth=()=>Object.fromEntries(s.sql.exec("SELECT json_extract(event_json, '$.model') AS m, COUNT(*) AS n FROM usage_events GROUP BY m").map(r=>[r.m,r.n]));
 const rollups=()=>s.sql.exec('SELECT TOTAL(request_count) AS n FROM usage_rollups')[0].n;
 // Alarm steps (attribution, rollups, reclaim, cell folds) until every row is folded, opening each fold fence.
 const settle=async()=>{for(let i=0;i<200;i++){await s.ledger.alarm();const c=s.sql.exec('SELECT folded_rowid AS f, target_rowid AS g, healthy AS h FROM usage_report_cell_state')[0];
  if(c.h&&c.f===c.g&&c.g>=s.sql.exec('SELECT MAX(rowid) AS n FROM usage_events')[0].n)return;at+=ttl+1;}assert.fail('alarm steps did not settle');};
 const query=()=>({...f.query,from:start-2*3600000,to:at,groupBy:'model'});
 const byModel=r=>Object.fromEntries(r.groups.map(g=>[g.identity.value,g.metrics.calls]));
 const read=async(source,plan='cells')=>{f.calls.length=0;const r=complete(await f.read({query:query()})),groups=f.calls.filter(c=>c.body.action==='groups');
  assert.ok(groups.length&&groups.every(c=>c.body.allowance.plan===plan&&c.body.cut.source===source));assert.deepEqual(byModel(r),truth());return r;};
 // The deployed writer projects every new row, but coverage never verified the older history: no reader uses the copy.
 for(let i=0;i<2300;i++)await f.ingest(0,f.event('deployed'+i,{occurred_at_ms:at-1800000+i*700,model:'m'+i%3,principal_id:'u'+i%4+'@example.com'}));
 await settle();assert.equal(count('usage_report_events'),2300);
 assert.equal((await read('retained_ledger')).metrics.calls,2600);
 // The released ledger sheds cells at 9 GiB. Upgrade must fold from the very same
 // retained database, without waiting for space to drop below 8 GiB.
 storage.sql.databaseSize=9*1024**3;
 await s.ledger.alarm();assert.equal(count('usage_report_cells'),0);
 // Upgrade: ingest stops extending the unread projection and wakes the alarm, which reclaims it 2,000 rows per step.
 s.ledger=new UsageLedgerObject(durable);t.mock.method(console,'log',line=>{try{logs.push(JSON.parse(line).event);}catch{}});
 const [rows,rolled]=[canonical(),rollups()];alarms.length=0;
 await f.ingest(0,f.event('upgraded',{occurred_at_ms:at-1000,model:'m0'}));
 assert.equal(count('usage_report_events'),2300);assert.deepEqual(alarms,[500]);
 await s.ledger.alarm();assert.equal(count('usage_report_events'),300);assert.ok(!logs.includes('usage_report_projection_reclaimed'));
 await s.ledger.alarm();assert.equal(count('usage_report_events'),0);assert.equal(logs.filter(e=>e==='usage_report_projection_reclaimed').length,1);
 // Only the derived copy goes: the canonical ledger and its rollups keep every row.
 assert.deepEqual(canonical(),{n:rows.n+1,input:rows.input+1});assert.equal(rollups(),rolled+1);
 await settle();assert.equal((await read('retained_ledger')).metrics.calls,2601);
 // Rollback: the deployed writer extends the unread projection again and reports stay exact. Roll-forward reclaims it.
 s.ledger=new old.Ledger(durable);for(let i=0;i<3;i++)await f.ingest(0,f.event('rollback'+i,{occurred_at_ms:at-500+i,model:'m1'}));
 // Cells derive from each release's classifier SQL. The rolled-back release drops cells with another definition:
 // its read stays exact on the raw plan, then its own alarm refolds and cells serve again.
 assert.equal(count('usage_report_events'),3);assert.equal((await read('retained_ledger','raw')).metrics.calls,2604);
 await s.ledger.alarm();assert.equal(count('usage_report_cells'),0);
 storage.sql.databaseSize=0;
 await settle();assert.equal((await read('retained_ledger')).metrics.calls,2604);
 s.ledger=new UsageLedgerObject(durable);await s.ledger.alarm();assert.equal(count('usage_report_events'),0);
 // The explicit migration still rebuilds the projection: rows ingested during its round are projected, the alarm never
 // reclaims a projection in a current round, and once complete its cuts serve the same exact report through cells.
 const migrate=async()=>{const r=await s.ledger.fetch(new Request('https://private/reporting-migration',{method:'POST',body:JSON.stringify({apply:true,batchSize:1000,now:at})}));assert.equal(r.status,200);return r.json();};
 assert.equal((await migrate()).complete,false);assert.equal(count('usage_report_events'),1000);
 await f.ingest(0,f.event('during-round',{occurred_at_ms:at-100,model:'m2'}));await s.ledger.alarm();assert.equal(count('usage_report_events'),1001);
 while(!(await migrate()).complete);assert.equal(count('usage_report_events'),canonical().n);
 await settle();assert.equal((await read('projection')).metrics.calls,2605);
 // A shard first written after the projection shipped keeps its trusted projection and its writes.
 const fresh=f.addShard(prior.tenantId,'fresh');await f.ingest(fresh,f.event('fresh0',{occurred_at_ms:at-100}));await fresh.ledger.alarm();
 assert.equal(fresh.sql.exec('SELECT COUNT(*) AS n FROM usage_report_events')[0].n,1);
});

test('fixed-tariff estimates projected by the previous release are reclassified on upgrade and roll-forward; rollback keeps its own classifier',{timeout:120000},async t=>{
 if(!requireBaselineCommit(t,cellsRelease))return;
 let at=Date.now();const start=at;t.mock.method(Date,'now',()=>at);
 const old=await previous(t,cellsRelease),f=await completeFixture(t,1),[name]=[...f.shards.keys()],prior=f.shards.get(name);
 // A shard first written by the previous release, whose projection it trusts.
 const storage=sqliteFixture(t),durable={storage:{...storage,getAlarm:async()=>null,setAlarm:async()=>{}}};
 const s={...storage,tenantId:prior.tenantId,policyId:prior.policyId,ledger:new old.Ledger(durable)};f.shards.set(name,s);
 // New-producer fixed-tariff calls (1 µ$ debit, 2,220,000 µ$ upstream estimate) drained into the previous ledger.
 const fixed=(id,when)=>f.event(id,{occurred_at_ms:when,model:'neon',cost_basis:'policy_fixed',actual_cost_micros:1,reporting_estimated_cost_micros:2220000,reporting_estimate_reason:'upstream_manifest_rate'});
 for(let i=0;i<3;i++)await f.ingest(0,f.event('plain'+i,{occurred_at_ms:at-3000000+i}));
 for(let i=0;i<2;i++)await f.ingest(0,fixed('drained'+i,at-2000000+i));
 const projected=()=>s.sql.exec("SELECT cost_class AS c, report_format_version AS v FROM usage_report_events WHERE model = 'neon' ORDER BY id").map(r=>r.c+'/'+r.v);
 assert.deepEqual(projected(),['fixed/2','fixed/2']);
 const debits=()=>s.sql.exec('SELECT TOTAL(actual_cost_micros) AS n FROM usage_events')[0].n,debited=debits();
 const query=(filters={})=>({...f.query,from:start-3600000,to:at,groupBy:'model',filters});
 const read=async(filters)=>{f.calls.length=0;const r=complete(await f.read({intent:'browse',query:query(filters)}));
  return {r,costs:Object.fromEntries(r.costs.map(c=>[c.costClass,[c.calls,c.amountMicros]])),sources:[...new Set(f.calls.filter(c=>c.body.action==='groups').map(c=>c.body.cut.source))]};};
 const activity=async r=>Object.fromEntries(complete(await f.continuation({kind:'events',query:r.query,cut:r.cut,pageSize:100})).events.filter(e=>e.model==='neon').map(e=>[e.id,[e.costClass,e.reportingCostMicros,e.recordedChargeMicros]]));
 const settle=async()=>{for(let i=0;i<50;i++){await s.ledger.alarm();const c=s.sql.exec('SELECT folded_rowid AS f, target_rowid AS g, healthy AS h FROM usage_report_cell_state')[0];
  const pending=s.sql.exec('SELECT COUNT(*) AS n FROM usage_report_projection_repair WHERE last_rowid < upper_rowid')[0].n;
  if(!pending&&c.h&&c.f===c.g&&c.g>=s.sql.exec('SELECT MAX(rowid) AS n FROM usage_events')[0].n)return;at+=ttl+1;}assert.fail('alarm steps did not settle');};
 const pendingRead=async calls=>{
  // Until the repair completes the projection is not read: the retained ledger already uses this classifier.
  const v=await read();assert.deepEqual(v.sources,['retained_ledger']);assert.deepEqual(v.costs.estimated,[calls,calls*2220000]);assert.equal(v.costs.fixed,undefined);
 };
 const upgraded=async(calls,pending=true)=>{
  if(pending)await pendingRead(calls);let v;
  await settle();assert.deepEqual(projected(),Array(calls).fill('estimated/3'));
  v=await read();assert.deepEqual(v.sources,['projection']);assert.deepEqual(v.costs.estimated,[calls,calls*2220000]);assert.equal(v.costs.fixed,undefined);
  assert.equal(v.r.recordedChargeMicros,3*7+calls);
  assert.deepEqual(Object.values(await activity(v.r)),Array(calls).fill(['estimated',2220000,1]));
  assert.equal((await read({costClass:'estimated'})).r.metrics.calls,calls);assert.equal((await read({costClass:'fixed'})).r.metrics.calls,0);
 };
 // A cut opened under the previous classifier, still within its 15-minute lifetime after the upgrade.
 const pre=complete(await f.read({intent:'browse',query:query()}));assert.deepEqual(Object.fromEntries(pre.costs.map(c=>[c.costClass,[c.calls,c.amountMicros]])).fixed,[2,2]);
 // Upgrade: the redefined cells arm a repair of every row the previous release projected.
 s.ledger=new UsageLedgerObject(durable);
 assert.deepEqual({...s.sql.exec('SELECT last_rowid AS l, upper_rowid AS u FROM usage_report_projection_repair')[0]},{l:0,u:5});
 // The completed repair qualifies the projection again, but the pre-upgrade cut restarts instead of mixing classifiers.
 await pendingRead(2);await s.ledger.alarm();assert.deepEqual(projected(),['estimated/3','estimated/3']);
 for(const kind of ['report','events'])assert.equal((await f.continuation({kind,...(kind==='report'?{intent:'browse'}:{pageSize:100}),cut:pre.cut,query:pre.query})).kind,'restart');
 await upgraded(2,false);
 // Rollback: format-3 rows stop the previous release trusting the projection, so its reads use its own classifier.
 s.ledger=new old.Ledger(durable);await f.ingest(0,fixed('late0',start-1000000));
 assert.deepEqual(projected(),['estimated/3','estimated/3','fixed/2']);
 const back=await read();assert.deepEqual(back.sources,['retained_ledger']);assert.deepEqual(back.costs.fixed,[3,3]);assert.equal(back.costs.estimated,undefined);
 // Roll-forward re-arms and repairs the row written during the rollback.
 s.ledger=new UsageLedgerObject(durable);await upgraded(3);
 // Canonical events and debits never change.
 assert.equal(debits(),debited+1);
 assert.deepEqual(s.sql.exec("SELECT json_extract(event_json,'$.cost_basis') AS b, actual_cost_micros AS a FROM usage_events WHERE id LIKE 'drained%' OR id = 'late0'").map(r=>r.b+':'+r.a),Array(3).fill('policy_fixed:1'));
});

test('v0.6.0 rollback during reclamation keeps the pause threshold and exact accounting', {timeout:60000}, async t => {
  const stable = 'f39c7dc32f0aebfbf9925bcf6d322b76b2a556b9';
  if (!requireBaselineCommit(t,stable)) return;
  let at = Date.UTC(2026,11,11,12);
  t.mock.method(Date,'now',()=>at);
  const old = await previous(t,stable), f = await completeFixture(t,1), [name] = f.shards.keys();
  const storage = sqliteFixture(t), durable = {storage:{...storage,getAlarm:async()=>null,setAlarm:async()=>{}}};
  const shard = {...storage,tenantId:'tenant',policyId:'p0',ledger:new old.Ledger(durable)};
  f.shards.set(name,shard);
  const {sql} = storage, gib = 1024 ** 3;
  const read = async () => complete(await f.read({query:{...f.query,from:f.now-7200000,to:at}}));
  const add = i => f.ingest(shard,f.event('stable-'+i,{occurred_at_ms:f.now-3600000+i,credential_id:'key-'+i}));
  for(let i=0;i<2001;i++) await add(i);
  await shard.ledger.alarm(); at+=ttl+1; await shard.ledger.alarm();
  const before = await read(); assert.equal(before.metrics.calls,2001);
  assert.equal(sql.exec("SELECT 1 FROM sqlite_master WHERE name='usage_report_cell_growth'").length,0);
  shard.ledger = new UsageLedgerObject(durable); sql.databaseSize=9*gib;
  await shard.ledger.alarm(); at+=ttl+1; await shard.ledger.alarm(); await shard.ledger.alarm();
  assert.equal(sql.exec('SELECT COUNT(*) AS n FROM usage_report_cells')[0].n,2001);
  const query={...f.query,from:f.now-7200000,to:at};
  const report=complete(await f.read({query,intent:'browse'}));
  const page=complete(await f.continuation({kind:'events',cut:report.cut,query:report.query,pageSize:3}));
  assert.ok(page.nextCursor);
  sql.exec('UPDATE usage_report_cell_growth SET bytes=?',64*1024**2+1);
  await shard.ledger.alarm();
  assert.equal(sql.exec('SELECT healthy FROM usage_report_cell_state')[0].healthy,2);
  shard.ledger = new UsageLedgerObject(durable);
  const next=complete(await f.continuation({kind:'events',cut:report.cut,query:report.query,pageSize:3,cursor:page.nextCursor}));
  assert.equal(next.events.length,3); assert.notEqual(next.events[0].id,page.events[0].id);
  shard.ledger = new old.Ledger(durable);
  await add(2001);
  shard.ledger = new UsageLedgerObject(durable); sql.databaseSize=8.5*gib;
  await shard.ledger.alarm();
  assert.equal(sql.exec('SELECT resume_at FROM usage_report_cell_growth')[0].resume_at,7.75*gib);
  assert.equal(sql.exec('SELECT target_rowid FROM usage_report_cell_state')[0].target_rowid,0);
  sql.databaseSize=7.75*gib; await shard.ledger.alarm(); at+=ttl+1; await shard.ledger.alarm(); await shard.ledger.alarm();
  const after = await read();
  assert.equal(after.metrics.calls,2002); assert.equal(after.recordedChargeMicros,before.recordedChargeMicros+7);
  assert.equal(sql.exec('SELECT SUM(calls) AS n FROM usage_report_cells')[0].n,2002);
  assert.equal(sql.exec('SELECT SUM(request_count) AS n FROM usage_rollups')[0].n,2002);
});
