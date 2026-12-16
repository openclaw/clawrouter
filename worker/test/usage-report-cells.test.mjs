import assert from 'node:assert/strict';
import test from 'node:test';
import {completeFixture,complete} from './usage-complete-fixture.mjs';
import {withUsageRetention} from '../usage-report-visibility.ts';
import {withUsageReportPair} from '../usage-report-store.ts';
import {maintainUsageReportCells} from '../usage-report-cells.ts';
import {completeUsageLimits as limits} from '../usage-report-protocol.ts';

const ttl=15*60000,hour=3600000;
const cellState=s=>s.sql.exec('SELECT folded_rowid AS folded, target_rowid AS target, target_at AS at, healthy FROM usage_report_cell_state')[0];
const maxRowid=s=>s.sql.exec('SELECT COALESCE(MAX(rowid),0) AS n FROM usage_events')[0].n;
const cellCalls=s=>s.sql.exec('SELECT COALESCE(SUM(calls),0) AS n FROM usage_report_cells')[0].n;
// Production's large shards predate the typed projection, so their cuts read the retained ledger.
const retained=s=>s.sql.exec('UPDATE usage_report_events SET report_format_version = 1');
/** The ledger's own retention cleanup: canonical and projection deletes paired in one transaction. */
const expire=(s,cutoff,query,...bindings)=>s.transactionSync(()=>withUsageReportPair(s.sql,()=>withUsageRetention(s.sql,cutoff,()=>s.sql.exec(query,...bindings))));
const plans=f=>f.calls.filter(c=>c.body.action==='groups').map(c=>c.body.allowance.plan);
const strip=({coverage,cut,...rest})=>rest;
/** Movable wall clock for the real alarm handler; the fold fence opens only after a cut TTL. */
function clock(t,start=Date.now()){let at=start;t.mock.method(Date,'now',()=>at);return {get now(){return at},set now(v){at=v}};}
async function fold(c,shard){
 for(let i=0;i<5000;i++){
  const before=cellState(shard);await shard.ledger.alarm();const after=cellState(shard);
  if(after.healthy&&after.folded===after.target&&after.target>=maxRowid(shard))return;
  if(before.folded===after.folded&&before.target===after.target)c.now+=ttl+1;
 }
 assert.fail('fold did not converge');
}
const event=(f,id,at,extra={})=>f.event(id,{occurred_at_ms:at,...extra});
// From the test's original start until the (advanced) test clock.
const recent=(f,c)=>({query:{...f.query,from:f.now-2*hour,to:c.now}});

test('a failed fold retries on an idle shard without advancing or duplicating its batch', async t => {
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 await f.ingest(0,f.event('retry'));
 await s.ledger.alarm();
 c.now+=ttl+1;
 const alarms=[];
 s.ledger.state.storage.setAlarm=async at=>{alarms.push(at-c.now);};
 const before=cellState(s);
 s.sql.exec("CREATE TRIGGER fail_fold AFTER INSERT ON usage_report_cells BEGIN SELECT RAISE(ABORT,'transient'); END");
 await s.ledger.alarm();
 assert.deepEqual(cellState(s),before);
 assert.equal(cellCalls(s),0);
 assert.deepEqual(alarms,[60000]);
 s.sql.exec('DROP TRIGGER fail_fold');
 c.now+=alarms[0];
 await s.ledger.alarm();
 assert.equal(cellState(s).folded,before.target);
 c.now+=500;
 await s.ledger.alarm();
 assert.equal(cellCalls(s),1);
 assert.equal(complete(await f.read(recent(f,c))).metrics.calls,1);
 assert.equal(alarms.at(-1),86400000);
});

test('cells reproduce raw reports exactly across zones, groupings, filters and unaligned edges',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,2),shards=[...f.shards.values()];let seed=7;const rand=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
 const start=c.now-5*86400000,classes=[{cost_basis:'manifest_pricing'},{cost_basis:'policy_fixed'},{cost_basis:'unpriced_usage',actual_cost_micros:9},{cost_basis:'unpriced_usage',actual_cost_micros:0,reporting_estimated_cost_micros:4,reporting_estimate_reason:'est'},{cost_basis:'none',actual_cost_micros:0},{cost_basis:'policy_fixed',actual_cost_micros:1,reporting_estimated_cost_micros:2220000,reporting_estimate_reason:'upstream_manifest_rate'}];
 for(let i=0;i<600;i++){
  // Some rows sit exactly on quarter-hour and local-midnight boundaries.
  const at=i%50===0?Math.floor((start+rand(5*86400000))/900000)*900000:start+rand(5*86400000);
  await f.ingest(i%2,event(f,'e'+i,at,{model:i%11?'m'+rand(3):null,provider:['openai','anthropic'][rand(2)],principal_id:'u'+rand(4)+'@example.com',credential_id:rand(5)?'k'+rand(3):null,status:['success','success','provider_error','denied'][rand(4)],grant_lane:['api_key','subscription',null][rand(3)],input_tokens:rand(4)?rand(900):null,output_tokens:rand(9),cached_input_tokens:rand(3)?rand(300):null,...classes[rand(classes.length)]}));
 }
 shards.forEach(retained);
 const queries=[];
 for(const timezone of ['UTC','Asia/Kathmandu','Pacific/Chatham','America/New_York'])for(const groupBy of ['user','key','model','provider'])
  queries.push({...f.query,timezone,groupBy,from:start+4321,to:c.now-777});
 for(const filters of [{user:'u1@example.com'},{key:{kind:'credential',id:'k1'}},{key:{kind:'session'}},{model:'m2'},{provider:'anthropic'},{status:'denied'},{lane:'subscription'},{costClass:'estimated'},{costClass:'fixed'}])
  queries.push({...f.query,timezone:'Asia/Kathmandu',groupBy:'key',from:start+4321,to:c.now-777,filters});
 queries.push({...f.query,from:start+86400000,to:start+86400000+7*900000}); // exact quarter-hour endpoints
 queries.push({...f.query,from:start+86400000+60000,to:start+86400000+600000}); // no full slot: raw only
 const raw=[];for(const query of queries){f.calls.length=0;raw.push(complete(await f.read({query})));assert.ok(plans(f).every(p=>p==='raw'));}
 for(const s of shards)await fold(c,s);
 for(const [i,query] of queries.entries()){
  f.calls.length=0;const cells=complete(await f.read({query}));
  assert.deepEqual(strip(cells),strip(raw[i]),JSON.stringify(query));
  assert.deepEqual(plans(f),i===queries.length-1?['raw','raw']:['cells','cells']);
 }
 assert.equal(raw[0].metrics.calls,600);assert.ok(raw.some(r=>r.costs.length>4));
});

