import { videoJsonBytes, type MiniMaxVideoOperation } from "./minimax-video-operation.ts";
import { miniMaxVideoDenied, miniMaxVideoProjection, miniMaxVideoRequirement } from "./minimax-video-credential.ts";
import { miniMaxVideoRouteComponent } from "./minimax-video-dispatch.ts";
import { inspectGrantCredentials } from "./grant-credentials.ts";
import { assertPolicyModel } from "./policy-models.ts";
import type { WanManagedOperation } from "./managed-media-json.ts";
import { managedLifecycleAdapter } from "./managed-lifecycle-adapters.ts";
import { upstreamRetentionBindingAllowed } from "./upstream-retention-admission.ts";
import { resolveConnection } from "./authority.ts";
import type { BackgroundAdmission } from "./background-record.ts";
import type { ContinuationOwner } from "./continuation-store.ts";
import { applyManagedHeaders, assertManagedDispatch, managedHeaderIdentity, managedProbeId } from "./managed-dispatch.ts";
import { HttpOperation } from "./http-operation.ts";
import { applyTransportHeaders, assertOperationConfiguration, providerCredentialScheme } from "./provider-auth.ts";
import { resolveTemplate, PreparationAdmission, preparationHeader } from "./provider-templates.ts";
import { configuredUpstream, type UpstreamAuth } from "./providers.ts"; import { copyRequestHeaders, upstreamPath } from "./provider-request.ts"; import { providerById } from "./provider-catalog.ts";
import { responseIdentity } from "./response-identities.ts";
import { assertControlCallerLive, authorizeResponseControl, type ResponseControlAuthorization } from "./response-control-authorization.ts";
import { responsesControlQuery, type ResponsesControlAction } from "./responses-lifecycle.ts";
import type { CompiledEndpoint, CompiledProvider, Env, UpstreamGrant } from "./types.ts";
import { sha256Hex } from "./utils.ts";
import { HttpError } from "./http-error.ts";

export interface ResponseControlDispatch {
  owner: ContinuationOwner;
  route: BackgroundAdmission["route"];
  responseId: string;
  action: ResponsesControlAction;
  query: string;
  stream: boolean;
  protocol?: import("./managed-lifecycle-types.ts").ManagedProtocol;
  requestedVersion?: string;
  // Internal scoped-controller input, never decoded from a public request body.
  file?: { action: import("./managed-lifecycle-types.ts").ManagedFileAction;
    descriptor: import("./managed-lifecycle-types.ts").ManagedFileDescriptor;
    state?: import("./managed-lifecycle-types.ts").ManagedFileState };
  deadline?: number;
  // Per-call diagnostics, not persisted ownership or an idempotency promise.
  clientRequestId?: string;
  authorization: ResponseControlAuthorization;
}

