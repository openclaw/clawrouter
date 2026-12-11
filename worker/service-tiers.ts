import { allowedServiceTiers, normalizeServiceTier, standardOnlyModel, type PolicyServiceTiers } from "../shared/service-tiers.ts";
import type { AuthorizedIdentity, CompiledGrantTransport } from "./types";
import type { ProxySelection } from "./proxy-selection";
import { googleRequestServiceTier } from "./google-protocol.ts";
import { extractServiceTier } from "./token-usage.ts";
import { withLimitHint } from "./policy-limits.ts";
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
export function assertServiceTier(auth: Pick<AuthorizedIdentity, "policy" | "serviceTiers">, selection: Pick<ProxySelection, "provider" | "endpoint" | "model" | "body">, transport?: CompiledGrantTransport | null): void {
  const google = selection.endpoint.request_format === "google.generate_content";
  if ((!google && !selection.endpoint.request_format.startsWith("openai.")) || Array.isArray(selection.body)) return;
  const body = selection.body;
  const raw = body.service_tier;
  // Invalid values must not become an omitted/default tier through extraction.
  const nativeTier = google ? googleRequestServiceTier(body) : null;
  const normalized = google ? nativeTier === "standard" ? "default" : nativeTier : typeof raw === "string" ? normalizeServiceTier(extractServiceTier({ service_tier: raw.toLowerCase() }) ?? raw.toLowerCase()) : raw == null ? "default" : "invalid";
  const pricing = selection.model?.pricing;
  const tier = !google && pricing && pricing.unit == null ? pricing.serviceTiers?.find(card => card.aliases.includes(normalized ?? ""))?.id ?? normalized : normalized;
  const model = selection.model?.id ?? (typeof body.model === "string" ? body.model : "unknown");
  const allowed = allowedServiceTiers(auth.policy, model, auth.serviceTiers);
  if (tier === null || !allowed.includes(tier)) throw new HttpError(400, "service_tier_not_allowed", withLimitHint(`Service tier ${tier ?? "invalid"} is not allowed for ${model} on this key; allowed tiers: ${allowed.join(", ") || "none"}.`, auth.policy));
  // Standard-only models must not inherit premium defaults on any inference
  // transport. Other subscription models retain their original wire contract.
  const supportsTier = ["openai.responses", "openai.responses_compact", "openai.chat_completions"].includes(selection.endpoint.request_format);
  if (supportsTier && selection.provider.id === "openai" && transport !== undefined && normalized === "default"
    && (standardOnlyModel(model) ? raw !== "default" : transport === null && (raw == null || typeof raw === "string" && raw.toLowerCase() === "auto"))) {
    selection.body = { ...body, service_tier: "default" };
  }
}
