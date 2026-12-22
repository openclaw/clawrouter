import { usageCutoffs, usageDayMs } from "./usage-sharding.ts";
import type { DailyUsage, UsageDay } from "../shared/usage-report.ts";
import { emptyUsageMetrics, usageMetricKeys } from "../shared/usage-report.ts";
import type { PersonalUsageEvents, PersonalUsageReport, PersonalUsageEvent, UsageCostSummary, UsageGroupBy, UsageMetrics, UsageReportGroup } from "../shared/usage-report.ts";
import { usageStub, usageTransportFailure } from "./usage-ledger-client.ts";
import type { AccessSession, Env } from "./types.ts";
import { normalizeEmail, sha256Hex } from "./utils.ts";
import { HttpError } from "./http-error.ts";
import { parseUsageReportRange, reportDayMs, reportRetentionMs } from "./usage-report-range.ts";
import type { UsageAggregateRow, UsageEventPosition, UsageReportQuery, UsageReportShard, UsageReportMigrationOptions, UsageReportMigrationEffect, UsageReportHistory } from "./usage-report-protocol.ts";
import type { CompleteUsageQuery, CompleteUsageReport, CompleteUsageEvents, CompleteUsageEvent, CompleteUsageOutcome, UsageAdditives, CompleteUsageGroup, UsageGroupIdentity, UsageCoverage } from '../shared/usage-report.ts';
import { completeUsageLimits as limits, reportCellSlotMs, completeUsageBuckets, validateCompleteUsageQuery, usageJsonBytes,
  UsageVisibilityError, stableUsageJson as stable, exact as nonnegative, checkAggregate, fitsShard, usageCostClasses as classes, usageCostLanes as lanes,
  type UsageVisibilityCut, type UsageBinding as PrivateBinding, type UsageCapture as PrivateCapture, type UsageAddress as Policy,
  type UsageShardInput, type UsageShardResult, type UsageCandidateSize, type UsageGroupPage, type CompleteAggregateRow } from './usage-report-protocol.ts';