export async function responseRouteDigest(provider: CompiledProvider, upstream: UpstreamAuth, url: URL, headers: Headers, grantKey: string | null, lifecycle?: CompiledEndpoint["lifecycle"], env?: Env, pathParams: Record<string, string> = {}, requestedVersion?: string, preparation?: PreparationAdmission): Promise<string> {
  // Ownerless shared-helper callers retain their legacy contract. Selected
  // proxy and CONTROL callers supply their original token; never mint one here.
  preparation?.paths(pathParams); preparation?.text(url.href, 16384);
  preparation?.headers(upstream.headers); preparation?.headers(headers);
  upstream.query.forEach((value, name) => preparation?.query(name, value));
  if (requestedVersion !== undefined) preparation?.text(requestedVersion, 16384);
  if (upstream.grant?.credentialLineage) preparation?.text(upstream.grant.credentialLineage, 16384);
  for (const name of provider.adapter.passthroughHeaders) { preparation?.text(name, 128); const value = headers.get(name); if (value !== null) preparation?.text(value, 8192); }
  const routeUrl = new URL(url), scheme = providerCredentialScheme(provider, upstream.grant);
  if (grantKey && scheme.type === "query_api_key") routeUrl.searchParams.delete(scheme.param);
  const identity = upstream.grant?.credentialLineage ?? await sha256Hex(JSON.stringify([[...upstream.headers], [...upstream.query]]));
  const passthrough = provider.adapter.passthroughHeaders.map(name => [name.toLowerCase(), headers.get(name)]).sort();
  const parts: unknown[] = ["POST", routeUrl.href, identity, passthrough];
  if (lifecycle) {
    const create = provider.endpoints.find(endpoint => endpoint.lifecycle === lifecycle);
    if (!create || !env) unavailable();
    const { managedRoute } = await import("./managed-routes.ts");
    const { adapter, controls, retained } = managedRoute(provider, create, pathParams);
    if (retained) parts.push(["managed-job-params", retained]);
    if (create.inputProfile !== undefined) parts.push(["managed-input-profile", create.inputProfile, create.id, create.request_format, create.response_format]);
    if (adapter.prepareAdmitted) parts.push(["managed-upstream-retention", "v1"]);
    if (lifecycle.files) {
      const { managedFileRoute, managedFileBase } = await import("./managed-files.ts");
      const { endpoints } = managedFileRoute(provider, create);
      managedFileBase(provider, upstream.baseUrl);
      const actions = endpoints.metadata ? ["metadata", "download"] as const : ["download"] as const;
      // Keep existing metadata-backed job digests byte-identical. A new mode
      // must be pinned so changing it cannot repurpose an already-owned job.
      parts.push(["managed-files", ...(endpoints.metadata ? [] : ["download_only"]), ...actions.map(action => {
        const endpoint = endpoints[action];
        if (!endpoint) unavailable();
        if (upstream.transport?.endpointPaths[endpoint.id]) unavailable();
        return [action, endpoint.id, endpoint.method, endpoint.path, endpoint.path_params, endpoint.request_format,
          endpoint.response_format, Object.entries(endpoint.query).sort()];
      })]);
    }
    parts.push(lifecycle.protocol, ...(["retrieve", "result", "cancel"] as const).flatMap(action => {
      const endpoint = controls[action];
      if (!endpoint) return [];
      const control = adapter.control(action, endpoint, managedProbeId(adapter), pathParams);
      // Transport overrides must not silently move a declared managed control.
      if (upstream.transport?.endpointPaths[endpoint.id]) unavailable();
      preparation?.text(control.path, 16384);
      control.query.forEach((value, name) => preparation?.query(name, value));
      if (control.headers) preparation?.headers(control.headers);
      const headers = managedHeaderIdentity(provider, control);
      return [[endpoint.method, control.path,
        Object.entries(endpoint.headers).map(([name, value]) => [name, resolveTemplate(provider, value, env, preparation, 8192)]), [...control.query], ...(headers.length ? [headers] : [])]];
    }));
  }
  if (lifecycle?.protocol === "minimax.video") {
    parts.push(await miniMaxVideoRouteComponent(upstream.grant, grantKey, requestedVersion)); videoJsonBytes(parts);
  }
  return sha256Hex(JSON.stringify(parts));
}

export function retainedResponseRoute(pathParams: Record<string, string>, headers: Headers): BackgroundAdmission["route"] {
  const route = { pathParams, organization: headers.get("openai-organization"), project: headers.get("openai-project") };
  validateRoute(route); return route;
}

