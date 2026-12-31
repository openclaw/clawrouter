declare const __CLAWROUTER_LARGE_RUNTIME__: boolean;
import { emptyUsageSnapshot } from "./usage-sharding.ts";
import { sessionUsageReport } from "./usage-report-session.ts";
import { effectiveTierConfig } from "../shared/service-tiers.ts";
import {lifecycleCall} from './large-http/lifecycle-client.ts';
import {largeHttpRoute} from './large-http/admission.ts';
import {largeHttpService} from './large-http/service.ts';
import { consoleAsset } from "./console-assets.ts";
import { proxyTranscription, transcriptionPath } from "./transcription.ts";
import { withNativeLocalError } from "./native-errors.ts";
import { poolResponse } from "./pool";
import packageMetadata from "../package.json" with { type: "json" };
import { publicSession, sessionPolicies, verifiedAccessSession } from "./access";
import { adminApi } from "./admin";
import {
  avatarResponse, catalogResponse, entitlementResponse, meResponse, modelsResponse, sessionResponse,
} from "./discovery";
import { budgetStatus, BudgetLedgerObject, queue, UsageLedgerObject } from "./ledgers";
import { usageSnapshot, usageSnapshots } from "./usage-ledger-client";
import { GrantCredentialObject } from "./grant-credentials";
import { budgetPrincipal } from "./budget-scope.ts";
import { dashboardSecurityHeaders } from "./dashboard-security";
import { contentRetentionDefault } from "./content-retention.ts";
import { scheduledContentCleanup } from "./content-cleanup.ts";
import { correlateIngressRequest, withBackgroundRecovery, withRequestId } from "./correlation.ts";
import { localAuthEnabled, localLogin, localLogout } from "./local-auth";
import { oauthCallback } from "./oauth";
import { poolSubmissionApi } from "./pool-submissions.ts";
import { privateCodex, privatePath } from "./private-codex";
import { routeCatalog, snapshot } from "./provider-catalog";
import { sameOrigin } from "./request-origin";
import { sessionCredentialsApi } from "./session-credentials";
import { authenticateProxyKey, inspectKey } from "./proxy-auth";
import { proxyManifest, proxyNative, proxyOpenAi } from "./proxy";
import { proxyRealtimeWebSocket } from "./realtime-websocket";
import { proxyResponsesWebSocket } from "./responses-websocket";
import { proxyResponseControl } from "./response-controls.ts";
import { requireEmptyResponseControlBody } from "./responses-lifecycle.ts";
import { backgroundMark as currentBackgroundMark, clearHotCaches, fenceSharedHotCache, pendingBackgroundWork } from "./hot-cache.ts";
import type { Env, QueueMessage } from "./types";
import {
  canonicalPath, caughtResponse, corsEnabled, corsPreflight, decodePathSegment, errorResponse, legacyRedirect,
  privateJson, redirect, withCors,
} from "./utils";

export { PolicyBindingIndexObject } from "./authority";
export { ContentArchiveCleanupObject } from "./content-cleanup.ts";
export { BudgetLedgerObject, GrantCredentialObject, UsageLedgerObject };

