import assert from 'node:assert/strict';
import test from 'node:test';
import {completeFixture, complete} from './usage-complete-fixture.mjs';
import {UsageLedgerObject} from '../ledgers.ts';
import {reportCutTtlMs, reportDayMs} from '../usage-report-range.ts';

// Even the default exceeds the shared raw byte limit. Run with USAGE_PRESSURE_FULL=1 for
// four million real canonical events (2.93M owned), not repeated shard responses.
const perShard = process.env.USAGE_PRESSURE_FULL === '1' ? 2_000_000 : 320_000;
const end = Date.UTC(2026, 11, 11, 12, 7), owner = 'alice@example.com';
function seed(s, start, count, from, span) {
  // History predates projection and the arrival log. Keep canonical triggers, rollups and indexes live.
  s.sql.exec('UPDATE usage_report_visibility SET usable = 0');
  s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i+1<?),
    events AS (SELECT 'usage-'||?||'-'||(?+i) AS id, CAST(? + i*?/? AS INTEGER) AS at,
      CASE WHEN i%400<293 THEN ? ELSE 'bob@example.com' END AS principal,
      CASE WHEN i%400<293 THEN 'm'||((i/400)%4) ELSE 'foreign' END AS model FROM n)
    INSERT INTO usage_events(id,occurred_at_ms,tenant_id,policy_id,provider,status,status_code,input_tokens,output_tokens,total_tokens,
      actual_cost_micros,event_json,principal_id,principal_key,credential_id,cost_basis,grant_lane)
    SELECT id,at,'tenant',?,'openai','success',200,42,8,50,7,
      json_object('id',id,'occurred_at_ms',at,'principal_id',principal,'model',model,'provider','openai','status','success',
        'status_code',200,'input_tokens',42,'output_tokens',8,'cached_input_tokens',12,'reasoning_output_tokens',3,
        'actual_cost_micros',7,'cost_basis','manifest_pricing','grant_lane','api_key','credential_id','key','request_format','openai.responses'),
      principal,principal,'key','manifest_pricing','api_key' FROM events`, count,s.policyId,start,from,span,count,owner,s.policyId);
}

test('retained personal 7/30-day reports and lazy activity at 9 GiB', {timeout:600000}, async t => {
  let now=end-reportCutTtlMs-1;
  t.mock.method(Date,'now',()=>now);
  const f=await completeFixture(t,2), shards=[...f.shards.values()];
  await f.personal(shards.map(s=>s.policyId));
  const old=perShard*0.4, recent=perShard-old;
  for(const s of shards){
    s.sql.databaseSize=9*1024**3;
    seed(s,0,old,end-29*reportDayMs,21*reportDayMs);
    seed(s,old,recent,end-6*reportDayMs,6*reportDayMs-3600000);
    await s.ledger.alarm();
    assert.equal(s.sql.exec('SELECT target_rowid FROM usage_report_cell_state')[0].target_rowid,perShard);
  }
  now=end;
  const start=performance.now();
  for(const s of shards){
    for(let i=0;i<perShard/2000;i++){
      await s.ledger.alarm();
      if(i===1)s.ledger=new UsageLedgerObject(s.ledger.state); // restart with the target outstanding
    }
    await s.ledger.alarm();
    assert.equal(s.sql.exec('SELECT folded_rowid FROM usage_report_cell_state')[0].folded_rowid,perShard);
    assert.equal(s.sql.exec('SELECT SUM(calls) AS n FROM usage_report_cells')[0].n,perShard);
    assert.equal(s.sql.exec('SELECT SUM(request_count) AS n FROM usage_rollups')[0].n,perShard);
    assert.equal(s.sql.exec('SELECT COUNT(*) AS n FROM usage_events')[0].n,perShard);
    assert.equal(s.sql.exec('SELECT COUNT(*) AS n FROM usage_report_events')[0].n,0);
  }
  t.diagnostic(JSON.stringify({events:perShard*2,foldMs:Math.round(performance.now()-start),shards:shards.map(s=>s.sql.exec('SELECT bytes, (SELECT COUNT(*) FROM usage_report_cells) AS cells FROM usage_report_cell_growth')[0])}));
  for(const days of [7,30])for(const intent of ['summary','browse']){
    const query={...f.query,from:end-days*reportDayMs,to:end};
    const work=[];
    f.hook=async(call,response)=>{
      if(call.body.action==='capture'){
        const {value}=await response.clone().json();
        assert.equal(value.cut.source,'retained_ledger');work.push(value.work);
      }
      return response;
    };
    f.calls.length=0;
    const started=performance.now(),r=complete(await f.read({intent,query}));
    const calls=2*(days===7?recent:perShard)*293/400;
    t.diagnostic(JSON.stringify({days,intent,calls,ms:Math.round(performance.now()-started),work}));
    assert.equal(r.metrics.calls,calls);assert.equal(r.metrics.inputTokens,calls*42);assert.equal(r.metrics.outputTokens,calls*8);
    assert.equal(r.metrics.cachedInputTokens,calls*12);assert.equal(r.metrics.reasoningOutputTokens,calls*3);
    assert.equal(r.recordedChargeMicros,calls*7);assert.deepEqual(r.costs,[{lane:'api',costClass:'calculated',calls,amountMicros:calls*7}]);
    assert.equal(r.groups.length,4);assert.ok(r.groups.every(g=>g.identity.value.startsWith('m')&&g.metrics.calls===calls/4));
    assert.equal(work.length,2);assert.ok(work.every(w=>w.plan==='cells'&&w.rows===0&&w.probe.rows===w.cellRows&&w.cellRows<20000));
    assert.ok(!f.calls.some(c=>c.body.action==='events'));
    if(intent==='browse'){
      const page=complete(await f.continuation({kind:'events',query:r.query,cut:r.cut,pageSize:25}));
      assert.equal(page.events.length,25);assert.ok(page.nextCursor);assert.ok(page.events.every(e=>e.model.startsWith('m')));
      complete(await f.continuation({kind:'release',query:r.query,cut:r.cut}));
    }
  }
});
