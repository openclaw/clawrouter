import { accessMap, effectiveAccess, policyCoversProvider, policyUsageFallback, readinessMap, tenantSummaryFallback } from "./domain";
import { demoCatalog, demoModel } from "./demo-catalog";
import { adminOverviewFromPolicies, serviceItems } from "./ui-helpers";
import { addUsageCounters, usageDayMs } from "./usage-analytics";
import type { ClientCatalog } from "../../shared/contracts";
import type {
  AccessPolicy, AccessRole, AccessUser, AssignmentRule, EntitlementsResponse, FusionConfig, PolicyBinding,
  ProviderAccess, ProviderConnection, ProviderReadiness, ProviderRow, ProxyCredential, RouteCatalog, UpstreamGrant,
  UsageAuditEvent, UsageDailySummary, UsageSnapshot, UsageSummary,
} from "./ui-types";

const demoDisabledProviderIds = new Set(["aws-bedrock", "cloudflare-ai-gateway"]);
const demoMissingConfigProviderIds = new Set(["azure-openai"]);

export function demoClientCatalog(principalId: string, access: ProviderAccess[]): ClientCatalog {
  // These are explicit synthetic grants, not a readiness-to-permission fallback.
  const fixtures: Array<[string, string, string | null, string]> = [
    ["openai", "responses", "openai/gpt-6-astra", "/v1/playground/v1/responses"],
    ["openai", "responses", "openai/gpt-5.6", "/v1/playground/v1/responses"],
    ["openai", "chat_completions", "openai/gpt-5.6", "/v1/playground/v1/chat/completions"],
    ["openai", "chat_completions", "openai/gpt-4.1-mini", "/v1/playground/v1/chat/completions"],
    ["anthropic", "messages", "anthropic/claude-sonnet-5", "/v1/playground/proxy/anthropic/messages"],
    ["cohere", "chat", "cohere/command-a-plus-05-2026", "/v1/playground/proxy/cohere/chat"],
    ["cohere", "embed", "cohere/embed-v4.0", "/v1/playground/proxy/cohere/embed"],
    ["google-gemini", "generate_content", "google/gemini-3.5-flash", "/v1/playground/proxy/google-gemini/generate_content"],
    ["tavily", "search", null, "/v1/playground/proxy/tavily/search"],
    ["tavily", "extract", null, "/v1/playground/proxy/tavily/extract"],
    ["clawrouter", "chat_completions", "clawrouter/fusion", "/v1/playground/v1/chat/completions"],
  ];
  return { version: "clawrouter.client-catalog.v1", observedAt: new Date().toISOString(), scope: { authType: "access", credentialId: null, principalId }, providers: access.filter((row) => row.allowed && row.policies.length && fixtures.some(([id]) => id === row.provider)).map((row) => {
    const offers = fixtures.filter(([id]) => id === row.provider).map(([, endpoint, modelId, route]) => ({
      endpoint, modelId, route, routeKind: route.includes("/proxy/") ? "playground" as const : "unified" as const,
      transport: "http" as const, policyId: row.policies[0], policyGeneration: "demo-v1", eligible: row.readiness.executable,
      affordability: row.readiness.executable ? "request-dependent" as const : "exact-blocked" as const,
      ...(!row.readiness.executable ? { reasonCode: row.readiness.reasons[0] ?? "provider_unavailable" } : {}),
    }));
    const models = [...new Set(offers.map(offer => offer.modelId))].flatMap(modelId => {
      if (!modelId) return [];
      const model = demoModel(row.provider, modelId);
      return model ? [model] : modelId === "clawrouter/fusion" ? [{ id: modelId, upstream: modelId, capabilities: ["llm.chat"], pricing_ref: null, pricing: null }] : [];
    });
    return { id: row.provider, displayName: row.displayName, allowed: true, executable: row.readiness.executable, openaiCompatible: row.readiness.openaiCompatible, nativeBaseUrl: null, policies: row.policies, readiness: row.readiness, connectionTypes: [], routes: [], models, offers };
  }) };
}

