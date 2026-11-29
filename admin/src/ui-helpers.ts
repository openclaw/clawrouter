import { operationKey, type CatalogTarget } from "./catalog-offers";
import providerIconManifest from "./provider-icons.json";
import { dollarInputFromMicros, requestPricesInput } from "./request-price-input";
import {
  catalogProviderIds,
  kindLabel,
  credentialOutcome,
  errorMessage,
  optionalNumber,
  parseGroups,
  playgroundAccessEndpoint,
  playgroundPayload,
  playgroundServicePreset,
  preferredPlaygroundEndpoint,
  playgroundResponseText,
  routeKey,
  tenantSummaryFallback,
  unique,
} from "./domain";
import type {
  AccessPolicy,
  AccessRole,
  AdminOverview,
  AdminUsageRow,
  AssignmentRule,
  AssignmentRuleForm,
  BrandIcon,
  OutcomeTone,
  PlaygroundForm,
  PlaygroundTurn,
  PolicyForm,
  ProviderAccess,
  ProviderReadiness,
  ProviderRow,
  ProxyCredential,
  RouteCatalog,
  ServiceItem,
  UpstreamGrant,
  UpstreamGrantForm,
  UsageAuditEvent,
} from "./ui-types";

export function oauthCallbackStatus() {
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get("oauth");
  const provider = params.get("provider") ?? "provider";
  if (outcome === "connected") return `${provider} connected`;
  if (outcome === "failed") return `${provider} OAuth failed`;
  return null;
}

export function isLocalDemoAllowed() {
  const params = new URLSearchParams(window.location.search);
  return params.has("demo") || ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}

export function localDemoRole(): AccessRole | null {
  if (!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) return null;
  return new URLSearchParams(window.location.search).get("demo") === "user" ? "user" : null;
}

export async function settled<T>(loader: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await loader() };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

export function createPlaygroundTurn(input: Omit<PlaygroundTurn, "id" | "response" | "rawResponse"> & { raw: string }): PlaygroundTurn {
  return {
    id: crypto.randomUUID(),
    mode: input.mode,
    prompt: input.prompt,
    response: input.error ?? playgroundResponseText(input.raw),
    rawResponse: input.raw,
    request: input.request,
    provider: input.provider,
    model: input.model,
    endpoint: input.endpoint,
    status: input.status,
    durationMs: input.durationMs,
    retention: input.retention,
    error: input.error,
  };
}

export function readyCount(services: ServiceItem[]) {
  return services.filter((service) => service.readiness?.executable).length;
}