// The credential owner invokes fetch immediately after this preparation while
// still holding its mutation tail. No credential leaves that owner for a poll.
export async function prepareResponseControl(env: Env, input: ResponseControlDispatch, grant: UpstreamGrant | null, wan?: WanManagedOperation, video?: MiniMaxVideoOperation): Promise<Request> {
  const preparation = new PreparationAdmission();
  preparation.paths(input.route.pathParams);
  preparation.text(input.responseId, 4096);
  const admittedQuery = preparation.rawQuery(input.query);
  assertControlDeadline(input);
  const provider = providerById(input.owner.providerId), create = provider?.endpoints.find(endpoint => endpoint.id === input.owner.endpointId);
  const managed = input.protocol !== undefined;
  const contract = managed && provider && create ? (await import("./managed-routes.ts")).managedRoute(provider, create, input.route.pathParams) : null;
  const lifecycle = managed ? create?.lifecycle : create?.responsesLifecycle;
  const id = managed ? { value: contract?.adapter.validateId(input.responseId) } : responseIdentity("response", input.responseId);
  if (input.protocol === "minimax.video" && (input.authorization.kind === "collection" && !input.authorization.video || !input.owner.grantKey)) miniMaxVideoDenied();
  if (!provider || !create || !lifecycle || managed && create.lifecycle?.protocol !== input.protocol || !id || !(managed ? ["retrieve", "result", "cancel"] : ["retrieve", "cancel"]).includes(input.action)) unavailable();
  validateRoute(input.route);
  if (typeof input.query !== "string" || input.query.length > 8192) unavailable();
  if (managed && input.query !== "") unavailable();
  const query = managed ? admittedQuery : responsesControlQuery(input.action, admittedQuery);
  if (query.get("stream") === "true" && !input.stream) throw new HttpError(409, "response_resume_unavailable", "stream resumption requires an originally streamed response");
  if (!contract?.retained && Object.keys(input.route.pathParams).some(name => !create.path_params.includes(name))) unavailable();
  assertOperationConfiguration({ provider, endpoint: create, mode: "http", responsesLifecycle: !managed, managedLifecycle: managed, ...(input.protocol === "minimax.video" ? { model: input.requestedVersion } : {}) }, grant, env, preparation);
  const videoRequirement = input.protocol === "minimax.video" ? { provider, endpoint: create, model: input.requestedVersion, mode: "http" as const, managedLifecycle: true } : undefined;
  if (videoRequirement && (!miniMaxVideoRequirement(videoRequirement) || !grant || !miniMaxVideoProjection(grant))) miniMaxVideoDenied();
  const connection = await resolveConnection(env, provider.id, wan, undefined, video);
  if (connection?.enabled === false) throw new HttpError(503, "provider_disabled", "response provider is disabled");
  const upstream = configuredUpstream(provider, grant, env, videoRequirement, preparation), incoming = new Headers();
  if (input.route.organization !== null) preparationHeader(incoming, "openai-organization", input.route.organization, preparation);
  if (input.route.project !== null) preparationHeader(incoming, "openai-project", input.route.project, preparation);
  preparation.headers(upstream.headers, true);
  const headers = new Headers(upstream.headers);
  copyRequestHeaders(incoming, provider, create, headers, env, preparation);
  applyTransportHeaders(headers, upstream.transport, grant, preparation);
  // Compare the original create route, not the necessarily different control
  // URL. Environment credential/configuration changes also invalidate the pin.
  if (await responseRouteDigest(provider, upstream, urlFor(controlUrlConfiguration(provider, create, input.route.pathParams, upstream, env, preparation), preparation), headers, input.owner.grantKey, managed ? create.lifecycle : undefined, env, input.route.pathParams, input.requestedVersion, preparation) !== input.owner.routeSha256) unavailable();
  const fileContract = input.file && provider && create ? (await import("./managed-files.ts")).managedFileRoute(provider, create) : null;
  if (input.file && (!managed || !fileContract || input.action !== "retrieve" || input.authorization.kind !== "public"
    || !["metadata", "download"].includes(input.file.action))) unavailable();
  if (input.file) {
    (await import("./managed-files.ts")).validateManagedFile(input.file.descriptor);
    if (fileContract!.adapter.mode === "download_only") {
      if (input.file.action !== "download" || input.file.state !== undefined) unavailable();
    } else if (input.file.action === "download" && (input.file.state?.id !== input.file.descriptor.id || input.file.state.status !== "active")) unavailable();
  }
  const endpoint = input.file ? fileContract?.endpoints[input.file.action] : managed ? contract?.controls[input.action]
    : provider.endpoints.find(endpoint => endpoint.id === create.responsesLifecycle![input.action as "retrieve" | "cancel"]);
  if (!endpoint) unavailable();
  if (input.file) assertOperationConfiguration({ provider, endpoint, mode: "http" }, grant, env, preparation);
  const control = input.file ? fileContract!.adapter.control(input.file.action, endpoint, input.file.descriptor, upstream.baseUrl, input.file.state)
    : managed ? contract!.adapter.control(input.action, endpoint, id.value!, input.route.pathParams) : null;
  if (input.file && control && (!control.path.startsWith("/") || /[\\%?#\s]/.test(control.path) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(control.path)
    || control.headers && [...control.headers].length || control.transientHeaders?.length)) unavailable();
  if (control) preparation.url(upstream.baseUrl, control.path);
  const url = control ? new URL(`${upstream.baseUrl.replace(/\/$/, "")}${control.path}`) : urlFor(controlUrlConfiguration(provider, endpoint, { response_id: id.value! }, upstream, env, preparation), preparation);
  if (input.file) {
    const base = new URL(upstream.baseUrl);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname.replace(/\/$/, "") + "/")) unavailable();
  }
  if (control) {
    upstream.query.forEach((value, name) => { preparation.urlQuery(url, name, value); url.searchParams.set(name, value); });
    control.query.forEach((value, name) => { if (url.searchParams.has(name)) unavailable(); preparation.urlQuery(url, name, value); url.searchParams.set(name, value); });
  }
  for (const [name, value] of query) { preparation.urlQuery(url, name, value, true); url.searchParams.append(name, value); }
  if (input.clientRequestId) preparationHeader(incoming, "x-client-request-id", input.clientRequestId, preparation);
  copyRequestHeaders(incoming, provider, endpoint, headers, env, preparation);
  applyTransportHeaders(headers, upstream.transport, grant, preparation);
  if (control) {
    control.headers?.forEach((value, name) => preparation.header(headers, name, value));
    applyManagedHeaders(provider, headers, control);
  }
  preparation.headers(headers, true); preparation.text(url.href, 16384);
  return new Request(url, { method: endpoint.method, headers, redirect: "manual" });
}