export function demoUsageSnapshot(): UsageSnapshot {
  const now = Date.now();
  const summary = { requestCount: 1284, successCount: 1247, errorCount: 37, inputTokens: 1_482_402, outputTokens: 382_151, totalTokens: 1_864_553, actualCostMicros: 8_432_100 };
  const events: UsageAuditEvent[] = [
    demoUsageEvent("usage_fusion_final", now - 18_000, "admin@example.com", "maintainer_models", "openai", "llm.chat", "openai/gpt-4.1-mini", 200, 690, 1900, "success", 1512, {
      request_id: "req_fusion_7",
      compound_request_id: "req_fusion_7",
      compound_request_stage: "fusion_synthesizer",
      compound_request_index: null,
      compound_request_size: 3,
      compound_request_started_at_ms: now - 19_100,
      cost_basis: "manifest_pricing",
    }),
    demoUsageEvent("usage_fusion_adviser_2", now - 18_420, "admin@example.com", "maintainer_models", "openai", "llm.chat", "openai/gpt-4.1-mini", 503, 244, 0, "provider_error", 0, {
      request_id: "fusion-adviser-2-demo",
      compound_request_id: "req_fusion_7",
      compound_request_stage: "fusion_adviser",
      compound_request_index: 2,
      compound_request_size: 3,
      compound_request_started_at_ms: now - 19_100,
      cost_basis: "manifest_pricing",
    }),
    demoUsageEvent("usage_fusion_adviser_1", now - 18_510, "admin@example.com", "maintainer_models", "local-openai", "llm.chat", "local/qwen3:8b", 200, 410, 0, "success", 846, {
      request_id: "fusion-adviser-1-demo",
      compound_request_id: "req_fusion_7",
      compound_request_stage: "fusion_adviser",
      compound_request_index: 1,
      compound_request_size: 3,
      compound_request_started_at_ms: now - 19_100,
      cost_basis: "manifest_pricing",
    }),
    demoUsageEvent("usage_6", now - 26_000, "admin@example.com", "maintainer_models", "openai", "llm.responses", "gpt-5.4", 200, 842, 1000, "success", 1814, {
      agent_id: "codex/reviewer",
      parent_agent_id: "codex/orchestrator",
      project_id: "clawrouter",
      client: "codex",
      session_id: "session_7fa2",
      cost_basis: "model_pricing",
      pricing_ref: "openai-gpt-5.4-standard-2026-06-19",
    }),
    demoUsageEvent("usage_5", now - 74_000, "maintainer@example.com", "maintainer_models", "anthropic", "llm.messages", "claude-sonnet-4-5", 200, 1180, 1000, "success", 2631, {
      agent_id: "claude/refactor",
      parent_agent_id: "claude/orchestrator",
      project_id: "clawrouter",
      client: "claude-code",
      session_id: "session_293b",
      cost_basis: "model_pricing",
      pricing_ref: "anthropic-claude-sonnet-4-5-standard-2026-06-19",
    }),
    demoUsageEvent("usage_4", now - 146_000, "admin@example.com", "openclaw_tools", "tavily", "web.search", null, 200, 436, 500, "success", 0),
    demoUsageEvent("usage_3", now - 318_000, "research@example.com", "user_research", "google-gemini", "llm.generate", "gemini-default", 429, 218, 0, "provider_error", 0),
    demoUsageEvent("usage_2", now - 522_000, "admin@example.com", "maintainer_models", "openrouter", "llm.chat", "openrouter/auto", 200, 1640, 1000, "success", 3250),
    demoUsageEvent("usage_1", now - 816_000, "maintainer@example.com", "openclaw_tools", "replicate", "media.predict", null, 502, 904, 0, "provider_error", 0),
  ];
  return {
    ledger: "ready",
    summary,
    providers: [
      { provider: "openai", requestCount: 604, successCount: 596, errorCount: 8, totalTokens: 904_814, actualCostMicros: 3_904_000 },
      { provider: "anthropic", requestCount: 382, successCount: 374, errorCount: 8, totalTokens: 612_201, actualCostMicros: 3_120_000 },
      { provider: "tavily", requestCount: 174, successCount: 170, errorCount: 4, totalTokens: 0, actualCostMicros: 870_000 },
      { provider: "openrouter", requestCount: 88, successCount: 82, errorCount: 6, totalTokens: 347_538, actualCostMicros: 538_100 },
      { provider: "replicate", requestCount: 36, successCount: 25, errorCount: 11, totalTokens: 0, actualCostMicros: 0 },
    ],
    daily: syntheticUsageTimeline(now, summary),
    events,
  };
}