export function generateSecret(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function upstreamGrantFormFromGrant(grant: UpstreamGrant): UpstreamGrantForm {
  return {
    scope: grant.scope,
    scopeId: grant.scopeId,
    tokenRef: grant.tokenRef,
    kind: grant.kind,
    provider: grant.provider ?? "",
    label: grant.label ?? "",
    enabled: grant.enabled,
    priority: String(grant.priority),
    weight: String(grant.weight),
    credential: "",
    credentialBundle: "",
    accessToken: "",
    refreshToken: "",
    accountId: grant.accountId ?? "",
    expiresAt: grant.expiresAt ?? "",
    keepWarm: grant.maintenance?.keepWarm === true,
  };
}

export function assignmentRuleFormFromRule(rule: AssignmentRule): AssignmentRuleForm {
  return {
    ruleId: rule.ruleId,
    enabled: rule.enabled,
    kind: rule.kind,
    subject: rule.subject,
    groups: rule.groups.join(", "),
    policyIds: rule.policyIds,
    priority: String(rule.priority),
    revokeOnLoss: rule.revokeOnLoss,
    provenance: rule.provenance,
  };
}

export function demoGrantFromForm(form: UpstreamGrantForm, existing?: UpstreamGrant): UpstreamGrant {
  const key = form.scope === "tenants"
    ? `oauth/tenants/${form.scopeId.trim()}/${form.tokenRef.trim()}`
    : `oauth/${form.scopeId.trim()}/${form.tokenRef.trim()}`;
  const now = new Date().toISOString();
  const hasCredential = Boolean(form.credential.trim()) || Boolean(existing?.hasCredential);
  const credentialFields = Object.keys(parseCredentialBundle(form.credentialBundle)).sort();
  // Pausing retains credentials; reconnecting a tombstone requires a supplied replacement.
  const freshPrimary = form.kind === "api_key" ? form.credential.trim() || credentialFields.length : form.accessToken.trim();
  if (existing?.revokedAt && !freshPrimary) throw new Error("revoked upstream grant requires a new primary credential");
  const effectiveCredentialFields = credentialFields.length ? credentialFields : existing?.credentialFields ?? [];
  const hasAccessToken = Boolean(form.accessToken.trim()) || Boolean(existing?.hasAccessToken);
  const hasRefreshToken = Boolean(form.refreshToken.trim()) || Boolean(existing?.hasRefreshToken);
  return {
    key,
    scope: form.scope,
    scopeId: form.scopeId.trim(),
    tokenRef: form.tokenRef.trim(),
    version: 1,
    enabled: form.enabled,
    priority: Number(form.priority),
    weight: Number(form.weight),
    kind: form.kind,
    provider: form.provider.trim(),
    label: form.label.trim() || null,
    tokenType: existing?.tokenType ?? "Bearer",
    expiresAt: form.expiresAt.trim() || null,
    scopes: existing?.scopes ?? [],
    accountId: form.accountId.trim() || null,
    subscription: existing?.subscription ?? null,
    maintenance: { keepWarm: form.keepWarm },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    revokedAt: null,
    hasCredential,
    credentialFields: effectiveCredentialFields,
    hasAccessToken,
    hasRefreshToken,
    refreshConfigured: existing?.refreshConfigured ?? hasRefreshToken,
    usable: form.enabled && (form.kind === "api_key" ? hasCredential || effectiveCredentialFields.length > 0 : hasAccessToken || form.kind === "subscription" && hasCredential),
    selectedCount: existing?.selectedCount ?? 0,
    lastSelectedAt: existing?.lastSelectedAt ?? null,
    quotaStatus: existing?.quotaStatus ?? "unknown",
    quotaObservedAt: existing?.quotaObservedAt ?? null,
    cooldownUntil: existing?.cooldownUntil ?? null,
    quotaSource: existing?.quotaSource ?? null,
    lastProviderSignal: existing?.lastProviderSignal ?? null,
    quotaWindows: existing?.quotaWindows ?? [],
  };
}

export function parseCredentialBundle(raw: string): Record<string, string> {
  if (!raw.trim()) return {};
  const value = JSON.parse(raw) as unknown;
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("credential bundle must be a JSON object");
  const credentials: Record<string, string> = {};
  for (const [name, secret] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name) || typeof secret !== "string" || !secret) throw new Error("credential bundle fields must use non-empty string secrets");
    credentials[name] = secret;
  }
  return credentials;
}

export function demoRuleFromForm(form: AssignmentRuleForm): AssignmentRule {
  const now = new Date().toISOString();
  return {
    ruleId: form.ruleId.trim(),
    version: 1,
    enabled: form.enabled,
    kind: form.kind,
    subject: form.subject.trim().toLowerCase(),
    groups: parseGroups(form.groups),
    policyIds: [...form.policyIds].sort(),
    priority: optionalNumber(form.priority) ?? 100,
    revokeOnLoss: form.revokeOnLoss,
    provenance: form.provenance.trim(),
    generatedGroup: `assignment.${form.ruleId.trim()}`,
    createdAt: now,
    updatedAt: now,
  };
}

export function formatCount(value: number | null | undefined) {
  return new Intl.NumberFormat("en-US", { notation: value !== undefined && value !== null && Math.abs(value) >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value ?? 0);
}

export function formatDuration(value: number | null | undefined) {
  if (value === undefined || value === null) return "unknown";
  return value < 1000 ? `${value}ms` : `${(value / 1000).toFixed(1)}s`;
}

export function formatTimestamp(value: number, full = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  return full
    ? date.toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })
    : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatRelativeTime(value: string | null | undefined) {
  if (!value) return "never";
  const elapsed = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(elapsed)) return "unknown";
  if (elapsed < 60_000) return "checked just now";
  if (elapsed < 3_600_000) return `checked ${Math.floor(elapsed / 60_000)}m ago`;
  return `checked ${Math.floor(elapsed / 3_600_000)}h ago`;
}

