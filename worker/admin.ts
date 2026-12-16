import { miniMaxSearchBinding } from "../shared/minimax-search-binding.ts";
import { miniMaxCurrentCnInlineVideoBinding, miniMaxCurrentCnVideoBinding, miniMaxInlineVideoBinding, miniMaxSixModelVideoBinding, miniMaxVideoBinding } from "../shared/minimax-video-binding.ts";
import {lifecycleCall} from './large-http/lifecycle-client.ts';
import { minimaxImageBinding, readMiniMaxImageBinding } from "../shared/minimax-image-binding.ts";
import { miniMaxImageProjection } from "./minimax-image-credential.ts";
import { normalizeVertexAnthropicBinding, vertexAnthropicProjection } from "./vertex-anthropic-binding.ts";
import { normalizeMiniMaxAnthropicBinding, miniMaxAnthropicProjection } from "./minimax-anthropic-binding.ts";
import { normalizeInputPublicationPolicy, readInputPublicationPolicy } from "../shared/input-publication.ts";
import { normalizeUpstreamRetentionPolicy } from "../shared/upstream-retention.ts";
import { normalizeRequestCosts } from "../shared/request-pricing.ts";
import { authorizationTimestamp, refreshExpiryWarning } from "../shared/refresh-expiry.ts";
import { budgetCapsCall } from "./authority-budgets.ts";
import { effectiveBudgetPolicy, normalizeBudgetOverride } from "./budget-overrides.ts";
import { premiumServiceTier, teamServerPolicyId } from "../shared/service-tiers.ts";
import { normalizePolicyTiers } from "./service-tiers.ts";
import { normalizeLimitHint } from "./policy-limits.ts";
import { validGrantKey } from "./grant-routing.ts";
import { authorizeAdmin } from "./access";
import { completeUsageResponse } from "./usage-report-session.ts";
import { minimaxMusicBinding, minimaxMusicCoverBinding, minimaxSpeechBinding, readNativeMediaBinding } from "../shared/native-media-binding.ts";
import { backgroundRecovery } from "./background-recovery.ts";
import {
  authorityCall, listBindings, listConnections, listCredentials, listPolicies, listUsers, resolveConnection,
  type PoolSubmissionTicket, type PoolSubmissionTicketView,
} from "./authority";
import {
  listAssignmentRules, normalizeAssignmentEvidence, normalizeGroups, reconcileUserAssignments,
  type AssignmentEvidence,
} from "./assignments";
import { contentRetentionDefault, readRetainedContent } from "./content-retention.ts";
import { credentialMutationResponse, credentialResponsesFrom } from "./credentials";
import { correlationRequestId, logCorrelationError } from "./correlation.ts";
import { currentGrantRuntime, grantCredentialPresent, grantPriority, grantUsable, grantWeight, validCredentialBundle } from "./grant-eligibility";
import { grantRoutingPolicy, validGrantSegment } from "./grant-routing";
import { grantRuntimeStates, grantSelectionStats } from "./grant-selection";
import { assertFusionModels, loadFusionConfig, storeFusionConfig } from "./fusion-config";
import { fusionReadiness } from "./fusion-readiness";
import { hasPrimaryCredential, inspectGrantCredentials, putGrantCredentials, revokeGrantCredentials, type GrantRevokeMetadata } from "./grant-credentials.ts";
import { normalizeFusionConfig } from "./fusion";
import { fusionAdviserModels } from "../shared/fusion-strategy.ts";
import { budgetStatus as policyBudgetStatus, providerBudgetStatus } from "./ledgers";
import { usageSnapshots, grantUsageSnapshot } from "./usage-ledger-client";
import { startOAuth } from "./oauth";
import { miniMaxDeviceAuthorize } from "./minimax-device-admin.ts";
import { normalizeConnectionMutation } from "./provider-connections.ts";
import { listGrantRecords, listHealth, providerReadiness, providerReadinessForPolicies, providerReadinessFromState, refreshStoredGrant, refreshStoredGrantQuota } from "./providers"; import { endpointForPath, modelRoute, snapshot } from "./provider-catalog";
import type { AdminBootstrapResponse } from "../shared/contracts";
import type {
  AccessControlUser, AccessPolicy, AccessPolicyEntry, AccessSession, AssignmentRule, Env, PolicyBinding,
  GrantRuntimeState, ProviderConnection, ProxyCredentialEntry, UpstreamGrant,
} from "./types";
import { decodePathSegment, cleanId, errorResponse, normalizeEmail, nowIso, privateJson, randomId, readJson, sha256Hex } from "./utils";
import { HttpError } from "./http-error";

export async function adminApi(request: Request, env: Env, path: string): Promise<Response> {
  const authorization = await authorizeAdmin(request, env);
  if (authorization instanceof Response) return authorization;
  try {
    if (request.method === "GET" && path === "/v1/admin/usage/daily") return await completeUsageResponse(request, env, "admin", "daily", authorization);
    if (path === "/v1/admin/usage/report" && ["GET","DELETE"].includes(request.method)) return await completeUsageResponse(request,env,"admin",request.method === "DELETE" ? "release" : "report",authorization);
    if (request.method === "GET" && path === "/v1/admin/usage/events") return await completeUsageResponse(request,env,"admin","events",authorization);
    if (request.method === "GET" && path === "/v1/admin/usage/validate") return await completeUsageResponse(request,env,"admin","validate",authorization);
    if (path === "/v1/admin/large-http") {
      if (!env.LARGE_HTTP_POOL || !env.LARGE_HTTP_TOKEN) return errorResponse("large_runtime_unavailable", "large HTTP runtime is not configured", 503);
      if (request.method === "GET") return privateJson(await lifecycleCall(env, "snapshot", {}));
      if (request.method === "POST") {
        const value = await readJson<{accepting:boolean}>(request, undefined, 1024);
        const result = await lifecycleCall(env, "admission", value);
        return privateJson(result, result.status);
      }
    }
    if (request.method === "POST" && path === "/v1/admin/usage/recovery") return await backgroundRecovery(request, env);
    if (request.method === "GET" && path === "/v1/admin/content") return getContent(request, env);
    if (request.method === "GET" && path === "/v1/admin/bootstrap") return privateJson(await adminBootstrap(env));
    if (request.method === "GET" && path === "/v1/admin/overview") return privateJson(await overview(env));
    if (request.method === "GET" && ["/v1/admin/tenants", "/v1/admin/users"].includes(path)) return privateJson({ tenants: await tenants(env) });
    if (request.method === "GET" && path === "/v1/admin/caps") {
      const [policies, users] = await Promise.all([listPolicies(env), listUsers(env)]);
      // Show retained debt even when an administrator has removed or zeroed a cap.
      const rows = await Promise.all(policies.map(async entry => ({ policy: policyResponse(entry), members: entry.policy.budgetScope === "principal" ? await Promise.all(users.map(async user => ({ email: user.email, budget: await policyBudgetStatus(env, entry.policyId, effectiveBudgetPolicy(entry.policyId, entry.policy, user.record.budgetOverrides), user.email, undefined, true) }))) : [] })));
      return privateJson({ rows, users: users.map(userResponse) });
    }
    const capRoute = path.match(/^\/v1\/admin\/policies\/([^/]+)\/budget-limits$/);
    if (capRoute && request.method === "PUT") {
      const policyId = cleanId(decodePathSegment(capRoute[1]));
      const limits = normalizeBudgetOverride(await readJson<unknown>(request));
      await listPolicies(env);
      const entry = await budgetCapsCall<AccessPolicyEntry>(env, "/policies/budget-limits", { policyId, limits });
      return privateJson(policyResponse(entry));
    }
    if (request.method === "GET" && path === "/v1/admin/usage") return adminUsage(env);
    if (request.method === "GET" && path === "/v1/admin/policies") return privateJson({ policies: (await listPolicies(env)).map(policyResponse) });
    if (request.method === "GET" && path === "/v1/admin/credentials") return privateJson({ credentials: await credentialResponses(env) });
    if (request.method === "GET" && path === "/v1/admin/connections") return privateJson({ connections: await connections(env) });
    if (request.method === "GET" && path === "/v1/admin/access-users") return privateJson({ users: (await listUsers(env)).map(userResponse) });
    if (request.method === "GET" && path === "/v1/admin/policy-bindings") return privateJson({ bindings: await listBindings(env) });
    if (request.method === "GET" && path === "/v1/admin/provider-status") return privateJson({ providers: await providerReadiness(env) });
    if (request.method === "GET" && path === "/v1/admin/provider-health") return privateJson({ providers: [...(await listHealth(env)).values()] });
    if (request.method === "GET" && path === "/v1/admin/upstream-grants/usage") {
      const query = new URL(request.url).searchParams;
      const policyId = query.get("scopeId"), days = Number(query.get("days") ?? "7");
      if (query.get("scope") !== "policies" || !policyId || !Number.isInteger(days) || days < 1 || days > 31) throw new HttpError(400, "invalid_usage_range", "scope=policies, scopeId, and days from 1 to 31 are required");
      const entry = (await listPolicies(env)).find(entry => entry.policyId === policyId);
      if (!entry) throw new HttpError(404, "unknown_policy", "policy does not exist");
      return privateJson(await grantUsageSnapshot(env, entry.policy.tenantId ?? "default", policyId, days));
    }
    if (request.method === "GET" && path === "/v1/admin/upstream-grants") return privateJson({ grants: await upstreamGrantResponses(env, await listGrantRecords(env)) });
    if (request.method === "GET" && path === "/v1/admin/assignment-rules") return privateJson({ rules: await assignmentRules(env) });
    if (request.method === "GET" && path === "/v1/admin/fusion") return privateJson(await loadFusionConfig(env));

    if (path === "/v1/admin/pool-submission-tickets" && request.method === "POST") return issuePoolSubmissionTicket(request, env);
    if (path === "/v1/admin/policy-bindings" && request.method === "PUT") return putBinding(request, env);
    if (path === "/v1/admin/assignment-rules/reconcile" && request.method === "POST") return reconcileAssignments(request, env);
    if (path === "/v1/admin/fusion/preview" && request.method === "POST") return previewFusion(request, env);
    if (path === "/v1/admin/fusion" && request.method === "PUT") return privateJson(await storeFusionConfig(env, await readJson<unknown>(request)));
    if (path.startsWith("/v1/admin/assignment-rules/") && request.method === "PUT") return putAssignmentRule(request, env, path.slice("/v1/admin/assignment-rules/".length));
    if (path.startsWith("/v1/admin/access-user-grants/") && request.method === "PUT") return putUserGrants(request, env, path.slice("/v1/admin/access-user-grants/".length));
    const overrideRoute = path.match(/^\/v1\/admin\/access-users\/([^/]+)\/budget-overrides\/([^/]+)$/);
    if (overrideRoute && request.method === "PUT") {
      const email = normalizeEmail(decodePathSegment(overrideRoute[1]));
      const policyId = cleanId(decodePathSegment(overrideRoute[2]));
      if (!email || !policyId) throw new HttpError(400, "invalid_budget_override", "valid user and policy are required");
      await Promise.all([listUsers(env), listPolicies(env)]);
      const limits = normalizeBudgetOverride(await readJson<unknown>(request));
      const user = await budgetCapsCall<AccessControlUser>(env, "/users/budget-override", { email, policyId, limits, updatedBy: authorization.email, expectedUpdatedAt: request.headers.get("if-match") });
      return privateJson(userResponse(user));
    }
    if (path.startsWith("/v1/admin/access-users/") && request.method === "PUT") return putUser(request, env, path.slice("/v1/admin/access-users/".length));
    if (path.startsWith("/v1/admin/policies/")) return policyMutation(request, env, path.slice("/v1/admin/policies/".length));
    if (path === "/v1/admin/credentials" || path.startsWith("/v1/admin/credentials/")) return await credentialMutationResponse(request, env, path === "/v1/admin/credentials" ? null : path.slice("/v1/admin/credentials/".length), authorization, "admin");
    if (path.startsWith("/v1/admin/connections/") && ["PUT", "PATCH"].includes(request.method)) return putConnection(request, env, path.slice("/v1/admin/connections/".length));
    if (path.startsWith("/v1/admin/upstream-grants/")) return await upstreamGrantMutation(request, env, path.slice("/v1/admin/upstream-grants/".length), authorization);
    if (path === "/v1/admin/keys" && request.method === "GET") return privateJson({ keys: (await listPolicies(env)).map(legacyKeyResponse) });
    if (path.startsWith("/v1/admin/keys/")) return await legacyKeyMutation(request, env, path.slice("/v1/admin/keys/".length), authorization);
    return errorResponse("route_not_found", "admin route not found", 404);
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error.code, error.message, error.status);
    logCorrelationError("admin request failed", correlationRequestId(request));
    return errorResponse("admin_error", "admin request failed", 500);
  }
}

