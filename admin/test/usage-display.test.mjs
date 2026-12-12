import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'vite';

// Compile the real screens without console-context substitutes.
// This is server-rendered output coverage, not browser or interaction proof.
const root = fileURLToPath(new URL('../', import.meta.url));
const output = await mkdtemp(root + 'test/.usage-display-');
let PersonalUsageSummary, MyUsageScreen, UsageScreen, CompleteUsageScreen, ExactRanking, EntityTable, Metric, UsageFreshness;
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
try {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: { getItem: () => 'light' } } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { dataset: {} }, querySelector: () => null } });
  await build({
    root, configFile: false, publicDir: false, logLevel: 'error',
    build: { ssr: true, outDir: output, minify: false, rollupOptions: {
      input: { personal: root + 'src/screens/my-usage.tsx', admin: root + 'src/screens/users-usage.tsx', complete: root + 'src/screens/complete-usage.tsx', components: root + 'src/components.tsx', analytics: root + 'src/analytics-charts.tsx' },
      output: { entryFileNames: '[name].mjs' },
    } },
  });
  ({ PersonalUsageSummary, MyUsageScreen } = await import(pathToFileURL(output + '/personal.mjs')));
  ({ UsageScreen } = await import(pathToFileURL(output + '/admin.mjs')));
  ({ CompleteUsageScreen, ExactRanking } = await import(pathToFileURL(output + '/complete.mjs')));
  ({ EntityTable, Metric } = await import(pathToFileURL(output + '/components.mjs')));
  ({ UsageFreshness } = await import(pathToFileURL(output + '/analytics.mjs')));
} finally {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else delete globalThis.window;
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
  else delete globalThis.document;
  await rm(output, { recursive: true, force: true });
}
const emptyMetrics = { calls: 0, generationCalls: 0, utilityCalls: 0, successfulCalls: 0, errorCalls: 0, deniedCalls: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, reasoningOutputTokens: 0, inputReportedCalls: 0, outputReportedCalls: 0, cacheReadReportedCalls: 0, cacheWriteReportedCalls: 0, reasoningReportedCalls: 0 };
const report = (extra = {}) => completeData(extra).report.value;
const noop = () => {};
const data = value => ({ ...completeData(), report: { value, loading: false, error: '' }, query: value?.query, controls: { rollingDays: 7, from: '', to: '', timezone: 'UTC', groupBy: 'model', filters: {} }, setControls: noop, choosePreset: noop, clearFilters: noop });
const summary = value => renderToStaticMarkup(createElement(PersonalUsageSummary, { data: data(value) }));
const apiCard = html => html.match(/<dt>Known API cost<\/dt>([\s\S]*?)<dt>Model calls<\/dt>/)?.[1];

test('complete idle summary and chart render zero tokens without a missing-data warning', () => {
  const html = renderToStaticMarkup(createElement(MyUsageScreen, { data: data(report()) }));
  assert.ok(html.includes('<dt>Total tokens</dt><dd>0</dd>'), 'complete idle tokens render as zero');
  assert.match(html, /0 input · 0 output/);
  assert.match(html, /<title>idle: 0 tokens<\/title>/);
  assert.doesNotMatch(html, /Gaps: not reported|No reported values/);
  assert.match(apiCard(html), />No API calls<\/dd>/);
  assert.doesNotMatch(apiCard(html), /Unavailable|attention|\$0\.00/);
});

test('subscription-only calls are not unavailable or a zero-dollar API invoice', () => {
  const html = summary(report({ metrics: { ...emptyMetrics, calls: 2, successfulCalls: 2 }, costs: [{ lane: 'subscription', costClass: 'calculated', calls: 2, amountMicros: 3000000 }] }));
  assert.match(apiCard(html), />No API calls<\/dd>/);
  assert.doesNotMatch(apiCard(html), /Unavailable|attention|\$0\.00/);
  assert.match(html, /<dt>Subscription equivalent<\/dt><dd[^>]*>\$3\.00<\/dd>/);
  assert.match(html, /<dt>Total tokens<\/dt><dd>Not reported<\/dd>/, 'positive calls without token reports remain unknown');
});