const filterNames = ["model", "provider", "key", "status", "costClass", "lane"] as const;
function invalid(message: string): never { throw new HttpError(400, "invalid_usage_query", message); }
export function parseUsageReportQuery(params: URLSearchParams, now = Date.now()) {
  for (const key of params.keys()) if (!["from", "to", "days", "timezone", "groupBy", "cursor", "limit", ...filterNames].includes(key)) invalid("unsupported usage parameter: " + key);
  for (const key of params.keys()) if (params.getAll(key).length > 1) invalid("duplicate usage parameters are not allowed");
  const groupBy = params.get("groupBy") ?? "model";
  if (!["model", "provider", "key"].includes(groupBy)) invalid("groupBy must be model, provider, or key");
  const filters: UsageReportQuery["filters"] = {};
  for (const name of filterNames) { const value = params.get(name); if (value !== null) { if (!value || value.length > 512) invalid("invalid exact filter"); filters[name] = value; } }
  if (filters.costClass && !classes.has(filters.costClass) || filters.lane && !lanes.has(filters.lane)) invalid("invalid cost classification");
  const limit = Number(params.get("limit") ?? 25);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) invalid("limit must be 1..100");
  return { range: parseUsageReportRange(params, now), groupBy: groupBy as UsageGroupBy, filters, limit };
}
interface Cursor { v: 1; binding: string; position: UsageEventPosition & { shard: string }; now: number }
function decodeCursor(value: string): Cursor {
  if (value.length > 16384) invalid("invalid usage cursor");
  try {
    const cursor = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)))) as Cursor;
    if (cursor.v !== 1 || typeof cursor.binding !== "string" || !Number.isSafeInteger(cursor.now) || !Number.isSafeInteger(cursor.position?.at) || typeof cursor.position?.id !== "string" || !cursor.position.id || cursor.position.id.length > 8192 || typeof cursor.position.shard !== "string" || cursor.position.shard.length > 1200) invalid("invalid usage cursor");
    return cursor;
  } catch { return invalid("invalid usage cursor"); }
}
function encodeCursor(cursor: Cursor): string { return btoa(Array.from(new TextEncoder().encode(JSON.stringify(cursor)), b => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function cursorBinding(principal: string, policies: Policy[], query: ReturnType<typeof parseUsageReportQuery>): Promise<string> {
  const scope = policies.map(p => [p.tenantId, p.policyId]).sort((a, b) => compareUsageIds(JSON.stringify(a), JSON.stringify(b)));
  const data = JSON.stringify([principal, scope, query.range.from, query.range.to, query.range.timezone, query.groupBy, query.filters]);
  return sha256Hex(data);
}
/** Max eight concurrent shard calls; any rejected/non-2xx shard rejects the whole read. */
export async function mapUsageShards<T>(policies: Policy[], fetchShard: (policy: Policy) => Promise<T>): Promise<T[]> {
  const unique = [...new Map(policies.map(p => [JSON.stringify([p.tenantId, p.policyId]), p])).values()];
  const results = new Array<T>(unique.length);
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(limits.fanout, unique.length) }, async () => { while (index < unique.length) { const i = index++; results[i] = await fetchShard(unique[i]); } }));
  return results;
}
function safeSum(a: number, b: number): number {
  const value = a + b;
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0 || !Number.isSafeInteger(value)) throw new HttpError(422, "usage_range_too_large", "usage totals exceed exact numeric bounds; choose a narrower range or filter");
  return value;
}
function addMetrics(target: UsageMetrics, source: UsageMetrics) { for (const key of usageMetricKeys) target[key] = safeSum(target[key], source[key]); }
function addCost(target: UsageCostSummary[], row: Pick<UsageAggregateRow, "lane" | "costClass" | "calls" | "amountMicros">) {
  let cost = target.find(c => c.lane === row.lane && c.costClass === row.costClass);
  if (!cost) { cost = { lane: row.lane, costClass: row.costClass, calls: 0, amountMicros: 0 }; target.push(cost); }
  cost.calls = safeSum(cost.calls, row.calls); cost.amountMicros = safeSum(cost.amountMicros, row.amountMicros);
}
// SQLite BINARY is UTF-8 ordering, not locale ordering (nor UTF-16 for astral characters).
export function compareUsageIds(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}
function mergedHistory(shards: UsageReportHistory[]): Required<Omit<UsageReportHistory, "detailFrom">> {
  return {
    historyComplete: shards.every(s => s.historyComplete),
    projectionComplete: shards.every(s => s.projectionComplete !== false),
    historySource: shards.some(s => s.historySource === "retained_ledger") ? "retained_ledger" : "projection",
  };
}
export function mergeUsageReports(shards: UsageReportShard[], query: ReturnType<typeof parseUsageReportQuery>, now = Date.now()): PersonalUsageReport {
  const report: PersonalUsageReport = { range: query.range, groupBy: query.groupBy, metrics: emptyUsageMetrics(), costs: [], groups: [], buckets: query.range.buckets.map(b => ({ ...b, metrics: emptyUsageMetrics(), costs: [] })), groupsTruncated: shards.some(s => s.groupsTruncated), ...mergedHistory(shards), generatedAt: now };
  const groups = new Map<string | null, UsageReportGroup>();
  for (const shard of shards) for (const row of shard.rows) {
    if (row.dimension === "total") { addMetrics(report.metrics, row); addCost(report.costs, row); }
    else if (row.dimension === "bucket") { const bucket = report.buckets[Number(row.value)]; if (bucket) { addMetrics(bucket.metrics, row); addCost(bucket.costs, row); } }
    else if (row.dimension === "group") {
      const value = row.value === null ? null : String(row.value);
      let group = groups.get(value);
      if (!group) { group = { value, metrics: emptyUsageMetrics(), costs: [] }; groups.set(value, group); }
      addMetrics(group.metrics, row); addCost(group.costs, row);
    }
  }
  report.groupsTruncated ||= groups.size > 100;
  report.groups = [...groups.values()].sort((a, b) => compareUsageIds(a.value, b.value)).slice(0, 100);
  return shards.some(s => s.detailLimited) ? Object.assign(report, usageHistoryLimits(query.range.from, latestDetailClock(shards, now))) : report;
}
function latestDetailClock(shards: UsageReportHistory[], now: number) {
  return shards.reduce((at, shard) => Math.max(at, (shard.detailFrom ?? now - reportDayMs) + reportDayMs), now);
}
function usageHistoryLimits(from: number, now: number) {
  return from < now - reportDayMs ? { detailFrom: now - reportDayMs, historicalBucketMs: reportCellSlotMs } : {};
}
// V1 binds the serialized address; complete cursors bind a sorted vector index.
type LocatedEvent = { event: Pick<PersonalUsageEvent, "occurredAt" | "id">; shard: number | string };
function eventOrder(a: LocatedEvent, b: LocatedEvent) {
  return b.event.occurredAt - a.event.occurredAt || compareUsageIds(b.event.id, a.event.id) ||
    (typeof a.shard === "number" && typeof b.shard === "number" ? b.shard - a.shard : compareUsageIds(String(b.shard), String(a.shard)));
}
interface EventShard extends UsageReportHistory { detailLimited?: true; shard?: string; events: PersonalUsageEvent[] }
export function mergeUsageEvents(shards: EventShard[], limit: number) {
  const ordered = shards.flatMap(s => s.events.map(event => ({ event, shard: s.shard ?? "" }))).sort(eventOrder);
  const selected = ordered.slice(0, limit), last = selected.at(-1);
  return { events: selected.map(row => row.event), lastShard: last?.shard, hasMore: ordered.length > limit, ...mergedHistory(shards) };
}
/** Principal and policy scope are arguments supplied exclusively by verified session authority. */
export async function personalUsage(env: Env, policies: Policy[], principalId: string, params: URLSearchParams, events = false, now = Date.now()): Promise<PersonalUsageReport | PersonalUsageEvents> {
  const principal = normalizeEmail(principalId);
  if (!principal) throw new HttpError(401, "access_session_required", "a verified session principal is required");
  const cursor = params.has("cursor") ? decodeCursor(params.get("cursor")!) : null;
  if (cursor && !events) invalid("cursor is only supported for events");
  if (cursor && (cursor.now > now || now - cursor.now > reportRetentionMs)) invalid("usage cursor has expired");
  const query = parseUsageReportQuery(params, cursor?.now ?? now);
  const binding = await cursorBinding(principal, policies, query);
  if (cursor && cursor.binding !== binding) invalid("cursor does not match this owner and query");
  // Retention continues advancing during pagination. Keep query binding anchored, clip only SQL execution.
  const sqlRange = { ...query.range, retentionStart: now - reportRetentionMs, from: Math.min(query.range.to, Math.max(query.range.from, now - reportRetentionMs)) };
  const shards = await mapUsageShards(policies, async policy => {
    const shard = JSON.stringify([policy.tenantId, policy.policyId]);
    const request: UsageReportQuery = { ...query, range: sqlRange, principal, ...policy };
    const response = await usageStub(env, policy.tenantId, policy.policyId).fetch("https://clawrouter.internal/" + (events ? "personal-events" : "personal-report"), { method: "POST", body: JSON.stringify({ query: request, limit: query.limit, before: cursor?.position, includeEqualId: cursor ? compareUsageIds(shard, cursor.position.shard) < 0 : false }) });
    if (response.status === 422) throw new HttpError(422, "usage_range_too_large", "choose a shorter usage range");
    if (!response.ok) throw new HttpError(503, "usage_report_unavailable", "personal usage is unavailable; retry later");
    const result = await response.json<UsageReportShard | EventShard>();
    return events ? { ...result, shard } : result;
  });
  if (!events) return mergeUsageReports(shards as UsageReportShard[], query, now);
  const detailLimited = shards.some(s => s.detailLimited), clock = latestDetailClock(shards, now);
  const pages = (shards as EventShard[]).map(s => detailLimited ? { ...s, events: s.events.filter(e => e.occurredAt >= clock - reportDayMs) } : s);
  const merged = mergeUsageEvents(pages, query.limit), last = merged.events.at(-1);
  return { ...(detailLimited ? usageHistoryLimits(query.range.from, clock) : {}), events: merged.events, historyComplete: merged.historyComplete, projectionComplete: merged.projectionComplete, historySource: merged.historySource, nextCursor: merged.hasMore && last ? encodeCursor({ v: 1, binding, now: cursor?.now ?? now, position: { at: last.occurredAt, id: last.id, shard: merged.lastShard! } }) : null };
}