const handler: ExportedHandler<Env, QueueMessage> = {
  async fetch(request, env, context) {
    const ingressPath = new URL(request.url).pathname;
    if(ingressPath.startsWith('/__large_http/'))return largeHttpService(request,env);
    const backgroundMark = currentBackgroundMark();
    // Private responses must not pass through public correlation, logging, or CORS.
    if (privatePath(ingressPath)) return privateCodex(request, env);
    const path = canonicalPath(ingressPath);
    // Bearer asset paths must not enter correlation/logging/CORS. Publication
    // itself uses the ordinary authenticated API path below and returns no
    // verifier until the private owner and immutable archive acknowledge it.
    if (path.startsWith("/v1/input-assets/") && path !== "/v1/input-assets/openrouter/music")
      return (await import("./published-music.ts")).servePublishedMusicInput(request, env);
    const correlated = correlateIngressRequest(request);
    let response: Response;
    try {
      response = correlated.error
        ? errorResponse(correlated.error.code, correlated.error.message, correlated.error.status)
        : await route(correlated.request, env, context);
    } catch (error) {
      response = caughtResponse(error, correlated.requestId);
    }
    // Mutations served by this isolate take effect here at once; other isolates
    // converge within the hot-cache max age.
    if (mutatesHotState(request.method, path)) { clearHotCaches(); fenceSharedHotCache(); }
    // Best-effort facade over a scalar sequence cohort, including interleaved
    // registrations. Its own timers never join another request's native I/O.
    const background = pendingBackgroundWork(backgroundMark);
    if (background) context.waitUntil(background);
    response = withNativeLocalError(response, path, correlated.requestId);
    response = withBackgroundRecovery(withRequestId(response, correlated.requestId), request);
    if (env.LARGE_HTTP_TESTING === '1' && largeHttpRoute(correlated.request)) response.headers.set('x-large-http-route', largeHttpRoute(correlated.request)!);
    // The correlation wrapper makes a mutable copy without buffering streams.
    if (env.CF_VERSION_METADATA?.id) response.headers.set("x-clawrouter-version-id", env.CF_VERSION_METADATA.id);
    if (/^\/v1\/(?:admin|session)\/usage\/(?:report|events|validate|daily)$/.test(path)) {
      response.headers.set("cache-control", "no-store");
      response.headers.set("x-content-type-options", "nosniff");
    }
    return corsEnabled(path) ? withCors(response) : response;
  },
  queue,
  async scheduled(controller, env) {
    await Promise.all([
      scheduledContentCleanup(controller, env),
      env.LARGE_HTTP_POOL && env.LARGE_HTTP_TOKEN && env.LARGE_HTTP_ENABLED !== '0'
        ? lifecycleCall(env, 'activate', {}) : Promise.resolve(),
    ]);
  },
};

export default handler;

function mutatesHotState(method: string, path: string): boolean {
  if (path === "/v1/oauth/callback") return true;
  if (method === "DELETE" && path === "/v1/admin/usage/report") return false;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return path.startsWith("/v1/admin/") || path.startsWith("/v1/session/credentials") || path.startsWith("/v1/pool-submissions/");
}