test('folding during a cut never changes its pages; late rows stay out of cells until a later target',async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 for(let i=0;i<30;i++)await f.ingest(0,event(f,'a'+i,c.now-2*hour+i*60000,{model:'m'+i%3}));
 retained(s);await fold(c,s);const T=cellState(s).target;
 // New rows after the target, then a cut, then the next target's fence opens mid-cut.
 for(let i=0;i<5;i++)await f.ingest(0,event(f,'b'+i,c.now-hour+i,{model:'m9'}));
 await s.ledger.alarm();const next=cellState(s);assert.ok(next.target>T);assert.equal(next.folded,T);
 const query={...f.query,from:c.now-3*hour,to:c.now,groupBy:'model'};
 c.now=next.at+ttl-1000;const base=complete(await f.read({intent:'browse',query}));assert.equal(base.metrics.calls,35);
 for(let i=0;i<4;i++)await f.ingest(0,event(f,'late'+i,c.now-hour+10+i,{model:i%2?'m0':'m-late'}));
 c.now=next.at+ttl+1;await s.ledger.alarm();assert.equal(cellState(s).folded,next.target);
 assert.equal(cellCalls(s),35,'only rows chosen a full cut TTL ago are folded');
 f.calls.length=0;const again=complete(await f.continuation({kind:'report',intent:'browse',cut:base.cut,query:base.query}));
 assert.deepEqual(plans(f),['cells']);assert.deepEqual(strip(again),strip(base));assert.ok(!again.groups.some(g=>g.identity.value==='m-late'));
 const fresh=complete(await f.read({query}));assert.equal(fresh.metrics.calls,39);
});

test('canonical deletes, updates and reused rowids only flag cells; the alarm rebuilds them',async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 const oldest=c.now-30*86400000+2*hour;
 await f.ingest(0,event(f,'expiring',oldest));for(let i=0;i<10;i++)await f.ingest(0,event(f,'r'+i,c.now-hour+i));
 retained(s);await fold(c,s);assert.equal(cellCalls(s),11);
 // A retention delete is below every cut floor: no flag, and expired cells are pruned later.
 expire(s,oldest+1,'DELETE FROM usage_events WHERE occurred_at_ms < ?',oldest+1);
 assert.equal(cellState(s).healthy,1);
 // A late row with an old timestamp takes the max rowid; retention deletes it and its rowid is reused.
 await f.ingest(0,event(f,'old-late',oldest+hour));await s.ledger.alarm();c.now=cellState(s).at+ttl+1;await fold(c,s);
 const reused=maxRowid(s);expire(s,oldest+hour+1,'DELETE FROM usage_events WHERE id = ?','old-late');
 const alarms=[];s.ledger.state.storage.setAlarm=async at=>{alarms.push(at-c.now);};
 assert.equal(cellState(s).healthy,1);await f.ingest(0,event(f,'reuses-rowid',c.now-1000));
 assert.equal(s.sql.exec("SELECT rowid FROM usage_events WHERE id = 'reuses-rowid'")[0].rowid,reused);assert.equal(cellState(s).healthy,0);
 // Nothing is past the folded target, yet the flagged cells get the 500 ms fold wake, not the daily alarm.
 assert.deepEqual(alarms,[500]);
 f.calls.length=0;assert.equal(complete(await f.read(recent(f,c))).metrics.calls,11);assert.deepEqual(plans(f),['raw']);
 // The next alarm drops the cells and restarts the fold from rowid 0 behind a fresh fence.
 await s.ledger.alarm();assert.deepEqual({...cellState(s),at:0},{folded:0,target:maxRowid(s),at:0,healthy:1});assert.equal(cellCalls(s),0);
 await fold(c,s);assert.equal(cellCalls(s),11);
 for(const mutate of ["DELETE FROM usage_events WHERE id = 'r3'","UPDATE usage_events SET status = 'denied' WHERE id = 'r4'"]){
  s.sql.exec(mutate);assert.equal(cellState(s).healthy,0,mutate);await s.ledger.alarm();await fold(c,s);
 }
 f.calls.length=0;const r=complete(await f.read(recent(f,c)));assert.deepEqual(plans(f),['cells']);assert.equal(r.metrics.calls,10);assert.equal(r.metrics.deniedCalls,1);
});

