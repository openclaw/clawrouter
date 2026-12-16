import { verifiedAccessSession } from "./access";
import { listCredentials, listPolicies } from "./authority";
import { credentialMutationResponse, credentialResponsesFrom } from "./credentials";
import { sameOrigin } from "./request-origin";
import { usageStub, usageTransportFailure } from "./usage-ledger-client";
import type { AccessPolicyEntry, AccessSession, Env } from "./types";
import { errorResponse, normalizeEmail, privateJson } from "./utils";
import { HttpError } from "./http-error";

export async function sessionCredentialsApi(request: Request, env: Env, path: string): Promise<Response> {
  const session = await verifiedAccessSession(request, env);
  if (!session) return errorResponse("access_session_required", "a verified Cloudflare Access session is required", 401);
  if (!["GET", "HEAD"].includes(request.method) && !sameOrigin(request, env)) return errorResponse("access_csrf_required", "same-origin browser request required", 403);
  return sessionCredentialsRequest(request, env, path, session);
}

export async function sessionCredentialsRequest(request: Request, env: Env, path: string, session: AccessSession): Promise<Response> {
  try {
    const collection = "/v1/session/credentials";
    if (request.method === "GET" && path === collection) {
      const [entries, policies] = await Promise.all([listCredentials(env), listPolicies(env)]);
      const own = entries.filter((entry) => normalizeEmail(entry.credential.principalId ?? "") === normalizeEmail(session.email));
      const credentials = credentialResponsesFrom(policies, own).map(({ credentialId, name, policyId, enabled, active, expiresAt, expired, serviceTiers }) => ({ credentialId, name, policyId, enabled, active, expiresAt, expired, serviceTiers }));
      if (new URL(request.url).searchParams.get("activity") === "1") {
        const { activity, failure } = await credentialActivity(env, policies, credentials, session.email);
        const response = privateJson({ credentials: credentials.map(key => ({ ...key, activity: activity.get(key.credentialId) })) });
        if (failure) response.headers.set("ClawRouter-Usage-Failure", "activity-" + failure);
        return response;
      }
      return privateJson({ credentials });
    }
    if (path !== collection && !path.startsWith(`${collection}/`)) throw new HttpError(404, "route_not_found", "session credential route not found");
    return await credentialMutationResponse(request, env, path === collection ? null : path.slice(collection.length + 1), session, "personal");
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error.code, error.message, error.status);
    return errorResponse("session_credential_error", "session credential request failed", 500);
  }
}

const activityDeadlineMs = 750;

interface Activity { calls: number; tokens: number; lastActiveAt: number | null; from: number }

async function credentialActivity(env: Env, policies: AccessPolicyEntry[], keys: { credentialId: string; policyId: string; active: boolean }[], principal: string) {
  let failure: ReturnType<typeof usageTransportFailure> | "deadline" | "ledger" | "invalid" | undefined;
  const groups = new Map<string, string[]>(), result = new Map<string, Activity>();
  for (const key of keys) {
    if (!key.active) continue;
    const ids = groups.get(key.policyId) ?? [];
    ids.push(key.credentialId);
    groups.set(key.policyId, ids);
  }
  const now = Date.now();
  const tenants = new Map(policies.map(({ policyId, policy }) => [policyId, policy.tenantId ?? "default"]));
  await Promise.all([...groups].map(async ([policyId, credentialIds]) => {
    const tenantId = tenants.get(policyId);
    if (tenantId === undefined) { failure ??= "invalid"; return; }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Some bindings ignore abort; race the body read too, before publishing any result.
      const deadline = new Promise<undefined>(resolve => {
        timer = setTimeout(() => {
          failure ??= "deadline";
          resolve(undefined);
          controller.abort();
        }, activityDeadlineMs);
      });
      const read = () => usageStub(env, tenantId, policyId).fetch("https://clawrouter.internal/credential-activity", {
        method: "POST", body: JSON.stringify({ policyId, principal, credentialIds, now }), signal: controller.signal,
      }).then(response => response.ok
        ? response.json<{ from: number; activity: Array<Omit<Activity, "from"> & { credentialId: string }> }>()
        : undefined);
      const pending = read().catch((error: unknown) => {
        if (controller.signal.aborted || !(error instanceof Error) || !("retryable" in error) || error.retryable !== true || usageTransportFailure(error) !== "reset") throw error;
        return read();
      });
      const data = await Promise.race([pending, deadline]);
      if (!data) { failure ??= "ledger"; return; }
      const { from, activity } = data;
      for (const { credentialId, calls, tokens, lastActiveAt } of activity) {
        if (credentialIds.includes(credentialId) && Number.isSafeInteger(from) && Number.isSafeInteger(calls) && Number.isSafeInteger(tokens)
          && (lastActiveAt === null || Number.isSafeInteger(lastActiveAt))) result.set(credentialId, { calls, tokens, lastActiveAt, from });
      }
      if (credentialIds.some(id => !result.has(id))) failure ??= "invalid";
    } catch (error) {
      failure ??= usageTransportFailure(error);
      // An unavailable or older shard must not hide keys or imply zero usage.
    } finally {
      clearTimeout(timer);
    }
  }));
  return { activity: result, failure };
}