test('incomplete, clipped, outside-retention and missing price coverage do not invent emptiness', () => {
  for (const value of [
    report({ coverage: { ...report().coverage, allDiscoveredSourcesAnswered: false } }),
    report({ coverage: { ...report().coverage, allDiscoveredSourcesAnswered: undefined } }),
    report({ coverage: { ...report().coverage, clippedFrom: 500 } }),
    report({ coverage: { ...report().coverage, effectiveFrom: 1500 } }),
    report({ metrics: { ...emptyMetrics, calls: 1 } }),
    report({ metrics: { ...emptyMetrics, calls: 2 }, costs: [{ lane: 'subscription', costClass: 'fixed', calls: 1, amountMicros: 1 }] }),
    report({ metrics: { ...emptyMetrics, calls: 1 }, costs: [{ lane: 'unattributed', costClass: 'fixed', calls: 1, amountMicros: 1 }] }),
    report({ metrics: { ...emptyMetrics, calls: 1 }, costs: [{ costClass: 'fixed', calls: 1, amountMicros: 1 }] }),
  ]) {
    const html = summary(value);
    assert.match(html, /<dt>Total tokens<\/dt><dd>Not reported<\/dd>/);
    assert.match(apiCard(html), />Unavailable<\/dd>/);
    assert.doesNotMatch(apiCard(html), /No API calls|\$0\.00/);
  }
});

test('known no-charge API calls remain money zero; unknown API prices remain unavailable', () => {
  for (const [costClass, expected] of [['no_charge', '$0.00'], ['unknown', 'Unavailable']]) {
    const html = summary(report({ metrics: { ...emptyMetrics, calls: 1 }, costs: [{ lane: 'api', costClass, calls: 1, amountMicros: 0 }] }));
    assert.ok(apiCard(html).includes('>' + expected + '</dd>'));
    assert.doesNotMatch(apiCard(html), /No API calls/);
  }
});

test('personal rendered success captions distinguish near-extremes from none and all', () => {
  for (const [successfulCalls, expected] of [[9999, '&gt;99.9%'], [1, '&lt;0.1%'], [0, '0%'], [10000, '100%']]) {
    assert.ok(summary(report({ metrics: { ...emptyMetrics, calls: 10000, successfulCalls } })).includes(expected + ' successful'));
  }
});

test('admin rendered success rate also distinguishes near-extremes from none and all', () => {
  for (const [successCount, expected] of [[9999, '&gt;99%'], [1, '&lt;1%'], [0, '0%'], [10000, '100%']]) {
    const usage = { summary: { requestCount: 10000, successCount, errorCount: 10000 - successCount, totalTokens: 0, actualCostMicros: 0, unpricedRequestCount: 0 }, providers: [], events: [], daily: [], ledger: 'ready' };
    const html = renderToStaticMarkup(createElement(UsageScreen, { request: async () => { throw new Error("Unexpected content request"); }, keys: [], credentials: [], services: [], overview: null, tenants: [], usageRows: [], usage, usageLoaded: true, usageStale: false, usageError: '', usageUpdatedAt: null }));
    assert.ok(html.includes('<span>success rate</span><strong>' + expected + '</strong>'), 'successCount=' + successCount);
  }
});

