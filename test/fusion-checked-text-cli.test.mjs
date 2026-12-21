import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {promisify} from 'node:util';
import {runCheckedText} from '../scripts/fusion-checked-text-cli.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/fusion-checked-text-cli.mjs', import.meta.url));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const price = {inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  cachedInputMicrosPerMillion: null, cacheWriteInputMicrosPerMillion: null,
  cacheWrite5mInputMicrosPerMillion: null, cacheWrite1hInputMicrosPerMillion: null,
  effectiveAt: '2026-12-17', source: 'https://provider.example/pricing', maxInputTokens: 10000,
  maxRequestInputTokens: null, defaultMaxOutputTokens: 64, inputTokenOverhead: 0, longContext: null};
const catalog = {version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z',
  scope: {authType: 'proxy_key'}, providers: [{id: 'example', allowed: true, executable: true,
    models: [{id: 'example/alternate', upstream: 'alternate', pricing_ref: 'test', pricing: price}],
    routes: [{endpoint: 'chat', methods: ['POST'], requestFormat: 'openai.chat_completions', responseFormat: 'openai.chat_completions',
      outputTokenLimit: {field: 'max_tokens', minimum: 1, maximum: 256}}],
    offers: [{modelId: 'example/alternate', endpoint: 'chat', route: '/v1/chat/completions', routeKind: 'unified',
      transport: 'http', eligible: true}]}]};

async function fixture(t, {answer = 'A', budget = 100000} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'checked-text-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const configPath = join(root, 'job.json'), catalogPath = join(root, 'catalog.json'), outputDirectory = join(root, 'out');
  const job = {version: 1, answerPath: 'answer.txt', verifierModule: './verify.mjs', maxCompletionTokens: 32,
    budgetMicros: budget, fallbackModel: 'example/alternate', messages: [{role: 'user', content: 'provide required letters'}]};
  await Promise.all([
    writeFile(configPath, JSON.stringify(job)), writeFile(catalogPath, JSON.stringify(catalog)),
    writeFile(join(root, 'answer.txt'), answer),
    writeFile(join(root, 'verify.mjs'), 'export function verify(text) { return {a:text.includes("A"), b:text.includes("B")}; }'),
  ]);
  return {configPath, catalogPath, outputDirectory, baseUrl: 'https://router.example', apiKey: 'test-only', job};
}

const completion = (text, finish = 'stop') => ({
  model: 'alternate', service_tier: 'default', choices: [{message: {role: 'assistant', content: text}, finish_reason: finish}],
  usage: {prompt_tokens: 4, completion_tokens: 2, total_tokens: 6},
});

test('passing text completes without a catalog, network or provider credential', async t => {
  const f = await fixture(t, {answer: 'AB\n'});
  const {stdout} = await exec(process.execPath, [cli, '--config', f.configPath, '--out', f.outputDirectory],
    {env: {...process.env, CLAWROUTER_BASE_URL: '', CLAWROUTER_API_KEY: ''}});
  assert.deepEqual(JSON.parse(stdout), {passed: true, selectedAttempt: 0, fallbackCalls: 0, estimatedFallbackCostMicros: 0});
  assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'AB\n');
  assert.deepEqual((await json(join(f.outputDirectory, 'ledger.json'))).attempts, []);
});