async function issuePoolSubmissionTicket(request: Request, env: Env): Promise<Response> {
  const body = mutationObject(await readJson<unknown>(request), "invalid_pool_submission_ticket", "pool submission ticket");
  if (body.scope !== "policies" && body.scope !== "tenants") throw new HttpError(400, "invalid_pool_submission_ticket", "scope must be policies or tenants");
  if (typeof body.scopeId !== "string" || !validGrantSegment(body.scopeId) || body.scope === "policies" && body.scopeId === "tenants") throw new HttpError(400, "invalid_pool_submission_ticket", "scopeId must be a valid single key segment");
  if (typeof body.tokenRef !== "string" || !validGrantSegment(body.tokenRef)) throw new HttpError(400, "invalid_pool_submission_ticket", "tokenRef must be a valid single key segment");
  if (typeof body.provider !== "string") throw new HttpError(400, "invalid_pool_submission_ticket", "provider is required");
  const provider = snapshot.providers.find((candidate) => candidate.id === body.provider);
  if (!provider) throw new HttpError(400, "unknown_provider", "submission ticket provider is not registered");
  const kind = body.kind ?? "subscription";
  if (!(["api_key", "oauth", "subscription"] as unknown[]).includes(kind)) throw new HttpError(400, "invalid_pool_submission_ticket", "kind must be api_key, oauth, or subscription");
  if (kind === "subscription" && !provider.auth.grantTransports.subscription) throw new HttpError(400, "invalid_pool_submission_ticket", "provider does not declare a subscription transport");
  if (body.scope === "policies" && !(await listPolicies(env)).some((entry) => entry.policyId === body.scopeId)) throw new HttpError(404, "unknown_policy", "submission ticket policy does not exist");
  const priority = body.priority ?? 100;
  if (!Number.isSafeInteger(priority) || (priority as number) < 0 || (priority as number) > 1_000_000) throw new HttpError(400, "invalid_pool_submission_ticket", "priority must be an integer from 0 to 1000000");
  const weight = body.weight ?? 1;
  if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 1_000_000) throw new HttpError(400, "invalid_pool_submission_ticket", "weight must be greater than 0 and at most 1000000");
  const ttlSeconds = body.ttlSeconds ?? 900;
  if (!Number.isSafeInteger(ttlSeconds) || (ttlSeconds as number) < 60 || (ttlSeconds as number) > 86_400) throw new HttpError(400, "invalid_pool_submission_ticket", "ttlSeconds must be an integer from 60 to 86400");
  const label = body.label == null ? null : typeof body.label === "string" && body.label.length <= 256 ? body.label : invalidTicketField("label must be a string of at most 256 characters");
  const contributor = body.contributor == null ? null : typeof body.contributor === "string" && body.contributor.length <= 320 ? body.contributor : invalidTicketField("contributor must be a string of at most 320 characters");
  const keepWarmConfig = kind === "subscription" ? provider.auth.grantTransports.subscription?.maintenance.keepWarm : null;
  const keepWarm = body.keepWarm ?? keepWarmConfig?.defaultEnabled ?? false;
  if (typeof keepWarm !== "boolean") throw new HttpError(400, "invalid_pool_submission_ticket", "keepWarm must be a boolean");
  if (keepWarm && (kind !== "subscription" || !provider.auth.grantTransports.subscription?.maintenance.keepWarm)) throw new HttpError(400, "invalid_pool_submission_ticket", "provider does not declare keep-warm maintenance for this subscription");
  const now = Date.now(), id = randomId("pst"), ticketToken = randomId("pst_secret");
  const ticket: PoolSubmissionTicket = {
    id,
    secretSha256: await sha256Hex(ticketToken),
    scope: body.scope,
    scopeId: body.scopeId,
    tokenRef: body.tokenRef,
    provider: provider.id,
    kind: kind as PoolSubmissionTicket["kind"],
    label,
    priority: priority as number,
    weight,
    contributor,
    keepWarm,
    createdAtMs: now,
    expiresAtMs: now + (ttlSeconds as number) * 1_000,
    state: "ready",
  };
  const stored = await authorityCall<PoolSubmissionTicketView>(env, "/submission-tickets/put", ticket);
  return privateJson({ ticket: stored, ticketToken, submissionUrl: `/v1/pool-submissions/${encodeURIComponent(id)}/consume` }, 201);
}

function invalidTicketField(message: string): never {
  throw new HttpError(400, "invalid_pool_submission_ticket", message);
}

async function previewFusion(request: Request, env: Env): Promise<Response> {
  const value = await readJson<unknown>(request);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "fusion_preview_invalid", "fusion readiness preview must be a JSON object");
  const input = value as { policyId?: unknown; config?: unknown };
  const policyId = typeof input.policyId === "string" ? cleanId(input.policyId) : null;
  if (!policyId) throw new HttpError(400, "fusion_policy_required", "a policy is required to preview fusion readiness");
  const entry = (await listPolicies(env)).find((candidate) => candidate.policyId === policyId);
  if (!entry) throw new HttpError(404, "fusion_policy_not_found", "fusion readiness policy was not found");
  const config = normalizeFusionConfig(input.config);
  assertFusionModels(config);
  const connections = await listConnections(env, snapshot.providers.map((provider) => provider.id));
  const [readiness, budget] = await Promise.all([providerReadinessForPolicies(env, [entry], connections), policyBudgetStatus(env, entry.policyId, entry.policy)]);
  const routes = [...fusionAdviserModels(config), config.aggregatorModel].map((modelId) => {
    const route = modelRoute(modelId, "llm.chat")!;
    const endpoint = endpointForPath(route.provider, "/v1/chat/completions")!;
    return {
      modelId,
      providerId: route.provider.id,
      providerDisplayName: route.provider.display_name,
      endpoint,
      connection: connections.find((connection) => connection.providerId === route.provider.id),
      model: route.model,
    };
  });
  return privateJson(fusionReadiness(config, entry, readiness, routes, budget));
}

async function getContent(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), tenant = url.searchParams.get("tenant"), ref = url.searchParams.get("ref");
  if (!tenant || !ref || tenant.length > 256 || ref.length > 256) throw new HttpError(400, "invalid_content_lookup", "tenant and ref query parameters are required");
  const record = await readRetainedContent(env, tenant, ref);
  if (!record) return privateJson({ error: { code: "content_not_found", message: "retained request content was not found" } }, 404);
  return privateJson(record);
}

async function overview(env: Env) {
  const [policies, credentials, users] = await Promise.all([listPolicies(env), listCredentials(env), listUsers(env)]);
  return overviewFrom(policies, credentialResponsesFrom(policies, credentials, users));
}