/** Operator/private tooling only: deliberately not wired to any public route.
 * Defaults to a dry-run; call each batch explicitly, with separate apply authorization. */
export async function migrateUsageReportShard(env: Env, policy: Policy, options: UsageReportMigrationOptions = {}) {
  const response = await usageStub(env, policy.tenantId, policy.policyId).fetch("https://clawrouter.internal/reporting-migration", { method: "POST", body: JSON.stringify(options) });
  if (!response.ok) throw new HttpError(503, "usage_migration_unavailable", "reporting migration did not acknowledge a batch");
  return response.json<{ dryRun: boolean; examined: number; projected: number; lastRowid: number; upperRowid: number; complete: boolean; previouslyComplete: boolean; effects: UsageReportMigrationEffect[] }>();
}

interface VerifiedUsageCaller { session: AccessSession; actor: string; sessionBinding: string; audience: 'admin' | 'personal' }
type UsageVerifier = () => Promise<VerifiedUsageCaller | null>;
interface CompleteRead {
  kind: 'report' | 'events' | 'validate' | 'release'; query: CompleteUsageQuery;
  intent?: 'summary' | 'browse' | 'export'; requestedFrom?: number; cut?: string; cursor?: string; pageSize?: number;
}
interface InventoryEvidence { revision: string; captureAudit: UsageCoverage['captureAudit']; addresses?: Policy[] }
interface ResolvedUsage { binding: PrivateBinding; addresses: Policy[]; inventory: InventoryEvidence; personal: boolean; owner?: string }
type Failure = Exclude<CompleteUsageOutcome<never>,{kind:'complete'}>;
class CompleteFailure extends Error {
  readonly outcome: Failure;
  readonly category?: UsageReadDiagnostic['category'];
  constructor(outcome: Failure, category?: UsageReadDiagnostic['category']) {
    super(outcome.kind);
    this.outcome = outcome;
    this.category = category;
  }
}
function failComplete(kind: 'restart' | 'unavailable', reason: string): never { throw new CompleteFailure({kind,reason} as Failure); }
function identityCompare(a: UsageGroupIdentity, b: UsageGroupIdentity): number {
  return compareUsageIds(a.owner, b.owner) || compareUsageIds(a.value, b.value);
}
function emptyAdditives(): UsageAdditives { return {metrics:emptyUsageMetrics(),recordedChargeMicros:0,chargeReportedCalls:0,costs:[]}; }
function addAdditives(target: UsageAdditives, source: UsageAdditives): void {
  addMetrics(target.metrics,source.metrics); target.recordedChargeMicros=safeSum(target.recordedChargeMicros,source.recordedChargeMicros); target.chargeReportedCalls=safeSum(target.chargeReportedCalls,source.chargeReportedCalls);
  for(const cost of source.costs) addCost(target.costs,cost);
  target.costs.sort((a,b)=>compareUsageIds(a.lane,b.lane)||compareUsageIds(a.costClass,b.costClass));
}
function rowAdditives(row: CompleteAggregateRow): UsageAdditives {
  if(!lanes.has(row.lane)||!classes.has(row.costClass))failComplete('unavailable','source');
  checkAggregate(row);
  return {metrics:Object.fromEntries(usageMetricKeys.map(k=>[k,row[k]])) as unknown as UsageMetrics,
    recordedChargeMicros:row.recordedChargeMicros,chargeReportedCalls:row.chargeReportedCalls,
    costs:[{lane:row.lane,costClass:row.costClass,calls:row.calls,amountMicros:row.amountMicros}]};
}
function remainderOf(total: UsageAdditives, selected: UsageAdditives[]): UsageAdditives {
  const remainder=structuredClone(total), minus=(a:number,b:number)=>{nonnegative(a);nonnegative(b);if(b>a)failComplete('unavailable','source');return a-b;};
  for(const row of selected){for(const key of usageMetricKeys)remainder.metrics[key]=minus(remainder.metrics[key],row.metrics[key]);
    remainder.recordedChargeMicros=minus(remainder.recordedChargeMicros,row.recordedChargeMicros);remainder.chargeReportedCalls=minus(remainder.chargeReportedCalls,row.chargeReportedCalls);
    for(const cost of row.costs){const c=remainder.costs.find(c=>c.lane===cost.lane&&c.costClass===cost.costClass);if(!c)failComplete('unavailable','source');c.calls=minus(c.calls,cost.calls);c.amountMicros=minus(c.amountMicros,cost.amountMicros);}}
  remainder.costs=remainder.costs.filter(c=>c.calls!==0||c.amountMicros!==0);return remainder;
}
function equalAdditives(a: UsageAdditives,b: UsageAdditives): boolean { return stable(a)===stable(b); }
export type UsageReadStage = 'access' | 'reserve' | 'recheck' | 'release' | 'resume' | 'capture' | 'plan' | 'raw-limit' | 'raw-limit-storage' | 'raw-limit-growth' | 'cells-limit' | 'aggregate' | 'events' | 'validate' | 'publish';
export interface UsageReadDiagnostic {
  stage: UsageReadStage;
  category?: ReturnType<typeof usageTransportFailure> | 'sql' | 'ledger' | 'http' | 'deadline' | 'aborted';
}
/** One request-local budget. Reservations happen synchronously before fan-out;
 * a failed peer stops new calls, then every already-issued peer is collected. */
