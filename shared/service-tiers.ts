export interface PolicyServiceTiers { allowed: string[]; models?: Record<string, string[]> }
export const defaultServiceTiers = ["default", "flex", "priority"];
export function normalizeServiceTier(tier: string | undefined): string {
  const value = tier?.toLowerCase();
  return !value || value === "auto" ? "default" : value === "fast" ? "priority" : value;
}
export const teamServerPolicyId = "team_server";
export function premiumServiceTier(value: unknown): boolean {
  const tier = typeof value === "string" ? normalizeServiceTier(value) : null;
  return tier === "priority" || tier === "ultrafast";
}
// Stored Team rows can predate this ceiling. Never widen a narrower override.
export function effectiveTierConfig(policyId: string, config?: PolicyServiceTiers | null): PolicyServiceTiers | null {
  if (policyId !== teamServerPolicyId) return config ?? null;
  const permitted = (tiers: string[]) => tiers.filter(tier => !premiumServiceTier(tier));
  return { allowed: permitted(config?.allowed ?? defaultServiceTiers), ...(config?.models ? { models: Object.fromEntries(Object.entries(config.models).map(([id, tiers]) => [id, permitted(tiers)])) } : {}) };
}
// A router product limit, not a key default or a claim about upstream entitlement.
export function standardOnlyModel(model: string | null): boolean { return model === "openai/gpt-6.3-astra"; }
export function allowedServiceTiers(policyId: string, policy: { serviceTiers?: PolicyServiceTiers | null }, model: string | null, credential?: string[] | null, astra6Ultrafast = false): string[] {
  const policyTiers = (model ? policy.serviceTiers?.models?.[model] : undefined) ?? policy.serviceTiers?.allowed ?? defaultServiceTiers;
  const astra = model === "openai/gpt-6-astra";
  const tiers = policyTiers.filter(tier => (!astra || tier !== "ultrafast") && (policyId !== teamServerPolicyId || !premiumServiceTier(tier)) && (!standardOnlyModel(model) || tier === "default") && (credential == null || credential.includes(tier)));
  if (astra && astra6Ultrafast === true && tiers.includes("priority") && (credential == null || credential.includes("ultrafast"))) return [...tiers, "ultrafast"];
  return tiers;
}
export function grantedServiceTiers(policy: { policyId?: string; serviceTiers?: PolicyServiceTiers | null; models?: string[] | null; providers?: string[] }): string[] {
  const policyId = policy.policyId ?? "";
  if (policy.models != null) return [...new Set(policy.models.filter(model => !policy.providers?.length || policy.providers.includes(model.split("/")[0])).flatMap(model => allowedServiceTiers(policyId, policy, model)))];
  const config = policy.serviceTiers;
  return [...new Set([...allowedServiceTiers(policyId, policy, null), ...Object.entries(config?.models ?? {}).filter(([model]) => !policy.providers?.length || policy.providers.includes(model.split("/")[0])).flatMap(([model]) => allowedServiceTiers(policyId, policy, model))])];
}