function overviewFrom(policies: AccessPolicyEntry[], credentials: readonly { active: boolean }[]) {
  const active = credentials.filter((credential) => credential.active);
  return {
    policiesTotal: policies.length, policiesActive: policies.filter((entry) => entry.policy.enabled).length,
    keysTotal: credentials.length, keysActive: active.length,
    tenantsTotal: new Set(policies.map((entry) => entry.policy.tenantId ?? "default")).size,
    providerCount: snapshot.providers.length, openaiCompatibleProviders: snapshot.providers.filter((provider) => provider.class === "openai_compatible").length,
    manifestRoutes: snapshot.providers.reduce((sum, provider) => sum + provider.endpoints.length, 0),
    monthlyBudgetMicros: sum(policies.map((entry) => entry.policy.monthlyBudgetMicros)), requestCostMicros: sum(policies.map((entry) => entry.policy.requestCostMicros)),
  };
}

async function tenants(env: Env) {
  const [policies, credentials, users] = await Promise.all([listPolicies(env), listCredentials(env), listUsers(env)]);
  return tenantsFrom(policies, credentialResponsesFrom(policies, credentials, users));
}

function tenantsFrom(policies: AccessPolicyEntry[], credentials: readonly { policyId: string; active: boolean }[]) {
  const groups = new Map<string, { tenantId: string; policies: number; activePolicies: number; keys: number; activeKeys: number; providers: Set<string>; allProviders: boolean; monthlyBudgetMicros: number; requestCostMicros: number }>();
  for (const entry of policies) {
    const id = entry.policy.tenantId ?? "default";
    const row = groups.get(id) ?? { tenantId: id, policies: 0, activePolicies: 0, keys: 0, activeKeys: 0, providers: new Set(), allProviders: false, monthlyBudgetMicros: 0, requestCostMicros: 0 };
    row.policies += 1; row.activePolicies += Number(entry.policy.enabled); row.allProviders ||= entry.policy.providers.length === 0;
    entry.policy.providers.forEach((provider) => row.providers.add(provider));
    row.monthlyBudgetMicros += entry.policy.monthlyBudgetMicros ?? 0; row.requestCostMicros += entry.policy.requestCostMicros ?? 0;
    groups.set(id, row);
  }
  const byId = new Map(policies.map((entry) => [entry.policyId, entry.policy]));
  for (const entry of credentials) {
    const policy = byId.get(entry.policyId); if (!policy) continue;
    const row = groups.get(policy.tenantId ?? "default")!; row.keys += 1; row.activeKeys += Number(entry.active);
  }
  return [...groups.values()].map((row) => ({ ...row, providers: [...row.providers].sort() }));
}

async function adminUsage(env: Env): Promise<Response> {
  const [policies, credentials, users, bindings] = await Promise.all([listPolicies(env), listCredentials(env), listUsers(env), listBindings(env)]);
  const principals = budgetPrincipalsByPolicy(credentials, users, bindings);
  const rows = await Promise.all(policies.map(async (entry) => ({ ...legacyKeyResponse(entry), budget: await adminBudgetStatus(env, entry, principals.get(entry.policyId) ?? [], users) })));
  return privateJson({ policies: rows, keys: rows, usage: await usageSnapshots(env, policies.map((entry) => ({ policyId: entry.policyId, tenantId: entry.policy.tenantId ?? "default" })), { kind: "admin" }) });
}

export async function adminBudgetStatus(env: Env, entry: AccessPolicyEntry, principals: string[], users: AccessControlUser[] = []) {
  const status = await policyBudgetStatus(env, entry.policyId, entry.policy);
  if (entry.policy.budgetScope !== "principal") return status;
  const breakdown = await Promise.all(principals.map(async (principal) => ({ principal, ...await policyBudgetStatus(env, entry.policyId, effectiveBudgetPolicy(entry.policyId, entry.policy, users.find(user => user.email === principal)?.record.budgetOverrides), principal, users.find(user => user.email === principal)?.record.budgetOverrides?.[entry.policyId]) })));
  return { ...status, breakdown, daily: { ...status.daily, breakdown: breakdown.map(({ principal, daily }) => ({ principal, ...daily })) }, weekly: { ...status.weekly, breakdown: breakdown.map(({ principal, weekly }) => ({ principal, ...weekly })) } };
}

export function budgetPrincipalsByPolicy(credentialEntries: ProxyCredentialEntry[], users: AccessControlUser[], bindings: PolicyBinding[]): Map<string, string[]> {
  const principals = new Map<string, Set<string>>();
  const add = (policyId: string, principal: string) => {
    const values = principals.get(policyId) ?? new Set<string>();
    values.add(principal);
    principals.set(policyId, values);
  };
  for (const entry of credentialEntries) add(entry.credential.policyId, entry.credential.principalId ?? entry.credentialId);
  const groupPolicies = new Map<string, Set<string>>();
  for (const binding of bindings) {
    if (!binding.enabled) continue;
    if (binding.principalType === "user") add(binding.policyId, binding.principalId);
    else {
      const policyIds = groupPolicies.get(binding.principalId) ?? new Set<string>();
      policyIds.add(binding.policyId);
      groupPolicies.set(binding.principalId, policyIds);
    }
  }
  for (const user of users) for (const group of user.record.groups ?? []) for (const policyId of groupPolicies.get(group) ?? []) add(policyId, user.email);
  return new Map([...principals].map(([policyId, values]) => [policyId, [...values].sort()]));
}

async function credentialResponses(env: Env) {
  const [policies, credentials, users] = await Promise.all([listPolicies(env), listCredentials(env), listUsers(env)]);
  return credentialResponsesFrom(policies, credentials, users);
}

async function connections(env: Env): Promise<ProviderConnection[]> {
  const stored = await listConnections(env, snapshot.providers.map((provider) => provider.id));
  return connectionResponses(env, connectionsFrom(stored));
}

function connectionsFrom(stored: ProviderConnection[]): ProviderConnection[] {
  const byId = new Map(stored.map((connection) => [connection.providerId, connection]));
  return snapshot.providers.map((provider) => byId.get(provider.id) ?? { providerId: provider.id, enabled: true, label: null });
}

async function connectionResponses(env: Env, connections: ProviderConnection[]): Promise<ProviderConnection[]> {
  return Promise.all(connections.map(async (connection) => {
    const limit = connection.monthlyBudgetMicros;
    if (limit == null) return connection;
    const status = await providerBudgetStatus(env, connection.providerId, limit);
    return { ...connection, spentMicros: status.spentMicros, remainingMicros: status.remainingMicros };
  }));
}

async function adminBootstrap(env: Env): Promise<AdminBootstrapResponse> {
  const [policies, credentials, users, bindings, storedConnections, grants, rules, health, fusion] = await Promise.all([
    listPolicies(env),
    listCredentials(env),
    listUsers(env),
    listBindings(env),
    listConnections(env, snapshot.providers.map((provider) => provider.id)),
    listGrantRecords(env),
    assignmentRules(env),
    listHealth(env),
    loadFusionConfig(env),
  ]);
  const connectionRows = connectionsFrom(storedConnections);
  const connectionResponseRows = await connectionResponses(env, connectionRows);
  const credentialRows = credentialResponsesFrom(policies, credentials, users);
  return {
    policies: policies.map(policyResponse),
    credentials: credentialRows,
    connections: connectionResponseRows,
    users: users.map(userResponse),
    bindings,
    providers: providerReadinessFromState(env, grants, connectionRows, health),
    grants: await upstreamGrantResponses(env, grants),
    rules,
    fusion,
    overview: overviewFrom(policies, credentialRows),
    tenants: tenantsFrom(policies, credentialRows),
  };
}

async function putBinding(request: Request, env: Env): Promise<Response> {
  const binding = normalizeBinding(await readJson<unknown>(request));
  if (!(await listPolicies(env)).some((entry) => entry.policyId === binding.policyId)) throw new HttpError(404, "unknown_policy", "bound policy does not exist");
  const existing = (await listBindings(env)).filter((item) => item.principalType === binding.principalType && item.principalId === binding.principalId);
  const seed = { principal: { principalType: binding.principalType, principalId: binding.principalId }, bindings: existing };
  await authorityCall(env, "/mutate", { seed, binding });
  return privateJson(binding);
}

async function putUser(request: Request, env: Env, encodedEmail: string): Promise<Response> {
  const email = normalizeEmail(decodePathSegment(encodedEmail)); if (!email) throw new HttpError(400, "invalid_access_user", "invalid access user email");
  const existing = (await listUsers(env)).find((item) => item.email === email)?.record ?? {};
  const user: AccessControlUser = { email, record: normalizeUserMutation(await readJson<unknown>(request), existing).record };
  const updated = await authorityCall<AccessControlUser>(env, "/users/update-profile", user);
  return privateJson(userResponse(updated));
}

async function putUserGrants(request: Request, env: Env, encodedEmail: string): Promise<Response> {
  const email = normalizeEmail(decodePathSegment(encodedEmail)); if (!email) throw new HttpError(400, "invalid_access_user", "invalid access user email");
  const existing = (await listUsers(env)).find((item) => item.email === email)?.record ?? {};
  const { record, policyIds: ids } = normalizeUserMutation(await readJson<unknown>(request), existing, true);
  const known = new Set((await listPolicies(env)).map((entry) => entry.policyId)); if (ids.some((id) => !known.has(id))) throw new HttpError(404, "unknown_policy", "one or more policies do not exist");
  const user: AccessControlUser = { email, record };
  const principal = { principalType: "user" as const, principalId: email }, bindings = (await listBindings(env)).filter((item) => item.principalType === "user" && item.principalId === email);
  const result = await authorityCall<{ user: AccessControlUser; bindings: PolicyBinding[] }>(env, "/users/put-bindings", { user, policyIds: ids, seed: { principal, bindings } });
  return privateJson({ user: userResponse(result.user), bindings: result.bindings });
}