// This configuration contains admitted strings only, never an Env closure.
function controlUrlConfiguration(provider: CompiledProvider, endpoint: CompiledEndpoint, params: Record<string, string>,
  upstream: UpstreamAuth, env: Env, preparation: PreparationAdmission) {
  const path = upstreamPath(provider, endpoint, params, env, upstream, preparation);
  preparation.url(upstream.baseUrl, path);
  const query: Array<[string, string]> = [];
  upstream.query.forEach((value, name) => { preparation.query(name, value); query.push([name, value]); });
  for (const name in endpoint.query) {
    const value = resolveTemplate(provider, endpoint.query[name], env, preparation, 4096);
    preparation.query(name, value); query.push([name, value]);
  }
  return { base: upstream.baseUrl, path, query };
}
function urlFor(config: ReturnType<typeof controlUrlConfiguration>, preparation: PreparationAdmission): URL {
  const url = new URL(`${config.base.replace(/\/$/, "")}${config.path}`);
  for (const [name, value] of config.query) { preparation.urlQuery(url, name, value, false, false); url.searchParams.set(name, value); }
  preparation.text(url.href, 16384); return url;
}

export function responseControlRetentionProtocol(input: ResponseControlDispatch): string | undefined {
  return input.protocol && managedLifecycleAdapter(input.protocol)?.prepareAdmitted ? input.protocol : undefined;
}
export function assertResponseControlRetention(env: Env, input: ResponseControlDispatch): void {
  const protocol = responseControlRetentionProtocol(input);
  if (protocol && !upstreamRetentionBindingAllowed(env, input.owner, protocol))
    throw new HttpError(403, "upstream_retention_unqualified", "the original upstream retention qualification is unavailable");
}

export function assertResponseControlDispatch(input: ResponseControlDispatch, request: Request): void {
  if (!input.protocol) return;
  const provider = providerById(input.owner.providerId), create = provider?.endpoints.find(endpoint => endpoint.id === input.owner.endpointId);
  if (!create || create.lifecycle?.protocol !== input.protocol) unavailable();
  assertManagedDispatch(input.protocol, request, create.request_format);
}