test('CLI sends one original prompt after reserving, accepts an improvement, and refuses output reuse', async t => {
  const f = await fixture(t);
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    calls.push({url: req.url, body: JSON.parse(Buffer.concat(chunks)), ledger});
    res.writeHead(200, {'Content-Type': 'application/json', 'x-clawrouter-upstream-provider': 'example'});
    res.end(JSON.stringify(completion('AB')));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const args = [cli, '--config', f.configPath, '--catalog', f.catalogPath, '--out', f.outputDirectory, '--base-url',
    'http://127.0.0.1:' + server.address().port];
  const env = {...process.env, CLAWROUTER_API_KEY: 'test-only'};
  const {stdout} = await exec(process.execPath, args, {env});
  assert.deepEqual(JSON.parse(stdout), {passed: true, selectedAttempt: 1, fallbackCalls: 1, estimatedFallbackCostMicros: 8});
  assert.equal(calls[0].url, '/v1/chat/completions');
  assert.deepEqual(calls[0].body.messages, f.job.messages);
  assert.equal(calls[0].body.max_tokens, 32);
  assert.equal(calls[0].ledger.attempts[0].costMicros, null);
  assert.ok(calls[0].ledger.attempts[0].gateway.requestSha256);
  assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'AB');
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).spentOrReservedMicros, 8);
  await assert.rejects(exec(process.execPath, args, {env}), e => e.stderr.includes('checked_text_output_exists'));
  assert.equal(calls.length, 1);
});

for (const [label, answer, finish] of [['regresses an existing check', 'B', 'stop'], ['is truncated', 'AB', 'length']]) {
  test('retains the original when the fallback ' + label, async t => {
    const f = await fixture(t);
    const r = await runCheckedText({...f, fetcher: async () => Response.json(completion(answer, finish), {headers: {'x-clawrouter-upstream-provider': 'example'}})});
    assert.deepEqual(r, {passed: false, selectedAttempt: 0, fallbackCalls: 1, estimatedFallbackCostMicros: 8});
    assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'A');
  });
}