async function policyMutation(request: Request, env: Env, rest: string): Promise<Response> {
  const revoke = rest.endsWith("/revoke"), id = cleanId(decodePathSegment(revoke ? rest.slice(0, -7) : rest));
  if (!id) throw new HttpError(400, "invalid_policy", "invalid policy id");
  let policy: AccessPolicy;
  if (revoke && request.method === "POST") {
    const existing = (await listPolicies(env)).find((entry) => entry.policyId === id)?.policy;
    if (!existing) throw new HttpError(404, "unknown_policy", "policy not found"); policy = { ...existing, enabled: false };
  }
  else if (request.method === "PUT") {
    const body = mutationObject(await readJson<unknown>(request), "invalid_policy", "policy");
    const existing = (await listPolicies(env)).find((entry) => entry.policyId === id)?.policy;
    policy = normalizePolicy(body, existing, contentRetentionDefault(env));
    // Membership grants access to the existing owner; it never copies secrets.
    // Recheck only new references so an unrelated edit can retain a revoked member.
    for (const [providerId, keys] of Object.entries(policy.grantRouting.sharedGrants ?? {})) {
      for (const key of keys) {
        if (existing?.grantRouting?.sharedGrants?.[providerId]?.includes(key)) continue;
        const grant = await inspectGrantCredentials(env, key);
        if (grant.provider !== providerId || grant.kind !== "subscription" || grant.enabled === false || grant.revokedAt || !grantCredentialPresent(grant))
          throw new HttpError(400, "invalid_policy", "sharedGrants must reference an enabled subscription owner for that provider");
      }
    }
  }
  else throw new HttpError(405, "method_not_allowed", "admin method is not allowed");
  // Revocation must also work on policies created before the ceiling existed.
  if (!revoke && policy.serviceTiers) {
    const { allowed, models } = policy.serviceTiers;
    if (id === teamServerPolicyId && (allowed.some(premiumServiceTier) || Object.values(models ?? {}).some(tiers => tiers.some(premiumServiceTier)))) throw new HttpError(400, "invalid_policy", "team_server cannot grant Fast, priority or Ultrafast");
    if (allowed.includes("ultrafast") || Object.entries(models ?? {}).some(([model, tiers]) => tiers.includes("ultrafast") && (id !== "openclaw_stable" || model !== "openai/gpt-6.1-sol"))) throw new HttpError(400, "invalid_policy", "ultrafast may only be granted by openclaw_stable for openai/gpt-6.1-sol");
  }
  if (Object.keys(policy.grantRouting?.sharedGrants ?? {}).length) {
    const authorization = await authorizeAdmin(request, env);
    if (authorization instanceof Response) return authorization;
  }
  const entry = { policyId: id, policy }; await authorityCall(env, "/policies/put", entry);
  return privateJson(policyResponse(entry));
}

async function putConnection(request: Request, env: Env, encodedId: string): Promise<Response> {
  const id = decodePathSegment(encodedId), provider = snapshot.providers.find((item) => item.id === id); if (!provider) throw new HttpError(404, "unknown_provider", "provider does not exist");
  const mutation = normalizeConnectionMutation(await readJson<unknown>(request), id, request.method === "PUT");
  // Finish guarded legacy initialization; the authority resolves omitted fields at commit time.
  await resolveConnection(env, id);
  return privateJson(await authorityCall<ProviderConnection>(env, "/connections/put", mutation));
}

async function upstreamGrantMutation(request: Request, env: Env, rest: string, actor: AccessSession): Promise<Response> {
  const parts = rest.split("/").map(decodePathSegment), action = parts.length === 4 && ["revoke", "refresh", "quota-refresh", "authorize"].includes(parts.at(-1) ?? "") ? parts.pop() : null;
  if (parts.length !== 3 || !["policies", "tenants"].includes(parts[0])) throw new HttpError(400, "invalid_upstream_grant_route", "invalid upstream grant route");
  const [scope, scopeId, tokenRef] = parts, key = scope === "policies" ? `oauth/${scopeId}/${tokenRef}` : `oauth/tenants/${scopeId}/${tokenRef}`;
  if (!validGrantSegment(scopeId) || !validGrantSegment(tokenRef) || scope === "policies" && scopeId === "tenants") throw new HttpError(400, "invalid_upstream_grant_route", "scope id and token reference must be valid single key segments");
  if (action === "authorize" && request.method === "POST") {
    if (new URL(request.url).searchParams.get("flow") === "copilot-account.v1") {
      const { copilotAccountAuthorize } = await import("./copilot-account-admin.ts");
      return copilotAccountAuthorize(request, env, key);
    }
    if (new URL(request.url).searchParams.get("flow") === "copilot-device.v1") {
      const { copilotDeviceAuthorize } = await import("./copilot-device-admin.ts");
      return copilotDeviceAuthorize(request, env, key);
    }
    const body = mutationObject(await readJson<unknown>(request), "invalid_upstream_grant", "OAuth authorization");
    if (Object.hasOwn(body, "flow")) return miniMaxDeviceAuthorize(request, env, key, body);
    if (typeof body.provider !== "string" || !body.provider.trim()) throw new HttpError(400, "invalid_upstream_grant", "provider is required");
    const priority = body.priority ?? 100;
    if (!Number.isInteger(priority) || (priority as number) < 0 || (priority as number) > 1_000_000) throw new HttpError(400, "invalid_upstream_grant", "grant priority must be an integer from 0 to 1000000");
    const weight = body.weight ?? 1;
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 1_000_000) throw new HttpError(400, "invalid_upstream_grant", "grant weight must be a number greater than 0 and at most 1000000");
    return startOAuth(request, env, key, body.provider.trim(), priority as number, weight);
  }
  if (action === "refresh" && request.method === "POST") return privateJson(await upstreamGrantResponse(env, key, await refreshStoredGrant(env, key, request.signal)));
  if (action === "quota-refresh" && request.method === "POST") {
    await refreshStoredGrantQuota(env, key);
    const grant = await env.POLICY_KV.get<UpstreamGrant>(key, "json");
    if (!grant) throw new HttpError(404, "unknown_upstream_grant", "upstream grant is not registered");
    return privateJson(await upstreamGrantResponse(env, key, grant));
  }
  let grant: UpstreamGrant;
  let existing: UpstreamGrant | null;
  if (action === "revoke" && request.method === "POST") {
    const body = mutationObject(await readJson<unknown>(request, {}), "invalid_upstream_grant", "revocation metadata");
    grant = await revokeGrantCredentials(env, key, normalizeRevokeMetadata(body), { auth: actor.auth, email: actor.email, role: actor.role }, { auth: actor.auth, email: actor.email, role: actor.role }, { auth: actor.auth, email: actor.email, role: actor.role });
  }
  else if (!action && request.method === "PUT") {
    const mode = new URL(request.url).searchParams.get("mode");
    if (mode !== null && mode !== "replace") throw new HttpError(400, "invalid_upstream_grant", "grant mutation mode must be replace when specified");
    const body = mutationObject(await readJson<unknown>(request), "invalid_upstream_grant", "upstream grant");
    if (Object.hasOwn(body, "minimaxDeviceAttempt"))
      throw new HttpError(400, "invalid_minimax_device_request", "Device attempt state is owner-managed");
    if (["copilotDeviceAttempt", "copilotDeviceCredential", "copilotAccountAttempt", "copilotAccountBinding"].some(field => Object.hasOwn(body, field)))
      throw new HttpError(400, "invalid_copilot_device_request", "Device attempt state is owner-managed");
    if (["nativeMediaBinding", "nativeMediaIntent", "musicActor", "musicAttestation", "minimaxMusicTombstone"].some(field => Object.hasOwn(body, field)))
      throw new HttpError(400, "invalid_native_media_authorization", "Use the explicit native media product authorization");
    if (Object.hasOwn(body, "minimaxAnthropicBinding") || Object.hasOwn(body, "minimaxAnthropicIntent"))
      throw new HttpError(400, "invalid_minimax_anthropic_authorization", "Use explicit MiniMax regional credential authorization");
    if (Object.hasOwn(body, "vertexAnthropicBinding") || Object.hasOwn(body, "vertexAnthropicIntent"))
      throw new HttpError(400, "invalid_vertex_authorization", "Use explicit Vertex resource authorization");
    if (Object.hasOwn(body, "vertexPrivateKey")) throw new HttpError(400, "invalid_vertex_authorization", "Use the explicit service-account key input");
    const vertexPrivateKey = body.vertexServiceAccountPrivateKey;
    delete body.vertexServiceAccountPrivateKey;
    if (vertexPrivateKey !== undefined && (typeof vertexPrivateKey !== "string" || vertexPrivateKey.length > 16384))
      throw new HttpError(400, "invalid_vertex_authorization", "Vertex signing key is invalid");
    const vertexAnthropic = body.vertexAnthropicAuthorization === undefined ? undefined
      : body.vertexAnthropicAuthorization === null ? null : normalizeVertexAnthropicBinding(body.vertexAnthropicAuthorization);
    delete body.vertexAnthropicAuthorization;
    if (vertexPrivateKey !== undefined && vertexAnthropic?.source !== "service_account")
      throw new HttpError(400, "invalid_vertex_authorization", "Signing key replacement requires explicit service-account authorization");
    const minimaxAnthropic = body.minimaxAnthropicAuthorization === undefined ? undefined
      : body.minimaxAnthropicAuthorization === null ? null : normalizeMiniMaxAnthropicBinding(body.minimaxAnthropicAuthorization);
    delete body.minimaxAnthropicAuthorization;
    if (Object.hasOwn(body, "minimaxImageBinding") || Object.hasOwn(body, "minimaxImageIntent"))
      throw new HttpError(400, "invalid_minimax_image_authorization", "Use explicit MiniMax image authorization");
    if (["minimaxSearchBinding", "minimaxSearchIntent", "searchActor", "searchAttestation"].some(field => Object.hasOwn(body, field)))
      throw new HttpError(400, "invalid_minimax_search_authorization", "Use explicit Search authorization");
    const searchIntent = body.minimaxSearchAuthorization;
    if (searchIntent !== undefined && searchIntent !== null && searchIntent !== "minimax-global-tokenplan-search" && searchIntent !== "minimax-cn-tokenplan-search")
      throw new HttpError(400, "invalid_minimax_search_authorization", "Search authorization must name its TokenPlan region or null");
    delete body.minimaxSearchAuthorization;
    const minimaxSearch = searchIntent == null ? searchIntent : miniMaxSearchBinding(searchIntent === "minimax-global-tokenplan-search" ? "global" : "cn");
    if (["minimaxVideoBinding", "minimaxVideoIntent", "videoActor", "videoAttestation"].some(field => Object.hasOwn(body, field)))
      throw new HttpError(400, "invalid_minimax_video_authorization", "Use explicit video authorization");
    const videoIntent = body.minimaxVideoAuthorization;
    if (videoIntent !== undefined && videoIntent !== null && videoIntent !== "minimax-global-video" && videoIntent !== "minimax-cn-video" && videoIntent !== "minimax-global-video-inline-first-frame" && videoIntent !== "minimax-global-video-six-model-inline-first-frame" && videoIntent !== "minimax-current-cn-video" && videoIntent !== "minimax-current-cn-video-six-model-inline-first-frame")
      throw new HttpError(400, "invalid_minimax_video_authorization", "Video authorization must name its region or null");
    delete body.minimaxVideoAuthorization;
    const minimaxVideo = videoIntent == null ? videoIntent : videoIntent === "minimax-current-cn-video-six-model-inline-first-frame" ? miniMaxCurrentCnInlineVideoBinding() : videoIntent === "minimax-current-cn-video" ? miniMaxCurrentCnVideoBinding() : videoIntent === "minimax-global-video-six-model-inline-first-frame" ? miniMaxSixModelVideoBinding() : videoIntent === "minimax-global-video-inline-first-frame" ? miniMaxInlineVideoBinding() : miniMaxVideoBinding(videoIntent === "minimax-global-video" ? "global" : "cn");
    const minimaxImage = body.minimaxImageAuthorization;
    if (minimaxImage !== undefined && minimaxImage !== null && minimaxImage !== "minimax-global-image")
      throw new HttpError(400, "invalid_minimax_image_authorization", "Image authorization must be minimax-global-image or null");
    delete body.minimaxImageAuthorization;
    const nativeMedia = body.nativeMediaAuthorization;
    if (nativeMedia !== undefined && nativeMedia !== null && nativeMedia !== "minimax-global-speech" && nativeMedia !== "minimax-global-music" && nativeMedia !== "minimax-global-music-cover-inline-audio")
      throw new HttpError(400, "invalid_native_media_authorization", "Native media authorization must name an explicit qualified MiniMax profile or null");
    delete body.nativeMediaAuthorization;
    if (mode === "replace" && !hasPrimaryCredential(body as UpstreamGrant) && !vertexPrivateKey) throw new HttpError(400, "invalid_upstream_grant", "grant replacement requires a fresh primary credential");
    existing = mode === "replace" ? null : await env.POLICY_KV.get<UpstreamGrant>(key, "json");
    grant = await putGrantCredentials(env, key, normalizeGrant(body, existing, !!vertexPrivateKey), mode !== "replace", mode === "replace" ? "replace" : undefined,
      undefined, nativeMedia === "minimax-global-speech" ? { ...minimaxSpeechBinding } : nativeMedia === "minimax-global-music" ? { ...minimaxMusicBinding } : nativeMedia === "minimax-global-music-cover-inline-audio" ? { ...minimaxMusicCoverBinding } : nativeMedia, minimaxAnthropic, vertexAnthropic, vertexPrivateKey as string | undefined, minimaxImage === "minimax-global-image" ? { ...minimaxImageBinding } : minimaxImage, minimaxSearch, { auth: actor.auth, email: actor.email, role: actor.role }, { auth: actor.auth, email: actor.email, role: actor.role }, minimaxVideo, { auth: actor.auth, email: actor.email, role: actor.role });
  }
  else throw new HttpError(405, "method_not_allowed", "admin method is not allowed");
  return privateJson(await upstreamGrantResponse(env, key, grant));
}