test('fold batches commit with their cursor and meter; compact cells survive pressure',async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 for(let i=0;i<3;i++)await f.ingest(0,event(f,'p'+i,c.now-hour+i));retained(s);
 await s.ledger.alarm();c.now=cellState(s).at+ttl+1;const before=cellState(s);
 s.sql.exec("CREATE TRIGGER fail_fold BEFORE UPDATE OF folded_rowid ON usage_report_cell_state BEGIN SELECT RAISE(ABORT, 'synthetic'); END");
 assert.throws(()=>s.transactionSync(()=>maintainUsageReportCells(s.sql,c.now)),/synthetic/);
 assert.deepEqual(cellState(s),before);assert.equal(cellCalls(s),0);
 assert.equal(s.sql.exec('SELECT bytes FROM usage_report_cell_growth')[0].bytes,0);s.sql.exec('DROP TRIGGER fail_fold');
 await fold(c,s);assert.equal(cellCalls(s),3);
 s.sql.databaseSize=9*1024**3;
 assert.equal(s.transactionSync(()=>maintainUsageReportCells(s.sql,c.now)),null);
 assert.equal(cellCalls(s),3);assert.equal(cellState(s).folded,3);
 await f.ingest(0,event(f,'during-pressure',c.now-10));f.calls.length=0;assert.equal(complete(await f.read(recent(f,c))).metrics.calls,4);assert.deepEqual(plans(f),['cells']);
});

test('cells expire across owners when the shard stops receiving usage',async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0],day=86400000,slot=900000;
 const count=table=>s.sql.exec('SELECT COUNT(*) AS n FROM '+table)[0].n;
 // The last row sits 1 minute before its slot ends, so retention removes it before the slot expires.
 const last=Math.floor((c.now-2*hour)/slot)*slot+14*60000;
 const old=c.now-30*day+hour;
 await f.ingest(s,event(f,'old',old));
 await f.ingest({...s,policyId:'p1'},event(f,'old-policy',old));
 await f.ingest({...s,tenantId:'tenant-previous'},event(f,'old-tenant',old));
 await f.ingest(s,event(f,'last',last));await fold(c,s);assert.equal(cellCalls(s),4);
 // No further ingest: the ordinary alarm removes every expired event and slot.
 c.now+=2*hour;await s.ledger.alarm();assert.equal(count('usage_events'),1);assert.equal(cellCalls(s),1);
 // The alarm that deletes the last row schedules no other, so it must clear the cells itself.
 const alarms=[];s.ledger.state.storage.setAlarm=async at=>{alarms.push(at);};
 c.now=last+30*day+1;await s.ledger.alarm();
 assert.equal(count('usage_events'),0);assert.deepEqual(alarms,[]);
 assert.equal(count('usage_report_cells'),0);assert.deepEqual({...cellState(s)},{folded:0,target:0,at:0,healthy:1});
});

