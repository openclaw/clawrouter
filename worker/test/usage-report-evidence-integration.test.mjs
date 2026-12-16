import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { usageReportFixture } from "./usage-report-fixture.mjs";
const { anthropicHardBudgetGuardReceipt, softHostedToolReceipt } = await import("./usage-report-cost-fixture.mjs");
test("real Anthropic guard reservation and soft tool component keep honest costs through ingestion, old history and migration",async()=>{
 const {event:guard,reservation}=await anthropicHardBudgetGuardReceipt();
 const soft=await softHostedToolReceipt();
 const now=Math.max(guard.occurred_at_ms,soft.occurred_at_ms)+1000;
 const f=usageReportFixture(now);
 f.insert(guard);f.insert(soft);
 const original=f.db.prepare("SELECT id, actual_cost_micros, event_json FROM usage_events ORDER BY id").all();
 f.open();
 const check=fixture=>{
  const report=fixture.report(),page=fixture.events(fixture.query(),100).events;
  assert.equal(report.metrics.calls,2);
  assert.deepEqual(report.costs.find(c=>c.costClass==="unknown"),{lane:"api",costClass:"unknown",calls:1,amountMicros:0});
  assert.equal(report.costs.find(c=>c.costClass==="partial").amountMicros,56);
  const retained=page.find(e=>e.id===guard.id),partial=page.find(e=>e.id===soft.id);
  assert.equal(retained.costClass,"unknown");assert.equal(retained.reportingCostMicros,null);assert.equal(retained.recordedChargeMicros,reservation.reservedMicros);
  assert.equal(partial.costClass,"partial");assert.equal(partial.reportingCostMicros,56);assert.equal(partial.recordedChargeMicros,56);
  assert.deepEqual(report.groups.find(g=>g.value===guard.model).costs,[{lane:"api",costClass:"unknown",calls:1,amountMicros:0}]);
  assert.deepEqual(report.groups.find(g=>g.value===soft.model).costs,[{lane:"api",costClass:"partial",calls:1,amountMicros:56}]);
  assert.ok(!JSON.stringify({report,page}).includes("private-fixture-handle"));
  return {report,page};
 };
 const before=check(f);assert.equal(before.report.historySource,"retained_ledger");
 const preview=f.migrate({batchSize:1});assert.equal(preview.dryRun,true);
 assert.deepEqual(f.db.prepare("SELECT id, actual_cost_micros, event_json FROM usage_events ORDER BY id").all(),original);
 while(!f.migrate({apply:true,batchSize:1}).complete) {check(f);}
 const after=check(f);assert.equal(after.report.historySource,"projection");assert.deepEqual(after.page,before.page);
 assert.deepEqual(f.db.prepare("SELECT id, actual_cost_micros, event_json FROM usage_events ORDER BY id").all(),original);
 const g=usageReportFixture(now),ledger=g.open();
 await g.ingest(ledger,guard);await g.ingest(ledger,soft);
 assert.equal(check(g).report.historySource,"projection");
 assert.deepEqual(g.db.prepare("SELECT actual_cost_micros FROM usage_events ORDER BY id").all().map(r=>r.actual_cost_micros).sort((a,b)=>a-b),[56,reservation.reservedMicros].sort((a,b)=>a-b));
});