function completeData(extra={},audience='personal'){
 const v={query:{from:1000,to:2000,timezone:'UTC',grain:'day',groupBy:audience==='admin'?'user':'model',rankBy:'calls',rankOffset:0,filters:{}},cut:'a'.repeat(43),metrics:emptyMetrics,costs:[],recordedChargeMicros:0,chargeReportedCalls:0,groups:[],buckets:[{start:1000,end:2000,label:'idle',metrics:emptyMetrics,costs:[]}],remainder:{metrics:emptyMetrics,costs:[],recordedChargeMicros:0,chargeReportedCalls:0},rank:{offset:0,distinctGroups:0,hasMore:false,exact:true},coverage:{authority:audience==='admin'?'admin_retained':'current_access',scope:audience==='admin'?'admin_current_plus_tracked_retired':'personal_current_access',discoveredScopeEnumeration:'complete',allDiscoveredSourcesAnswered:true,retainedAttributionComplete:true,historicalLocations:'not_exhaustively_assessed',formerLocationLateWrites:'not_bounded',effectiveFrom:1000,clippedFrom:null,capturedBetween:{from:3000,to:3001},captureAudit:{startedAt:500,verifiedSince:500,captureGapObserved:false}},...extra};
 return {audience,report:{value:v,error:'',loading:false},query:v.query,events:{error:'',loading:false},exportState:{busy:false,message:''},page:1,eventsShown:false,reload:noop,refine:noop,back:noop,newRange:noop,preset:noop,showEvents:noop,startExport:noop,cancelExport:noop};
}
function personalData(extra={}){return data(completeData(extra).report.value);}
test('new discovered-scope personal zero preserves zero chart values and never promises exhaustive history',()=>{
 const html=renderToStaticMarkup(createElement(MyUsageScreen,{data:personalData()}));
 assert.match(html,/<dt>Total tokens<\/dt><dd>0<\/dd>/);assert.match(html,/<title>idle: 0 tokens<\/title>/);assert.match(html,/For your current access/);assert.match(html,/No calls in discovered locations for this range/);assert.match(html,/Not all historical locations have been assessed/);assert.doesNotMatch(html,/History complete|Gaps: not reported/);assert.match(html,/Export refreshed snapshot/);
});
test('new personal missing fields remain unknown, known zero money remains zero and clipping remains explicit',()=>{
 const m={...emptyMetrics,calls:1,generationCalls:1,successfulCalls:1};
 const value=personalData({metrics:m,costs:[{lane:'api',costClass:'unknown',calls:1,amountMicros:0}],recordedChargeMicros:0,chargeReportedCalls:1});
 const html=renderToStaticMarkup(createElement(PersonalUsageSummary,{data:value}));assert.match(html,/<dt>Total tokens<\/dt><dd>Not reported<\/dd>/);assert.match(apiCard(html),/Unavailable/);assert.match(html,/Recorded accounting amount/);assert.match(html,/\$0\.00/);assert.match(html,/not proof of upstream price or completed budget settlement/);
 value.report.value.coverage={...value.report.value.coverage,effectiveFrom:1500,clippedFrom:1000,captureAudit:{startedAt:1600,verifiedSince:1600,captureGapObserved:true}};const clipped=renderToStaticMarkup(createElement(MyUsageScreen,{data:value}));assert.match(clipped,/Start clipped/);assert.match(clipped,/predates the verified tracking interval/);assert.match(clipped,/affected usage is unknown/);assert.match(clipped,/Not all historical locations have been assessed/);
});
test('admin zero, missing values, retained identities, exact remainder and stale states are honest in rendered output',()=>{
 const d=completeData({},'admin');let html=renderToStaticMarkup(createElement(CompleteUsageScreen,{data:d}));assert.match(html,/Usage in discovered locations/);assert.match(html,/No calls in discovered locations for this range/);assert.match(html,/Other former locations may contain retained calls/);assert.match(html,/Not all historical locations have been assessed/);assert.match(html,/Recorded accounting amount/);assert.match(html,/Not reported/);
 d.report.value.groups=[{identity:{owner:'retired@example.com',value:'retired-key'},metrics:{...emptyMetrics,calls:3},costs:[],recordedChargeMicros:0,chargeReportedCalls:0}];d.report.value.query.groupBy='key';d.report.value.rank={offset:100,distinctGroups:201,hasMore:true,exact:true};d.report.value.remainder.metrics={...emptyMetrics,calls:7};html=renderToStaticMarkup(createElement(ExactRanking,{data:d}));assert.match(html,/retired@example.com · retired-key/);assert.match(html,/Exact remainder outside this rank page: 7 calls/);assert.match(html,/Previous ranks/);assert.match(html,/Next ranks/);
 d.eventsShown=true;d.events.error='Refresh required (410)';html=renderToStaticMarkup(createElement(CompleteUsageScreen,{data:d}));assert.match(html,/role="alert">Refresh required/);assert.doesNotMatch(html,/Retry event page|Export current page CSV/);
 for(const error of ['No current access','Outside retained range','Usage capacity unavailable']){const failed={...d,report:{loading:false,error},query:undefined};html=renderToStaticMarkup(createElement(CompleteUsageScreen,{data:failed}));assert.ok(html.includes(error));assert.doesNotMatch(html,/No calls in discovered locations for this range/);}
});