async function route(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
  const url = new URL(request.url), rawPath = url.pathname, path = canonicalPath(rawPath);

  if (request.method === "OPTIONS" && corsEnabled(path)) return corsPreflight();
  if (request.method === "GET" && rawPath === "/") return redirect(`/dashboard${url.search}`);
  if (request.method === "GET" && rawPath === "/dashboard") return redirect(`/dashboard/home${url.search}`);
  if (request.method === "GET") { const target = legacyRedirect(rawPath); if (target) return redirect(`${target}${url.search}`); }
  if (request.method === "GET" && rawPath.startsWith("/assets/")) return consoleAsset(request, env);
  if (request.method === "GET" && rawPath.startsWith("/dashboard/")) return dashboardShell(request, env);
  if (request.method === "GET" && ["/favicon.ico", "/favicon.svg"].includes(rawPath)) return env.ASSETS.fetch(request);

  if (request.method === "GET" && path === "/v1") return Response.json(serviceIndex(env));
  if (request.method === "GET" && path === "/v1/health") return Response.json(healthStatus(env));
  if (request.method === "GET" && path === "/v1/providers") return Response.json(snapshot);
  if (request.method === "GET" && path === "/v1/routes") return Response.json(routeCatalog());
  if (request.method === "POST" && path === "/v1/input-assets/openrouter/music")
    return (await import("./published-music.ts")).publishMusicInput(request, env);
  if (request.method === "GET" && path === "/v1/session") return sessionResponse(request, env);
  if (request.method === "POST" && path === "/v1/session/login") return localLogin(request, env);
  if (request.method === "POST" && path === "/v1/session/logout") return localLogout(request, env);
  if (request.method === "GET" && path === "/v1/session/avatar") return avatarResponse(request, env);
  if (!(typeof __CLAWROUTER_LARGE_RUNTIME__ !== "undefined" && __CLAWROUTER_LARGE_RUNTIME__ === true)
    && request.method === "GET" && path === "/v1/session/compatibility") {
    if (!await verifiedAccessSession(request, env)) return errorResponse("access_session_required", "a verified session is required", 401);
    return (await import("./codex-compatibility.ts")).compatibilityResponse(request, env.CLAWROUTER_GITHUB_REPO);
  }
  if (request.method === "GET" && path === "/v1/entitlements") return entitlementResponse(request, env);
  if (request.method === "GET" && path === "/v1/session/usage/daily") return sessionUsageReport(request, env, "daily");
  if (["GET","DELETE"].includes(request.method) && path === "/v1/session/usage/report") return sessionUsageReport(request, env, request.method === "DELETE" ? "release" : "report");
  if (request.method === "GET" && path === "/v1/session/usage/events") return sessionUsageReport(request, env, "events");
  if (request.method === "GET" && path === "/v1/session/usage/validate") return sessionUsageReport(request, env, "validate");
  if (request.method === "GET" && path === "/v1/session/usage") return sessionUsage(request, env);
  if (path === "/v1/session/credentials" || path.startsWith("/v1/session/credentials/")) return sessionCredentialsApi(request, env, path);
  if (request.method === "GET" && path === "/v1/me") return meResponse(request, env);
  if (request.method === "GET" && path === "/v1/pool") return poolResponse(request, env);
  if (request.method === "GET" && path === "/v1/usage") return userUsage(request, env);
  if (request.method === "GET" && path === "/v1/models") return modelsResponse(request, env, context);
  if (request.method === "GET" && path.startsWith("/v1/models/")) {
    const id = decodePathSegment(path.slice("/v1/models/".length));
    const match = id.match(/^(openai|anthropic)\/(.+)$/);
    if (!match) {
      const auth = await authenticateProxyKey(request.headers, env);
      return auth instanceof Response ? auth : errorResponse("model_provider_required", "retrieve requires a provider-qualified model ID; use the native provider namespace for upstream IDs", 400);
    }
    return proxyNative(request, env, context, `/v1/native/${match[1]}/v1/models/${encodeURIComponent(match[2])}`);
  }
  // Catalog reads stay at the edge; the native ingress only dispatches inference.
  // Eliminate the optional catalog module from the fingerprinted native payload.
  if (!(typeof __CLAWROUTER_LARGE_RUNTIME__ !== "undefined" && __CLAWROUTER_LARGE_RUNTIME__ === true)
    && request.method === "GET" && path === "/v1/codex/models") return (await import("./codex-models.ts")).codexModelsResponse(request, env);
  if (request.method === "GET" && path === "/v1/catalog") return catalogResponse(request, env, context);
  if (request.method === "GET" && path === "/v1/oauth/callback") return oauthCallback(request, env);
  if (path.startsWith("/v1/pool-submissions/")) return poolSubmissionApi(request, env, path);
  if (path.startsWith("/v1/admin/")) return adminApi(request, env, path);
  if (request.method === "GET" && path === "/v1/key/inspect") return inspectKey(request.headers, env);

  if (["GET", "POST"].includes(request.method) && path.startsWith("/v1/playground/")) {
    if (!sameOrigin(request, env)) return errorResponse("access_csrf_required", "same-origin playground request required", 403);
    const suffix = path.slice("/v1/playground".length);
    if (transcriptionPath(suffix) || transcriptionPath(`/v1${suffix}`)) return proxyTranscription(request, env, context, "access");
    const control = responseControlPath(suffix, request.method);
    if (control) {
      await requireEmptyResponseControlBody(request);
      return proxyResponseControl(request, env, control.action, control.id, url.searchParams, "access");
    }
    if (request.method === "POST" && openAiPath(suffix)) return proxyOpenAi(request, env, context, suffix, "access");
    if (suffix.startsWith("/proxy/")) return proxyManifest(request, env, context, `/v1${suffix}`, "access");
  }
  if (transcriptionPath(path)) return proxyTranscription(request, env, context);
  const control = responseControlPath(path, request.method);
  if (control) {
    await requireEmptyResponseControlBody(request);
    return proxyResponseControl(request, env, control.action, control.id, url.searchParams, "proxy_key");
  }
  if (request.method === "GET" && request.headers.get("upgrade")?.toLowerCase() === "websocket" && ["/v1/realtime", "/v1/native/openai/v1/realtime"].includes(path)) return proxyRealtimeWebSocket(request, env, context);
  if (request.method === "GET" && request.headers.get("upgrade")?.toLowerCase() === "websocket" && (path === "/v1/responses" || path.startsWith("/v1/native/"))) return proxyResponsesWebSocket(request, env, context, path);
  if (request.method === "POST" && openAiPath(path)) return proxyOpenAi(request, env, context, path, "proxy_key");
  if (request.method === "POST" && ["/v1/messages", "/v1/messages/count_tokens"].includes(path)) return proxyNative(request, env, context, `/v1/native/anthropic${path}`);
  if (path.startsWith("/v1/proxy/")) return proxyManifest(request, env, context, path, "proxy_key");
  if (path.startsWith("/v1/native/")) return proxyNative(request, env, context, path);
  return errorResponse("route_not_found", "route not found", 404);
}