export function demoUsageEvent(id: string, occurredAt: number, principal: string, policy: string, providerId: string, capability: string, model: string | null, statusCode: number, durationMs: number, cost: number, status: string, tokens: number, attribution: Partial<UsageAuditEvent> = {}): UsageAuditEvent {
  return {
    id,
    type: "clawrouter.usage.v1",
    occurred_at_ms: occurredAt,
    tenant_id: principal === "research@example.com" ? "research" : "openclaw",
    policy_id: policy,
    credential_id: null,
    principal_id: principal,
    auth_type: "access",
    key_id: "",
    request_id: `req_${id.slice(-1)}`,
    provider: providerId,
    capability,
    model,
    input_tokens: tokens ? Math.round(tokens * 0.7) : null,
    output_tokens: tokens ? Math.round(tokens * 0.3) : null,
    total_tokens: tokens,
    reserved_cost_micros: cost,
    actual_cost_micros: cost,
    status_code: statusCode,
    duration_ms: durationMs,
    status,
    ...attribution,
  };
}

export function demoData() {
  const { providers, routes } = demoCatalog();
  const grantRouting = { strategy: "most_remaining" as const, stickiness: "none" as const, failover: true, staleState: "allow" as const, staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} };
  const keys: AccessPolicy[] = [
    { policyId: "maintainer_models", enabled: true, providers: ["anthropic", "aws-bedrock", "azure-openai", "cloudflare-ai-gateway", "cohere", "deepseek", "fireworks", "google-gemini", "groq", "huggingface", "minimax", "mistral", "openai", "openrouter", "perplexity", "together", "xai"], tenantId: "openclaw", tokenRole: "maintainer", monthlyBudgetMicros: 250000000, requestCostMicros: 1000, budgetScope: "principal", retainRequestContent: true, grantRouting },
    { policyId: "openclaw_tools", enabled: true, providers: ["firecrawl", "replicate", "tavily"], tenantId: "openclaw", tokenRole: "tooling", monthlyBudgetMicros: 75000000, requestCostMicros: 500, retainRequestContent: true, grantRouting },
    { policyId: "user_research", enabled: true, providers: ["openai", "google-gemini", "tavily"], tenantId: "research", tokenRole: "user", monthlyBudgetMicros: 50000000, requestCostMicros: 1000, retainRequestContent: true, grantRouting },
    { policyId: "sandbox_eval", enabled: false, providers: ["openai"], tenantId: "sandbox", tokenRole: "sandbox", monthlyBudgetMicros: 5000000, requestCostMicros: 500, retainRequestContent: true, grantRouting },
  ];
  const credentials: ProxyCredential[] = [
    { credentialId: "maintainer_cli", policyId: "maintainer_models", enabled: true, active: true, principalId: "maintainer@example.com" },
    { credentialId: "openclaw_tools_ci", policyId: "openclaw_tools", enabled: true, active: true },
    { credentialId: "research_notebook", policyId: "user_research", enabled: false, active: false, principalId: "research@example.com" },
  ];
  const connections: ProviderConnection[] = providers.map((item) => ({ providerId: item.id, enabled: !demoDisabledProviderIds.has(item.id) }));
  const upstreamGrants: UpstreamGrant[] = [
    { key: "oauth/maintainer_models/openai", scope: "policies", scopeId: "maintainer_models", tokenRef: "openai", version: 1, enabled: true, priority: 10, weight: 2, kind: "subscription", provider: "openai", label: "maintainer subscription", tokenType: "Bearer", scopes: ["openid", "profile"], accountId: "acct_demo", subscription: { plan: "plus" }, createdAt: "2026-06-16T00:00:00.000Z", updatedAt: "2026-06-16T00:00:00.000Z", hasCredential: false, credentialFields: [], hasAccessToken: true, hasRefreshToken: true, refreshConfigured: true, usable: true, selectedCount: 84, lastSelectedAt: "2026-06-16T11:59:00.000Z", quotaStatus: "available", quotaObservedAt: "2026-06-16T11:58:00.000Z", cooldownUntil: null, quotaSource: "provider_response", lastProviderSignal: "quota", quotaWindows: [{ id: "rpm", kind: "requests", unit: "request", window: "minute", remaining: 812, limit: 1_000, resetAt: "2026-06-16T12:00:00.000Z" }] },
    { key: "oauth/tenants/openclaw/anthropic", scope: "tenants", scopeId: "openclaw", tokenRef: "anthropic", version: 1, enabled: true, priority: 100, weight: 1, kind: "api_key", provider: "anthropic", label: "shared Anthropic key", tokenType: "Bearer", scopes: [], createdAt: "2026-06-16T00:00:00.000Z", updatedAt: "2026-06-16T00:00:00.000Z", hasCredential: true, credentialFields: [], hasAccessToken: false, hasRefreshToken: false, refreshConfigured: false, usable: true, selectedCount: 12, lastSelectedAt: null, quotaStatus: "unknown", quotaObservedAt: null, cooldownUntil: null, quotaSource: null, lastProviderSignal: null, quotaWindows: [] },
  ];
  const assignmentRules: AssignmentRule[] = [
    { ruleId: "maintainers", version: 1, enabled: true, kind: "email_domain", subject: "example.com", groups: ["maintainers"], policyIds: ["maintainer_models", "openclaw_tools"], priority: 10, revokeOnLoss: true, provenance: "cloudflare_access", generatedGroup: "assignment.maintainers", createdAt: "2026-06-16T00:00:00.000Z", updatedAt: "2026-06-16T00:00:00.000Z" },
  ];
  const fusion: FusionConfig = {
    version: 1,
    enabled: true,
    modelId: "clawrouter/fusion",
    adviserModels: ["local/qwen3:8b", "openai/gpt-4.1-mini"],
    aggregatorModel: "openai/gpt-5.4",
    adviserTimeoutMs: 15000,
    maxOutputTokens: 768,
    maxInputChars: 24000,
    maxProposalChars: 6000,
    temperature: 0.2,
  };
  const users: AccessUser[] = [
    { email: "admin@example.com", role: "admin", tenantId: "openclaw", enabled: true, groups: ["maintainers"], contentRetentionDisabled: false },
    { email: "maintainer@example.com", role: "user", tenantId: "docs", enabled: true, groups: ["maintainers"], contentRetentionDisabled: false },
    { email: "research@example.com", role: "user", tenantId: "research", enabled: true, groups: [], contentRetentionDisabled: true },
  ];
  const bindings: PolicyBinding[] = [
    { policyId: "maintainer_models", principalType: "group", principalId: "maintainers", enabled: true, priority: 10 },
    { policyId: "openclaw_tools", principalType: "group", principalId: "maintainers", enabled: true, priority: 20 },
    { policyId: "user_research", principalType: "user", principalId: "research@example.com", enabled: true, priority: 100 },
  ];
  const models = routes.openaiCompatible.flatMap((route) => route.models.map((model) => ({ ...model, provider: route.provider })));
  const contentRetention = { enabled: true, retentionDays: 30, policyEnabled: true, userExempt: false };
  const session = { authenticated: true, auth: "demo", role: "admin" as AccessRole, email: "admin@example.com", tenantId: "openclaw", groups: ["maintainers"], contentRetention };
  const sessionPolicies = effectiveAccess(users[0], keys, bindings, []).policies;
  const entitlements: EntitlementsResponse = {
    session,
    catalog: demoClientCatalog(session.email, []),
    contentRetention,
    providers: [...providers.map((item) => {
      const policies = sessionPolicies.filter((key) => policyCoversProvider(key, item.id)).map((key) => key.policyId);
      return {
        provider: item.id,
        displayName: item.display_name,
        serviceKind: item.service_kind,
        allowed: policies.length > 0,
        policies,
        readiness: demoReadiness(item, routes),
      };
    }), {
      provider: "clawrouter",
      displayName: "ClawRouter Fusion",
      serviceKind: "model_router",
      allowed: true,
      policies: ["maintainer_models"],
      readiness: {
        id: "clawrouter", displayName: "ClawRouter Fusion", class: "virtual_router", serviceKind: "model_router",
        requiredConfig: [], optionalConfig: [], missingConfig: [], configPresent: true, connectionEnabled: true,
        oauthGrantRequired: false, oauthGrantCount: 0, upstreamGrantCount: 1, openaiCompatible: true,
        manifestRoutes: 1, executableEndpoints: ["chat_completions"], modelCount: 1, executable: true,
        verified: true, lastCheckedAt: new Date().toISOString(), latencyMs: 0, status: "configured", reasons: ["1/2 advisers are currently executable; unavailable advisers fail open."],
      },
    }],
  };
  entitlements.catalog = demoClientCatalog(session.email, entitlements.providers);
  const accessByProvider = accessMap(entitlements);
  const readinessByProvider = readinessMap(entitlements.providers.map((item) => item.readiness));
  const usageRows = keys.map(policyUsageFallback);
  const usage = demoUsageSnapshot();
  const tenants = tenantSummaryFallback(keys, credentials);
  const overview = adminOverviewFromPolicies(keys, credentials, providers, routes);
  return { session, providers, routes, keys, credentials, connections, upstreamGrants, assignmentRules, fusion, users, bindings, overview, tenants, usageRows, usage, entitlements, services: serviceItems(providers, routes, readinessByProvider, accessByProvider), models };
}

