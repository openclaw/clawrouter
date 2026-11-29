import type React from "react";
import type { AccessPolicy, AssignmentRule, ProviderAccess, ProviderReadiness, UpstreamGrant } from "../../shared/contracts";

export type {
  AccessPolicy,
  AccessRole,
  AccessUser,
  AdminBootstrapResponse,
  AdminOverview,
  AdminTenantSummary,
  AdminUsageRow,
  AssignmentRule,
  BudgetStatus,
  CatalogOffer,
  ClientCatalog,
  ClientCatalogModel,
  ContentRetention,
  EntitlementsResponse,
  FusionConfig,
  FusionReadiness,
  PolicyBinding,
  PrincipalUsage,
  ProviderAccess,
  ProviderConnection,
  ProviderReadiness,
  ProviderResponse,
  ProviderRow,
  ProviderUsageSummary,
  ProxyCredential,
  RetainedRequestContent,
  RouteCatalog,
  SessionResponse,
  UpstreamGrant,
  UsageAuditEvent,
  UsageDailySummary,
  UsageSnapshot,
  UsageSummary,
} from "../../shared/contracts";

export type View = "my-usage" | "home" | "catalog" | "playground" | "policies" | "users" | "usage" | "subscriptions";
export type Theme = "light" | "dark";
export type RefreshOptions = { background?: boolean };
export type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;
export type BrandIcon = { label?: string; title?: string; viewBox?: string; body?: string };

export interface ServiceItem {
  id: string;
  name: string;
  provider: string;
  kind: string;
  category: string;
  capabilities: string[];
  surfaces: string[];
  route: string;
  routeCount: number;
  models: number;
  modelIds: string[];
  offers?: import("./catalog-offers").CatalogTarget[];
  publicListing?: boolean;
  access?: ProviderAccess;
  readiness?: ProviderReadiness;
  brandIcon?: BrandIcon;
}

export type OutcomeTone = "active" | "revoked" | "neutral";
export interface ServiceOutcome { label: string; detail: string; tone: OutcomeTone; playable: boolean; blocked: boolean }

export interface PolicyForm {
  policyId: string;
  tokenRole: string;
  tenantId: string;
  enabled: boolean;
  monthlyBudgetMicros: string;
  dailyBudgetMicros: string;
  weeklyBudgetMicros: string;
  budgetMode: "reserve" | "soft";
  serviceTierAllowed: string;
  serviceTierModels: string;
  limitHint: string;
  requestCostDollars: string;
  requestCostsDollars: string;
  budgetScope: NonNullable<AccessPolicy["budgetScope"]>;
  providers: string[];
  allProviders: boolean;
  models: string;
  allModels: boolean;
  poolStatus: "hidden" | "visible";
  retainRequestContent: boolean;
  grantStrategy: AccessPolicy["grantRouting"]["strategy"];
  grantStickiness: AccessPolicy["grantRouting"]["stickiness"];
  grantFailover: boolean;
  grantEnvironmentFallback: boolean;
  grantIncludedQuotaReservePercent: string;
  grantStaleState: AccessPolicy["grantRouting"]["staleState"];
  grantStaleAfterSeconds: string;
  grantSwitchAtUsedPercent: string;
  grantHysteresisPercent: string;
  eligibleGrants: string;
}

export interface AccessForm { email: string; tenantId: string; enabled: boolean; groups: string; policyIds: string[]; contentRetentionDisabled: boolean }
export interface CredentialForm { credentialId: string; policyId: string; principalId: string; expiresAt: string; fast: boolean; ultrafast: boolean }
export interface BindingForm { policyId: string; principalType: "user" | "group"; principalId: string; enabled: boolean; priority: string }
export interface UpstreamGrantForm { scope: "policies" | "tenants"; scopeId: string; tokenRef: string; kind: UpstreamGrant["kind"]; provider: string; label: string; enabled: boolean; priority: string; weight: string; credential: string; credentialBundle: string; accessToken: string; refreshToken: string; accountId: string; expiresAt: string; keepWarm: boolean }
export interface AssignmentRuleForm { ruleId: string; enabled: boolean; kind: AssignmentRule["kind"]; subject: string; groups: string; policyIds: string[]; priority: string; revokeOnLoss: boolean; provenance: string }
export type AccessTab = "policies" | "credentials" | "bindings" | "upstream" | "assignments" | "fusion";

export interface PlaygroundForm {
  mode: "model" | "service";
  model: string;
  endpoint: "/v1/chat/completions" | "/v1/responses";
  serviceRoute: string;
  serviceMethod: string;
  servicePath: string;
  servicePayload: string;
  system: string;
  prompt: string;
  maxTokens: string;
  temperature: string;
}

export interface PlaygroundTurn { id: string; mode: PlaygroundForm["mode"]; prompt: string; response: string; rawResponse: string; request: string; provider: string; model: string; endpoint: string; status: number | null; durationMs: number; retention: string; error?: string }
export interface PlaygroundHttpResponse { ok: boolean; raw: string; status: number; statusText: string; contentType: string; retention: string }
