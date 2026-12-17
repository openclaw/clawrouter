import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
const scenario = process.argv[2] ?? 'all-good';
const selected = '22222222-2222-2222-2222-222222222222', other = '11111111-1111-1111-1111-111111111111';
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).version;
const stats = { providerPosts: 0, rawReads: 0, wrongReads: 0, maxStreak: 0, cancelled: 0, usageJoined: false, kvWrites: 0, unknown: [] };
let streak = [], injected = false, requestId, gateSatisfied = false, gateReady = false;
const makeProvider = id => ({ id, class: 'openai_compatible', service_platform: 'openai', service_kind: 'llm', config_keys: [], auth_schemes: [], auth: { schemes: [] }, base_urls: { default: 'https://upstream.invalid' }, adapter: { request: 'openai', response: 'openai' }, routing: { modelPrefixes: [id + '/'] }, capabilities: [{ id: 'llm.chat', endpoint: 'chat_completions' }], endpoints: [{ id: 'chat_completions', method: 'POST', methods: ['POST'], path: '/v1/chat/completions', path_params: [], request_format: 'openai.chat_completions', response_format: 'openai.chat_completions' }], models: [{ id: id + '/fixture', upstream: 'fixture', capabilities: ['llm.chat'] }] });
Object.assign(process.env, { CLAWROUTER_BASE_URL: 'https://router.example', CLAWROUTER_SMOKE_VERSION_ID: selected, CLAWROUTER_DEPLOY_ENV: 'fixture', CLAWROUTER_SMOKE_READINESS_TIMEOUT_MS: '15000', CLAWROUTER_SMOKE_LIVE_PROVIDERS: 'openai', CLAWROUTER_SMOKE_KEY: 'fixture', CLOUDFLARE_API_TOKEN: 'fixture', CLOUDFLARE_ACCOUNT_ID: 'fixture-account', CLAWROUTER_POLICY_KV_ID: 'fixture-namespace' });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input), method = String(init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
  if (url.origin !== 'https://router.example') {
    assert.equal(url.origin, 'https://api.cloudflare.com'); assert.equal(method, 'PUT'); assert.equal(headers.has('Cloudflare-Workers-Version-Overrides'), false); JSON.parse(init.body); stats.kvWrites++; return Response.json({ success: true });
  }
  assert.equal(headers.get('Cloudflare-Workers-Version-Overrides'), `clawrouter-edge="${selected}"`);
  let observed = selected;
  const accessOnly = url.pathname === '/dashboard/home' || /^\/v1\/(session|playground|oauth|admin\/upstream-grants)/.test(url.pathname);
  if ((method === 'GET' || method === 'HEAD') && !accessOnly) {
    stats.rawReads++;
    const now = performance.now();
    if (scenario === 'persistent') observed = other;
    else if (scenario === 'late-fallback' && !injected && streak.length >= 3 && now - streak.at(-1) >= 750) { observed = other; injected = true; }
    if (observed !== selected) { streak = []; gateSatisfied = false; stats.wrongReads++; }
    else { if (!streak.length || now - streak.at(-1) >= 750) streak.push(now); stats.maxStreak = Math.max(stats.maxStreak, streak.length); if (streak.length >= 5 && streak.at(-1) - streak[0] >= 3500) gateSatisfied = true; }
  }
  const response = (body, status = 200, extra = {}, proof = true) => new Response(scenario === 'cancel-stall' && gateReady && url.pathname === '/v1/health' ? new ReadableStream({ cancel() { stats.cancelled++; return new Promise(() => {}); } }) : observed !== selected && proof ? new ReadableStream({ cancel() { stats.cancelled++; } }) : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json', ...(proof ? { 'x-clawrouter-version-id': observed } : {}), ...extra } });
  if (url.pathname === '/v1/health') return response({ ok: true, version, versionId: observed, environment: 'fixture' });
  if (url.pathname === '/') return response('', 302, { location: '/dashboard' });
  if (url.pathname === '/dashboard') return response('', 302, { location: '/dashboard/home' });
  if (url.pathname === '/catalog') return response('', 302, { location: '/dashboard/catalog' });
  if (url.pathname === '/dashboard/home' || /^\/v1\/(session|playground|oauth|admin\/upstream-grants)/.test(url.pathname)) return response('Access denied', 403, { 'content-type': 'text/html' }, false);
  if (['/v1/entitlements', '/v1/models', '/v1/native/openai/v1/responses'].includes(url.pathname) || (url.pathname === '/v1/catalog' && !headers.has('authorization'))) return response({ error: { code: 'client_auth_required' } }, 401);
  if (['/v1/routes', '/api/route'].includes(url.pathname)) return response({ openaiCompatible: [{}], manifestProxy: [{ route: '/v1/proxy/tavily/search' }] });
  if (url.pathname === '/v1/providers') return response({ providers: [makeProvider('openai'), ...Array.from({ length: 18 }, (_, i) => makeProvider('fixture-' + i))] });
  if (url.pathname === '/v1/catalog') return response({ providers: [{ id: 'openai', openaiCompatible: true, routes: [{ requestFormat: 'openai.chat_completions', responseFormat: 'openai.chat_completions' }] }] });
  if (url.pathname === '/v1/key/inspect') { gateReady = true; return response({ verified: true, providers: ['openai'] }); }
  if (url.pathname === '/v1/chat/completions') {
    assert.equal(method, 'POST'); stats.providerPosts++;
    if (scenario !== 'all-good') { assert(gateSatisfied, 'provider POST before five consecutive spaced raw reads'); }
    requestId = headers.get('x-request-id'); assert(requestId); return response({ choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }, 200, { 'x-clawrouter-upstream-provider': 'openai' });
  }
  if (url.pathname === '/v1/usage') { assert(requestId); stats.usageJoined = true; return response({ usage: { events: [{ id: 'fixture-event', request_id: requestId, occurred_at_ms: Date.now(), provider: 'openai', status: 'success', status_code: 200 }] } }); }
  stats.unknown.push(method + ' ' + url.pathname); throw Error('unexpected fixture request');
};
let error = null;
try { await import('../../scripts/smoke-deployed.mjs'); } catch (failure) { error = failure.message; }
console.log('CLI_FIXTURE_RESULT:' + JSON.stringify({ scenario, error, ...stats }));