test('budget denial sends no request and an indeterminate charge remains reserved', async t => {
  const limited = await fixture(t, {budget: 0});
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error('upstream failed'); };
  await assert.rejects(runCheckedText({...limited, fetcher}), /gateway_group_reservation_failed/);
  assert.equal(calls, 0);
  const allowed = await fixture(t);
  await assert.rejects(runCheckedText({...allowed, fetcher}), /gateway_group_accounting_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(allowed.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.ok(ledger.spentOrReservedMicros > 0);
  assert.equal(ledger.attempts[0].costMicros, null);
  await assert.rejects(readFile(join(allowed.outputDirectory, 'result.json')), {code: 'ENOENT'});
});


test('the CLI waits for a verifier deadline and exits through its normal error path', async t => {
  const f = await fixture(t);
  await writeFile(f.configPath, JSON.stringify({...f.job, deadlineMs: 30}));
  await writeFile(join(f.configPath, '..', 'verify.mjs'),
    'export function verify(text, {signal}) { return new Promise(resolve => signal.addEventListener("abort", () => resolve(null), {once:true})); }');
  await assert.rejects(exec(process.execPath, [cli, '--config', f.configPath, '--out', f.outputDirectory]),
    err => err.code === 1 && err.stderr.includes('checked_text_failed') && !err.stderr.includes('unsettled'));
  assert.deepEqual((await json(join(f.outputDirectory, 'ledger.json'))).attempts, []);
});

async function peerFixture(t, {answer = 'AB:first', budget = 100000, probeSource} = {}) {
  const f = await fixture(t,{answer,budget});
  const peerModel = 'example/peer';
  const copy = structuredClone(catalog), provider = copy.providers[0];
  provider.models.push({...provider.models[0],id:peerModel,upstream:'peer'});
  provider.offers.push({...provider.offers[0],modelId:peerModel});
  const job = {...f.job,corroboration:{peerModel,probeCount:2}};
  const src = 'export function verify(t) { return {a:t.includes("A"), b:t.includes("B")}; }\n'
    + (probeSource ?? 'export function probe(t) { return ["private-probe-value",t.split(":")[1]]; }');
  await Promise.all([writeFile(f.configPath,JSON.stringify(job)),writeFile(f.catalogPath,JSON.stringify(copy)),
    writeFile(join(f.configPath,'..','verify.mjs'),src)]);
  return {...f,job};
}

test('corroborated CLI reserves each leg, selects the corroborated text and keeps probe outputs local', async t => {
  const f = await peerFixture(t), calls = [];
  const server = createServer(async (req,res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks)), providerModel = body.model.split('/')[1];
    calls.push({body,ledger:await json(join(f.outputDirectory,'ledger.json'))});
    res.writeHead(200,{'content-type':'application/json','x-clawrouter-upstream-provider':'example'});
    res.end(JSON.stringify({...completion('AB:second'),model:providerModel}));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const {stdout} = await exec(process.execPath,[cli,'--config',f.configPath,'--out',f.outputDirectory,'--catalog',f.catalogPath,
    '--base-url','http://127.0.0.1:'+server.address().port],{env:{...process.env,CLAWROUTER_API_KEY:'test-only'}});
  assert.deepEqual(JSON.parse(stdout),{passed:true,selectedAttempt:2,fallbackCalls:2,estimatedFallbackCostMicros:16});
  assert.deepEqual(calls.map(c => c.body.model),['example/peer','example/alternate']);
  for (const [i,c] of calls.entries()) {
    assert.deepEqual(c.body.messages,f.job.messages);
    assert.equal(c.ledger.attempts.length,i+1);
    assert.equal(c.ledger.attempts[i].costMicros,null);
    assert.deepEqual(c.ledger.attempts.map(a=>a.gateway.workerId),['peer','fallback'].slice(0,i+1));
  }
  assert.equal(calls[1].ledger.attempts[0].costMicros,8);
  assert.equal((await json(join(f.outputDirectory,'ledger.json'))).spentOrReservedMicros,16);
  assert.equal(await readFile(join(f.outputDirectory,'answer.txt'),'utf8'),'AB:second');
  const observed = await readFile(join(f.outputDirectory,'result.json'),'utf8');
  assert.ok(!observed.includes('private-probe-value') && !observed.includes('AB:second'));
  assert.equal(JSON.parse(observed).corroboration.mismatches,0);
});

for (const [name, answer] of [['matching peer','AB:first'],['peer fails a check','A:first']]) {
  test('corroborated mode skips the third program when '+name, async t => {
    const f = await peerFixture(t);
    let calls = 0;
    const result = await runCheckedText({...f,fetcher: async () => {
      calls++;
      return Response.json({...completion(answer),model:'peer'},{headers:{'x-clawrouter-upstream-provider':'example'}});
    }});
    assert.equal(calls,1);
    assert.deepEqual(result,{passed:true,selectedAttempt:0,fallbackCalls:1,estimatedFallbackCostMicros:8});
    assert.equal((await json(join(f.outputDirectory,'result.json'))).probeComplete,true);
  });
}

test('a missing probe export or malformed original vector stops before paid calls', async t => {
  for (const probeSource of ['', 'export const probe = () => Array(2);', 'export const probe = () => ["one"];',
    'export const probe = () => [1,2,3].map(async () => {throw new Error("private");});']) {
    const f = await peerFixture(t,{probeSource});
    let calls=0;
    await assert.rejects(runCheckedText({...f,fetcher:async () => {calls++;}}),/invalid_checked_text_(verifier|probe)/);
    assert.equal(calls,0);
  }
});

test('corroboration compares indexed probe outputs even with an empty custom iterator', async t => {
  const probeSource = 'export function probe(t) { const out=[t,"constant"]; out[Symbol.iterator]=function*() {}; return out; }';
  const f = await peerFixture(t,{probeSource});
  let calls = 0;
  await runCheckedText({...f,fetcher:async () => {
    const model = calls++ === 0 ? 'peer' : 'alternate';
    return Response.json({...completion('AB:second'),model},{headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(calls,2);
  assert.equal(await readFile(join(f.outputDirectory,'answer.txt'),'utf8'),'AB:second');
});

test('an unknown peer charge blocks further calls and preserves the reservation',async t => {
  const f = await peerFixture(t);
  let calls=0;
  await assert.rejects(runCheckedText({...f,fetcher:async () => {calls++;throw new Error('unknown');}}),/gateway_group_accounting_failed/);
  assert.equal(calls,1);
  const ledger = await json(join(f.outputDirectory,'ledger.json'));
  assert.equal(ledger.blocked,true);
  assert.equal(ledger.attempts[0].gateway.workerId,'peer');
  assert.equal(ledger.attempts[0].costMicros,null);
});

test('a settled peer consumes budget before the tiebreaker can reserve',async t => {
  let peerReservation;
  const getPeer = (f,answer) => async () => {
    const ledger = await json(join(f.outputDirectory,'ledger.json'));
    assert.equal(ledger.attempts.length,1);
    peerReservation = ledger.spentOrReservedMicros;
    return Response.json({...completion(answer),model:'peer'},{headers:{'x-clawrouter-upstream-provider':'example'}});
  };
  const screen = await peerFixture(t);
  await runCheckedText({...screen,fetcher:getPeer(screen,'AB:first')});
  assert.ok(peerReservation > 8);
  const capped = await peerFixture(t,{budget:peerReservation});
  await assert.rejects(runCheckedText({...capped,fetcher:getPeer(capped,'AB:second')}),/gateway_group_reservation_failed/);
  const ledger = await json(join(capped.outputDirectory,'ledger.json'));
  assert.equal(ledger.attempts.length,1);
  assert.equal(ledger.attempts[0].costMicros,8);
});

const publicFeedback = {input: 'public input', expected: 'public expected', actual: 'public observed'};
async function repairFixture(t, {answer = 'original private text', escalate = true, source, budget = 100000} = {}) {
  const f = await fixture(t,{answer,budget});
  const job = {...f.job,repairModel:'example/editor',repairInstruction:'Return JSON.'};
  if (!escalate) delete job.fallbackModel;
  const copy = structuredClone(catalog), provider = copy.providers[0];
  provider.models.push({...provider.models[0],id:job.repairModel,upstream:'editor'});
  provider.offers.push({...provider.offers[0],modelId:job.repairModel});
  const verifier = 'export function verify(t) {return {a:t.includes("A"),b:t.includes("B"),c:t.includes("C")};}\n'
    + (source ?? 'export function repairFeedback() {return '+JSON.stringify(publicFeedback)+';}');
  await Promise.all([writeFile(f.configPath,JSON.stringify(job)),writeFile(f.catalogPath,JSON.stringify(copy)),
    writeFile(join(f.configPath,'..','verify.mjs'),verifier)]);
  return {...f,job};
}

test('repair sends bounded feedback only to the editor and retains verified progress on final regression',async t => {
  const f = await repairFixture(t), calls = [];
  const result = await runCheckedText({...f,fetcher:async (_url,init) => {
    const body = JSON.parse(init.body);
    const ledger = await json(join(f.outputDirectory,'ledger.json'));
    calls.push(body);
    assert.equal(ledger.attempts.length,calls.length);
    assert.equal(ledger.attempts.at(-1).costMicros,null);
    const [model,answer] = calls.length === 1 ? ['editor','A'] : ['alternate','BC'];
    return Response.json({...completion(answer),model},{headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(result.selectedAttempt,1);
  assert.equal(result.passed,false);
  assert.equal(calls.length,2);
  for (const s of ['original private text',...Object.values(publicFeedback),'Return JSON.'])
    assert.ok(calls[0].messages.at(-1).content.includes(s));
  assert.deepEqual(calls[1].messages,f.job.messages);
  assert.equal(await readFile(join(f.outputDirectory,'answer.txt'),'utf8'),'A');
  const ledger = await json(join(f.outputDirectory,'ledger.json'));
  assert.deepEqual(ledger.attempts.map(a => a.gateway.workerId),['repair','fallback']);
  const stored = JSON.stringify([ledger,await json(join(f.outputDirectory,'result.json'))]);
  for (const s of ['original private text',...Object.values(publicFeedback)]) assert.ok(!stored.includes(s));
});

test('a repair-only job charges one attempt and a passing original never invokes feedback',async t => {
  const f = await repairFixture(t,{escalate:false});
  const result = await runCheckedText({...f,fetcher:async () => Response.json({...completion('ABC'),model:'editor'},
    {headers:{'x-clawrouter-upstream-provider':'example'}})});
  assert.deepEqual(result,{passed:true,selectedAttempt:1,fallbackCalls:1,estimatedFallbackCostMicros:8});
  const passed = await repairFixture(t,{answer:'ABC',source:'export function repairFeedback(){throw Error("unexpected");}'});
  const kept = await runCheckedText({...passed,catalogPath:undefined,apiKey:undefined,fetcher:assert.fail});
  assert.equal(kept.fallbackCalls,0);
});

test('invalid or missing public feedback fails before dispatch',async t => {
  for (const source of ['', 'export const repairFeedback=()=>({input:"",expected:"",actual:"x".repeat(801)});',
    'export const repairFeedback=()=>({input:"",expected:"",actual:Promise.reject(Error("private"))});',
    'export const repairFeedback=()=>({input:"",expected:"",actual:"",additional:"private"});']) {
    const f=await repairFixture(t,{source});
    await assert.rejects(runCheckedText({...f,fetcher:assert.fail}),/invalid_checked_text_(verifier|feedback)/);
  }
});

test('expanded repair prompt is priced before dispatch',async t => {
  const control = await fixture(t);
  let blindMaximum;
  await runCheckedText({...control,fetcher:async () => {
    blindMaximum=(await json(join(control.outputDirectory,'ledger.json'))).spentOrReservedMicros;
    return Response.json(completion('AB'),{headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.ok(blindMaximum>8);
  const f=await repairFixture(t,{budget:blindMaximum,source:'export const repairFeedback=()=>({input:"x".repeat(800),expected:"y".repeat(800),actual:"z".repeat(800)});'});
  await assert.rejects(runCheckedText({...f,fetcher:assert.fail}),/gateway_group_reservation_failed/);
  assert.equal((await json(join(f.outputDirectory,'ledger.json'))).attempts.length,0);
});

test('repair requires a configured editor and is incompatible with corroboration',async t => {
  for (const patch of [{repairModel:undefined},{repairModel:'clawrouter/auto'},
    {corroboration:{peerModel:'example/alternate',probeCount:1}}]) {
    const f=await repairFixture(t);
    await writeFile(f.configPath,JSON.stringify({...f.job,...patch}));
    await assert.rejects(runCheckedText({...f,fetcher:assert.fail}),/invalid_checked_text_job/);
  }
});

test('aborting during feedback prevents dispatch after the verifier finishes',async t => {
  const source = 'export async function repairFeedback(_text,{signal}) { await new Promise(resolve => '
    + 'signal.aborted ? resolve() : signal.addEventListener("abort",resolve,{once:true})); return {input:"",expected:"",actual:""}; }';
  const f=await repairFixture(t,{source});
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),40);
  t.after(()=>clearTimeout(timer));
  let calls=0;
  await assert.rejects(runCheckedText({...f,signal:controller.signal,fetcher:async () => { calls++; }}));
  assert.equal(calls,0);
  assert.equal((await json(join(f.outputDirectory,'ledger.json'))).attempts.length,0);
});


test('CLI sanitizes a nested rejected feedback value before it can reach stderr',async t => {
  const source='export function repairFeedback() { const nested={values:[Promise.reject(Error("private failure detail"))]}; '
    + 'nested.self=nested; return {input:"",expected:"",actual:nested}; }';
  const f=await repairFixture(t,{source});
  await assert.rejects(exec(process.execPath,[cli,'--config',f.configPath,'--out',f.outputDirectory]),err => {
    assert.equal(err.code,1);
    assert.ok(err.stderr.includes('invalid_checked_text_feedback'));
    assert.ok(!err.stderr.includes('private failure detail'));
    return true;
  });
  assert.deepEqual((await json(join(f.outputDirectory,'ledger.json'))).attempts,[]);
});