test('invalid original calendar input remains visible as an alert with no report or full export',()=>{
 const input={from:'2026-02-30T00:00:00Z',to:'2026-03-01T00:00:00Z',timezone:'UTC'},state={loading:false,error:'Invalid calendar date.',state:'invalid_range'};
 const d=completeData({},'admin');d.requestedQuery=d.query;d.query=undefined;d.rangeInput=input;d.report=state;
 let html=renderToStaticMarkup(createElement(CompleteUsageScreen,{data:d}));
 assert.ok(html.includes('<div role="alert"><p>Invalid calendar date.</p>'));assert.ok(html.includes('value="'+input.from+'"'));assert.doesNotMatch(html,/No calls in discovered locations/);
 assert.doesNotMatch(html,/Export refreshed snapshot JSON/);
 const p={...data(),...d,audience:'personal',controls:{...data().controls,...input,rollingDays:undefined}};
 html=renderToStaticMarkup(createElement(MyUsageScreen,{data:p}));assert.ok(html.includes('<div role="alert"><p>Invalid calendar date.</p>'));assert.ok(html.includes('value="'+input.from+'"'));assert.doesNotMatch(html,/No calls in discovered locations/);
 assert.doesNotMatch(html,/Export refreshed snapshot JSON/);
});
// Fixed instants: the displayed wall clocks repeat or run backwards while elapsed time remains positive.
for (const [timezone, start, end, startSuffix, endSuffix] of [
  ['America/Los_Angeles', '2026-11-01T08:30:00Z', '2026-11-01T09:30:00Z', '1:30 AM UTC-07:00', '1:30 AM UTC-08:00'],
  ['America/Los_Angeles', '2026-11-01T08:45:00Z', '2026-11-01T09:15:00Z', '1:45 AM UTC-07:00', '1:15 AM UTC-08:00'],
  ['Europe/London', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z', '1:30 AM UTC+01:00', '1:30 AM UTC+00:00'],
  ['Australia/Lord_Howe', '2026-04-04T14:45:00Z', '2026-04-04T15:15:00Z', '1:45 AM UTC+11:00', '1:45 AM UTC+10:30'],
  ['Australia/Lord_Howe', '2026-10-03T15:20:00Z', '2026-10-03T15:40:00Z', '1:50 AM UTC+10:30', '2:40 AM UTC+11:00'],
]) test('usage period disambiguates offset changes in '+timezone+' at '+start, () => {
  const d = completeData({}, 'admin');
  Object.assign(d.query, { from: Date.parse(start), to: Date.parse(end), timezone, filters: { key: { kind: 'credential', id: 'laptop' } } });
  d.exportState.report = d.report.value;
  const memberData = data(d.report.value);
  memberData.exportState.report = d.report.value;
  const member = renderToStaticMarkup(createElement(MyUsageScreen, { data: memberData }));
  const admin = renderToStaticMarkup(createElement(CompleteUsageScreen, { data: d }));
  for (const [iso, suffix] of [[start, startSuffix], [end, endSuffix]]) {
    for (const html of [member, admin]) {
      const instant = '<time dateTime="'+new Date(iso).toISOString()+'">';
      const endpoints = html.split(instant).slice(1).map(rest => rest.split('</time>')[0]);
      assert.deepEqual(endpoints.map(text => text.endsWith(suffix)), [true, true], 'report and receipt: '+suffix);
    }
  }
  assert.ok(member.includes(timezone+', end exclusive'));
  assert.ok(admin.includes(timezone+' (end exclusive)'));
});

test('ordinary usage periods retain their compact and member labels without redundant offsets', () => {
  const d = completeData({}, 'admin');
  const from = Date.parse('2026-11-10T06:00Z'), to = Date.parse('2026-11-10T10:00Z'), timezone = 'Asia/Kathmandu';
  Object.assign(d.query, { from, to, timezone, filters: { key: { kind: 'credential', id: 'laptop' } } });
  d.exportState.report = d.report.value;
  const dates = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone });
  const member = summary(d.report.value), admin = renderToStaticMarkup(createElement(CompleteUsageScreen, { data: d }));
  assert.ok(member.includes(dates.format(from)+'</time>'));
  assert.ok(member.includes(dates.format(to)+'</time>'));
  assert.equal(admin.split(dates.formatRange(from, to)+' · '+timezone+' (end exclusive)').length - 1, 2);
  assert.doesNotMatch(member + admin, /(?:UTC|GMT)[+-]/);
});