test('a retained shard over the raw limits reports 7 days through cells and a key drilldown',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 // 300,000 canonical rows over 7 days (more than the 250,000 raw-row limit), agent-like locality:
 // runs of 50 calls share a user/key/model.
 s.sql.exec('UPDATE usage_report_visibility SET usable=0');
 s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i+1<300000)
  INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json,principal_key,credential_id)
  SELECT 'v'||i, ? + i*2000, 'tenant','p0','openai',CASE WHEN i%97=0 THEN 'provider_error' ELSE 'success' END,3,
   json_object('model','m'||((i/50)%7),'credential_id','k'||((i/50)%40),'input_tokens',i%100,'actual_cost_micros',3,'cost_basis','manifest_pricing','grant_lane','api_key'),
   'u'||((i/50)%20)||'@example.com','k'||((i/50)%40) FROM n`,c.now-7*86400000+60000);
 const query={...f.query,from:c.now-7*86400000,to:c.now,groupBy:'user'};
 assert.deepEqual(await f.read({query}),{kind:'unavailable',reason:'migration'});
 const started=performance.now();await fold(c,s);const foldMs=performance.now()-started;
 const at=performance.now(),r=complete(await f.read({query})),readMs=performance.now()-at;
 assert.equal(r.metrics.calls,300000);assert.equal(r.rank.distinctGroups,20);assert.equal(r.metrics.inputTokens,300000/100*4950);assert.equal(r.metrics.errorCalls,Math.ceil(300000/97));
 const drill=complete(await f.read({query:{...query,groupBy:'key',filters:{user:r.groups[0].identity.value}}}));
 assert.equal(drill.metrics.calls,r.groups[0].metrics.calls);assert.ok(plans(f).every(p=>p==='cells'));
 t.diagnostic(JSON.stringify({rows:300000,cells:s.sql.exec('SELECT COUNT(*) AS n FROM usage_report_cells')[0].n,foldMs:Math.round(foldMs),reportMs:Math.round(readMs)}));
});

test('a storage-paused shard stays on the ordinary alarm cadence and resumes folding when pressure clears',async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0],day=86_400_000;
 const alarms=[];s.ledger.state.storage.setAlarm=async at=>{alarms.push(at-c.now);};
 await f.ingest(0,event(f,'a',c.now-hour));retained(s);await fold(c,s);
 const sql=s.ledger.sql;s.ledger.sql={exec:sql.exec,databaseSize:9.5*1024**3};
 await s.ledger.alarm();assert.equal(cellCalls(s),0);
 // Repeated ingest and report reads never pull a paused shard back to the 500 ms fold cadence.
 alarms.length=0;for(let i=0;i<3;i++){await f.ingest(0,event(f,'p'+i,c.now-10));complete(await f.read(recent(f,c)));}
 assert.ok(alarms.length>0);assert.ok(alarms.every(delay=>delay===day),JSON.stringify(alarms));
 s.ledger.sql={exec:sql.exec,databaseSize:9*1024**3};alarms.length=0;await f.ingest(0,event(f,'resume',c.now-10));assert.deepEqual(alarms,[500]);
 await fold(c,s);assert.equal(cellCalls(s),5);
});

/** Bulk canonical rows outside the arrival log (as ingest does after an overflow drains). */
function bulk(s,count,at,padding=0,principal='alice@example.com',prefix='bulk-'){
 s.sql.exec('UPDATE usage_report_visibility SET usable=0');
 s.sql.exec("WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i+1<?) INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json,principal_key) SELECT ?||i,?,?,?,'openai','success',0,json_object('model','g','metadata',?),? FROM n",count,prefix,at,s.tenantId,s.policyId,'x'.repeat(padding),principal);
}
const capturedWork=f=>{const captured=[];f.hook=async(call,response)=>{if(call.body.action==='capture')captured.push((await response.clone().json()).value.work);return response;};return captured;};
test('a paused personal report stops at the first excess byte and never publishes its prefix',async t=>{
 const f=await completeFixture(t,1),[s]=f.shards.values();await f.personal();
 s.sql.databaseSize=9.5*1024**3;
 bulk(s,1300,f.now-1000,65536);
 const captured=capturedWork(f);
 for (const query of [f.query, {...f.query,grain:'minute'}, {...f.query,from:f.now-60000}]) {
  assert.deepEqual(await f.read({intent:'browse',query}),{kind:'unavailable',reason:'capacity'});
  const w=captured.at(-1);assert.equal(w.paused,'storage');
  assert.equal(w.plan,'raw');assert.ok(w.bytes>limits.inputBytes&&w.bytes<=limits.inputBytes+66000,JSON.stringify(w));
  assert.deepEqual(w.probe,{rows:w.rows,bytes:w.bytes});assert.equal(plans(f).length,0);assert.equal(f.owner.usageCuts.roots.size,0);
 }
});

test('a paused mixed plan bounds both probes and keeps a fitting owner range',async t=>{
 const c=clock(t),f=await completeFixture(t,1),[s]=f.shards.values();await f.personal();
 bulk(s,1,f.now-hour/2);await fold(c,s);s.sql.databaseSize=9.5*1024**3;
 const captured=capturedWork(f);
 bulk(s,16000,f.now-hour/2,0,'bob@example.com','other-');
 assert.equal(complete(await f.read()).metrics.calls,1);assert.equal(captured[0].plan,'raw');
 bulk(s,1400,f.now-hour/2,65536,'alice@example.com','mine-');
 assert.deepEqual(await f.read(),{kind:'unavailable',reason:'capacity'});
 const w=captured.at(-1);assert.equal(w.paused,'storage');
 assert.ok(w.probe.bytes>limits.inputBytes&&w.probe.bytes<=2*(limits.inputBytes+66000),JSON.stringify(w));
});

test('a rejected cells probe is charged to the report even when the raw plan is chosen',{timeout:60000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 await f.ingest(0,event(f,'a',c.now-hour/2));retained(s);await fold(c,s);
 // 30,000 in-range rows (over the steady-state budget, so the raw plan does not settle it alone), then a 250,001-row
 // unfolded tail outside the requested hour that makes the cells plan too large to run.
 bulk(s,30000,c.now-hour/2,0,'alice@example.com','in-range-');bulk(s,250001,c.now-3*hour);
 const captured=capturedWork(f);
 f.calls.length=0;const r=complete(await f.read({query:{...f.query,from:c.now-hour,to:c.now}}));
 assert.equal(r.metrics.calls,30001);assert.deepEqual(plans(f),['raw']);
 assert.equal(captured[0].plan,'raw');assert.equal(captured[0].rows,30001);assert.ok(captured[0].probe.rows>250000+30001,JSON.stringify(captured[0]));
});

test('an unfolded backlog no target covers yet is retryable, then reports through cells',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0],slot=900000;
 await f.ingest(0,event(f,'a',c.now-hour/2));retained(s);await fold(c,s);
 // A writer that schedules no fold (a rollback writer, or a bulk load) leaves 250,001 rows in a whole slot past a fully folded target.
 bulk(s,250001,Math.floor((c.now-hour)/slot)*slot+1000);assert.equal(cellState(s).folded,cellState(s).target);
 const query={...f.query,from:c.now-2*hour,to:c.now};
 assert.deepEqual(await f.read({query}),{kind:'unavailable',reason:'migration'});
 await fold(c,s);f.calls.length=0;
 assert.equal(complete(await f.read({query})).metrics.calls,250002);assert.deepEqual(plans(f),['cells']);
});

test('a narrow personal read while cells catch up takes the indexed raw plan, not the shared row budget',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,5),shards=[...f.shards.values()];
 for(const s of shards){await f.ingest(s,event(f,'a-'+s.policyId,c.now-10*60000));retained(s);await fold(c,s);}
 // 210,000 unfolded rows of another user per shard: each cells plan fits alone, all five exceed the 1,000,000 shared rows.
 for(const s of shards)bulk(s,210000,c.now-5*60000,0,'bob@example.com');
 const captured=capturedWork(f);
 await f.personal(shards.map(s=>s.policyId));
 for(const size of [0,9.5*1024**3]){
  for(const s of shards)s.sql.databaseSize=size;
  f.calls.length=0;captured.length=0;
  const r=complete(await f.read(recent(f,c)));
  assert.equal(r.metrics.calls,5);assert.deepEqual(plans(f),Array(5).fill('raw'));
  assert.equal(captured.length,5);
  for(const w of captured){assert.equal(w.plan,'raw');assert.equal(w.rows,1);assert.ok(w.probe.rows<100,JSON.stringify(w));}
 }
});

test('retained personal reads skip the shared tail when no whole slot has a scoped cell',async t=>{
 const c=clock(t,Date.UTC(2026,11,11,12,7)),f=await completeFixture(t,1),[s]=f.shards.values(),day=24*hour;
 await f.personal();
 await f.ingest(s,event(f,'foreign',f.now-hour/2,{principal_id:'bob@example.com'}));
 await f.ingest(s,event(f,'edge',f.now-1000));
 retained(s);await fold(c,s);
 bulk(s,26000,f.now-hour/2,0,'bob@example.com','foreign-');
 bulk(s,4500,f.now-hour/2,1700,'alice@example.com','recent-');
 bulk(s,500,f.now-10*day,1700,'alice@example.com','older-');
 const captured=capturedWork(f);
 for(const span of [hour,7*day,30*day]){
  const query={...f.query,from:f.now-span},r=complete(await f.read({intent:'browse',query})),w=captured.at(-1);
  const calls=span===30*day?5001:4501;
  assert.equal(r.metrics.calls,calls);assert.equal(w.plan,'raw');assert.equal(w.rows,calls);
  assert.equal(w.bytes>limits.classifiedBytes/limits.shards,span===30*day);
  assert.deepEqual(w.probe,{rows:calls,bytes:w.bytes});assert.equal(w.afterFold.rows,1);
  complete(await f.continuation({kind:'release',query:r.query,cut:r.cut}));
 }
});

test('personal plans avoid an unrelated short tail and never measure fully folded edges twice', async t=>{
 const c=clock(t,Date.UTC(2026,11,11,12,7)),f=await completeFixture(t,1),[s]=f.shards.values();await f.personal();
 bulk(s,1,c.now-hour/2,0,'bob@example.com','foreign-');await fold(c,s);
 bulk(s,15000,c.now-hour/2,0,'bob@example.com','tail-');bulk(s,1,c.now-hour/2);
 const captured=capturedWork(f);
 assert.equal(complete(await f.read()).metrics.calls,1);assert.equal(captured[0].probe.rows,1);
 bulk(s,1200,f.now-1,1000,'alice@example.com','edge-');await fold(c,s);
 assert.equal(complete(await f.read()).metrics.calls,1201);
 const w=captured.at(-1);assert.equal(w.rows,1200);assert.equal(w.probe.bytes,w.bytes);
});

test('a winning personal raw plan only probes one matching cell before rejecting a wide tail',async t=>{
 const c=clock(t,Date.UTC(2026,11,11,12,7)),f=await completeFixture(t,1),[s]=f.shards.values();
 await f.personal();
 bulk(s,5000,f.now-hour);
 s.sql.exec("UPDATE usage_events SET event_json=json_object('model',id)");
 await fold(c,s);
 assert.equal(s.sql.exec('SELECT COUNT(*) AS n FROM usage_report_cells')[0].n,5000);
 bulk(s,26000,f.now-hour,0,'bob@example.com','foreign-');
 const captured=capturedWork(f);
 for(const days of [7,30]){
  const query={...f.query,from:f.now-days*24*hour,groupBy:'provider'};
  const r=complete(await f.read({query})),w=captured.at(-1);
  assert.equal(r.metrics.calls,5000);assert.equal(w.plan,'raw');assert.equal(w.rows,5000);
  assert.equal(w.probe.rows,5000+5001+1);
 }
});

test('while cells catch up, the raw plan never runs when it would read more raw rows than the cells plan',{timeout:60000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 // 40,000 folded in-range rows that aggregate into one cell each, then a 30,000-row unfolded tail outside the range:
 // the raw plan visits fewer rows in total, but the cells plan classifies fewer raw rows.
 s.sql.exec('UPDATE usage_report_visibility SET usable=0');
 s.sql.exec("WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i+1<40000) INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json,principal_key) SELECT 'spread-'||i,?,?,?,'openai','success',0,json_object('model','m'||i),'alice@example.com' FROM n",c.now-hour,s.tenantId,s.policyId);
 retained(s);await fold(c,s);bulk(s,30000,c.now-3*hour);
 f.calls.length=0;const r=complete(await f.read({query:{...recent(f,c).query,groupBy:'user'}}));
 assert.equal(r.metrics.calls,40000);assert.deepEqual(plans(f),['cells']);
});

test('while cells catch up, a raw plan with fewer rows but more bytes never displaces cells that fit the shared limit',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,2),shards=[...f.shards.values()],slot=900000,inRange=Math.floor((c.now-hour)/slot)*slot+1000;
 // Each shard: 24,000 folded in-range rows of about 1.6 KB, then a 25,001-row unfolded tail of about 1 KB outside the range.
 // Alone, either plan fits a shard; together the two raw plans exceed the shared 64 MiB, the two cells plans do not.
 for(const s of shards){bulk(s,24000,inRange,1600,'alice@example.com','in-');retained(s);await fold(c,s);bulk(s,25001,c.now-3*hour,1000,'bob@example.com','tail-');}
 f.calls.length=0;const r=complete(await f.read({query:{...f.query,from:Math.floor((c.now-2*hour)/slot)*slot,to:Math.floor(c.now/slot)*slot,groupBy:'user'}}));
 assert.equal(r.metrics.calls,48000);assert.deepEqual(plans(f),['cells','cells']);
});

test('a cells plan chosen while cells catch up is charged no more than measuring each plan once',{timeout:60000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0],slot=900000,inRange=Math.floor((c.now-hour)/slot)*slot+1000;
 // 1,000 folded in-range rows of about 1.7 KB, then a 26,000-row unfolded tail of small rows outside the range:
 // the raw plan reads fewer rows but more bytes, so cells run.
 bulk(s,1000,inRange,1700,'alice@example.com','in-');retained(s);await fold(c,s);bulk(s,26000,c.now-3*hour,0,'bob@example.com','tail-');
 const from=Math.floor((c.now-2*hour)/slot)*slot,to=Math.floor(c.now/slot)*slot,captured=capturedWork(f);
 f.calls.length=0;assert.equal(complete(await f.read({query:{...f.query,from,to,groupBy:'user'}})).metrics.calls,1000);assert.deepEqual(plans(f),['cells']);
 const raw=s.sql.exec('SELECT COUNT(*) AS rows, TOTAL(length(CAST(event_json AS BLOB))) AS bytes FROM usage_events WHERE occurred_at_ms >= ? AND occurred_at_ms < ?',from,to)[0],w=captured[0];
 assert.equal(w.plan,'cells');assert.deepEqual(w.probe,{rows:raw.rows+w.rows+w.cellRows,bytes:raw.bytes+w.bytes});
});

test('a sparse unfolded tail keeps the cells shortcut: the speculative raw probe stops at a shard share of the byte budget',{timeout:120000},async t=>{
 const c=clock(t),f=await completeFixture(t,1),s=[...f.shards.values()][0],slot=900000,inRange=Math.floor((c.now-hour)/slot)*slot+1000;
 // 26,000 folded in-range rows of about 2 KiB, then 10,001 small unfolded rows outside the range. One survives at a high
 // rowid (as after deletes), so the tail spans more than the 25,000-row lag while it is small enough for the cells shortcut.
 bulk(s,26000,inRange,2048,'alice@example.com','in-');retained(s);await fold(c,s);bulk(s,10000,c.now-3*hour,0,'bob@example.com','tail-');
 s.sql.exec("INSERT INTO usage_events(rowid,id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json,principal_key) VALUES (?,'gap',?,?,?,'openai','success',0,json_object('model','g'),'bob@example.com')",cellState(s).folded+25001,c.now-3*hour,s.tenantId,s.policyId);
 const from=Math.floor((c.now-2*hour)/slot)*slot,to=Math.floor(c.now/slot)*slot,captured=capturedWork(f);
 f.calls.length=0;assert.equal(complete(await f.read({query:{...f.query,from,to,groupBy:'user'}})).metrics.calls,26000);assert.deepEqual(plans(f),['cells']);
 // Beyond the cells measurement, the abandoned raw probe is charged at most one shard's share plus the row that crossed it,
 // not the 25,001 rows (about 52 MB) a row-bounded probe visits.
 const w=captured[0],[{max}]=s.sql.exec('SELECT MAX(length(CAST(event_json AS BLOB))) AS max FROM usage_events');
 assert.equal(w.plan,'cells');assert.ok(w.probe.bytes-w.bytes<=limits.classifiedBytes/limits.shards+max,JSON.stringify(w));
});

test('raw edges that alone exceed the limits are capacity even while a fold target is pending',{timeout:60000},async t=>{
 // Fix the offset within a slot: at a UTC quarter hour, now - 1s is in the previous, foldable slot.
 const c=clock(t,Date.UTC(2026,11,11,12,7)),f=await completeFixture(t,1),s=[...f.shards.values()][0];
 await f.ingest(0,event(f,'a',c.now-hour/2));retained(s);await fold(c,s);
 // 1,025 rows of 64 KiB in the range's trailing partial slot, which always stays raw.
 bulk(s,1025,c.now-1000,65536);await s.ledger.alarm();
 assert.ok(cellState(s).folded<cellState(s).target,'a new fold target is pending');
 assert.deepEqual(await f.read({query:{...f.query,from:c.now-hour,to:c.now}}),{kind:'unavailable',reason:'capacity'});
});

test('initial personal model reports fit across partly folded shared retained ledgers',{timeout:120000},async t=>{
 const c=clock(t,Date.parse('2026-11-26T12:00:00Z')),f=await completeFixture(t,2),shards=[...f.shards.values()];
 const day=24*hour,owner='alice@example.com',tailRows=24000,olderRows=3072,recentRows=3072;
 // Canonical-only historical writes leave projection coverage incomplete. Keep the real
 // arrival log, indexes and cell triggers active; fold only the prefix via the real alarm.
 function seed(shard,batch,count,start,span){
  const insert=shard.db.prepare(`INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,status_code,input_tokens,output_tokens,total_tokens,
    actual_cost_micros,event_json,grant_key,grant_lane,principal_id,principal_key,credential_id,cost_basis) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  shard.transactionSync(()=>{for(let i=0;i<count;i++){
   const mine=i%8===0,principal=mine?owner:'bob@example.com',key=(mine?'alice':'bob')+'-credential-'+i%11;
   const model=!mine?'foreign-only-model':batch==='older'?'historical-model':'recent-model-'+(i/8)%3;
   const id='usage-'+shard.policyId+'-'+batch+'-'+i,at=start+Math.floor(span*i/count);
   // Full accounting metadata, not request bodies, artificial padding, or oversized IDs.
   const e=f.event(id,{occurred_at_ms:at,policy_id:shard.policyId,principal_id:principal,credential_id:key,key_id:key,model,
    input_tokens:200,output_tokens:30,total_tokens:230,cached_input_tokens:110,cache_write_input_tokens:0,reasoning_output_tokens:8,
    capability:'llm.responses',request_format:'openai.responses',grant_key:'openai:api_key:shared-policy',auth_type:'api_key',
    request_id:'req-'+id,trace_id:'000000000000000000000000'+String(i).padStart(8,'0'),span_id:'00000000'+String(i).padStart(8,'0'),
    client:'openclaw-agent',project_id:'synthetic-shared-workspace',agent_id:'synthetic-agent',parent_agent_id:null,session_id:'synthetic-session-'+i%40,
    compound_request_id:null,compound_request_stage:null,compound_request_index:null,compound_request_size:null,compound_request_started_at_ms:null,
    reserved_cost_micros:14,reserved_input_tokens:200,reserved_output_tokens:60,pricing_ref:'openai/synthetic-model/standard-2026-09',
    pricing_effective_at:'2026-09-01T00:00:00Z',requested_service_tier:'default',served_service_tier:'default',duration_ms:350,
    content_retained:false,content_ref:null,reporting_known_cost_micros:7,reporting_estimated_cost_micros:null,reporting_estimate_reason:null});
   insert.run(id,at,shard.tenantId,shard.policyId,e.provider,e.status,e.status_code,e.input_tokens,e.output_tokens,e.total_tokens,
    e.actual_cost_micros,JSON.stringify(e),e.grant_key,e.grant_lane,principal,principal,key,e.cost_basis);
  }});
 }
 const tailBytes=[];
 for(const s of shards){
  seed(s,'older',olderRows,f.now-26*day,15*day);seed(s,'recent',recentRows,f.now-6*day,4*day);
  await fold(c,s);assert.equal(cellCalls(s),olderRows+recentRows);
  seed(s,'tail',tailRows,f.now-day,22*hour);await s.ledger.alarm();
  const state=cellState(s);assert.equal(state.folded,olderRows+recentRows);assert.equal(state.target-state.folded,tailRows);
  const [{bytes}]=s.sql.exec('SELECT SUM(length(CAST(event_json AS BLOB))) AS bytes FROM usage_events WHERE rowid > ?',state.folded);
  // Each old cells plan fit alone (<=25k candidates, <=64 MiB) but the two together did not.
  assert.ok(bytes>32*1024**2&&bytes<64*1024**2,String(bytes));tailBytes.push(bytes);
 }
 // The exact fresh browse URL the personal Usage screen sends, with a real local session cookie.
 const {localLogin}=await import('../local-auth.ts'),{sessionUsageReport}=await import('../usage-report-session.ts'),{sha256Hex}=await import('../utils.ts');
 const kv=new Map(),token='synthetic-test-login',origin='https://console.example';
 Object.assign(f.env,{CLAWROUTER_LOCAL_AUTH:'enabled',CLAWROUTER_LOCAL_ADMIN_EMAIL:owner,CLAWROUTER_ADMIN_TOKEN_SHA256:await sha256Hex(token),
  POLICY_KV:{get:async(k,type)=>type==='json'?JSON.parse(kv.get(k)??'null'):kv.get(k)??null,put:async(k,v)=>kv.set(k,v),list:async()=>({keys:[],list_complete:true})}});
 await f.personal(shards.map(s=>s.policyId));
 assert.equal((await f.direct('/users/create',{email:owner,record:{role:'user',tenantId:'tenant',enabled:true,groups:[]}})).status,200);
 const login=await localLogin(new Request(origin+'/v1/session/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({token})}),f.env);
 assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 for(const days of [7,30])await t.test(days+' days',async t=>{
  const captures=[],executed=[];
  f.hook=async(call,response)=>{if(['capture','groups'].includes(call.body.action)){
   const {value}=await response.clone().json();if(call.body.action==='capture')captures.push({source:value.cut.source,...value.work});else executed.push(value.work);
  }return response;};
  const request=new Request(origin+'/v1/session/usage/report?days='+days+'&groupBy=model&intent=browse',{headers:{cookie}}),start=performance.now();
  const response=await sessionUsageReport(request,f.env),body=await response.json();
  t.diagnostic(JSON.stringify({days,status:response.status,reason:body.reason,wallMs:Math.round(performance.now()-start),tailBytes,captures,executed}));
  assert.deepEqual(captures.map(w=>w.source),['retained_ledger','retained_ledger']);assert.equal(response.status,200,JSON.stringify(body));
  const r=complete(body),recentCalls=2*(recentRows+tailRows)/8,olderCalls=days===30?2*olderRows/8:0,calls=recentCalls+olderCalls;
  assert.equal(r.query.filters.user,owner);assert.ok(r.cut);assert.equal(r.metrics.calls,calls);assert.equal(r.metrics.inputTokens,200*calls);
  assert.equal(r.metrics.outputTokens,30*calls);assert.equal(r.metrics.cachedInputTokens,110*calls);assert.equal(r.recordedChargeMicros,7*calls);
  assert.deepEqual(Object.fromEntries(r.groups.map(g=>[g.identity.value,g.metrics.calls])),{
   'recent-model-0':recentCalls/3,'recent-model-1':recentCalls/3,'recent-model-2':recentCalls/3,...(olderCalls?{'historical-model':olderCalls}:{})});
  assert.deepEqual(executed.map(w=>[w.plan,w.rows]),[['raw',calls/2],['raw',calls/2]]);
  assert.ok(executed.reduce((sum,w)=>sum+w.bytes,0)<=64*1024**2);
 });
});