export async function dispatchResponseControl(env: Env, input: ResponseControlDispatch, signal: AbortSignal, wan?: WanManagedOperation, video?: MiniMaxVideoOperation): Promise<Response> {
  signal.throwIfAborted();
  if (input.owner.grantKey) {
    const stub = env.GRANT_CREDENTIALS.get(env.GRANT_CREDENTIALS.idFromName(input.owner.grantKey));
    // The owner returns the upstream response unchanged. Its internal transport
    // must not follow that response before the public boundary can reject it.
    if (input.protocol === "minimax.video") {
      if (!video) miniMaxVideoDenied();
      videoJsonBytes(input); video.requireOrdinary(4);
      const provider = providerById(input.owner.providerId), create = provider?.endpoints.find(row => row.id === input.owner.endpointId);
      const model = provider?.models.find(row => row.upstream === input.requestedVersion && row.capabilities.includes("media.predict"));
      if (!provider || !create || !model) miniMaxVideoDenied();
      const connection = await resolveConnection(env, provider.id, undefined, undefined, video);
      if (!connection?.enabled) miniMaxVideoDenied();
      const policy = await authorizeResponseControl(env, input.authorization, input.owner, signal, undefined, undefined, undefined, video);
      if (!policy || input.authorization.kind === "collection" && (input.file || input.authorization.video?.model !== model.id)) miniMaxVideoDenied();
      assertPolicyModel(policy, { endpoint: create, capability: "media.predict", model });
      // Slot is admitted before the final original-owner observation. No queued
      // serialization or eager fetch can run behind this check.
      return video.nativeResponse(async () => {
        const current = await inspectGrantCredentials(env, input.owner.grantKey!, signal, undefined, undefined, video);
        if (!miniMaxVideoProjection(current) || current.credentialLineage !== input.owner.lineage) miniMaxVideoDenied();
        signal.throwIfAborted(); assertControlDeadline(input); assertControlCallerLive(input.authorization);
        return stub.fetch("https://clawrouter.internal/responses/control", { method: "POST", body: JSON.stringify(input), signal,
          redirect: "manual", headers: { "content-type": "application/json" } });
      }, signal);
    }
    const start = () => stub.fetch("https://clawrouter.internal/responses/control", { method: "POST", body: JSON.stringify(input), signal, redirect: "manual" });
    return wan ? wan.nativeResponse(start, signal) : start();
  }
  if (input.protocol === "minimax.video" || video) miniMaxVideoDenied();
  const preparation = new HttpOperation(signal, 10_000);
  try {
    const request = await preparation.wait(prepareResponseControl(env, input, null, wan));
    await preparation.wait(authorizeResponseControl(env, input.authorization, input.owner, preparation.signal, responseControlRetentionProtocol(input), wan, undefined, undefined, false, undefined, input.protocol === "minimax.h3_video"));
    preparation.signal.throwIfAborted();
    assertControlDeadline(input);
    assertControlCallerLive(input.authorization);
    assertResponseControlRetention(env, input);
    assertResponseControlDispatch(input, request);
    return wan ? wan.nativeResponse(() => fetch(request, { signal }), signal) : fetch(request, { signal });
  } finally { preparation.stop("complete"); }
}

export function assertControlDeadline(input: ResponseControlDispatch): void {
  if (input.file && (input.authorization?.kind !== "public" || input.deadline === undefined)) unavailable();
  if (input.authorization?.kind === "collection" && ((input.action !== "retrieve" && !(input.protocol && input.action === "result")) || input.query !== "" || input.deadline === undefined)) unavailable();
  if (input.deadline !== undefined && (!Number.isSafeInteger(input.deadline) || Date.now() >= input.deadline)) {
    throw new HttpError(409, "response_observation_expired", "automatic response observation has ended; authenticated controls remain available");
  }
}

function validateRoute(route: BackgroundAdmission["route"]): void {
  if (!route || !route.pathParams || typeof route.pathParams !== "object" || Array.isArray(route.pathParams)
    || Object.keys(route.pathParams).length > 16 || Object.values(route.pathParams).some(value => typeof value !== "string" || !value || new TextEncoder().encode(value).length > 1024)
    || [route.organization, route.project].some(value => value !== null && (typeof value !== "string" || !/^[\x21-\x7e]{1,256}$/.test(value)))) {
    throw new HttpError(400, "background_route_invalid", "background path and organization/project metadata exceed the supported scalar bounds");
  }
}
function unavailable(): never { throw new HttpError(409, "response_owner_unavailable", "the original response route is unavailable or changed"); }
