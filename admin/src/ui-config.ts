import { playgroundServicePreset } from "./domain";
import { demoData } from "./demo-data";
import type {
  AccessForm,
  AccessTab,
  AssignmentRuleForm,
  BindingForm,
  CredentialForm,
  FusionConfig,
  PolicyForm,
  RouteCatalog,
  SessionResponse,
  UpstreamGrantForm,
  UsageSnapshot,
  View,
} from "./ui-types";

export const pathViews: Record<string, View> = {
  "/": "home",
  "/access": "policies",
  "/admin": "policies",
  "/catalog": "catalog",
  "/console": "catalog",
  "/dashboard": "home",
  "/dashboard/home": "home",
  "/dashboard/access": "policies",
  "/dashboard/catalog": "catalog",
  "/dashboard/playground": "playground",
  "/dashboard/usage": "usage",
  "/dashboard/my-usage": "my-usage",
  "/my-usage": "my-usage",
  "/dashboard/users": "users",
  "/policies": "policies",
  "/playground": "playground",
  "/routes": "catalog",
  "/account": "users",
  "/usage": "usage",
  "/subscriptions": "subscriptions",
  "/dashboard/subscriptions": "subscriptions",
  "/users": "users",
};

export const viewPaths: Record<View, string> = {
  home: "/dashboard/home",
  "my-usage": "/dashboard/my-usage",
  catalog: "/dashboard/catalog",
  playground: "/dashboard/playground",
  policies: "/dashboard/access",
  users: "/dashboard/users",
  usage: "/dashboard/usage",
  subscriptions: "/dashboard/subscriptions",
};

export function initialViewFromPath(): View {
  return pathViews[window.location.pathname] ?? "catalog";
}

export function initialAccessTab(): AccessTab {
  if (initialViewFromPath() !== "policies") return "policies";
  const resource = new URLSearchParams(window.location.search).get("resource");
  return resource === "credentials" || resource === "bindings" || resource === "upstream" || resource === "assignments" || resource === "fusion" ? resource : "policies";
}
export const demo = demoData();
export const demoServiceRoute = demo.routes.manifestProxy.find((route) => route.provider === "tavily") ?? demo.routes.manifestProxy[0];
export const demoServicePreset = playgroundServicePreset(demoServiceRoute);
export const emptyRoutes: RouteCatalog = { openaiCompatible: [], manifestProxy: [] };
export const emptySession: SessionResponse = { authenticated: false, auth: "access", role: "user", email: null, tenantId: "default" };
export const emptyUsageSnapshot: UsageSnapshot = {
  ledger: "unavailable",
  summary: { requestCount: 0, successCount: 0, errorCount: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, actualCostMicros: 0 },
  providers: [],
  events: [],
};

export const defaultPolicy: PolicyForm = {
  policyId: "svc_docs",
  tokenRole: "service",
  tenantId: "default",
  enabled: true,
  monthlyBudgetMicros: "100",
  dailyBudgetMicros: "", weeklyBudgetMicros: "", serviceTierAllowed: "default, flex, priority", serviceTierModels: "", limitHint: "",
  requestCostDollars: "0.001",
  requestCostsDollars: "",
  budgetScope: "policy",
  budgetMode: "soft",
  providers: ["openai", "tavily"],
  allProviders: false,
  models: "",
  allModels: true,
  poolStatus: "hidden",
  retainRequestContent: true,
  grantStrategy: "most_remaining",
  grantStickiness: "none",
  grantFailover: true,
  grantEnvironmentFallback: false,
  grantIncludedQuotaReservePercent: "0",
  grantStaleState: "allow",
  grantStaleAfterSeconds: "300",
  grantSwitchAtUsedPercent: "90",
  grantHysteresisPercent: "10",
  eligibleGrants: "",
};

export const defaultAccess: AccessForm = {
  email: "admin@example.com",
  tenantId: "default",
  enabled: true,
  groups: "",
  policyIds: [],
  contentRetentionDisabled: false,
};
export const defaultCredential: CredentialForm = { credentialId: "", policyId: "", principalId: "", expiresAt: "", fast: true, ultrafast: false };
export const defaultBinding: BindingForm = { policyId: "", principalType: "group", principalId: "", enabled: true, priority: "100" };
export const defaultUpstreamGrant: UpstreamGrantForm = { scope: "policies", scopeId: "", tokenRef: "", kind: "api_key", provider: "", label: "", enabled: true, priority: "100", weight: "1", credential: "", credentialBundle: "", accessToken: "", refreshToken: "", accountId: "", expiresAt: "", keepWarm: false };
export const defaultAssignmentRule: AssignmentRuleForm = { ruleId: "", enabled: true, kind: "email_domain", subject: "", groups: "", policyIds: [], priority: "100", revokeOnLoss: true, provenance: "cloudflare_access" };
export const defaultFusion: FusionConfig = {
  version: 1,
  strategy: "ensemble",
  enabled: false,
  modelId: "clawrouter/fusion",
  adviserModels: ["local/qwen3:8b"],
  aggregatorModel: "openai/gpt-4.1-mini",
  adviserTimeoutMs: 15000,
  maxOutputTokens: 768,
  maxInputChars: 24000,
  maxProposalChars: 6000,
  temperature: 0.2,
};

export const rolePresets = {
  sandbox: { budget: "5000000", request: "500", providers: ["openai", "openrouter"] },
  user: { budget: "50000000", request: "1000", providers: ["openai", "anthropic", "google-gemini", "tavily"] },
  service: { budget: "250000000", request: "1000", providers: [] },
  ops: { budget: "", request: "0", providers: [] },
};

export const adminViews = new Set<View>(["policies", "users", "usage", "subscriptions"]);
