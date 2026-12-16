import { useEffect, useMemo, useRef, useState } from 'react';
import type { CompleteUsageQuery, CompleteUsageReport, CompleteUsageEvents, CompleteUsageOutcome } from '../../../shared/usage-report';
import { DashboardRequestError, type ConsoleRequest } from '../dashboard-fetch';
import type { CapturedSessionScope } from '../session-scope';
import { emptyFilters, type PersonalUsageQuery } from '../personal-usage';
import { parseUsageRangeInput, type UsageRangeInput } from '../usage-range';
import { UsageAccessLost, completeQueryString, downloadUsageFile, exportRefreshedUsage, releaseUsage, usageEndpoint, usageQueryTemplate, type UsageQueryTemplate, type UsageAudience } from '../complete-usage';
function rangeControls(query:Pick<CompleteUsageQuery,'from'|'to'|'timezone'>):UsageRangeInput{return {from:new Date(query.from).toISOString(),to:new Date(query.to).toISOString(),timezone:query.timezone};}
interface ReadState<T> { key:string; value?:T; loading:boolean; error:string; state?:string }
function readFailure(error: unknown) {
  const status = error instanceof DashboardRequestError ? error.status : 0;
  const state = status === 422 ? 'capacity' : status === 401 || status === 403 ? 'no_access'
    : status === 409 ? 'changed' : status === 410 ? 'expired'
    : !status || status === 408 || status >= 500 ? 'transient' : 'invalid';
  return {state, error: error instanceof Error ? error.message : String(error)};
}
export interface UsageHookOptions {request:ConsoleRequest;scope:CapturedSessionScope;active:boolean;full:boolean;policyScope?:{key:string;confirmed:boolean}}
/** Shared computation, instance-owned caches. Admin and personal never share roots/data. */
export function useUsageReport({request,scope,active,full,policyScope}:UsageHookOptions,audience:UsageAudience) {
  const [selection,setSelection]=useState<{query?:CompleteUsageQuery;days:7|30;cut?:string;presetQuery?:UsageQueryTemplate;rangeInput?:UsageRangeInput}>({days:7});
  const [rangeError,setRangeError]=useState('');
  const reading = useRef(false);
  const [poll,setPoll]=useState(0);
  const [revision,setRevision]=useState(0),[eventsRevision,setEventsRevision]=useState(0),[eventsShown,showEvents]=useState(false);
  const [report,setReport]=useState<ReadState<CompleteUsageReport>>({key:'',loading:false,error:''});
  const [events,setEvents]=useState<ReadState<CompleteUsageEvents>>({key:'',loading:false,error:''});
  const [page,setPage]=useState({cursor:null as string|null,previous:[] as Array<string|null>,number:1});
  const [exportState,setExportState]=useState<{key:string;busy:boolean;message:string;report?:CompleteUsageReport}>({key:'',busy:false,message:''});
  const lifetime=useRef(0),lastReport=useRef<{value: CompleteUsageReport; selectionKey:string; days?: number}|undefined>(undefined),baseInput=useRef<UsageRangeInput|undefined>(undefined);
  const roots=useRef(new Set<string>()),cache=useRef(new Map<string,CompleteUsageReport>()),pages=useRef(new Map<string,CompleteUsageEvents>()),exportController=useRef<AbortController|null>(null),base=useRef<CompleteUsageQuery|null>(null);
  const scopeKey=JSON.stringify([audience,scope.origin,scope.epoch,scope.session.auth,scope.session.role,scope.session.email,scope.session.subject,scope.session.tenantId]);
  const params=selection.query?completeQueryString(selection.query,audience,selection.cut?undefined:selection.rangeInput):new URLSearchParams({days:String(selection.days),groupBy:audience==='admin'?'user':'model'});
  const selected = new URLSearchParams(params);
  if (!selection.query) {
    const preset = selection.presetQuery ?? usageQueryTemplate(audience);
    for (const [key, value] of completeQueryString({...preset, from:0, to:0}, audience)) {
      if (key === 'from' || key === 'to') continue;
      selected.set(key, value);
      if (selection.presetQuery) params.set(key, value);
    }
  } else if (selection.rangeInput) {
    selected.set('from', selection.rangeInput.from);
    selected.set('to', selection.rangeInput.to);
  }
  selected.sort();
  const selectionKey = selected.toString();
  params.set('intent',full?'browse':'summary');if(full&&selection.cut)params.set('cut',selection.cut);
  const queryKey=JSON.stringify([scopeKey,policyScope?.key,params.toString(),revision]),endpoint=usageEndpoint(audience);
  const visible:ReadState<CompleteUsageReport>=rangeError?{key:queryKey,loading:false,error:rangeError,state:'invalid_range'}:active&&report.key===queryKey&&scope.isCurrent()?report:{key:queryKey,loading:active,error:''};
  function invalidate() {
    lastReport.current = undefined;
    cache.current.clear(); pages.current.clear(); base.current = null; baseInput.current = undefined;
    lifetime.current++; exportController.current?.abort(); exportController.current = null;
    setExportState({key:scopeKey,busy:false,message:''});
    setEvents({key:'',loading:false,error:''});
  }
  function rejectReport(failure: {state: string; error: string}) {
    if (failure.state === 'no_access' || failure.state === 'changed') invalidate();
    const keep = failure.state === 'capacity' || failure.state === 'expired' ||
      (failure.state === 'transient' && (selection.query || lastReport.current?.days === selection.days));
    const previous = lastReport.current;
    const sameSelection = audience === 'admin' || (policyScope?.confirmed && previous?.selectionKey === selectionKey);
    setReport({key:queryKey, loading:false, ...failure, value:keep && sameSelection ? previous?.value : undefined});
  }
  function refusal(outcome: Exclude<CompleteUsageOutcome<unknown>, {kind:'complete'}>) {
    switch (outcome.kind) {
      case 'no_access': return {state:'no_access',error:'No current access'};
      case 'outside_retained_range': return {state:outcome.kind,error:'Outside retained range'};
      case 'restart': return {state:outcome.reason==='authority'?'changed':'expired',error:'Snapshot expired'};
      case 'unavailable': return {state:outcome.reason==='capacity'?'capacity':'transient',error:'Usage unavailable'};
    }
  }
  function resetSnapshot() {
    setPage({cursor:null, previous:[], number:1});
    setSelection(s => s.cut ? {...s, query:s.query && s.rangeInput ? {...s.query, ...parseUsageRangeInput(s.rangeInput)} : s.query, cut:undefined} : s);
  }
  useEffect(() => {
    setSelection({days:7});
    setRangeError('');
  }, [scopeKey, active, full]);
  useEffect(()=>{
    invalidate(); resetSnapshot(); setReport({key:'',loading:false,error:''});
    return ()=>{lifetime.current++;for(const cut of roots.current)void releaseUsage(request,scope.origin,audience,cut);roots.current.clear();cache.current.clear();pages.current.clear();exportController.current?.abort();exportController.current=null;};
  },[scopeKey,policyScope?.key,active,full]);
  useEffect(()=>{
    if(!active||rangeError)return;
    const controller=new AbortController();let current=true;
    const generation = lifetime.current;
    const publish=()=>current && generation === lifetime.current && !controller.signal.aborted && scope.isCurrent();
    if(scope.demo){setReport({key:queryKey,loading:false,error:'Usage reporting is not connected in demo mode. No live usage is shown.'});return;}
    const cached=cache.current.get(queryKey);
    if(cached){lastReport.current={value:cached,selectionKey,days:selection.query?undefined:selection.days};setReport({key:queryKey,value:cached,loading:false,error:''});return;}
    // Only the same selection can keep its last successful reading during refresh.
    reading.current = true;
    setReport(old => {
      if (old.key === queryKey && (old.value || old.error)) return old;
      return {key: queryKey, loading: true, error: ''};
    });
    // Coalesce rapid preset/filter changes before allocating a retained root.
    const timer=setTimeout(()=>{void request<CompleteUsageOutcome<CompleteUsageReport>>(scope.origin,endpoint+'/report?'+params,{signal:controller.signal}).then(outcome=>{
      if(outcome.kind==='complete'&&outcome.value.cut&&!publish()){void releaseUsage(request,scope.origin,audience,outcome.value.cut);return;}
      if(!publish())return;
      if (outcome.kind !== 'complete') return rejectReport(refusal(outcome));
      const value=outcome.value;lastReport.current={value,selectionKey,days:selection.query?undefined:selection.days};
      if(value.cut){roots.current.add(value.cut);if(!selection.cut){for(const old of roots.current)if(old!==value.cut){void releaseUsage(request,scope.origin,audience,old);roots.current.delete(old);}base.current=value.query;baseInput.current=selection.rangeInput??rangeControls({...value.query,from:selection.query?.from??value.coverage.clippedFrom??value.query.from});cache.current.clear();}}
      if(cache.current.size>=8)cache.current.delete(cache.current.keys().next().value!);cache.current.set(queryKey,value);
      pages.current.clear();setPage({cursor:null,previous:[],number:1});setReport({key:queryKey,value,loading:false,error:''});
    }).catch(error => {
      if (!publish()) return;
      rejectReport(readFailure(error));
    }).finally(() => { if (current) reading.current = false; });},150);
    return () => { current = false; reading.current = false; clearTimeout(timer); controller.abort(); };
  },[active,queryKey,rangeError,poll]);
  const firstEventKey=queryKey+':'+(visible.value?.cut??'')+':';
  const eventKey=firstEventKey+(page.cursor??'');
  useEffect(()=>{
    if(!active||!full||!eventsShown||visible.error||!visible.value?.cut)return;
    const cached=pages.current.get(eventKey);if(cached){setEvents({key:eventKey,value:cached,loading:false,error:''});return;}
    const controller=new AbortController();let current=true;const value=visible.value;
    const generation = lifetime.current;
    setEvents({key:eventKey,loading:true,error:''});const p=completeQueryString(value.query,audience);p.set('cut',value.cut!);p.set('limit','100');if(page.cursor)p.set('cursor',page.cursor);
    void request<CompleteUsageOutcome<CompleteUsageEvents>>(scope.origin,endpoint+'/events?'+p,{signal:controller.signal}).then(outcome=>{
      if (!current || generation !== lifetime.current || !scope.isCurrent()) return;
      if (outcome.kind !== 'complete') return rejectReport(refusal(outcome));
      const result = outcome.value;
      if(pages.current.size>=8)pages.current.delete(pages.current.keys().next().value!);pages.current.set(eventKey,result);setEvents({key:eventKey,value:result,loading:false,error:''});
    }).catch(error => {
      if (!current || generation !== lifetime.current || !scope.isCurrent()) return;
      const failure = readFailure(error);
      if (failure.state === 'no_access' || failure.state === 'changed') rejectReport(failure);
      else setEvents({key:eventKey, loading:false, ...failure});
    });
    return ()=>{current=false;controller.abort();};
  },[active,full,eventsShown,eventKey,visible.value,visible.error,eventsRevision]);
  function reload() {
    if (rangeError) return;
    cache.current.clear(); pages.current.clear(); resetSnapshot(); setRevision(r => r + 1);
  }
  // Never advance a healthy paged view or replay exports. Failed event reads
  // keep their cursor; expired snapshots must start again at the first page.
  const failedPage = eventsShown && events.key === eventKey && !visible.error ? events.state : undefined;
  const problem = visible.state ?? failedPage;
  useEffect(() => {
    if (!active || scope.demo || rangeError || (full && problem !== 'transient' && problem !== 'expired' && problem !== 'changed')) return;
    function refresh() {
      if (reading.current || !scope.isCurrent() || (typeof document !== 'undefined' && document.hidden)) return;
      if (problem === 'expired' || problem === 'changed') { reload(); return; }
      if (failedPage) { setEventsRevision(r => r + 1); return; }
      cache.current.delete(queryKey);
      setPoll(poll => poll + 1);
    }
    const timer = setInterval(refresh, 30000);
    if (typeof window !== 'undefined') window.addEventListener('online', refresh);
    return () => {
      clearInterval(timer);
      if (typeof window !== 'undefined') window.removeEventListener('online', refresh);
    };
  }, [active, full, queryKey, rangeError, problem, failedPage, eventKey]);
  function refine(query:CompleteUsageQuery,rangeInput?:UsageRangeInput){
    if(visible.error||!visible.value?.cut)return;
    const root=base.current;
    const widened=root&&(query.from<root.from||query.to>root.to||Object.entries(root.filters).some(([key,value])=>!(audience==='personal'&&key==='user')&&JSON.stringify(value)!==JSON.stringify(query.filters[key as keyof typeof query.filters])));
    const sameRange=query.from===visible.value.query.from&&query.to===visible.value.query.to&&query.timezone===visible.value.query.timezone;
    const input=rangeInput??(sameRange?selection.rangeInput??rangeControls(selectedQuery!):rangeControls(query));
    setPage({cursor:null,previous:[],number:1});setSelection(s=>({...s,query:widened?{...query,...parseUsageRangeInput(input)}:query,rangeInput:input,cut:widened?undefined:visible.value!.cut!}));
  }
  function newRange(query:CompleteUsageQuery,rangeInput?:UsageRangeInput){setRangeError('');cache.current.clear();setSelection(s=>({...s,query,rangeInput,cut:undefined}));setRevision(r=>r+1);}
  function customRange(query:UsageQueryTemplate,input:UsageRangeInput,openNew=false){
    let range:{from:number;to:number};
    try{range=parseUsageRangeInput(input);}catch(error){setSelection(s=>({...s,query:undefined,presetQuery:query,rangeInput:input}));setRangeError(error instanceof Error?error.message:String(error));exportController.current?.abort();return;}
    const unchanged=selection.rangeInput&&input.from===selection.rangeInput.from&&input.to===selection.rangeInput.to&&input.timezone===selection.rangeInput.timezone;
    // Controls retain requested bounds; same-cut reads continue at the returned
    // effective bounds, even when the base was partially clipped by retention.
    if(!openNew&&unchanged&&visible.value&&!visible.error)range={from:visible.value.query.from,to:visible.value.query.to};
    const next={...query,...range,timezone:input.timezone,rankOffset:0};
    if(!openNew&&visible.value&&!visible.error)refine(next,input);else newRange(next,input);
  }
  const selectedQuery=useMemo(()=>{
    const value=visible.value;if(!value)return undefined;
    const selected=selection.rangeInput?parseUsageRangeInput(selection.rangeInput):{from:selection.query?.from??value.coverage.clippedFrom??value.query.from,to:selection.query?.to??value.query.to};
    return {...value.query,...selected};
  },[visible.value,selection.query,selection.rangeInput]);
  const shownEvents=events.key===eventKey&&scope.isCurrent()?events:{key:eventKey,loading:active&&eventsShown,error:''};
  const shownExport:typeof exportState=active&&scope.isCurrent()&&exportState.key===scopeKey?exportState:{key:scopeKey,busy:false,message:''};
  async function startExport(format:'csv'|'json'){
    if (audience !== 'admin' || !visible.value || !selectedQuery || visible.error || exportController.current) return;
    const controller = new AbortController(), generation = lifetime.current;
    const current = () => generation === lifetime.current && scope.isCurrent();
    const previous = shownExport.report;
    let captured: CompleteUsageReport | undefined;
    const publish = (busy: boolean, message: string, report = previous) => {
      if (current()) setExportState({key: scopeKey, busy, message, report});
    };
    exportController.current = controller;
    publish(true, 'Capturing refreshed snapshot…');
    try {
      const file = await exportRefreshedUsage({request, origin: scope.origin, audience, query: selectedQuery,
        rangeInput: selection.rangeInput, signal: controller.signal, isCurrent: current, onReport: value => {
          // A capture is not a receipt: reconciliation and final validation still have to succeed.
          captured = value;
          if (!controller.signal.aborted) publish(true, 'Checking the captured events before download…');
        }}, format);
      if (!current()) return;
      controller.signal.throwIfAborted();
      downloadUsageFile(file);
      publish(false, 'Refreshed snapshot downloaded.', captured);
    } catch (error) {
      if (current() && !controller.signal.aborted && (error instanceof UsageAccessLost ||
          (error instanceof DashboardRequestError && (error.status === 401 || error.status === 403 || error.usageAccessChanged)))) {
        invalidate();
        setReport(old => ({key:old.key, loading:false, state:'no_access', error:'No current access'}));
        return;
      }
      publish(false, controller.signal.aborted ? 'Export cancelled. No file was downloaded.'
        : 'No file was downloaded. ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      if (exportController.current === controller) exportController.current = null;
    }
  }
  return {audience,report:visible,events:shownEvents,query:visible.value?.query,requestedQuery:selection.query,queryTemplate:selection.presetQuery,rangeInput:selection.rangeInput,selectedQuery,customRange,refine,reload,showEvents,eventsShown,page:page.number,
    // Only the cursor trail is exhausted. Page one needs the same cut and query, not a new report.
    firstEventPage: page.number > 1 && !page.previous.length && shownEvents.value && !visible.error
      ? () => {
        pages.current.delete(firstEventKey);
        setPage({cursor: null, previous: [], number: 1});
      } : undefined,
    rollingDays:selection.query?undefined:selection.days,
    preset:(days:7|30,template?:UsageQueryTemplate)=>{setRangeError('');cache.current.clear();const q=template??visible.value?.query;setSelection({days,presetQuery:q?{...q,grain:'day',rankOffset:0}:undefined});setRevision(r=>r+1);},
    newRange,
    back:()=>{if(base.current)refine(base.current,baseInput.current);},
    nextPage:()=>{if(shownEvents.value?.nextCursor)setPage(p=>({cursor:shownEvents.value!.nextCursor,previous:[...p.previous,p.cursor].slice(-7),number:p.number+1}));},
    previousPage:()=>{if(page.previous.length)setPage(p=>({cursor:p.previous.at(-1)??null,previous:p.previous.slice(0,-1),number:p.number-1}));},canPrevious:page.previous.length>0,
    exportState:shownExport,startExport,cancelExport:()=>exportController.current?.abort()};
}
export type CompleteUsageData=ReturnType<typeof useUsageReport>;
/** Personal form controls; report and event data stay in the complete contract. */
export function usePersonalUsage(options:UsageHookOptions){
  const complete=useUsageReport(options,'personal'),v=complete.report.value,q=v?.query??complete.requestedQuery;
  const template=useMemo(()=>q??complete.queryTemplate??usageQueryTemplate('personal'),[q,complete.queryTemplate]);
  const controls=useMemo<PersonalUsageQuery>(()=>({rollingDays:complete.rollingDays,from:complete.rangeInput?.from??(q?new Date(complete.selectedQuery?.from??q.from).toISOString():''),to:complete.rangeInput?.to??(q?new Date(complete.selectedQuery?.to??q.to).toISOString():''),timezone:complete.rangeInput?.timezone??template.timezone,groupBy:template.groupBy as PersonalUsageQuery['groupBy'],filters:{...emptyFilters,...Object.fromEntries(Object.entries(template.filters).filter(([k])=>k!=='user'&&k!=='key')),key:template.filters.key?.kind==='credential'?template.filters.key.id:''}}),[q,template,complete.rollingDays,complete.rangeInput,complete.selectedQuery]);
  function change(next:PersonalUsageQuery,days?:7|30){
    const filters:CompleteUsageQuery['filters']={};for(const k of ['model','provider','status','costClass','lane'] as const)if(next.filters[k])filters[k]=next.filters[k];if(next.filters.key)filters.key={kind:'credential',id:next.filters.key};else if(template.filters.key?.kind==='session')filters.key={kind:'session'};
    if(days){complete.preset(days,{...template,timezone:next.timezone,groupBy:next.groupBy,filters});return;}
    complete.customRange({...template,groupBy:next.groupBy,filters},{from:next.from,to:next.to,timezone:next.timezone});
  }
  function clearFilters() {
    const cleared = {...template, filters:{}, rankOffset:0};
    if (complete.rollingDays && !complete.rangeInput && !v) return complete.preset(complete.rollingDays, cleared);
    complete.customRange(cleared, {from:controls.from, to:controls.to, timezone:controls.timezone}, Boolean(complete.report.error));
  }
  return {...complete,active:options.active,controls,clearFilters,setControls:(next:PersonalUsageQuery)=>change(next),choosePreset:(days:7|30,next:PersonalUsageQuery)=>change(next,days)};
}
export type PersonalUsageData=ReturnType<typeof usePersonalUsage>;
