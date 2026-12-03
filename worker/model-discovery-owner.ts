import { grantOwnerIdentity } from "./grant-owner-facts.ts";
import { configuredEndpointPath } from "./endpoint-path.ts";
import { inspectGrantCredentials } from "./grant-credentials.ts";
import { filterGrantCandidates } from "./grant-eligibility.ts";
import { grantRoutingPolicy } from "./grant-routing.ts";
import { applyProviderCredential } from "./provider-auth.ts";
import { resolveTemplate } from "./provider-templates.ts";
import { requestyCatalogRequest } from "./requesty-model-catalog.ts";
import { REQUESTY_MODELS_FORMAT } from "./model-discovery-formats.ts";
import type { ProxySelection } from "./proxy-selection.ts";
import type { UpstreamAuth } from "./providers.ts";
import { assertControlCallerLive, authorizeResponseControl, publicControlAuthorization } from "./response-control-authorization.ts";
import type { AccessPolicy, AuthorizedIdentity, Env, UpstreamGrant } from "./types.ts";
import { sha256Hex } from "./utils.ts";
import { HttpError } from "./http-error.ts";
import { prepareKeylessModelDiscoveryOwner } from "./keyless-model-discovery-owner.ts";
import { isLmStudioNativeModels, lmStudioNativeModelsUrl, LMSTUDIO_NATIVE_MODELS_FORMAT } from "./lmstudio-native-models.ts";

// Qualified list metadata retains the already selected owner. It
// does not grant inference, select another key, or use environment credentials.
export async function prepareModelDiscoveryOwner(request: Request, env: Env, auth: AuthorizedIdentity,
  selection: ProxySelection, upstream: UpstreamAuth, url: URL, headers: Headers): Promise<(signal: AbortSignal) => Promise<AccessPolicy>> {
  const { provider, endpoint } = selection, { grant, grantKey } = upstream;
  if (grant === null && grantKey === null) return prepareKeylessModelDiscoveryOwner(request, env, auth, selection, upstream, url, headers);
  const requesty = endpoint.request_format === REQUESTY_MODELS_FORMAT;
  const nativeLmStudio = endpoint.request_format === LMSTUDIO_NATIVE_MODELS_FORMAT;
  if (endpoint.request_format === LMSTUDIO_NATIVE_MODELS_FORMAT && !isLmStudioNativeModels(provider, endpoint)) unavailable();
  if ((!requesty && !["openai.models", "radius.config", LMSTUDIO_NATIVE_MODELS_FORMAT].includes(endpoint.request_format)) || endpoint.response_format !== endpoint.request_format
    || selection.capability !== "models.list" || selection.model !== null || selection.method !== "GET" || endpoint.method !== "GET"
    || endpoint.path_params.length || Object.keys(selection.pathParams).length || Object.keys(selection.body).length
    || endpoint.auth || endpoint.streaming || endpoint.websocket || endpoint.lifecycle || endpoint.responsesLifecycle
    || endpoint.modelPassthrough || new URL(request.url).search
    || upstream.transport !== null || upstream.query.size || !grantKey || !qualified(grant, provider.id)) unavailable();
  const destination = () => {
    if (nativeLmStudio && !isLmStudioNativeModels(provider, endpoint)) unavailable();
    const base = resolveTemplate(provider, provider.base_urls.default, env);
    if (base !== upstream.baseUrl) unavailable();
    const expected = lmStudioNativeModelsUrl(provider, endpoint, base)
      ?? new URL(base.replace(/\/$/, "") + configuredEndpointPath(endpoint, undefined, base));
    // Registered metadata parameters belong to server configuration. Caller
    // pagination/query overrides remain denied by the discovery parser.
    for (const [name, value] of Object.entries(endpoint.query)) expected.searchParams.set(name, resolveTemplate(provider, value, env));
    return expected.href;
  };
  if (url.href !== destination() || url.username || url.password || url.hash) unavailable();
  const selectedHeaders = new Headers(), selectedQuery = new URLSearchParams();
  applyProviderCredential(provider, grant, env, selectedHeaders, selectedQuery);
  if (selectedQuery.size || ![...selectedHeaders].length) unavailable();
  for (const [name, value] of selectedHeaders) if (headers.get(name) !== value || upstream.headers.get(name) !== value) unavailable();
  if (requesty) {
    const scheme = provider.auth.schemes.find(value => value.type !== "oauth");
    const selectedKey = selectedHeaders.get("authorization")?.match(/^Bearer ([\x21-\x7e]{1,8192})$/)?.[1];
    if (provider.id !== "requesty" || endpoint.id !== "models_managed" || endpoint.path !== "/models/managed"
      || endpoint.upstreamPath !== undefined || endpoint.inputProfile !== undefined || endpoint.requestPricing !== undefined || Object.keys(endpoint.query).length
      || scheme?.type !== "bearer" || scheme.header.toLowerCase() !== "authorization" || scheme.format !== "Bearer ${secret}"
      || scheme.secretKind !== "api_key" || !selectedKey) unavailable();
    const native = requestyCatalogRequest(upstream.baseUrl, selectedKey, request.signal);
    if (native.url !== url.href) unavailable();
    // Only the registered factory's headers reach the managed metadata API.
    for (const name of [...headers.keys()]) headers.delete(name);
    native.headers.forEach((value, name) => headers.set(name, value));
  }
  const original = grantOwnerIdentity(grant), originalModels = auth.policy.models == null ? null : [...auth.policy.models];
  const caller = publicControlAuthorization(auth), owner = {
    providerId: provider.id, endpointId: endpoint.id, grantKey, lineage: grant.credentialLineage!,
    routeSha256: await sha256Hex(JSON.stringify([endpoint.request_format, url.href])), policyGeneration: auth.policy.generation,
  };
  return async signal => {
    const policy = await authorizeResponseControl(env, caller, owner, signal);
    const current = await inspectGrantCredentials(env, grantKey, signal);
    signal.throwIfAborted(); assertControlCallerLive(caller);
    if (!policy || !qualified(current, provider.id) || grantOwnerIdentity(current) !== original || url.href !== destination()
      || !filterGrantCandidates(provider.id, [{ key: grantKey, grant: current, runtimeState: null }], new Set(),
        grantRoutingPolicy(policy.grantRouting), grantKey, undefined, Date.now()).available.length) unavailable();
    // A later policy may narrow the admitted inventory, never widen this call.
    return originalModels === null ? policy : { ...policy, models: originalModels.filter(id => policy.models == null || policy.models.includes(id)) };
  };
}

function qualified(grant: UpstreamGrant | null, provider: string): grant is UpstreamGrant {
  return !!grant && grant.provider === provider && grant.kind === "api_key" && grant.credentialStore === "durable_object"
    && grant.enabled === true && !grant.revokedAt && grant.credentialStatus === "active"
    && Number.isSafeInteger(grant.credentialGeneration) && !!grant.credentialLineage
    && (!grant.expiresAt || Number.isFinite(Date.parse(grant.expiresAt)) && Date.parse(grant.expiresAt) > Date.now());
}

function unavailable(): never { throw new HttpError(503, "model_discovery_owner_unavailable", "the original catalog caller, credential or destination is unavailable"); }