class CompleteOperation {
  calls=0;visits=0;bytes=0;stopped=false;
  private controller=new AbortController();private timer:ReturnType<typeof setTimeout>;private deadline=performance.now()+20000;
  readonly signal:AbortSignal;
  readonly diagnostic: UsageReadDiagnostic;
  constructor(signal?: AbortSignal, diagnostic: UsageReadDiagnostic = {stage:'access'}) {
    this.diagnostic = diagnostic;
    this.signal = signal ? AbortSignal.any([signal,this.controller.signal]) : this.controller.signal;
    this.timer = setTimeout(()=>this.controller.abort(),20000);
  }
  close(){clearTimeout(this.timer);}
  check(){if(performance.now()>=this.deadline)this.controller.abort();if(this.stopped||this.signal.aborted)failComplete('unavailable','cancelled');}
  charge(count=1){this.check();this.calls+=count;if(this.calls>limits.calls)failComplete('unavailable','capacity');}
  work(size:UsageCandidateSize){this.check();nonnegative(size.rows);nonnegative(size.bytes);nonnegative(size.cellRows??0);this.visits=safeSum(this.visits,safeSum(size.rows,size.cellRows??0));this.bytes=safeSum(this.bytes,size.bytes);if(this.visits>limits.visits||this.bytes>limits.classifiedBytes)failComplete('unavailable','capacity');}
  async call<T>(stub:()=>DurableObjectStub,path:string,input:unknown):Promise<T>{
    this.charge();
    if(usageJsonBytes(input)>limits.pageBytes)failComplete('unavailable','capacity');
    try {
      const response=await stub().fetch('https://clawrouter.internal'+path,{method:'POST',body:JSON.stringify(input),signal:this.signal});
      return await this.read<T>(response);
    } catch (error) {
      if (error instanceof CompleteFailure || error instanceof UsageVisibilityError || error instanceof HttpError || this.signal.aborted) throw error;
      throw new CompleteFailure({kind:'unavailable',reason:'source'}, usageTransportFailure(error));
    }
  }
  private async read<T>(response:Response):Promise<T>{
    const reader=response.body?.getReader();if(!reader)failComplete('unavailable','source');
    let size=0;const chunks:Uint8Array[]=[];
    try{while(true){this.check();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limits.pageBytes)failComplete('unavailable','capacity');chunks.push(part.value);}}
    finally{await reader.cancel().catch(()=>undefined);reader.releaseLock();}
    this.check();
    if(!response.ok){
      if(response.status===409||response.status===410)failComplete('restart','evicted');
      if(response.status===422)failComplete('unavailable','capacity');
      throw new CompleteFailure({kind:'unavailable',reason:'source'},'http');
    }
    const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as T;
  }
  async map<T,R>(items:T[],run:(item:T,index:number)=>Promise<R>):Promise<R[]>{
    let next=0,failed:unknown;const results=new Array<R>(items.length);
    await Promise.all(Array.from({length:Math.min(limits.fanout,items.length)},async()=>{while(next<items.length&&!this.stopped){const i=next++;try{this.check();results[i]=await run(items[i],i);}catch(e){failed??=e;this.stopped=true;}}}));
    if(failed)throw failed;this.check();return results;
  }
}
function authorityStub(env:Env){return env.ACCESS_CONTROL.get(env.ACCESS_CONTROL.idFromName('policy-bindings'));}
async function resolveCompleteAuthority(env:Env,verify:UsageVerifier,op:CompleteOperation):Promise<ResolvedUsage>{
  op.check();const caller=await verify();op.check();
  if(!caller||!['admin','personal'].includes(caller.audience)||caller.audience==='admin'&&caller.session.role!=='admin')failComplete('restart','authority');
  if(!/^[a-f0-9]{64}$/.test(caller.actor)||!/^[a-f0-9]{64}$/.test(caller.sessionBinding))failComplete('restart','authority');
  const personal=caller.audience==='personal',owner=personal?normalizeEmail(caller.session.email):undefined;
  if(personal&&!owner)failComplete('restart','authority');
  // Personal authority keeps its existing bounded policy resolver. Evidence-only
  // inventory read must not initialize or enumerate all other users' policies.
  // Existing bounded resolver uses at most three calls each for bindings and
  // policies (resolve, optional initialize, resolve); reserve all six first.
  if(personal)op.charge(6);
  const entries=personal?await (await import('./access.ts')).sessionPolicies(caller.session,env):null;op.check();
  const inventory=await op.call<InventoryEvidence>(()=>authorityStub(env),personal?'/usage-inventory-evidence':'/usage-inventory',{});
  if(!inventory||!/^[a-f0-9]{32}$/.test(inventory.revision)||!inventory.captureAudit)failComplete('unavailable','source');
  nonnegative(inventory.captureAudit.startedAt);nonnegative(inventory.captureAudit.verifiedSince);
  if(typeof inventory.captureAudit.captureGapObserved!=='boolean')failComplete('unavailable','source');
  const input=entries?entries.map(p=>({tenantId:p.policy.tenantId??'default',policyId:p.policyId})):inventory.addresses;
  if(!Array.isArray(input))failComplete('unavailable','source');
  for(const p of input)if(!p||typeof p.tenantId!=='string'||typeof p.policyId!=='string'||new TextEncoder().encode(p.tenantId+p.policyId).length>2048)failComplete('unavailable','source');
  const addresses=[...new Map(input.map(p=>[stable(p),p])).values()].sort((a,b)=>compareUsageIds(a.tenantId,b.tenantId)||compareUsageIds(a.policyId,b.policyId));
  if(addresses.length>limits.shards)failComplete('unavailable','capacity');
  const authority=await sha256Hex(stable({role:caller.session.role,owner,addresses,revision:inventory.revision,audit:inventory.captureAudit}));
  op.check();return {personal,owner:owner??undefined,addresses,inventory,binding:{actor:caller.actor,session:caller.sessionBinding,authority}};
}
async function shardCall<T>(env:Env,op:CompleteOperation,p:Policy,input:Omit<UsageShardInput,'tenantId'|'policyId'>):Promise<T>{
  const result = await op.call<UsageShardResult>(()=>usageStub(env,p.tenantId,p.policyId),'/complete-usage',{...input,...p});
  if (result?.kind === 'unavailable' && result.reason === 'resolution') invalid('Minute usage is unavailable for compacted history; request day buckets instead.');
  if (result?.kind === 'unavailable' && result.reason === 'source') {
    const category = 'category' in result ? result.category : null;
    throw new CompleteFailure({kind:'unavailable',reason:'source'},
      category === 'sql' || category === 'storage_full' ? category : 'ledger');
  }
  if (result?.kind === 'restart' || result?.kind === 'unavailable') failComplete(result.kind,result.reason);
  if (result?.kind !== 'complete') throw new CompleteFailure({kind:'unavailable',reason:'source'},'invalid');
  return result.value as T;
}
function checkSize(sizes:UsageCandidateSize[]){
  let rows=0,bytes=0;for(const size of sizes){nonnegative(size.rows);nonnegative(size.bytes);nonnegative(size.cellRows??0);if(!fitsShard(size))failComplete('unavailable','capacity');rows=safeSum(rows,size.rows);bytes=safeSum(bytes,size.bytes);}
  if(rows>limits.totalRows||bytes>limits.inputBytes){
    // A fold can remove the tail, never the partial slots. A paused, fully folded or
    // older shard contributes its full measurement. Never execute against this estimate.
    let fixedRows=0,fixedBytes=0;
    for(const size of sizes){const fixed=size.afterFold??size;nonnegative(fixed.rows);nonnegative(fixed.bytes);
      fixedRows=safeSum(fixedRows,fixed.rows);fixedBytes=safeSum(fixedBytes,fixed.bytes);}
    failComplete('unavailable',fixedRows<=limits.totalRows&&fixedBytes<=limits.inputBytes?'migration':'capacity');
  }
  return {rows, bytes};
}
const negotiate={rows:0,bytes:0,plan:'report' as const};
/** Negotiated allowances get headroom from the unused shared budget for rows that arrive (or one
 * fold batch that lands) between measurement and execution; legacy sizes are passed through. */