export function usageEventTone(event: UsageAuditEvent): OutcomeTone {
  if (event.status === "success" || (event.status_code !== undefined && event.status_code !== null && event.status_code < 400)) return "active";
  if (event.status === "denied" || event.status === "provider_error" || event.status === "client_error" || event.status === "timeout" || (event.status_code !== undefined && event.status_code !== null && event.status_code >= 400)) return "revoked";
  return "neutral";
}

export { credentialOutcome } from "./domain";

export function usagePolicyId(row: AdminUsageRow) {
  return row.policyId ?? row.kid;
}

export function effectiveProviderCount(providerIds: string[], services: ServiceItem[], allProviders = providerIds.length === 0) {
  return allProviders ? `all ${new Set(services.map((service) => service.provider)).size}` : String(providerIds.length);
}

export function catalogModels(routes: RouteCatalog): CatalogModel[] {
  return routes.openaiCompatible.flatMap((route) => route.models
    .filter((model) => model.capabilities.some((capability) => capability === "llm.chat" || capability === "llm.responses"))
    .map((model) => ({ id: model.id, provider: route.provider, capabilities: model.capabilities })));
}

export function providerName(provider: string, readinessByProvider: Record<string, ProviderReadiness>) {
  return readinessByProvider[provider]?.displayName ?? provider.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

export function shortModelName(model: string, provider: string) {
  const prefix = `${provider}/`;
  return model.startsWith(prefix) ? model.slice(prefix.length) : model;
}

export function serviceModelOptions(routes: RouteCatalog["manifestProxy"]) {
  const seen = new Set<string>();
  return [...routes].sort((left, right) => serviceRouteRank(left) - serviceRouteRank(right)).flatMap((route) => (route.models ?? []).flatMap((model) => {
    if (seen.has(model.id)) return [];
    seen.add(model.id);
    return [{
      model: model.id,
      route,
      value: `service-model:${routeKey(route)}:${model.id}`,
    }];
  }));
}

export function serviceRouteRank(route: RouteCatalog["manifestProxy"][number]) {
  if (["messages", "chat", "chat_completions", "generate_content", "responses"].includes(route.endpoint)) return 0;
  if (route.streaming) return 2;
  return 1;
}

export function serviceModelFromForm(form: Pick<PlaygroundForm, "servicePath" | "servicePayload">, route?: RouteCatalog["manifestProxy"][number]) {
  if (route?.pathParams?.includes("model")) return form.servicePath;
  try {
    const body = JSON.parse(form.servicePayload) as { model?: unknown };
    return typeof body.model === "string" ? body.model : "";
  } catch {
    return "";
  }
}

export function groupedProviders(providers: ProviderRow[], query: string) {
  const needle = query.trim().toLowerCase();
  const matches = providers.filter((provider) => {
    const text = [provider.id, provider.display_name, provider.service_kind, provider.class, provider.capabilities.map((capability) => capability.id).join(" ")].join(" ").toLowerCase();
    return !needle || text.includes(needle);
  });
  const groups = matches.reduce((acc, provider) => {
    const kind = provider.service_kind;
    acc.set(kind, [...(acc.get(kind) ?? []), provider]);
    return acc;
  }, new Map<string, ProviderRow[]>());
  return Array.from(groups.entries())
    .map(([kind, groupProviders]) => ({ kind, providers: groupProviders.sort((a, b) => a.display_name.localeCompare(b.display_name)) }))
    .sort((a, b) => kindLabel(a.kind).localeCompare(kindLabel(b.kind)));
}

export function policyFormFromPolicy(key: AccessPolicy): PolicyForm {
  return {
    policyId: key.policyId,
    tokenRole: key.tokenRole ?? "",
    tenantId: key.tenantId ?? "default",
    enabled: key.enabled,
    monthlyBudgetMicros: dollarInputFromMicros(key.monthlyBudgetMicros),
    dailyBudgetMicros: dollarInputFromMicros(key.dailyBudgetMicros),
    weeklyBudgetMicros: dollarInputFromMicros(key.weeklyBudgetMicros),
    serviceTierAllowed: (key.serviceTiers?.allowed ?? ["default", "flex", "priority"]).join(", "),
    serviceTierModels: key.serviceTiers?.models ? JSON.stringify(key.serviceTiers.models, null, 2) : "",
    limitHint: key.limitHint ?? "",
    requestCostDollars: dollarInputFromMicros(key.requestCostMicros),
    requestCostsDollars: requestPricesInput(key.requestCostsMicros),
    budgetScope: key.budgetScope ?? "policy",
    budgetMode: key.budgetMode ?? "reserve",
    providers: key.providers,
    allProviders: key.providers.length === 0,
    models: key.models?.join(", ") ?? "",
    allModels: key.models == null,
    poolStatus: key.poolStatus ?? "hidden",
    retainRequestContent: key.retainRequestContent,
    grantStrategy: key.grantRouting.strategy,
    grantStickiness: key.grantRouting.stickiness,
    grantFailover: key.grantRouting.failover,
    grantEnvironmentFallback: key.grantRouting.environmentFallback ?? false,
    grantIncludedQuotaReservePercent: String(key.grantRouting.includedQuotaReservePercent ?? 0),
    grantStaleState: key.grantRouting.staleState,
    grantStaleAfterSeconds: String(key.grantRouting.staleAfterSeconds),
    grantSwitchAtUsedPercent: String(key.grantRouting.switchAtUsedPercent ?? 90),
    grantHysteresisPercent: String(key.grantRouting.hysteresisPercent ?? 10),
    eligibleGrants: Object.keys(key.grantRouting.eligibleGrants).length ? JSON.stringify(Object.fromEntries(Object.entries(key.grantRouting.eligibleGrants).sort(([a], [b]) => a.localeCompare(b))), null, 2) : "",
  };
}

export function adminOverviewFromPolicies(keys: AccessPolicy[], credentials: ProxyCredential[], providers: ProviderRow[], routes: RouteCatalog): AdminOverview {
  const tenants = tenantSummaryFallback(keys, credentials);
  return {
    policiesTotal: keys.length,
    policiesActive: keys.filter((key) => key.enabled).length,
    keysTotal: credentials.length,
    keysActive: credentials.filter((credential) => credentialOutcome(credential, keys).active).length,
    tenantsTotal: tenants.length,
    providerCount: providers.length,
    openaiCompatibleProviders: routes.openaiCompatible.length,
    manifestRoutes: routes.manifestProxy.length,
    monthlyBudgetMicros: keys.reduce((total, key) => total + (key.monthlyBudgetMicros ?? 0), 0),
    requestCostMicros: keys.reduce((total, key) => total + (key.requestCostMicros ?? 0), 0),
  };
}

// Manifest declarations are searchable inventory, not additional Playground targets.
type CatalogSearchItem = ServiceItem & { manifestSearchModelIds?: string[] };

export function serviceItems(providers: ProviderRow[], routes: RouteCatalog, readinessByProvider: Record<string, ProviderReadiness> = {}, accessByProvider: Map<string, ProviderAccess> = new Map()): CatalogSearchItem[] {
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const modelRoutesByProvider = routes.openaiCompatible.reduce((groups, route) => {
    groups.set(route.provider, [...(groups.get(route.provider) ?? []), route]);
    return groups;
  }, new Map<string, RouteCatalog["openaiCompatible"]>());
  const proxyRoutesByProvider = routes.manifestProxy.reduce((groups, route) => {
    groups.set(route.provider, [...(groups.get(route.provider) ?? []), route]);
    return groups;
  }, new Map<string, RouteCatalog["manifestProxy"]>());
  const providerIds = catalogProviderIds(
    providers.map((provider) => provider.id),
    routes.openaiCompatible.map((route) => route.provider),
    routes.manifestProxy.map((route) => route.provider),
  );
  return providerIds.map((providerId) => {
    const provider = providerById.get(providerId);
    const modelRoutes = modelRoutesByProvider.get(providerId) ?? [];
    const providerRoutes = proxyRoutesByProvider.get(providerId) ?? [];
    const models = modelRoutes.flatMap((route) => route.models);
    const modelEndpoints = models.flatMap((model) => model.endpoints);
    const publicRoutes = modelRoutes.flatMap((route) => route.endpoints);
    const proxyRoutes = providerRoutes.map((route) => route.route);
    const routePaths = unique([...publicRoutes, ...modelEndpoints, ...proxyRoutes]);
    return {
      id: `${providerId}:${modelRoutes.length ? "llm" : providerRoutes.length ? "service" : "provider"}`,
      name: provider?.display_name || providerId,
      provider: providerId,
      kind: provider?.service_kind || (modelRoutes.length ? "llm" : "service"),
      category: provider?.class || (modelRoutes.length ? "model route" : "manifest proxy"),
      capabilities: unique([...(provider?.capabilities.map((capability) => capability.id) ?? []), ...models.flatMap((model) => model.capabilities)]),
      surfaces: unique([...publicRoutes, ...modelEndpoints, ...providerRoutes.flatMap((route) => route.methods)]),
      route: routePaths.join(", "),
      routeCount: routePaths.length,
      models: models.length,
      modelIds: models.map((model) => model.id),
      manifestSearchModelIds: unique(providerRoutes.flatMap((route) => (route.models ?? []).map((model) => model.id))),
      access: accessByProvider.get(providerId),
      readiness: readinessByProvider[providerId],
      brandIcon: providerBrandIcon(providerId),
    };
  });
}

/** A convenience preset can select one concrete policy offer. Multiple matching
 * grants remain distinct choices for the picker. */
function presetOffers(targets: CatalogTarget[], provider: string, preset: Partial<PlaygroundForm>) {
  return targets.filter(target => {
    if (target.provider !== provider || target.blocker || target.mode !== preset.mode) return false;
    if (target.mode === "model") return target.offer.modelId === preset.model
      && (!preset.endpoint || target.offer.route === `/v1/playground${preset.endpoint}`);
    if (!target.descriptor || routeKey(target.descriptor) !== preset.serviceRoute) return false;
    const model = serviceModelFromForm({ servicePath: preset.servicePath ?? "", servicePayload: preset.servicePayload ?? "" }, target.descriptor);
    return model ? target.offer.modelId === model || target.model?.upstream === model : target.offer.modelId === null;
  });
}

export function exactPresetOffer(targets: CatalogTarget[], provider: string, preset: Partial<PlaygroundForm>) {
  const matches = presetOffers(targets, provider, preset);
  return matches.length === 1 ? matches[0] : null;
}

export function catalogLaunchOffer(targets: CatalogTarget[], service: ServiceItem, query: string, preset: Partial<PlaygroundForm> | null) {
  const matches = preset ? presetOffers(targets, service.provider, preset) : [];
  const needle = query.trim().toLowerCase();
  if (needle && needle !== service.provider.toLowerCase() && needle !== service.name.toLowerCase()) {
    return matches.length === 1 ? matches[0] : null;
  }

  // Prefer the existing preset, including chat when a model offers both
  // conversation endpoints. Only a generic service can offer another request.
  const eligible = matches.length ? matches : targets.filter(target => target.provider === service.provider && !target.blocker);
  const first = eligible.find(target => target.mode === "model" && target.offer.route === "/v1/playground/v1/chat/completions") ?? eligible[0];
  if (!first) return null;
  return eligible.some(target => target !== first && operationKey(target) === operationKey(first)
    && target.offer.modelId === first.offer.modelId) ? null : first;
}

export function catalogPlaygroundTarget(service: ServiceItem, query: string, models: CatalogModel[], routes: RouteCatalog["manifestProxy"]) {
  const needle = query.trim();
  const providerModels = models.filter((model) => model.provider === service.provider);
  const providerRoutes = routes.filter((route) => route.provider === service.provider);
  const folded = needle.toLowerCase();
  // Opening a published conversation endpoint needs both that operation and a model that supports it.
  if ((folded === "/v1/chat/completions" || folded === "/v1/responses") && service.surfaces.includes(folded)) {
    const capability = folded === "/v1/responses" ? "llm.responses" : "llm.chat";
    const model = providerModels.find(candidate => candidate.capabilities.includes(capability));
    return { matchedModel: undefined, preset: model ? { mode: "model", model: model.id, endpoint: folded } as const : null };
  }
  // The Playground picker offers proxy models only when there are no conversation models.
  const proxyModels = needle && !providerModels.length ? serviceModelOptions(providerRoutes) : [];
  const ids = new Set([...service.modelIds, ...proxyModels.map((item) => item.model)]);
  const matches = needle ? [...ids].filter((id) => id.toLowerCase() === folded) : [];
  const matchedModel = ids.has(needle) ? needle : matches.length === 1 ? matches[0] : undefined;
  const model = matchedModel ? providerModels.find((item) => item.id === matchedModel) : providerModels[0];
  if (model) {
    const endpoint = matchedModel ? { endpoint: preferredPlaygroundEndpoint(model) } : {};
    return { matchedModel, preset: { mode: "model" as const, model: model.id, ...endpoint } };
  }

  const proxy = proxyModels.find((item) => item.model === matchedModel);
  // Route search matches without case or surrounding whitespace. Only an exact
  // published path selects an operation; fragments keep the service default.
  const route = matchedModel ? proxy?.route
    : providerRoutes.find((candidate) => candidate.route.toLowerCase() === folded) ?? providerRoutes[0];
  if (route) {
    const preset = playgroundServicePreset(route, proxy?.model);
    if (!matchedModel || serviceModelFromForm(preset, route) === matchedModel) return { matchedModel, preset: { mode: "service" as const, ...preset } };
  }
  return { matchedModel, preset: null };
}

export function applyCatalogPlaygroundPreset(current: PlaygroundForm, preset: Partial<PlaygroundForm>, savedRoute?: RouteCatalog["manifestProxy"][number]): PlaygroundForm {
  const next = { ...current, ...preset };
  // The session form keeps one service body, even while a model is open.
  // A Catalog sample seeds a new target; it must not overwrite that target's own edits.
  if (preset.mode === "service" && savedRoute && routeKey(savedRoute) === next.serviceRoute && current.serviceRoute === next.serviceRoute
    && current.serviceMethod === next.serviceMethod && current.servicePath === next.servicePath
    && serviceModelFromForm(current, savedRoute) === serviceModelFromForm(next, savedRoute)) {
    return { ...next, servicePayload: current.servicePayload };
  }
  return next;
}

export function matchesServiceQuery(item: CatalogSearchItem, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (item.route.toLowerCase().includes(needle)) return true;
  if (item.manifestSearchModelIds?.some((id) => id.toLowerCase().includes(needle))) return true;
  return [item.id, item.name, item.provider, item.kind, item.category, item.capabilities.join(" "), item.modelIds.join(" ")]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function providerBrandIcon(providerId: string): BrandIcon | undefined {
  return (providerIconManifest.icons as Record<string, BrandIcon>)[providerId];
}

export interface CatalogModel {
  id: string;
  provider: string;
  capabilities: string[];
}

export function playgroundCurl(form: PlaygroundForm, payload: unknown, route?: RouteCatalog["manifestProxy"][number], offerPath?: string) {
  const method = "POST";
  const endpoint = offerPath ?? playgroundAccessEndpoint(form, route);
  const lines = [`curl -X ${method} '${window.location.origin}${endpoint}' \\`, `  -b '$CLOUDFLARE_ACCESS_COOKIE' \\`, `  -H 'content-type: application/json' \\`, `  -d '${JSON.stringify(payload ?? {}, null, 2).replace(/'/g, `'\\''`)}'`];
  return lines.join("\n");
}

export function playgroundRequestPreview(form: PlaygroundForm, mode: "json" | "curl", route?: RouteCatalog["manifestProxy"][number]) {
  try {
    const payload = playgroundPayload(form, route);
    return mode === "json" ? JSON.stringify(payload, null, 2) : playgroundCurl(form, payload, route);
  } catch (error) {
    return errorMessage(error);
  }
}
