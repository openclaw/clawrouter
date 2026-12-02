import { authorityCall } from "./authority.ts";
import { configuredEndpointPath } from "./endpoint-path.ts";
import { grantRoutingPolicy } from "./grant-routing.ts";
import { resolveGrantCandidates } from "./grant-selection.ts";
import { applyProviderCredential } from "./provider-auth.ts";
import { resolveTemplate } from "./provider-templates.ts";
import { proxyAdmission } from "./proxy-auth.ts";
import type { ProxySelection } from "./proxy-selection.ts";
import type { UpstreamAuth } from "./providers.ts";
import { assertControlCallerLive, authorizeResponseControl, publicControlAuthorization } from "./response-control-authorization.ts";
import type { AccessPolicy, AuthorizedIdentity, Env, ProviderConnection } from "./types.ts";
import { sha256Hex } from "./utils.ts";
import { HttpError } from "./http-error.ts";

const localProviders = new Set(["llama-cpp", "lmstudio", "omlx", "sglang", "vllm"]);

// No grant is an admitted result, not permission to fall back from an owner.
// This separate metadata owner never selects a grant or authorizes inference.
export async function prepareKeylessModelDiscoveryOwner(request: Request, env: Env, auth: AuthorizedIdentity,
  selection: ProxySelection, upstream: UpstreamAuth, url: URL, headers: Headers): Promise<(signal: AbortSignal) => Promise<AccessPolicy>> {
  const { provider, endpoint } = selection, providerId = provider.id;
  const admission = proxyAdmission(auth), pool = admission?.pools[providerId];
  if (!admission || admission.policyUnavailable || admission.ownerUnavailable || admission.connectionsUnavailable
    || admission.policy?.policyId !== auth.policyId || admission.policy.policy.generation !== auth.policy.generation
    || Object.keys(admission.pools).length !== 1 || !pool || pool.unavailable
    || admission.selection?.selected !== null || admission.selection.hasConfiguredGrant !== false
    || admission.connections.find(connection => connection.providerId === providerId)?.enabled !== true) unavailable();
  const caller = publicControlAuthorization(auth);
  const originalModels = auth.policy.models == null ? null : [...auth.policy.models];
  const destination = () => {
    const scheme = provider.auth.schemes[0];
    if (provider.id !== providerId || !localProviders.has(providerId) || provider.auth.schemes.length !== 1
      || scheme?.type !== "bearer" || scheme.required !== false || scheme.secretKind !== "api_key"
      || scheme.header.toLowerCase() !== "authorization" || scheme.format !== "Bearer ${secret}"
      || endpoint.id !== "models_list" || endpoint.path !== "/models" || endpoint.upstreamPath !== undefined
      || endpoint.request_format !== "openai.models" || endpoint.response_format !== "openai.models"
      || selection.capability !== "models.list" || selection.model !== null || selection.method !== "GET" || endpoint.method !== "GET"
      || endpoint.methods.length !== 1 || endpoint.methods[0] !== "GET" || request.body !== null || new URL(request.url).search
      || endpoint.path_params.length || Object.keys(selection.pathParams).length || Object.keys(selection.body).length
      || endpoint.auth || endpoint.streaming || endpoint.websocket || endpoint.lifecycle || endpoint.responsesLifecycle
      || endpoint.modelPassthrough || endpoint.inputProfile || endpoint.requestPricing || endpoint.toolPricing
      || Object.keys(endpoint.query).length || Object.keys(endpoint.headers).length || endpoint.request_headers.length
      || Object.keys(provider.adapter.injectHeaders).length || Object.keys(provider.adapter.injectQuery).length || provider.adapter.passthroughHeaders.length
      || upstream.grant !== null || upstream.grantKey !== null || upstream.grantRevision !== null || upstream.grantLane !== "environment"
      || upstream.transport !== null || Object.keys(upstream.transportPaths).length || upstream.query.size || [...upstream.headers].length
      || [...headers.keys()].some(name => name !== "content-type")) unavailable();
    const credentialHeaders = new Headers(), credentialQuery = new URLSearchParams();
    applyProviderCredential(provider, null, env, credentialHeaders, credentialQuery);
    if ([...credentialHeaders].length || credentialQuery.size) unavailable();
    const base = resolveTemplate(provider, provider.base_urls.default, env), parsed = new URL(base);
    if (base !== upstream.baseUrl || !["http:", "https:"].includes(parsed.protocol)
      || parsed.username || parsed.password || parsed.search || parsed.hash) unavailable();
    return new URL(base.replace(/\/$/, "") + configuredEndpointPath(endpoint, undefined, base)).href;
  };
  if (url.href !== destination()) unavailable();
  const owner = { providerId, endpointId: endpoint.id, grantKey: null, lineage: null,
    routeSha256: await sha256Hex(JSON.stringify([endpoint.request_format, url.href])), policyGeneration: auth.policy.generation };
  return async signal => {
    const policy = await authorizeResponseControl(env, caller, owner, signal);
    if (!policy) unavailable();
    // Join the fresh read; neither reuse the admitted pool nor repick an owner.
    const candidates = await resolveGrantCandidates(providerId, auth.policyId, policy.tenantId ?? "default", providerId,
      env, new Set(), grantRoutingPolicy(policy.grantRouting));
    if (candidates.hasConfiguredGrant || candidates.available.length) unavailable();
    // Read existing authority only. Missing connections must not initialize KV.
    const current = await authorityCall<{ connections: ProviderConnection[]; missingProviderIds: string[] }>(env,
      "/connections/resolve", { providerIds: [providerId] }, "policy-bindings", signal);
    signal.throwIfAborted(); assertControlCallerLive(caller);
    if (current.missingProviderIds.length || current.connections.length !== 1
      || current.connections[0].providerId !== providerId || current.connections[0].enabled !== true
      || url.href !== destination()) unavailable();
    return originalModels === null ? policy : { ...policy, models: originalModels.filter(id => policy.models == null || policy.models.includes(id)) };
  };
}

function unavailable(): never { throw new HttpError(503, "model_discovery_owner_unavailable", "the original keyless catalog caller or destination is unavailable"); }