test('partial storage reclamation stays fenced across restart and refolds without double counting', async t => {
  const c = clock(t), f = await completeFixture(t, 1), s = [...f.shards.values()][0];
  s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2001)
    INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json)
    SELECT 'r'||i, ?, 'tenant','p0','openai','success',3,json_object('model','m'||i,'actual_cost_micros',3) FROM n`, c.now - hour);
  await fold(c, s);
  assert.equal(cellCalls(s), 2001);
  const pressure = { exec: s.sql.exec, databaseSize: 9 * 1024 ** 3 };
  // Simulate an already full logical growth meter independently of the physical ceiling.
  s.sql.exec('UPDATE usage_report_cell_growth SET bytes = ?', 64*1024**2+1);
  assert.equal(s.transactionSync(() => maintainUsageReportCells(pressure, c.now)), c.now);
  assert.equal(cellCalls(s), 1);
  assert.equal(cellState(s).healthy, 2);
  const { ensureUsageReportCells, usableCells } = await import('../usage-report-cells.ts');
  assert.equal(ensureUsageReportCells(s.sql), false);
  assert.equal(usableCells(s.sql), null);
  assert.equal(complete(await f.read({...recent(f,c), query:{...recent(f,c).query,groupBy:'provider'}})).metrics.calls, 2001);
  assert.equal(s.transactionSync(() => maintainUsageReportCells(pressure,c.now)),null);
  assert.equal(cellCalls(s),0);
  assert.equal(s.transactionSync(() => maintainUsageReportCells(pressure,c.now)),null,'no refold loop');
  s.sql.exec('UPDATE usage_report_cell_growth SET bytes = 0');
  assert.equal(s.transactionSync(() => maintainUsageReportCells(pressure,c.now)),null,'latch survives reclamation');
  await fold(c, s);
  assert.equal(cellCalls(s), 2001);
});

test('an idle busy owner prunes at most one expired cell batch per alarm',async t=>{
 const c=clock(t),f=await completeFixture(t,1),[s]=f.shards.values();
 s.sql.databaseSize=9*1024**3;
 s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2001)
   INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,actual_cost_micros,event_json)
   SELECT 'r'||i, ?, 'tenant','p0','openai','success',3,json_object('model','m'||i,'actual_cost_micros',3) FROM n`,c.now-30*24*hour+hour);
 await f.ingest(0,event(f,'recent',c.now-hour));await fold(c,s);
 const alarms=[];s.ledger.state.storage.setAlarm=async at=>{alarms.push(at-c.now);};
 c.now+=2*hour;await s.ledger.alarm();assert.equal(cellCalls(s),2);assert.deepEqual(alarms,[500]);
 await s.ledger.alarm();assert.equal(cellCalls(s),1);
 assert.ok(s.sql.exec('SELECT bytes FROM usage_report_cell_growth')[0].bytes<1024);
});

