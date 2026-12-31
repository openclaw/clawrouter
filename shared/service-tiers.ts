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
function policyTierNames(policyId: string, policy: { serviceTiers?: PolicyServiceTiers | null }, model: string | null): string[] {
  const tiers = (model ? policy.serviceTiers?.models?.[model] : undefined) ?? policy.serviceTiers?.allowed ?? defaultServiceTiers;
  return tiers.filter(tier => (policyId !== teamServerPolicyId || !premiumServiceTier(tier)) && (!standardOnlyModel(model) || tier === "default"));
}
export function allowedServiceTiers(policyId: string, policy: { serviceTiers?: PolicyServiceTiers | null }, model: string | null, credential?: string[] | null): string[] {
  let policyTiers = policyTierNames(policyId, policy, model);
  if (model === "mistral/mistral-large-latest") {
    const canonical = (tier: string) => tier === "standard_only" ? "default" : tier;
    policyTiers = [...new Set(policyTiers.map(canonical))];
    credential = credential?.map(canonical);
  }
  return policyTiers.filter(tier => credential == null || credential.includes(tier));
}
export function grantedServiceTiers(policy: { policyId?: string; serviceTiers?: PolicyServiceTiers | null; models?: string[] | null; providers?: string[] }): string[] {
  const policyId = policy.policyId ?? "";
  if (policy.models != null) return [...new Set(policy.models.filter(model => !policy.providers?.length || policy.providers.includes(model.split("/")[0])).flatMap(model => policyTierNames(policyId, policy, model)))];
  const config = policy.serviceTiers;
  return [...new Set([...policyTierNames(policyId, policy, null), ...Object.entries(config?.models ?? {}).filter(([model]) => !policy.providers?.length || policy.providers.includes(model.split("/")[0])).flatMap(([model]) => policyTierNames(policyId, policy, model))])];
}