async function dashboardShell(request: Request, env: Env): Promise<Response> {
  // Local-auth mode serves the shell unauthenticated so the SPA can present sign-in; every API behind it stays session-gated.
  if (!localAuthEnabled(env)) {
    const session = await verifiedAccessSession(request, env);
    if (!session) return errorResponse("access_session_required", "a verified Cloudflare Access session is required", 401);
  }
  const url = new URL(request.url); url.pathname = "/";
  const response = await env.ASSETS.fetch(new Request(url, request));
  const headers = dashboardSecurityHeaders(response.headers);
  return new Response(response.body, { status: response.status, headers });
}

async function userUsage(request: Request, env: Env): Promise<Response> {
  const auth = await authenticateProxyKey(request.headers, env);
  if (auth instanceof Response) return auth;
  const scope = auth.principalId == null ? { kind: "credential" as const, id: auth.credentialId! } : { kind: "principal" as const, id: auth.principalId };
  return privateJson({ policyId: auth.policyId, budget: await budgetStatus(env, auth.policyId, auth.policy, budgetPrincipal(auth)), usage: await usageSnapshot(env, auth.policy.tenantId ?? "default", auth.policyId, scope) });
}

async function sessionUsage(request: Request, env: Env): Promise<Response> {
  const session = await verifiedAccessSession(request, env);
  if (!session) return errorResponse("access_session_required", "a verified Cloudflare Access session is required", 401);
  const policies = await sessionPolicies(session, env);
  const params = new URL(request.url).searchParams;
  const budgetsOnly = params.getAll("budgets_only").length === 1 && params.get("budgets_only") === "true";
  const usage = budgetsOnly ? emptyUsageSnapshot("not_requested") : await usageSnapshots(env, policies.map((entry) => ({ policyId: entry.policyId, tenantId: entry.policy.tenantId ?? "default" })), { kind: "principal", id: session.email });
  const policyRows = await Promise.all(policies.map(async (entry) => ({ policyId: entry.policyId, kid: entry.policyId, tenantId: entry.policy.tenantId ?? "default", enabled: entry.policy.enabled, providers: entry.policy.providers, tokenRole: entry.policy.tokenRole ?? null, monthlyBudgetMicros: entry.policy.monthlyBudgetMicros ?? null, dailyBudgetMicros: entry.policy.dailyBudgetMicros ?? null, weeklyBudgetMicros: entry.policy.weeklyBudgetMicros ?? null, serviceTiers: effectiveTierConfig(entry.policyId, entry.policy.serviceTiers), limitHint: entry.policy.limitHint ?? null, requestCostMicros: entry.policy.requestCostMicros ?? null, requestCostsMicros: entry.policy.requestCostsMicros ?? null, budgetScope: entry.policy.budgetScope ?? "policy", budget: await budgetStatus(env, entry.policyId, entry.policy, budgetPrincipal({ credentialId: null, principalId: session.email, policy: entry.policy })) })));
  return privateJson({ session: publicSession(session), policies: policyRows, usage });
}