test('net cell growth credits deletion of pre-upgrade keys, but never banks negative bytes',async t=>{
 const c=clock(t),f=await completeFixture(t,1),[s]=f.shards.values();
 const bytes=()=>s.sql.exec('SELECT bytes FROM usage_report_cell_growth')[0].bytes;
 const at=c.now-hour;
 const add=async model=>{await f.ingest(s,event(f,model,at,{model}));await fold(c,s);};
 await add('old1');await add('old2');
 // Recreate the pre-upgrade schema while keeping its real cell rows and fold cursor.
 s.sql.exec('DROP TRIGGER usage_report_cell_grow');s.sql.exec('DROP TRIGGER usage_report_cell_shrink');
 s.sql.exec('DROP TABLE usage_report_cell_growth');
 const {ensureUsageReportCells}=await import('../usage-report-cells.ts');
 assert.equal(ensureUsageReportCells(s.sql),false);assert.equal(bytes(),0);
 await add('new1');const charged=bytes();assert.ok(charged>256);
 s.sql.exec("DELETE FROM usage_report_cells WHERE model='old1'");assert.equal(bytes(),0);
 s.sql.exec("DELETE FROM usage_report_cells WHERE model='old2'");assert.equal(bytes(),0);
 await add('new2');assert.equal(bytes(),charged);
});

