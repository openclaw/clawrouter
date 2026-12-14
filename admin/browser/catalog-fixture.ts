import type { ClientCatalog } from "../../shared/contracts";
import type { ProviderAccess, RouteCatalog } from "../src/ui-types";

export function fixtureCatalog(principalId: string, policyId = "test_policy"): ClientCatalog {
  const offer = { transport: "http" as const, policyId, policyGeneration: "fixture-generation", eligible: true, affordability: "request-dependent" as const };
  return {
    version: "clawrouter.client-catalog.v1", observedAt: "2026-07-06T12:00:00.000Z",
    scope: { authType: "access", credentialId: null, principalId },
    providers: ["test-model", "test-service"].map((id) => ({
      id, displayName: id, allowed: true, executable: true, openaiCompatible: id === "test-model", nativeBaseUrl: null, policies: [policyId], connectionTypes: [], routes: [],
      readiness: { id, displayName: id, class: "test", serviceKind: "model_provider", requiredConfig: [], optionalConfig: [], missingConfig: [], configPresent: true, oauthGrantRequired: false, oauthGrantCount: 0, upstreamGrantCount: 0, openaiCompatible: id === "test-model", manifestRoutes: 1, modelCount: id === "test-model" ? 3 : 0, executable: true, status: "configured", reasons: [] },
      models: id === "test-model" ? [
        { id: "test-model/example", upstream: "example", capabilities: ["llm.chat"], pricing_ref: null, pricing: null },
        { id: "test-model/reasoning", upstream: "reasoning", capabilities: ["llm.responses"], pricing_ref: null, pricing: null, requestParameters: { responses: { sources: [], checkedAt: "2026-07-06", temperature: "unsupported" } } },
        { id: "test-model/embedding", upstream: "embedding", capabilities: ["llm.embeddings"], pricing_ref: null, pricing: null },
      ] : [],
      offers: id === "test-model" ? [
        { ...offer, endpoint: "chat_completions", modelId: "test-model/example", routeKind: "unified", route: "/v1/playground/v1/chat/completions" },
        { ...offer, endpoint: "responses", modelId: "test-model/reasoning", routeKind: "unified", route: "/v1/playground/v1/responses" },
        { ...offer, endpoint: "embeddings", modelId: "test-model/embedding", routeKind: "playground", route: "/v1/playground/proxy/test-model/embeddings" },
        { ...offer, endpoint: "embeddings", modelId: null, routeKind: "playground", route: "/v1/playground/proxy/test-model/embeddings" },
      ] : [{ ...offer, endpoint: "search", modelId: null, routeKind: "playground", route: "/v1/playground/proxy/test-service/search" }],
    })),
  };
}

export function embeddingCatalog(principalId: string): ClientCatalog {
  const catalog = fixtureCatalog(principalId);
  const provider = catalog.providers[0];
  catalog.providers = [
    { id: "openai", modelId: "openai/text-embedding-3-large", upstream: "text-embedding-3-large" },
    { id: "azure-openai", modelId: "azure-openai/deployment", upstream: "${deployment}" },
  ].map(({ id, modelId, upstream }) => ({
    ...provider, id, displayName: id, readiness: { ...provider.readiness, id, displayName: id },
    models: [{ id: modelId, upstream, capabilities: ["llm.embeddings"], pricing_ref: null, pricing: null }],
    offers: [
      { ...provider.offers[0], endpoint: "embeddings", modelId, route: "/v1/playground/v1/embeddings" },
      { ...provider.offers[0], endpoint: "embeddings", modelId, routeKind: "playground", route: `/v1/playground/proxy/${id}/embeddings` },
    ],
  }));
  return catalog;
}

/** This test adapter is only for fixtures with a deliberately granted model or
 * service. Missing catalog, empty policy and unknown access supply their own
 * responses so they cannot acquire an offer through this adapter. */
export function personalFixtureCatalog(principalId: string, providers: ProviderAccess[], routes: RouteCatalog): ClientCatalog {
  return {
    version: "clawrouter.client-catalog.v1", observedAt: "2026-11-01T00:00:00Z",
    scope: { authType: "access", credentialId: null, principalId },
    providers: providers.filter(provider => provider.allowed && provider.policies.length).map(provider => {
      const models = (routes.openaiCompatible.find(row => row.provider === provider.provider)?.models ?? []).map(model => ({
        ...model, upstream: model.id, pricing_ref: null, pricing: null,
      }));
      const grant = { transport: "http" as const, policyId: provider.policies[0], policyGeneration: "fixture-v1", eligible: provider.readiness.executable,
        affordability: provider.readiness.executable ? "request-dependent" as const : "exact-blocked" as const };
      const conversation = models.flatMap(model => (model.endpoints ?? []).map(path =>
        ({ ...grant, endpoint: path.slice("/v1/".length).replaceAll("/", "_"), modelId: model.id, routeKind: "unified" as const, route: "/v1/playground" + path })));
      const services = routes.manifestProxy.filter(route => route.provider === provider.provider).flatMap(route => {
        const ids = route.models?.length ? route.models.map(model => model.id) : [null];
        for (const model of route.models ?? []) if (!models.some(existing => existing.id === model.id)) models.push({
          ...model, endpoints: [], upstream: model.id, pricing_ref: null, pricing: null,
        });
        return ids.map(modelId => ({ ...grant, endpoint: route.endpoint, modelId, routeKind: "playground" as const, route: route.route.replace("/v1/", "/v1/playground/") }));
      });
      return { id: provider.provider, displayName: provider.displayName, allowed: true, executable: provider.readiness.executable,
        openaiCompatible: provider.readiness.openaiCompatible, nativeBaseUrl: null, policies: provider.policies, readiness: provider.readiness,
        connectionTypes: [], routes: [], models, offers: [...conversation, ...services] };
    }),
  };
}

/** Include the same personal projection on a successful synthetic session. */
export function addFixtureSessionCatalog(responses: Record<string, unknown>) {
  const session = responses["/v1/session"] as { email: string; entitlements: { providers: ProviderAccess[]; catalog?: ClientCatalog } };
  session.entitlements.catalog = personalFixtureCatalog(session.email, session.entitlements.providers, responses["/v1/routes"] as RouteCatalog);
  return session.entitlements.catalog;
}

export async function chooseFixtureOffer(page: import("@playwright/test").Page, provider: string, operation: string, model = "Custom JSON request") {
  await page.getByRole("combobox", { name: "Provider", exact: true }).selectOption(provider);
  await page.getByRole("combobox", { name: "Operation", exact: true }).selectOption({ label: operation });
  await page.getByRole("combobox", { name: "Model or request", exact: true }).selectOption({ label: model });
}