function normalizeRevokeMetadata(body: Record<string, unknown>): GrantRevokeMetadata {
  if (Object.keys(body).some((key) => !["kind", "provider", "label"].includes(key))) throw new HttpError(400, "invalid_upstream_grant", "revocation metadata accepts only kind, provider and label");
  if (body.kind !== undefined && !["api_key", "oauth", "subscription"].includes(body.kind as string)) throw new HttpError(400, "invalid_upstream_grant", "revocation kind must be api_key, oauth or subscription");
  if (body.provider !== undefined && (typeof body.provider !== "string" || !validGrantSegment(body.provider))) throw new HttpError(400, "invalid_upstream_grant", "revocation provider must be a valid identifier");
  if (body.label !== undefined && (typeof body.label !== "string" || !body.label.trim() || body.label.length > 256)) throw new HttpError(400, "invalid_upstream_grant", "revocation label must be a non-empty string of at most 256 characters");
  return body as GrantRevokeMetadata;
}

async function assignmentRules(env: Env) {
  return listAssignmentRules(env);
}

async function putAssignmentRule(request: Request, env: Env, encodedId: string): Promise<Response> {
  const id = cleanId(decodePathSegment(encodedId)); if (!id) throw new HttpError(400, "invalid_assignment_rule", "invalid assignment rule id");
  const key = `access/assignment-rules/${id}`;
  const body = mutationObject(await readJson<unknown>(request), "invalid_assignment_rule", "assignment rule"), existing = await env.POLICY_KV.get<AssignmentRule>(key, "json"), now = nowIso();
  const rule = normalizeAssignmentRule(body, existing, now);
  const known = new Set((await listPolicies(env)).map((entry) => entry.policyId));
  if (rule.policyIds.some((policyId) => !known.has(policyId))) throw new HttpError(404, "unknown_policy", "one or more assignment policies do not exist");
  await env.POLICY_KV.put(key, JSON.stringify(rule));
  await syncAssignmentBindings(env, id, existing, rule);
  const rules = await assignmentRules(env);
  for (const user of await listUsers(env)) await reconcileUserAssignments(user, rules, env);
  return privateJson(assignmentResponse(id, rule));
}

function normalizeAssignmentRule(body: Record<string, unknown>, existing: AssignmentRule | null, now: string): AssignmentRule {
  const kinds: AssignmentRule["kind"][] = ["exact_email", "email_domain", "github_org", "github_team"];
  const kind = body.kind === undefined ? "exact_email" : body.kind;
  if (typeof kind !== "string" || !kinds.includes(kind as AssignmentRule["kind"])) throw new HttpError(400, "invalid_assignment_rule", "assignment rule kind is invalid");
  if (typeof body.subject !== "string" || !body.subject.trim()) throw new HttpError(400, "invalid_assignment_rule", "assignment rule subject is required");
  const groups = assignmentRuleStrings(body.groups, "groups"), policyIds = assignmentRuleStrings(body.policyIds, "policyIds");
  const priority = body.priority === undefined ? 100 : body.priority;
  if (!Number.isSafeInteger(priority) || (priority as number) < 0) throw new HttpError(400, "invalid_assignment_rule", "assignment rule priority must be a non-negative safe integer");
  const enabled = assignmentRuleBoolean(body.enabled, "enabled", true), revokeOnLoss = assignmentRuleBoolean(body.revokeOnLoss, "revokeOnLoss", true);
  const provenance = body.provenance === undefined ? "cloudflare_access" : body.provenance;
  if (typeof provenance !== "string" || !provenance.trim()) throw new HttpError(400, "invalid_assignment_rule", "assignment rule provenance is required");
  return { version: 1, enabled, kind: kind as AssignmentRule["kind"], subject: body.subject.trim().toLowerCase(), groups: normalizeGroups(groups), policyIds: [...new Set(policyIds)], priority: priority as number, revokeOnLoss, provenance: provenance.trim(), createdAt: existing?.createdAt ?? now, updatedAt: now };
}

function assignmentRuleStrings(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new HttpError(400, "invalid_assignment_rule", `assignment rule ${field} must be an array of strings`);
  return value as string[];
}

function assignmentRuleBoolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new HttpError(400, "invalid_assignment_rule", `assignment rule ${field} must be a boolean`);
  return value;
}

async function syncAssignmentBindings(env: Env, id: string, existing: AssignmentRule | null, rule: AssignmentRule): Promise<void> {
  const principal = { principalType: "group" as const, principalId: `assignment.${id}` };
  const current = (await listBindings(env)).filter((binding) => binding.principalType === principal.principalType && binding.principalId === principal.principalId);
  const policyIds = new Set([...(existing?.policyIds ?? []), ...rule.policyIds]);
  for (const policyId of policyIds) {
    const binding: PolicyBinding = { ...principal, policyId, enabled: rule.enabled && rule.policyIds.includes(policyId), priority: rule.priority };
    await authorityCall(env, "/mutate", { seed: { principal, bindings: current }, binding });
  }
}