test('two fitting 40 MiB retained tails are retryable together only when folding can bring them under budget',{timeout:60000},async t=>{
 const c=clock(t,Date.UTC(2026,11,11,12,7)),f=await completeFixture(t,2),shards=[...f.shards.values()];
 await f.personal(shards.map(s=>s.policyId));
 const day=24*hour,at=c.now-2*hour;
 for(const s of shards){
  s.sql.databaseSize=9*1024**3;
  await f.ingest(s,event(f,'prefix-'+s.policyId,at));retained(s);await fold(c,s);
 }
 const query={...f.query,from:c.now-7*day,to:c.now};
 for(const s of shards){bulk(s,640,at,65536);await s.ledger.alarm();}
 const captured=capturedWork(f);f.calls.length=0;
 assert.deepEqual(await f.read({query,intent:'browse'}),{kind:'unavailable',reason:'migration'});
 assert.equal(captured.length,2);assert.ok(captured.every(w=>w.bytes>40*1024**2&&w.bytes<limits.inputBytes&&w.afterFold.bytes===0));
 assert.deepEqual(plans(f),[]);
 c.now+=ttl+1;
 for(const s of shards)await fold(c,s);
 assert.equal(complete(await f.read({query})).metrics.calls,1282);
 assert.deepEqual(plans(f),['cells','cells']);
 // The same amount in the last partial slot stays raw, even after folding.
 for(const s of shards){bulk(s,640,query.to-1,65536,'alice@example.com','edge-');await s.ledger.alarm();}
 assert.deepEqual(await f.read({query}),{kind:'unavailable',reason:'capacity'});
});