function openAiPath(path: string): boolean { return ["/v1/chat/completions", "/v1/responses", "/v1/decisions", "/v1/responses/compact", "/v1/responses/input_tokens", "/v1/embeddings", "/v1/moderations", "/v1/audio/speech", "/v1/images/generations", "/v1/images/edits"].includes(path); }

function responseControlPath(path: string, method: string): { id: string; action: "retrieve" | "cancel" } | null {
  const match = path.match(/^\/v1\/responses\/([^/]+)(\/cancel)?$/);
  if (!match || method !== (match[2] ? "POST" : "GET")) return null;
  return { id: decodePathSegment(match[1]), action: match[2] ? "cancel" : "retrieve" };
}

function serviceIndex(env: Env) {
  const index = {
    ...healthStatus(env), contract: "clawrouter.openai-compatible.v1",
    interface: { root: "/", dashboard: "/dashboard", playground: "/dashboard/playground", admin: "/dashboard/access", account: "/dashboard/users" },
    endpoints: {
      health: "/v1/health", providers: "/v1/providers", routes: "/v1/routes", session: "/v1/session", entitlements: "/v1/entitlements",
      sessionUsage: "/v1/session/usage", sessionCredentials: "/v1/session/credentials", me: "/v1/me", usage: "/v1/usage", models: "/v1/models", catalog: "/v1/catalog",
      anthropicMessages: "/v1/messages", anthropicCountTokens: "/v1/messages/count_tokens", keyInspect: "/v1/key/inspect",
      adminBootstrap: "/v1/admin/bootstrap", adminOverview: "/v1/admin/overview", adminUsers: "/v1/admin/users", adminUsage: "/v1/admin/usage", adminPolicies: "/v1/admin/policies",
      adminCredentials: "/v1/admin/credentials", adminConnections: "/v1/admin/connections", adminAccessUsers: "/v1/admin/access-users",
      adminAssignmentRules: "/v1/admin/assignment-rules", adminFusion: "/v1/admin/fusion", oauthCallback: "/v1/oauth/callback",
      openaiCompatible: ["/v1/audio/transcriptions", "/v1/chat/completions", "/v1/responses", "/v1/decisions", "/v1/responses/compact", "/v1/responses/input_tokens", "/v1/embeddings", "/v1/moderations", "/v1/audio/speech", "/v1/images/generations", "/v1/images/edits"], manifestProxy: "/v1/proxy/{provider}/{endpoint}", nativeProxy: "/v1/native/{provider}/{provider-native-path}",
    },
  };
  if (localAuthEnabled(env)) Object.assign(index.endpoints, { sessionLogin: "/v1/session/login", sessionLogout: "/v1/session/logout" });
  return index;
}

function healthStatus(env: Env) {
  return {
    ok: true,
    service: "clawrouter-edge",
    version: packageMetadata.version,
    versionId: env.CF_VERSION_METADATA?.id || null,
    runtime: "typescript",
    environment: env.CLAWROUTER_DEPLOY_ENV?.trim() || "production",
    observability: {
      mode: "metadata_only",
      requestContentRetentionDefault: contentRetentionDefault(env),
    },
  };
}