async function reconcileAssignments(request: Request, env: Env): Promise<Response> {
  const body = mutationObject(await readJson<unknown>(request), "invalid_assignment_reconcile", "assignment reconciliation");
  if (body.all !== undefined && typeof body.all !== "boolean") throw new HttpError(400, "invalid_assignment_reconcile", "all must be a boolean");
  if (body.email !== undefined && typeof body.email !== "string") throw new HttpError(400, "invalid_assignment_reconcile", "email must be a string");
  const all = body.all === true, requestedEmail = body.email as string | undefined;
  if (all && requestedEmail !== undefined) throw new HttpError(400, "invalid_assignment_reconcile", "use either email or all, not both");
  if (all && body.evidence !== undefined) throw new HttpError(400, "invalid_assignment_reconcile", "verified GitHub evidence can reconcile only one email");
  let evidence: AssignmentEvidence | undefined;
  try { evidence = normalizeAssignmentEvidence(body.evidence as AssignmentEvidence | undefined); }
  catch (error) { throw new HttpError(400, "invalid_assignment_evidence", error instanceof Error ? error.message : "invalid assignment evidence"); }
  const users = await listUsers(env), email = normalizeEmail(requestedEmail ?? "");
  if (!all && !email) throw new HttpError(400, "invalid_assignment_reconcile", "email or all is required");
  const targets = all ? users : users.filter((user) => user.email === email);
  const rules = await assignmentRules(env), results = [];
  for (const user of targets) {
    const result = await reconcileUserAssignments(user, rules, env, evidence, true);
    results.push({ email: user.email, matchedRuleIds: result.matchedRuleIds, retainedRuleIds: result.retainedRuleIds, groups: result.user.record.groups ?? [] });
  }
  return privateJson({ results });
}

async function legacyKeyMutation(request: Request, env: Env, rest: string, authorization: AccessSession): Promise<Response> {
  const revoke = rest.endsWith("/revoke"), id = revoke ? rest.slice(0, -7) : rest;
  if (revoke) return credentialMutationResponse(request, env, `${id}/revoke`, authorization, "admin");
  if (request.method !== "PUT") throw new HttpError(405, "method_not_allowed", "admin method is not allowed");
  const body = mutationObject(await readJson<unknown>(request), "invalid_policy", "legacy key");
  if (body.secretSha256 !== undefined && (typeof body.secretSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(body.secretSha256))) throw new HttpError(400, "invalid_credential", "secretSha256 must be a SHA-256 hex digest");
  const requestedSecret = typeof body.secretSha256 === "string" ? body.secretSha256.toLowerCase() : undefined;
  const existingPolicy = (await listPolicies(env)).find((entry) => entry.policyId === id)?.policy;
  const existingCredential = (await listCredentials(env)).find((entry) => entry.credentialId === id)?.credential;
  const desiredPolicy = normalizePolicy(body, existingPolicy, contentRetentionDefault(env));
  const policyChanged = !!existingPolicy && JSON.stringify(desiredPolicy) !== JSON.stringify(existingPolicy);
  const secretChanged = !!existingCredential && !!requestedSecret && requestedSecret !== existingCredential.secretSha256.toLowerCase();
  if (policyChanged && secretChanged) throw new HttpError(409, "combined_policy_secret_rotation", "legacy key updates cannot change policy scope and secret together");
  const secretSha256 = requestedSecret ?? existingCredential?.secretSha256;
  if (!secretSha256) throw new HttpError(400, "invalid_credential", "secretSha256 is required when creating a legacy key");
  const policyResult = await policyMutation(new Request(request.url, { method: "PUT", headers: request.headers, body: JSON.stringify(body) }), env, id);
  if (!policyResult.ok) return policyResult;
  return credentialMutationResponse(new Request(request.url, { method: "PUT", headers: request.headers, body: JSON.stringify({ secretSha256, policyId: id, enabled: body.enabled }) }), env, id, authorization, "admin");
}

export function normalizePolicy(
  value: unknown,
  existing: AccessPolicy | undefined,
  retainRequestContentDefault: boolean,
): AccessPolicy {
  const body = mutationObject(value, "invalid_policy", "policy");
  if (body.providers !== undefined && (!Array.isArray(body.providers) || body.providers.some((id) => typeof id !== "string"))) throw new HttpError(400, "invalid_policy", "providers must be an array of strings");
  if (body.allProviders !== undefined && typeof body.allProviders !== "boolean") throw new HttpError(400, "invalid_policy", "allProviders must be a boolean");
  const allProviders = body.allProviders === true;
  if (!body.providers && !allProviders) throw new HttpError(400, "invalid_policy", "providers or allProviders is required");
  const providers = [...new Set((body.providers ?? []) as string[])].sort();
  if (allProviders && providers.length) throw new HttpError(400, "invalid_policy", "allProviders requires an empty provider scope");
  if (!providers.length && !allProviders) throw new HttpError(400, "invalid_policy", "empty provider scope requires allProviders");
  if (providers.some((id) => !snapshot.providers.some((provider) => provider.id === id))) throw new HttpError(400, "invalid_policy", "policy contains an unknown provider");
  const rawModels = body.models === undefined ? existing?.models ?? null : body.models;
  if (rawModels !== null && (!Array.isArray(rawModels) || rawModels.length > 1024 || rawModels.some(id => typeof id !== "string" || !snapshot.providers.some(provider => provider.models.some(model => model.id === id))))) throw new HttpError(400, "invalid_policy", "models must contain at most 1024 known catalog model ids");
  const models = rawModels === null ? null : [...new Set(rawModels as string[])].sort();
  const poolStatus = body.poolStatus === undefined ? existing?.poolStatus ?? "hidden" : body.poolStatus;
  if (poolStatus !== "hidden" && poolStatus !== "visible") throw new HttpError(400, "invalid_policy", "poolStatus must be hidden or visible");
  const monthlyBudgetMicros = normalizeBudgetValue(body.monthlyBudgetMicros, "monthlyBudgetMicros");
  const serviceTiers = normalizePolicyTiers(body.serviceTiers === undefined ? existing?.serviceTiers : body.serviceTiers, new Set(snapshot.providers.flatMap(provider => provider.models.map(model => model.id))));
  const dailyBudgetMicros = normalizeBudgetValue(body.dailyBudgetMicros, "dailyBudgetMicros");
  const weeklyBudgetMicros = normalizeBudgetValue(body.weeklyBudgetMicros, "weeklyBudgetMicros");
  const limitHint = normalizeLimitHint(body.limitHint === undefined ? existing?.limitHint : body.limitHint);
  const requestCostMicros = normalizeBudgetValue(body.requestCostMicros, "requestCostMicros");
  let requestCostsMicros: AccessPolicy["requestCostsMicros"];
  try { requestCostsMicros = normalizeRequestCosts(body.requestCostsMicros === undefined ? existing?.requestCostsMicros : body.requestCostsMicros); }
  catch (error) { throw new HttpError(400, "invalid_policy", (error as Error).message); }
  let upstreamRetention: AccessPolicy["upstreamRetention"];
  try { upstreamRetention = normalizeUpstreamRetentionPolicy(body.upstreamRetention === undefined ? existing?.upstreamRetention : body.upstreamRetention); }
  catch { throw new HttpError(400, "invalid_policy", "upstreamRetention requires an explicit versioned provider/protocol permission list"); }
  let inputPublication: AccessPolicy["inputPublication"];
  try { inputPublication = body.inputPublication === undefined ? readInputPublicationPolicy(existing?.inputPublication) : normalizeInputPublicationPolicy(body.inputPublication); }
  catch { throw new HttpError(400, "invalid_policy", "inputPublication requires an unexpired, closed versioned OpenRouter music permission list"); }
  // New policies default to soft (no foreground budget RPCs); updates keep the stored mode.
  const budgetMode = body.budgetMode === undefined ? existing ? existing.budgetMode : "soft" : body.budgetMode;
  if (budgetMode !== undefined && budgetMode !== "reserve" && budgetMode !== "soft") throw new HttpError(400, "invalid_policy", "budgetMode must be reserve or soft");
  const budgetScope = body.budgetScope ?? existing?.budgetScope ?? "policy";
  if (budgetScope !== "policy" && budgetScope !== "principal") throw new HttpError(400, "invalid_policy", "budgetScope must be policy or principal");
  const grantRouting = normalizeGrantRouting(body.grantRouting, existing?.grantRouting);
  return { enabled: policyBoolean(body.enabled, "enabled", true), generation: existing?.generation ?? randomId("policy"), providers, models, poolStatus, tenantId: policyString(body.tenantId, "tenantId", "default"), tokenRole: policyString(body.tokenRole, "tokenRole", "service"), monthlyBudgetMicros, dailyBudgetMicros, weeklyBudgetMicros, serviceTiers, limitHint, requestCostMicros, requestCostsMicros, budgetScope, ...(budgetMode === undefined ? {} : { budgetMode }), ...(upstreamRetention ? { upstreamRetention } : {}), ...(inputPublication ? { inputPublication } : {}), retainRequestContent: policyBoolean(body.retainRequestContent, "retainRequestContent", existing?.retainRequestContent ?? retainRequestContentDefault), grantRouting };
}