export function projectUserDemo(data: Pick<ReturnType<typeof demoData>, "keys" | "bindings" | "services" | "usage" | "session" | "entitlements" | "credentials">, user: AccessUser) {
  const effective = effectiveAccess(user, data.keys, data.bindings, data.services);
  const providerIds = new Set(effective.services.map((service) => service.provider));
  const providerUsage = data.usage.providers.filter((provider) => providerIds.has(provider.provider));
  const summary = providerUsage.reduce<UsageSummary>(addUsageCounters, { requestCount: 0, successCount: 0, errorCount: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, actualCostMicros: 0 });
  const contentRetention = {
    enabled: !user.contentRetentionDisabled && effective.policies.some((policy) => policy.retainRequestContent),
    retentionDays: 30,
    policyEnabled: effective.policies.some((policy) => policy.retainRequestContent),
    userExempt: user.contentRetentionDisabled,
  };
  const entitlements: EntitlementsResponse = {
    session: { ...data.session, ...user, auth: "demo", contentRetention },
    catalog: demoClientCatalog(user.email, []),
    contentRetention,
    providers: data.entitlements.providers.map((provider) => ({
      ...provider,
      allowed: providerIds.has(provider.provider),
      policies: effective.policies.filter((policy) => policyCoversProvider(policy, provider.provider)).map((policy) => policy.policyId),
    })),
  };
  entitlements.catalog = demoClientCatalog(user.email, entitlements.providers);
  return {
    entitlements,
    usageRows: effective.policies.map(policyUsageFallback),
    usage: { ...data.usage, summary, providers: providerUsage, daily: syntheticUsageTimeline(Date.now(), summary), events: [] },
    credentials: data.credentials.filter((credential) => credential.principalId === user.email),
    policyIds: effective.policies.filter((policy) => policy.enabled).map((policy) => policy.policyId),
  };
}