function allowances(sizes:UsageCandidateSize[]):UsageCandidateSize[]{
  const {rows, bytes} = checkSize(sizes);
  const share=(spare:number)=>Math.floor(spare/Math.max(1,sizes.length));
  return sizes.map(({probe:_,afterFold:_fixed,...size})=>{if(size.plan!=='cells'&&size.plan!=='raw'&&size.plan!=='events'){if(size.plan!==undefined)failComplete('unavailable','source');return size;}
    return {...size,rows:size.rows+Math.min(limits.lateRows,share(limits.totalRows-rows),limits.candidateRows-size.rows),
      bytes:size.bytes+Math.min(limits.lateBytes,share(limits.inputBytes-bytes),limits.inputBytes-size.bytes),...(size.plan==='cells'?{cellRows:Math.min(limits.cellRows,(size.cellRows??0)+limits.lateCells)}:{})};});
}
async function finalValidation(env:Env,verify:UsageVerifier,op:CompleteOperation,resolved:ResolvedUsage,capture:PrivateCapture,query:CompleteUsageQuery){
  await op.map(capture.vector,p=>shardCall<{valid:true}>(env,op,p,{action:'validate',query,cut:p.cut}).then(r=>{if(r.valid!==true)failComplete('unavailable','source');}));
  await recheckUsageAuthority(env,verify,op,resolved);
}
async function recheckUsageAuthority(env:Env,verify:UsageVerifier,op:CompleteOperation,resolved:ResolvedUsage){
  op.diagnostic.stage='recheck';
  const current=await resolveCompleteAuthority(env,verify,op);
  if(stable(current.binding)!==stable(resolved.binding))failComplete('restart','authority');
}

export async function readDailyUsage(env: Env, verify: UsageVerifier, signal: AbortSignal): Promise<CompleteUsageOutcome<DailyUsage>> {
  const op = new CompleteOperation(signal);
  try {
    const access = await resolveCompleteAuthority(env, verify, op);
    if (access.personal && !access.addresses.length) return { kind: "no_access" };
    const readAt = Date.now(), { daily: from } = usageCutoffs(readAt);
    const days = Array.from({ length: 30 }, (_, i) => ({ dayStartMs: from + i * usageDayMs, calls: 0, successes: 0, reportedTokens: 0 }));
    const scope = access.personal ? { kind: "principal", id: access.owner } : { kind: "admin" };
    await op.map(access.addresses, async ({ tenantId, policyId }) => {
      const rows = await op.call<UsageDay[]>(() => usageStub(env, tenantId, policyId), "/daily-usage", { policyId, scope, now: readAt });
      if (!Array.isArray(rows) || rows.length > days.length) failComplete("unavailable", "source");
      let previous = -1;
      for (const row of rows) {
        const index = (row.dayStartMs - from) / usageDayMs, day = days[index];
        if (!day || day.dayStartMs !== row.dayStartMs || index <= previous || row.successes > row.calls) failComplete("unavailable", "source");
        previous = index;
        day.calls = safeSum(day.calls, row.calls);
        day.successes = safeSum(day.successes, row.successes);
        day.reportedTokens = safeSum(day.reportedTokens, row.reportedTokens);
      }
    });
    await recheckUsageAuthority(env, verify, op, access);
    return { kind: "complete", value: { owner: access.owner ?? null, readAt, days } };
  } catch (error) {
    return error instanceof CompleteFailure ? error.outcome : { kind: "unavailable", reason: "source" };
  } finally { op.close(); }
}