function normalizeGrantRouting(value: unknown, existing?: AccessPolicy["grantRouting"]): AccessPolicy["grantRouting"] {
  if (value === undefined) return grantRoutingPolicy(existing);
  const body = mutationObject(value, "invalid_policy", "grantRouting");
  const strategy = body.strategy ?? "most_remaining";
  if (typeof strategy !== "string" || !["priority", "round_robin", "least_used", "most_remaining", "threshold", "weighted_random"].includes(strategy)) throw new HttpError(400, "invalid_policy", "grantRouting strategy is invalid");
  const stickiness = body.stickiness ?? "none";
  if (typeof stickiness !== "string" || !["none", "identity", "session"].includes(stickiness)) throw new HttpError(400, "invalid_policy", "grantRouting stickiness is invalid");
  if (strategy === "threshold" && stickiness !== "none") throw new HttpError(400, "invalid_policy", "threshold grant routing owns pool affinity and requires stickiness none");
  const failover = policyBoolean(body.failover, "grantRouting.failover", true);
  const environmentFallback = policyBoolean(body.environmentFallback, "grantRouting.environmentFallback", false);
  const includedQuotaReservePercent = body.includedQuotaReservePercent ?? 0;
  if (!Number.isInteger(includedQuotaReservePercent) || (includedQuotaReservePercent as number) < 0 || (includedQuotaReservePercent as number) > 50) throw new HttpError(400, "invalid_policy", "grantRouting includedQuotaReservePercent must be an integer from 0 to 50");
  const staleState = body.staleState ?? "allow";
  if (staleState !== "allow" && staleState !== "deny") throw new HttpError(400, "invalid_policy", "grantRouting staleState must be allow or deny");
  const staleAfterSeconds = body.staleAfterSeconds ?? 300;
  if (!Number.isSafeInteger(staleAfterSeconds) || (staleAfterSeconds as number) < 30 || (staleAfterSeconds as number) > 86_400) throw new HttpError(400, "invalid_policy", "grantRouting staleAfterSeconds must be an integer from 30 to 86400");
  const switchAtUsedPercent = body.switchAtUsedPercent ?? 90;
  if (typeof switchAtUsedPercent !== "number" || !Number.isFinite(switchAtUsedPercent) || switchAtUsedPercent < 0 || switchAtUsedPercent > 100) throw new HttpError(400, "invalid_policy", "grantRouting switchAtUsedPercent must be from 0 to 100");
  const hysteresisPercent = body.hysteresisPercent ?? 10;
  if (typeof hysteresisPercent !== "number" || !Number.isFinite(hysteresisPercent) || hysteresisPercent < 0 || hysteresisPercent > 100) throw new HttpError(400, "invalid_policy", "grantRouting hysteresisPercent must be from 0 to 100");
  const eligible = body.eligibleGrants ?? {};
  if (!eligible || typeof eligible !== "object" || Array.isArray(eligible)) throw new HttpError(400, "invalid_policy", "grantRouting eligibleGrants must map providers to token references");
  const eligibleGrants: Record<string, string[]> = {};
  for (const [providerId, rawRefs] of Object.entries(eligible as Record<string, unknown>)) {
    if (!snapshot.providers.some((provider) => provider.id === providerId) || !Array.isArray(rawRefs) || rawRefs.length > 32 || rawRefs.some((ref) => typeof ref !== "string" || !validGrantSegment(ref))) throw new HttpError(400, "invalid_policy", "grantRouting eligibleGrants contains an invalid provider or token reference");
    eligibleGrants[providerId] = [...new Set(rawRefs as string[])].sort();
  }
  const shared = body.sharedGrants === undefined ? existing?.sharedGrants ?? {} : body.sharedGrants;
  if (!shared || typeof shared !== "object" || Array.isArray(shared)) throw new HttpError(400, "invalid_policy", "grantRouting sharedGrants must map providers to grant keys");
  const sharedGrants: Record<string, string[]> = {};
  for (const [providerId, keys] of Object.entries(shared)) {
    if (!snapshot.providers.some(provider => provider.id === providerId) || !Array.isArray(keys) || keys.length > 32 || keys.some(key => typeof key !== "string" || !validGrantKey(key)))
      throw new HttpError(400, "invalid_policy", "grantRouting sharedGrants contains an invalid provider or grant key");
    sharedGrants[providerId] = [...new Set(keys as string[])].sort();
  }
  if (Object.values(sharedGrants).reduce((count, keys) => count + keys.length, 0) > 32)
    throw new HttpError(400, "invalid_policy", "grantRouting sharedGrants permits at most 32 shared owners per policy");
  return { strategy: strategy as AccessPolicy["grantRouting"]["strategy"], stickiness: stickiness as AccessPolicy["grantRouting"]["stickiness"], failover, environmentFallback, includedQuotaReservePercent: includedQuotaReservePercent as number, staleState, staleAfterSeconds: staleAfterSeconds as number, switchAtUsedPercent, hysteresisPercent, eligibleGrants, ...(Object.keys(sharedGrants).length ? { sharedGrants } : {}) };
}

function policyBoolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new HttpError(400, "invalid_policy", `${field} must be a boolean`);
  return value;
}

function policyString(value: unknown, field: string, fallback: string): string {
  if (value == null) return fallback;
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "invalid_policy", `${field} must be a non-empty string`);
  return value.trim();
}

function normalizeBudgetValue(value: unknown, field: string): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new HttpError(400, "invalid_policy", `${field} must be a non-negative safe integer`);
  return value;
}

export async function upstreamGrantResponses(env: Env, grants: Array<{ key: string; grant: UpstreamGrant }>) {
  // KV is discovery, not current refresh health. A failed projection write must
  // not conceal a durable terminal incident; an unavailable owner fails the read.
  grants = await Promise.all(grants.map(async ({ key, grant }) => ({ key, grant: grant.credentialStore === "durable_object" ? { ...grant, ...await inspectGrantCredentials(env, key) } : grant })));
  const keys = grants.map(({ key }) => key);
  const [states, stats] = await Promise.all([grantRuntimeStates(env, keys), grantSelectionStats(env, keys)]);
  return grants.map(({ key, grant }) => validatedGrantResponse(key, grant, states[key], stats[key]));
}

async function upstreamGrantResponse(env: Env, key: string, grant: UpstreamGrant) {
  return (await upstreamGrantResponses(env, [{ key, grant }]))[0];
}

function validatedGrantResponse(key: string, grant: UpstreamGrant, runtime?: GrantRuntimeState, stats?: { selectedCount: number; lastSelectedAt: string | null }) {
  runtime = currentGrantRuntime(grant, runtime) ?? undefined;
  const credentialFields = grant.credentialFields ?? (grant.credentials && validCredentialBundle(grant.credentials) ? Object.keys(grant.credentials).sort() : []);
  const accessFlag = grant.hasAccessToken ?? (typeof grant.accessToken === "string" && grant.accessToken.trim().length > 0), refreshFlag = grant.hasRefreshToken ?? (typeof grant.refreshToken === "string" && grant.refreshToken.trim().length > 0);
  const coolingDown = !!runtime?.cooldownUntil && Date.parse(runtime.cooldownUntil) > Date.now();
  const quotaStatus: "unknown" | "available" | "limited" | "cooldown" = coolingDown ? "cooldown" : runtime?.status === "cooldown" || !runtime?.windows.length ? "unknown" : runtime.status;
  return { ...grantResponse(key, grant), priority: grantPriority(grant), weight: grantWeight(grant), hasCredential: grant.hasCredential ?? ((typeof grant.credential === "string" && grant.credential.trim().length > 0) || credentialFields.length > 0), credentialFields, ["hasAccess" + "Token"]: accessFlag, ["hasRefresh" + "Token"]: refreshFlag, usable: grant.enabled !== false && grantUsable(grant), selectedCount: stats?.selectedCount ?? 0, lastSelectedAt: stats?.lastSelectedAt ?? null, quotaStatus, quotaObservedAt: runtime?.windows.length ? runtime.observedAt : null, cooldownUntil: coolingDown ? runtime?.cooldownUntil ?? null : null, quotaSource: runtime?.source ?? null, lastProviderSignal: runtime?.lastSignal ?? null, account: runtime?.account ?? null, extraUsage: runtime?.extraUsage ?? null, quotaWindows: runtime?.windows ?? [] };
}

function normalizeBinding(value: unknown): PolicyBinding {
  const binding = mutationObject(value, "invalid_policy_binding", "policy binding") as Partial<PolicyBinding>;
  const principalType = binding.principalType;
  if (principalType !== "user" && principalType !== "group") throw new HttpError(400, "invalid_policy_binding", "principalType must be user or group");
  if (typeof binding.principalId !== "string") throw new HttpError(400, "invalid_policy_binding", "principalId must be a string");
  const principalId = principalType === "user" ? normalizeEmail(binding.principalId) : binding.principalId.trim().toLowerCase();
  if (!principalId) throw new HttpError(400, "invalid_policy_binding", "principalId is invalid");
  if (typeof binding.policyId !== "string") throw new HttpError(400, "invalid_policy_binding", "policyId must be a string");
  const policyId = cleanId(binding.policyId);
  if (!policyId) throw new HttpError(400, "invalid_policy_binding", "policyId is invalid");
  const enabled = binding.enabled === undefined ? true : binding.enabled;
  if (typeof enabled !== "boolean") throw new HttpError(400, "invalid_policy_binding", "enabled must be a boolean");
  const priority = binding.priority === undefined ? 100 : binding.priority;
  if (!Number.isSafeInteger(priority) || (priority as number) < 0) throw new HttpError(400, "invalid_policy_binding", "priority must be a non-negative safe integer");
  return { policyId, principalType, principalId, enabled, priority: priority as number };
}

function normalizeUserMutation(value: unknown, existing: AccessControlUser["record"], includePolicyIds = false): { record: AccessControlUser["record"]; policyIds: string[] } {
  const body = mutationObject(value, "invalid_access_user", "access user");
  const tenantId = userTenant(body.tenantId, existing.tenantId);
  const enabled = userBoolean(body.enabled, "enabled", existing.enabled ?? true, true);
  const groups = body.groups === undefined ? normalizeGroups(existing.groups ?? []) : userGroups(body.groups);
  const contentRetentionDisabled = userBoolean(body.contentRetentionDisabled, "contentRetentionDisabled", existing.contentRetentionDisabled ?? false);
  const record: AccessControlUser["record"] = { tenantId, enabled, groups, contentRetentionDisabled };
  if (existing.assignmentState) record.assignmentState = existing.assignmentState;
  let policyIds: string[] = [];
  if (includePolicyIds) {
    const requestedPolicyIds = body.policyIds === undefined ? [] : body.policyIds;
    if (!Array.isArray(requestedPolicyIds) || requestedPolicyIds.some((id) => typeof id !== "string" || !cleanId(id))) throw new HttpError(400, "invalid_access_user", "policyIds must be an array of policy ids");
    policyIds = [...new Set(requestedPolicyIds.map((id) => cleanId(id as string)!))];
  }
  return { record, policyIds };
}