export function demoReadiness(provider: ProviderRow, routes: RouteCatalog): ProviderReadiness {
  const openaiRoute = routes.openaiCompatible.find((route) => route.provider === provider.id);
  const manifestRoutes = routes.manifestProxy.filter((route) => route.provider === provider.id);
  const grantRequired = provider.class.includes("oauth");
  const declared = Boolean(openaiRoute || manifestRoutes.length);
  const connectionEnabled = !demoDisabledProviderIds.has(provider.id);
  const missingConfig = demoMissingConfigProviderIds.has(provider.id);
  const status = !connectionEnabled ? "disabled" : missingConfig ? "missing_config" : grantRequired ? "grant_required" : declared ? "verified" : "declared";
  return {
    id: provider.id,
    displayName: provider.display_name,
    class: provider.class,
    serviceKind: provider.service_kind,
    requiredConfig: missingConfig ? [`${provider.id.toUpperCase().replace(/-/g, "_")}_CONFIG`] : [],
    optionalConfig: [],
    missingConfig: missingConfig ? [`${provider.id.toUpperCase().replace(/-/g, "_")}_CONFIG`] : [],
    configPresent: !missingConfig,
    connectionEnabled,
    oauthGrantRequired: grantRequired,
    oauthGrantCount: 0,
    upstreamGrantCount: 0,
    openaiCompatible: Boolean(openaiRoute),
    manifestRoutes: manifestRoutes.length,
    modelCount: openaiRoute?.models.length ?? 0,
    executable: status === "verified",
    verified: status === "verified",
    lastCheckedAt: status === "verified" ? new Date(Date.now() - 45_000).toISOString() : null,
    latencyMs: status === "verified" ? 184 : null,
    status,
    reasons: status === "verified" ? [] : status === "disabled" ? ["Provider connection is disabled by an administrator."] : status === "grant_required" ? ["OAuth grant required before service calls can run."] : status === "missing_config" ? ["Provider config is not present in the runtime environment."] : ["Provider is declared but has no executable route."],
  };
}