function coverageFor(r:ResolvedUsage,c:PrivateCapture,base:CompleteUsageQuery):UsageCoverage{
  const requestedFrom=c.requestedFrom??base.from;
  return {authority:r.personal?'current_access':'admin_retained',scope:r.personal?'personal_current_access':'admin_current_plus_tracked_retired',
    discoveredScopeEnumeration:'complete',allDiscoveredSourcesAnswered:true,retainedAttributionComplete:true,
    historicalLocations:'not_exhaustively_assessed',formerLocationLateWrites:'not_bounded',captureAudit:r.inventory.captureAudit,
    effectiveFrom:c.effectiveFrom,clippedFrom:c.effectiveFrom>requestedFrom?requestedFrom:null,capturedBetween:c.capturedBetween};
}
async function completeGroups(env:Env,op:CompleteOperation,capture:PrivateCapture,query:CompleteUsageQuery,measured:UsageCandidateSize[]):Promise<Omit<CompleteUsageReport,'cut'|'coverage'>>{
  const oversized=measured.find(size=>!fitsShard(size));
  op.diagnostic.stage = oversized?.plan === 'raw'
    ? oversized.paused === 'storage' ? 'raw-limit-storage' : oversized.paused === 'growth' ? 'raw-limit-growth' : 'raw-limit'
    : oversized?.plan === 'cells' ? 'cells-limit' : 'plan';
  const sizes=allowances(measured);
  op.diagnostic.stage='aggregate';
  const total=emptyAdditives(),groups=new Map<string,CompleteUsageGroup>();let groupBytes=0;
  // Each page measures its plan again and then aggregates it: charge the measured work before the page, then the page's
  // aggregation and any growth its measurement saw. The allowance's headroom bounds execution, not budget.
  const grown=(a:UsageCandidateSize,b:UsageCandidateSize):UsageCandidateSize=>({rows:Math.max(0,a.rows-b.rows),bytes:Math.max(0,a.bytes-b.bytes),cellRows:Math.max(0,(a.cellRows??0)-(b.cellRows??0))});
  const buckets=completeUsageBuckets(query).map(b=>({...b,...emptyAdditives()}));
  await op.map(capture.vector,async(p,i)=>{
    let after:UsageGroupIdentity|undefined;
    do{
      op.work(measured[i]);const page=await shardCall<UsageGroupPage>(env,op,p,{action:'groups',query,cut:p.cut,after,allowance:sizes[i]});
      if(!Array.isArray(page.rows)||!page.work||page.work.plan!==sizes[i].plan||page.work.rows>sizes[i].rows||page.work.bytes>sizes[i].bytes||(page.work.cellRows??0)>(sizes[i].cellRows??0))failComplete('unavailable','source');
      if (page.work.probe) op.work(page.work.probe);
      op.work(page.work);op.work(grown(page.work,measured[i]));
      for(const row of page.rows){const values=rowAdditives(row);
        if(row.dimension==='total'){if(after)failComplete('unavailable','source');addAdditives(total,values);}
        else if(row.dimension==='bucket'){const bucket=buckets[Number(row.value)];if(after||!bucket)failComplete('unavailable','source');addAdditives(bucket,values);}
        else if(row.dimension==='group'){
          if(row.owner!==null&&typeof row.owner!=='string'||row.value!==null&&typeof row.value!=='string')failComplete('unavailable','source');
          const identity={owner:row.owner,value:row.value as string|null};if(after&&identityCompare(identity,after)<=0)failComplete('unavailable','source');
          const key=stable(identity),previous=groups.get(key),group=previous??{identity,...emptyAdditives()};
          const old=previous?usageJsonBytes(group)+new TextEncoder().encode(key).length:0;
          addAdditives(group,values);groupBytes+=usageJsonBytes(group)+new TextEncoder().encode(key).length-old;groups.set(key,group);
          if(groups.size>limits.groups||groupBytes>limits.groupBytes)failComplete('unavailable','capacity');
        }else failComplete('unavailable','source');
      }
      if(page.next&&after&&identityCompare(page.next,after)<=0)failComplete('unavailable','source');
      after=page.next??undefined;
    }while(after);
  });
  const all=[...groups.values()],groupTotal=emptyAdditives(),bucketTotal=emptyAdditives();
  for(const g of all)addAdditives(groupTotal,g);for(const b of buckets)addAdditives(bucketTotal,b);
  if(!equalAdditives(total,groupTotal)||!equalAdditives(total,bucketTotal))failComplete('unavailable','source');
  const metric=(g:CompleteUsageGroup)=>query.rankBy==='calls'?g.metrics.calls:query.rankBy==='tokens'?safeSum(g.metrics.inputTokens,g.metrics.outputTokens):g.recordedChargeMicros;
  all.sort((a,b)=>metric(b)-metric(a)||identityCompare(a.identity,b.identity));
  const offset=query.rankOffset??0,selected=all.slice(offset,offset+100);
  return {...total,query,buckets,groups:selected,remainder:remainderOf(total,selected),rank:{exact:true,distinctGroups:all.length,offset,hasMore:offset+selected.length<all.length}};
}
/** Sole complete engine. Verified callback owns authentication, this service owns
 * current scope, capture, totals/ranks/events, capability use and final validation. */