for (const [start, end, startLabel, endLabel] of [
  ['10:15:12Z', '10:15:48Z', '4:00:12', '4:00:48'],
  ['10:15:12.125Z', '10:15:12.875Z', '4:00:12.125', '4:00:12.875'],
]) test('a positive range within one minute shows both local endpoints: '+start, () => {
  const d = completeData({}, 'admin');
  Object.assign(d.query, { from: Date.parse('2026-11-02T'+start), to: Date.parse('2026-11-02T'+end), timezone: 'Asia/Kathmandu', filters: {key: {kind: 'credential', id: 'laptop'}} });
  d.exportState.report = d.report.value;
  const member = summary(d.report.value), admin = renderToStaticMarkup(createElement(CompleteUsageScreen, {data: d}));
  for (const label of [startLabel, endLabel]) {
    assert.ok(member.includes(label), 'member selection: '+label);
    assert.equal(admin.split(label).length - 1, 2, 'displayed report and export receipt: '+label);
  }
});

test('admin selected controls are distinct from disclosed effective retention bounds',()=>{
 const d=completeData({},'admin');d.selectedQuery={...d.query,from:500};d.report.value.coverage.clippedFrom=500;
 const html=renderToStaticMarkup(createElement(CompleteUsageScreen,{data:d}));
 assert.ok(html.includes('value="1970-01-01T00:00:00.500Z"'));assert.match(html,/Start clipped/);assert.ok(html.includes('1970-01-01T00:00:01.000Z'));
});

for(const audience of ['personal','admin'])test(audience+' initial failure keeps empty custom controls without fabricated report data',()=>{
 const d={...completeData({},audience),query:undefined,report:{error:'Usage capacity unavailable; narrow the range or filters (422)',loading:false}};
 const html = renderToStaticMarkup(audience === 'admin' ? createElement(CompleteUsageScreen,{data:d}) : createElement(MyUsageScreen,{data:{...data(), ...d}}));
 assert.match(html,/Usage capacity unavailable/);
 assert.match(html,audience==='admin'?/Custom interval and exact filters/:/Custom dates &amp; exact filters/);
 assert.match(html,/<label>Start<input[^>]*value=""/);assert.match(html,/<label>End[^<]*<input[^>]*value=""/);
 assert.match(html,new RegExp('<option (?:value="model" )?selected="">'+(audience==='admin'?'user':'Model')+'</option>'));
 assert.equal(html.includes('user (exact)'),audience==='admin');assert.doesNotMatch(html,/No calls in discovered locations|Exact usage over time|Export refreshed snapshot|<dt>Model calls/);
});

test('shared table and metric markup preserve interaction, details, and labels', () => {
  const table = renderToStaticMarkup(createElement(EntityTable, {
    columns: ['Name'], columnTemplate: '1fr', rows: [
      { id: 'one', active: true, onClick() {}, cells: ['First'], detail: 'Details' },
      { id: 'two', cells: ['Second'] },
    ],
  }));
  assert.match(table, /style="--cols:1;--columns:1fr"/);
  assert.match(table, /<button type="button" class="tableRow selected interactive"><span data-label="Name">First<\/span><\/button>/);
  assert.match(table, /<div class="tableRowDetail">Details<\/div>/);
  assert.match(table, /<div class="tableRow"><span data-label="Name">Second<\/span><\/div>/);
  assert.equal(renderToStaticMarkup(createElement(Metric, { label: 'Calls', value: '0', meta: 'Recorded' })), '<div class="metric"><span>Calls</span><strong>0</strong><small>Recorded</small></div>');
});