function syntheticUsageTimeline(now: number, summary: UsageSummary): UsageDailySummary[] {
  const today = Math.floor(now / usageDayMs) * usageDayMs;
  const weights = [31, 34, 29, 36, 39, 33, 27, 41, 44, 38, 46, 49, 43, 35, 52, 55, 48, 58, 62, 54, 47, 64, 69, 61, 73, 67, 76, 81, 72, 88];
  const requestSeries = distributeTotal(summary.requestCount, weights);
  const errorSeries = distributeTotal(summary.errorCount, weights.map((weight, index) => weight * (index % 7 === 2 ? 2 : 1)));
  const tokenSeries = distributeTotal(summary.totalTokens, weights.map((weight, index) => weight * (index % 5 === 0 ? 1.18 : 1)));
  const costSeries = distributeTotal(summary.actualCostMicros, weights.map((weight, index) => weight * (index % 6 === 4 ? 1.25 : 1)));
  const unpricedSeries = distributeTotal(summary.unpricedRequestCount ?? 0, weights);
  return weights.map((_, index) => ({
    dayStartMs: today - (weights.length - index - 1) * usageDayMs,
    requestCount: requestSeries[index],
    successCount: requestSeries[index] - errorSeries[index],
    errorCount: errorSeries[index],
    totalTokens: tokenSeries[index],
    actualCostMicros: costSeries[index],
    unpricedRequestCount: unpricedSeries[index],
  }));
}

function distributeTotal(total: number, weights: number[]) {
  const sum = weights.reduce((value, weight) => value + weight, 0);
  const values = weights.map((weight) => Math.floor((total * weight) / sum));
  let remainder = total - values.reduce((value, amount) => value + amount, 0);
  for (let index = values.length - 1; remainder > 0; index = (index - 1 + values.length) % values.length) {
    values[index] += 1;
    remainder -= 1;
  }
  return values;
}
