import { allowedServiceTiers, normalizeServiceTier, premiumServiceTier, standardOnlyModel, teamServerPolicyId, type PolicyServiceTiers } from "../shared/service-tiers.ts";
import type { AuthorizedIdentity, CompiledGrantTransport } from "./types";
import type { ProxySelection } from "./proxy-selection";
import { googleRequestServiceTier } from "./google-protocol.ts";
import { extractServiceTier } from "./token-usage.ts";
import { withLimitHint } from "./policy-limits.ts";
import type { ProxyQuery } from "./proxy-query.ts";
import { HttpError } from "./http-error.ts";

export function normalizeTierList(value: unknown, code = "invalid_policy"): string[] {
  if (!Array.isArray(value) || value.some(tier => typeof tier !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(tier) || normalizeServiceTier(tier) !== tier)) throw new HttpError(400, code, "service tiers must be lowercase canonical tier ids (use priority for fast and default for auto)");
  const tiers = [...new Set(value)] as string[];
  if (tiers.length > 8) throw new HttpError(400, code, "at most 8 service tiers are allowed");
  return tiers;
}
export function normalizePolicyTiers(value: unknown, catalog: ReadonlySet<string>): PolicyServiceTiers | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "invalid_policy", "serviceTiers must be an object");
  const config = value as Record<string, unknown>, allowed = normalizeTierList(config.allowed);
  const rawModels = config.models ?? {};
  if (!rawModels || typeof rawModels !== "object" || Array.isArray(rawModels) || Object.keys(rawModels).length > 32) throw new HttpError(400, "invalid_policy", "serviceTiers.models must contain at most 32 catalog model entries");
  const models: Record<string, string[]> = {};
  for (const [model, tiers] of Object.entries(rawModels)) {
    if (!catalog.has(model)) throw new HttpError(400, "invalid_policy", `unknown service-tier catalog model: ${model}`);
    models[model] = normalizeTierList(tiers);
  }
  return { allowed, models };
}
export function assertServiceTier(auth: Pick<AuthorizedIdentity, "policyId" | "policy" | "serviceTiers">, selection: Pick<ProxySelection, "provider" | "endpoint" | "model" | "body">, transport?: CompiledGrantTransport | null, headers?: Headers, query?: ProxyQuery): void {
  const team = auth.policyId === teamServerPolicyId;
  const format = selection.endpoint.request_format, google = format === "google.generate_content";
  const standardOnly = standardOnlyModel(selection.model?.id ?? null);
  // Only the JSON tier selector is supported. Do not forward a conflicting
  // query selector on a route whose premium opt-in must be impossible.
  if ((team || standardOnly) && query && ["service_tier", "serviceTier"].some(name => query instanceof URLSearchParams ? query.has(name) : Object.hasOwn(query, name))) throw new HttpError(400, "service_tier_not_allowed", "select the service tier in the request body, not the query");
  if (Array.isArray(selection.body)) {
    // An opaque Universal fallback list does not bind a downstream protocol or tier.
    if (team && format === "cloudflare_ai_gateway.universal") throw new HttpError(400, "service_tier_not_allowed", "team_server requires a route with verifiable service tiers");
    return;
  }
  const body = selection.body;
  if (team && !google && !format.startsWith("openai.")) {
    const bedrock = format.startsWith("aws_bedrock.");
    const bedrockTier = body.serviceTier as { type?: unknown } | undefined;
    const additional = body.additionalModelRequestFields as { speed?: unknown; service_tier?: unknown } | undefined;
    const latency = body.performanceConfig as { latency?: unknown } | undefined;
    if (premiumServiceTier(body.service_tier) || premiumServiceTier(body.serviceTier)
      || format === "anthropic.messages" && premiumServiceTier(body.speed)
      || bedrock && (premiumServiceTier(bedrockTier?.type) || premiumServiceTier(headers?.get("x-amzn-bedrock-service-tier"))
        || headers?.get("x-amzn-bedrock-performanceconfig-latency")?.toLowerCase() === "optimized" || latency?.latency === "optimized"
        || premiumServiceTier(body.speed) || premiumServiceTier(additional?.speed) || premiumServiceTier(additional?.service_tier)))
      throw new HttpError(400, "service_tier_not_allowed", withLimitHint("team_server cannot request Fast, priority or Ultrafast", auth.policy));
    if (selection.provider.id === "anthropic" && selection.endpoint.id === "messages" && transport !== undefined && (body.service_tier == null || body.service_tier === "auto")) selection.body = { ...body, service_tier: "standard_only" };
  }
  if (!google && !format.startsWith("openai.")) return;
  const raw = body.service_tier;
  const mistralLarge = selection.model?.id === "mistral/mistral-large-latest";
  if (mistralLarge && raw !== undefined
    && raw !== "standard_only" && raw !== "auto" && raw !== "priority" && raw !== "fast")
    throw new HttpError(400, "service_tier_not_allowed", "Mistral Large 4 accepts standard_only, auto, priority or fast as service_tier");
  // Invalid values must not become an omitted/default tier through extraction.
  const nativeTier = google ? googleRequestServiceTier(body) : null;
  const normalized = google ? nativeTier === "standard" ? "default" : nativeTier : typeof raw === "string" ? normalizeServiceTier(extractServiceTier({ service_tier: raw.toLowerCase() }) ?? raw.toLowerCase()) : raw == null ? "default" : "invalid";
  const pricing = selection.model?.pricing;
  const tier = !google && pricing && pricing.unit == null ? pricing.serviceTiers?.find(card => card.aliases.includes(normalized ?? ""))?.id ?? normalized : normalized;
  const model = selection.model?.id ?? (typeof body.model === "string" ? body.model : "unknown");
  const allowed = allowedServiceTiers(auth.policyId, auth.policy, model, auth.serviceTiers);
  if (tier === null || !allowed.includes(tier)) throw new HttpError(400, "service_tier_not_allowed", withLimitHint(`Service tier ${tier ?? "invalid"} is not allowed for ${model} on this key; allowed tiers: ${allowed.join(", ") || "none"}.`, auth.policy));
  // Pin only on inference formats with a known wire selector. Do not send an
  // OpenAI literal to providers with a different Standard contract.
  const supportsTier = ["openai.responses", "openai.responses_compact", "openai.chat_completions"].includes(selection.endpoint.request_format);
  if (!supportsTier || transport === undefined || normalized !== "default") return;
  let wire: string | undefined;
  if (selection.provider.id === "openai" && (team || standardOnly || transport === null && (raw == null || typeof raw === "string" && raw.toLowerCase() === "auto"))) wire = "default";
  else if (selection.provider.id === "mistral" && (team || (mistralLarge && !allowed.includes("priority")))) wire = "standard_only";
  else if (team && selection.provider.id === "groq") wire = "on_demand";
  else if (team && pricing && pricing.unit == null && pricing.serviceTiers?.some(card => card.id === "default" && !card.aliases.length)) wire = "default";
  if (wire && raw !== wire) selection.body = { ...body, service_tier: wire };
}