test('shared freshness preserves loading, unavailable, stale, and fresh states', () => {
  const render = props => renderToStaticMarkup(createElement(UsageFreshness, props));
  assert.equal(render({ loaded: true, stale: false, error: '', updatedAt: 1000 }), '');
  assert.match(render({ loaded: false, stale: false, error: '', updatedAt: null }), /Loading usage/);
  assert.match(render({ loaded: false, stale: true, error: 'failed', updatedAt: null }), /Spend and remaining balances are unknown/);
  assert.match(render({ loaded: true, stale: true, error: 'failed', updatedAt: 1000 }), /<time dateTime="1970-01-01T00:00:01.000Z">.*<\/time>. Balances may have changed/);
});

test('access and catalogue rendering do not import the usage screen', async () => {
  for (const name of ['access', 'dashboard-catalog']) {
    const modules = new Set();
    await build({
      root, configFile: false, publicDir: false, logLevel: 'error',
      plugins: [{ name: 'presentation-owners', moduleParsed(info) { modules.add(info.id); } }],
      build: { write: false, ssr: true, rollupOptions: { input: root + 'src/screens/' + name + '.tsx' } },
    });
    assert.ok(!modules.has(root + 'src/screens/users-usage.tsx'), name + ' imports the usage screen');
  }
});


test('shared components and ledger screens load without browser or account initialization', async () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(typeof document, 'undefined');
  const modules = new Set();
  const output = await mkdtemp(root + 'test/.component-owner-');
  try {
    await build({
      root, configFile: false, publicDir: false, logLevel: 'error',
      plugins: [{ name: 'component-owner', moduleParsed(info) { modules.add(info.id); } }],
      build: { ssr: true, outDir: output, minify: false, rollupOptions: {
        input: { components: root + 'src/components.tsx', ledger: root + 'src/screens/users-usage.tsx', retry: root + 'src/console-retry-button.tsx' }, output: { entryFileNames: '[name].mjs' },
      } },
    });
    for (const name of ['ui-config.ts', 'demo-data.ts', 'console-controller-context.tsx', 'use-console-controller.ts',
      'screens/login.tsx', 'hooks/use-credential-operations.ts', 'screens/caps.tsx', 'screens/users.tsx']) {
      assert.ok(!modules.has(root + 'src/' + name), 'presentation imports ' + name);
    }
    for (const name of modules) assert.ok(!name.startsWith(root + 'src/hooks/access/'), 'presentation imports account operations');
    const { UsageScreen } = await import(pathToFileURL(output + '/ledger.mjs'));
    assert.equal(typeof UsageScreen, 'function');
    const { navItems, Metric } = await import(pathToFileURL(output + '/components.mjs'));
    const { ConsoleRetryContext, ConsoleRetryButton } = await import(pathToFileURL(output + '/retry.mjs'));
    for (const [busy, pending] of [[false, false], [true, false], [false, true], [true, true]]) {
      const value = { busy, pending, retry: async () => assert.fail('render must not retry') };
      const button = createElement(ConsoleRetryButton, { label: 'Retry', pendingLabel: 'Retrying…' });
      assert.equal(renderToStaticMarkup(createElement(ConsoleRetryContext.Provider, { value }, button)),
        `<button type="button" class="buttonSecondary consoleRetry" aria-disabled="${busy || pending}" aria-busy="${pending}">${pending ? 'Retrying…' : 'Retry'}</button>`);
    }
    assert.deepEqual(navItems.map(({ id, label, section }) => [id, label, section]), [
      ['home', 'Dashboard', 'workspace'], ['my-usage', 'My usage', 'workspace'],
      ['catalog', 'Catalog', 'workspace'], ['playground', 'Playground', 'workspace'],
      ['policies', 'Access', 'admin'], ['users', 'Users', 'admin'],
      ['subscriptions', 'Subscriptions', 'admin'], ['usage', 'Usage', 'admin'],
    ]);
    for (const item of navItems) assert.match(renderToStaticMarkup(createElement(item.icon)), /^<svg\b/);
    assert.equal(renderToStaticMarkup(createElement(Metric, { label: 'Calls', value: '0', meta: 'Recorded' })), '<div class="metric"><span>Calls</span><strong>0</strong><small>Recorded</small></div>');
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