function userTenant(value: unknown, existing: string | null | undefined): string {
  if (value === undefined) return existing ?? "default";
  if (value === null) return "default";
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "invalid_access_user", "tenantId must be a non-empty string or null");
  return value.trim();
}

function userBoolean(value: unknown, field: string, fallback: boolean, allowNull = false): boolean {
  if (value === undefined) return fallback;
  if (value === null && allowNull) return true;
  if (typeof value !== "boolean") throw new HttpError(400, "invalid_access_user", `${field} must be a boolean${allowNull ? " or null" : ""}`);
  return value;
}

function userGroups(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((group) => typeof group !== "string")) throw new HttpError(400, "invalid_access_user", "groups must be an array of strings");
  return normalizeGroups(value as string[]);
}
function normalizeGrant(value: unknown, existing: UpstreamGrant | null, vertexSigningIntent = false): UpstreamGrant {
  const body = mutationObject(value, "invalid_upstream_grant", "upstream grant");
  const priority = body.priority ?? existing?.priority ?? 100;
  if (!Number.isInteger(priority) || (priority as number) < 0 || (priority as number) > 1_000_000) throw new HttpError(400, "invalid_upstream_grant", "grant priority must be an integer from 0 to 1000000");
  const weight = body.weight ?? existing?.weight ?? 1;
  if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 1_000_000) throw new HttpError(400, "invalid_upstream_grant", "grant weight must be a number greater than 0 and at most 1000000");
  const now = nowIso(), grant = { ...existing, ...body, version: 1, enabled: body.enabled ?? true, priority, weight, kind: body.kind ?? existing?.kind ?? "oauth", tokenType: body.tokenType ?? "Bearer", scopes: body.scopes ?? [], credentials: body.credentials ?? existing?.credentials ?? {}, createdAt: existing?.createdAt ?? now, updatedAt: now, revokedAt: null } as UpstreamGrant;
  for (const field of ["refreshTokenExpiresAt", "lastManualAuthorizationAt"] as const) {
    if (body[field] === undefined) delete grant[field];
    else {
      grant[field] = authorizationTimestamp(body[field]);
      if (body[field] !== null && grant[field] === null) throw new HttpError(400, "invalid_upstream_grant", `${field} must be ISO-8601 or epoch milliseconds`);
    }
  }
  if (!grant.provider) throw new HttpError(400, "invalid_upstream_grant", "provider is required");
  const provider = snapshot.providers.find((candidate) => candidate.id === grant.provider);
  if (!provider) throw new HttpError(400, "unknown_provider", "upstream grant provider is not registered");
  const defaultKeepWarm = !existing && grant.kind === "subscription" && provider.auth.grantTransports.subscription?.maintenance.keepWarm?.defaultEnabled === true;
  grant.maintenance = normalizeGrantMaintenance(body.maintenance, existing?.maintenance, defaultKeepWarm);
  if (grant.maintenance?.keepWarm && (grant.kind !== "subscription" || !provider.auth.grantTransports.subscription?.maintenance.keepWarm)) throw new HttpError(400, "invalid_upstream_grant", "provider does not declare keep-warm maintenance for this subscription");
  if (!validCredentialBundle(grant.credentials) || [grant.credential, grant.accessToken, grant.refreshToken].some((secret) => secret != null && (typeof secret !== "string" || !secret.trim().length))) throw new HttpError(400, "invalid_upstream_grant", "grant credentials must use non-empty string values");
  // Editing/reconnecting an unavailable grant validates presence, not routing eligibility.
  if (!grantCredentialPresent({ ...grant, credentialStatus: "active" }) && !vertexSigningIntent) throw new HttpError(400, "invalid_upstream_grant", "grant credential is required");
  return grant;
}
function normalizeGrantMaintenance(value: unknown, existing: UpstreamGrant["maintenance"], defaultKeepWarm: boolean): UpstreamGrant["maintenance"] {
  if (value === undefined) return existing ?? { keepWarm: defaultKeepWarm };
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "invalid_upstream_grant", "grant maintenance must be an object");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key !== "keepWarm") || body.keepWarm !== undefined && typeof body.keepWarm !== "boolean") throw new HttpError(400, "invalid_upstream_grant", "grant maintenance only accepts boolean keepWarm");
  return { keepWarm: body.keepWarm === true };
}

function policyResponse(entry: AccessPolicyEntry) { const inputPublication = readInputPublicationPolicy(entry.policy.inputPublication); return { policyId: entry.policyId, enabled: entry.policy.enabled, providers: entry.policy.providers, models: entry.policy.models ?? null, poolStatus: entry.policy.poolStatus ?? "hidden", tenantId: entry.policy.tenantId ?? null, tokenRole: entry.policy.tokenRole ?? null, monthlyBudgetMicros: entry.policy.monthlyBudgetMicros ?? null, dailyBudgetMicros: entry.policy.dailyBudgetMicros ?? null, weeklyBudgetMicros: entry.policy.weeklyBudgetMicros ?? null, serviceTiers: entry.policy.serviceTiers ?? null, limitHint: entry.policy.limitHint ?? null, requestCostMicros: entry.policy.requestCostMicros ?? null, requestCostsMicros: entry.policy.requestCostsMicros ?? null, budgetScope: entry.policy.budgetScope ?? "policy", ...(entry.policy.budgetMode === undefined ? {} : { budgetMode: entry.policy.budgetMode }), ...(entry.policy.upstreamRetention ? { upstreamRetention: entry.policy.upstreamRetention } : {}), ...(inputPublication ? { inputPublication } : {}), retainRequestContent: entry.policy.retainRequestContent !== false, grantRouting: grantRoutingPolicy(entry.policy.grantRouting) }; }
function legacyKeyResponse(entry: AccessPolicyEntry) { return { kid: entry.policyId, ...policyResponse(entry) }; }
function userResponse(user: AccessControlUser) { return { ...(user.record.budgetOverrides ? { budgetOverrides: user.record.budgetOverrides } : {}), email: user.email, role: "user" as const, tenantId: user.record.tenantId ?? "default", enabled: user.record.enabled ?? true, groups: user.record.groups ?? [], contentRetentionDisabled: user.record.contentRetentionDisabled ?? false }; }
function grantResponse(key: string, grant: UpstreamGrant) {
  const parts = key.split("/"), tenant = parts[1] === "tenants";
  const refresh = grant.refresh ?? snapshot.providers.find((provider) => provider.id === grant.provider)?.auth.refresh;
  const refreshTokenExpiresAt = authorizationTimestamp(grant.refreshTokenExpiresAt);
  const lastManualAuthorizationAt = authorizationTimestamp(grant.lastManualAuthorizationAt);
  const minimaxAnthropicBinding = miniMaxAnthropicProjection(grant);
  return { minimaxImageBinding: miniMaxImageProjection(grant) ? readMiniMaxImageBinding(grant.minimaxImageBinding) : null, vertexAnthropicBinding: vertexAnthropicProjection(grant), minimaxAnthropicBinding, nativeMediaBinding: grant.credentialStore === "durable_object" ? readNativeMediaBinding(grant.nativeMediaBinding) : null, refreshTokenExpiresAt, lastManualAuthorizationAt, refreshExpiryWarning: refreshExpiryWarning(refreshTokenExpiresAt), key, scope: tenant ? "tenants" as const : "policies" as const, scopeId: tenant ? parts[2] : parts[1], tokenRef: tenant ? parts[3] : parts[2], version: grant.version ?? 1, enabled: grant.enabled ?? true, kind: grant.kind ?? "oauth", provider: grant.provider ?? null, label: grant.label ?? null, tokenType: grant.tokenType ?? "Bearer", expiresAt: grant.expiresAt ?? null, scopes: grant.scopes ?? [], accountId: grant.accountId ?? null, subscription: grant.subscription ?? null, maintenance: grant.maintenance ?? { keepWarm: false }, createdAt: grant.createdAt ?? null, updatedAt: grant.updatedAt ?? null, revokedAt: grant.revokedAt ?? null, hasCredential: grant.hasCredential ?? (!!grant.credential || Object.keys(grant.credentials ?? {}).length > 0), credentialFields: grant.credentialFields ?? Object.keys(grant.credentials ?? {}).sort(), hasAccessToken: grant.hasAccessToken ?? !!grant.accessToken, hasRefreshToken: grant.hasRefreshToken ?? !!grant.refreshToken, credentialStatus: grant.credentialStatus ?? (grantUsable(grant) ? "active" as const : undefined), refreshDiagnosis: grant.refreshDiagnosis ?? null, credentialProvenance: grant.credentialProvenance ?? null, refreshConfigured: !!refresh || minimaxAnthropicBinding?.kind === "oauth", refreshTokenUrl: minimaxAnthropicBinding?.kind === "oauth" ? minimaxAnthropicBinding.tokenEndpoint : refresh?.tokenUrl ?? null, clientIdConfig: refresh?.clientIdConfig ?? null, clientSecretConfig: refresh?.clientSecretConfig ?? null, usable: grant.enabled !== false && grantUsable(grant) };
}
function assignmentResponse(ruleId: string, rule: AssignmentRule) { return { ruleId, ...rule, generatedGroup: `assignment.${ruleId}` }; }
function sum(values: Array<number | null | undefined>) { return values.reduce<number>((total, value) => total + (value ?? 0), 0); }
function mutationObject(value: unknown, code: string, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, code, `${label} must be an object`);
  return value as Record<string, unknown>;
}