export async function readCompleteUsage(env:Env,verify:UsageVerifier,input:CompleteRead,signal?:AbortSignal,diagnostic?:UsageReadDiagnostic):Promise<CompleteUsageOutcome<CompleteUsageReport|CompleteUsageEvents|{valid:true}|{released:true}>>{
  const op=new CompleteOperation(signal,diagnostic);let operation:string|undefined,binding:PrivateBinding|undefined,published=false;
  try{
    validateCompleteUsageQuery(input.query);
    if(Object.keys(input).some(k=>!['kind','query','intent','cut','cursor','pageSize','requestedFrom'].includes(k))||!['report','events','validate','release'].includes(input.kind))invalid('invalid complete read');
    // HTTP-only provenance for the discarded, already-outside-retention DST
    // prefix. It never authorizes reads; all actual queries remain <= 30*24h.
    if(input.requestedFrom!==undefined&&(!Number.isSafeInteger(input.requestedFrom)||input.requestedFrom<0||input.kind!=='report'||input.cut||input.query.from!==input.query.to-30*86400000||input.requestedFrom>=input.query.from||input.query.to-input.requestedFrom>31*86400000))invalid('invalid requested range provenance');
    const intent=input.intent??'summary';
    // Negotiated measurements scan rows and cells themselves, including rejected plans; charge each one.
    const probed=<T extends UsageCandidateSize|undefined>(size:T):T=>{if(size?.plan!==undefined)op.work(size.probe??size);return size;};
    for(const handle of [input.cut,input.cursor])if(handle!==undefined&&(typeof handle!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(handle)))invalid('invalid opaque capability');
    if(!['summary','browse','export'].includes(intent)||input.kind==='report'&&(intent==='summary'&&(input.cut!==undefined||input.cursor!==undefined)||intent==='export'&&input.cut!==undefined||input.cursor!==undefined)
      ||input.kind!=='report'&&(!input.cut||input.intent!==undefined)||input.kind!=='events'&&(input.cursor!==undefined||input.pageSize!==undefined))invalid('invalid intent or continuation');
    const resolved=await resolveCompleteAuthority(env,verify,op);binding=resolved.binding;
    if(resolved.personal&&(!resolved.addresses.length))return {kind:'no_access'};
    let query:CompleteUsageQuery={...structuredClone(input.query),rankOffset:input.query.rankOffset??0};
    if(resolved.personal){if(query.groupBy==='user'||query.filters.user!==undefined&&query.filters.user!==resolved.owner)invalid('personal owner is fixed');query.filters.user=resolved.owner;}
    const registry=<T>(action:string,body:unknown)=>op.call<T>(()=>authorityStub(env),'/usage-cuts/'+action,body);
    if(input.kind==='release'){
      op.diagnostic.stage='release';
      return {kind:'complete',value:await registry<{released:true}>('release',{binding,cut:input.cut})};
    }
    let capture:PrivateCapture,base=query,sizes:UsageCandidateSize[],purpose=intent;
    if(input.cut){
      op.diagnostic.stage='resume';
      const root=await registry<{purpose:'browse'|'export';base:CompleteUsageQuery;capture:PrivateCapture}>('read',{binding,cut:input.cut,query});
      capture=root.capture;base=root.base;purpose=root.purpose;
      if(!capture||!Array.isArray(capture.vector)||stable(capture.vector.map(({tenantId,policyId})=>({tenantId,policyId})))!==stable(resolved.addresses))failComplete('restart','authority');
      op.diagnostic.stage='plan';
      sizes=input.kind!=='report'?[]:await op.map(capture.vector,p=>shardCall<UsageCandidateSize>(env,op,p,{action:'preflight',query,cut:p.cut,allowance:negotiate}).then(probed));
    }else{
      if(intent!=='summary'){
        op.diagnostic.stage='reserve';
        const reserved=await registry<{operation:string}>('reserve',{binding,purpose:intent,base:query});
        operation=reserved.operation;
      }
      op.diagnostic.stage='capture';
      const from=Date.now();
      const cuts=await op.map(resolved.addresses,p=>shardCall<{cut:UsageVisibilityCut;work:UsageCandidateSize}>(env,op,p,{action:'capture',query,allowance:negotiate}).then(c=>{probed(c?.work);return c;}));
      capture={...(input.requestedFrom!==undefined?{requestedFrom:input.requestedFrom}:{}),vector:resolved.addresses.map((p,i)=>({...p,cut:cuts[i].cut})),effectiveFrom:Math.max(query.from,...cuts.map(c=>c.cut.floor)),capturedBetween:{from,to:Math.max(from,Date.now())}};
      if(capture.effectiveFrom>=query.to)return {kind:'outside_retained_range',effectiveFrom:capture.effectiveFrom,requestedTo:query.to};
      query={...query,from:capture.effectiveFrom};
      // A shard measured from its own earlier floor is remeasured at the common start when that
      // start moves into another cell slot (the cell/raw split changes) or when it was over a limit.
      op.diagnostic.stage='plan';
      const start=capture.effectiveFrom,slot=(at:number)=>Math.ceil(at/reportCellSlotMs);
      sizes=await op.map(capture.vector,async(p,i)=>{const work=cuts[i].work,measuredFrom=Math.min(query.to,p.cut.floor);
        if (work?.resolutionPending && measuredFrom === start) invalid('Minute usage is unavailable for compacted history; request day buckets instead.');
        const remeasure=work?.plan!==undefined&&measuredFrom!==start&&(work.resolutionPending||work.plan==='cells'&&slot(measuredFrom)!==slot(start)||!fitsShard(work));
        return remeasure?shardCall<UsageCandidateSize>(env,op,p,{action:'preflight',query,cut:p.cut,allowance:negotiate}).then(probed):work;});
    }
    let value:CompleteUsageReport|CompleteUsageEvents|{valid:true};const coverage=coverageFor(resolved,capture,base);
    const applyDetailLimits = () => {
      const capturedAt = sizes.reduce((latest, size, i) => size.detailLimited ? Math.max(latest, capture.vector[i].cut.createdAt) : latest, 0);
      Object.assign(coverage, usageHistoryLimits(query.from, capturedAt));
      return coverage.detailFrom ?? query.from;
    };
    if(input.kind==='validate')value={valid:true};
    else if(input.kind==='events'){
      op.diagnostic.stage='events';
      const limit=input.pageSize??25;if(!Number.isInteger(limit)||limit<1||limit>100)invalid('page size must be 1..100');
      const before=input.cursor?await registry<{at:number;id:string;shard:number}>('cursor',{binding,cut:input.cut,query,pageSize:limit,cursor:input.cursor}):undefined;
      // Measure the exact keyset page, not the complete range. Older shards ignore
      // the page fields in preflight and retain their full-range allowance.
      const pageArgs=(i:number)=>({limit,before:before?{at:before.at,id:before.id}:undefined,includeEqualId:before?i<before.shard:false});
      const measure=(p:PrivateCapture['vector'][number],i:number,allowance?:UsageCandidateSize)=>shardCall<UsageCandidateSize>(env,op,p,{action:'preflight',query,cut:p.cut,...pageArgs(i),allowance}).then(probed);
      if(Object.keys(query.filters).some(key=>key!=='user')){
        // Filtering retained metadata classifies JSON during measurement. Hand the
        // remaining shared budget to each shard before it can do that work.
        sizes=[];let rows:number=limits.totalRows,bytes:number=limits.inputBytes;
        for(const [i,p] of capture.vector.entries()){
          const size=await measure(p,i,{rows:Math.min(rows,limits.candidateRows),bytes});checkSize([size]);
          rows-=size.rows;bytes-=size.bytes;if(rows<0||bytes<0)failComplete('unavailable','capacity');sizes.push(size);
        }
      }else sizes=await op.map(capture.vector,(p,i)=>measure(p,i));
      if (purpose === 'export' && sizes.some(size => size.detailLimited)) failComplete('restart','mutation');
      const floor = applyDetailLimits();
      const permitted=allowances(sizes);
      const pages=await op.map(capture.vector,async(p,i)=>{op.work(permitted[i]);const page=await shardCall<{events:CompleteUsageEvent[];hasMore:boolean;nextAt?:number;work:UsageCandidateSize}>(env,op,p,{action:'events',query,cut:p.cut,...pageArgs(i),allowance:permitted[i]});
        if(page.work?.plan!==sizes[i].plan)failComplete('unavailable','source');return page;});
      const ordered=pages.flatMap((p,shard)=>{if(!Array.isArray(p.events)||p.events.length>limit||typeof p.hasMore!=='boolean')failComplete('unavailable','source');return p.events.map(event=>({event,shard}));}).sort(eventOrder);
      for(let i=0;i<ordered.length;i++){const row=ordered[i];nonnegative(row.event.occurredAt);if(typeof row.event.id!=='string'||row.event.occurredAt<query.from||row.event.occurredAt>=query.to||i&&eventOrder(ordered[i-1],row)>=0||before&&eventOrder({event:{occurredAt:before.at,id:before.id},shard:before.shard},row)>=0)failComplete('unavailable','source');}
      const visible = ordered.filter(row => row.event.occurredAt >= floor);
      const selected=visible.slice(0,limit),last=selected.at(-1),more=visible.length>limit||pages.some(p=>p.hasMore && (p.nextAt ?? p.events.at(-1)!.occurredAt) >= floor);
      if(more&&!last)failComplete('unavailable','source');
      const next=more?await registry<{cursor:string}>('cursor',{binding,cut:input.cut,query,pageSize:limit,position:{at:last!.event.occurredAt,id:last!.event.id,shard:last!.shard}}):null;
      value={events:selected.map(r=>r.event),nextCursor:next?.cursor??null,coverage};
    }else{
      if (purpose === 'export' && sizes.some(size => size.detailLimited)) invalid('Individual event exports are limited to the last 24 hours; narrow the range.');
      applyDetailLimits();
      const report=await completeGroups(env,op,capture,query,sizes);
      if(purpose==='export'&&report.metrics.calls>50000)failComplete('unavailable','capacity');
      value={...report,coverage,cut:input.cut??null};
    }
    op.diagnostic.stage='validate';
    await finalValidation(env,verify,op,resolved,capture,query);
    op.diagnostic.stage='publish';
    if(operation){
      let receipt:{cut:string};
      try{receipt=await registry<{cut:string}>('finalize',{binding,operation,capture});}
      catch(error){
        // Unknown finalize outcome: observe SAME operation, never allocate again.
        const observed=await registry<{state:string;cut?:string}>('observe',{binding,operation}).catch(()=>null);
        if(observed?.state!=='ready'||!observed.cut)throw error;receipt={cut:observed.cut};
      }
      (value as CompleteUsageReport).cut=receipt.cut;
    }
    op.check();if(usageJsonBytes(value)>limits.pageBytes)failComplete('unavailable','capacity');published=true;
    return {kind:'complete',value};
  }catch(error){
    if (error instanceof CompleteFailure) {
      op.diagnostic.category = error.category;
      if (error.outcome.kind === 'unavailable' && error.outcome.reason === 'cancelled') {
        op.diagnostic.category = signal?.aborted ? 'aborted' : 'deadline';
      }
      return error.outcome;
    }
    if(error instanceof UsageVisibilityError)return {kind:error.kind,reason:error.reason} as Failure;
    if(signal?.aborted||op.signal.aborted){
      op.diagnostic.category = signal?.aborted ? 'aborted' : 'deadline';
      return {kind:'unavailable',reason:'cancelled'};
    }
    if(error instanceof HttpError&&error.status===422)return {kind:'unavailable',reason:'capacity'};
    if(error instanceof HttpError&&error.status===400)throw error;
    return {kind:'unavailable',reason:'source'};
  }finally{
    op.close();
    if(operation&&binding&&!published){
      // Cleanup gets its own bounded request even after work cancellation. Lost
      // cleanup still has admission-owned 20s pending / fixed root expiry.
      const cleanup=new CompleteOperation();try{await cleanup.call(()=>authorityStub(env),'/usage-cuts/release',{binding,operation});}catch{}finally{cleanup.close();}
    }
  }
}
