import { useMemo, useState } from "react";
import { accessMap, readinessMap } from "../domain";
import { browserCatalog, catalogTargets } from "../catalog-offers";
import { demoClientCatalog } from "../demo-data";
import { demo, emptyRoutes } from "../ui-config";
import { catalogModels, serviceItems } from "../ui-helpers";
import type { EntitlementsResponse, ProviderReadiness, ProviderRow, RouteCatalog, ServiceItem } from "../ui-types";

export function useCatalog(allowDemo: boolean, principalId: string | null | undefined) {
  const [providers, setProviders] = useState<ProviderRow[]>(allowDemo ? demo.providers : []);
  const [routes, setRoutes] = useState<RouteCatalog>(allowDemo ? demo.routes : emptyRoutes);
  const [entitlementSnapshot, setEntitlements] = useState<EntitlementsResponse | null>(allowDemo ? demo.entitlements : null);
  const [providerReadiness, setProviderReadiness] = useState<Record<string, ProviderReadiness>>(
    allowDemo ? readinessMap(demo.entitlements.providers.map((item) => item.readiness)) : {},
  );
  // A demo connection edit is local: project only the changed connection into its
  // existing policy row. Live personal readiness always comes from the session.
  const demoReadiness = allowDemo ? providerReadiness : null;
  const entitlements = useMemo(() => {
    if (!demoReadiness || !entitlementSnapshot) return entitlementSnapshot;
    const providers = entitlementSnapshot.providers.map((access) => {
      const readiness = demoReadiness[access.provider];
      return readiness && readiness.connectionEnabled !== access.readiness.connectionEnabled ? { ...access, readiness } : access;
    });
    if (providers.every((access, index) => access === entitlementSnapshot.providers[index])) return entitlementSnapshot;
    return { ...entitlementSnapshot, providers, catalog: demoClientCatalog(entitlementSnapshot.session.email!, providers) };
  }, [demoReadiness, entitlementSnapshot]);
  const [inventoryMode, setInventoryMode] = useState(false);
  const [available, setAvailable] = useState(allowDemo);
  const currentCatalog = useMemo(() => browserCatalog(entitlements?.catalog, principalId), [entitlements, principalId]);
  const targets = useMemo(() => catalogTargets(available ? currentCatalog : null, routes), [available, currentCatalog, routes]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const accessByProvider = useMemo(() => accessMap(entitlements), [entitlements]);
  const inventory = useMemo(
    () => serviceItems(providers, routes, providerReadiness, accessByProvider),
    [accessByProvider, providerReadiness, providers, routes],
  );
  const models = useMemo(() => {
    const catalog = catalogModels(routes);
    const fusion = accessByProvider.get("clawrouter");
    return fusion?.allowed && fusion.readiness.executable
      ? [{ id: "clawrouter/fusion", provider: "clawrouter", capabilities: ["llm.chat"] }, ...catalog]
      : catalog;
  }, [accessByProvider, routes]);
  const serviceRoutes = routes.manifestProxy;
  const services = useMemo<ServiceItem[]>(() => (currentCatalog?.providers ?? []).map((provider) => {
    const inventoryItem = inventory.find(item => item.provider === provider.id);
    const offers = targets.filter((target) => target.provider === provider.id);
    const modelIds = [...new Set(provider.offers.flatMap(offer => offer.routeKind === "unified" && offer.modelId ? [offer.modelId] : []))];
    const manifestSearchModelIds = [...new Set([
      ...(inventoryItem?.manifestSearchModelIds ?? []),
      ...provider.offers.flatMap(offer => offer.routeKind === "playground" && offer.modelId ? [offer.modelId] : []),
    ])];
    const paths = [...new Set(provider.offers.map((offer) => offer.route))];
    const publishedRoutes = [...new Set(provider.offers.map(offer => offer.route.replace(/^\/v1\/playground/, offer.routeKind === "playground" ? "/v1" : "")))];
    return {
      id: inventoryItem?.id ?? provider.id, provider: provider.id, name: provider.displayName,
      kind: provider.readiness.serviceKind, category: provider.readiness.class,
      capabilities: [...new Set(provider.models.flatMap((model) => model.capabilities))],
      surfaces: [...new Set([...provider.offers.map(offer => offer.transport), ...publishedRoutes])], route: publishedRoutes.join(", "), routeCount: paths.length,
      models: new Set([...modelIds, ...manifestSearchModelIds]).size, modelIds, manifestSearchModelIds, readiness: provider.readiness,
      access: { provider: provider.id, displayName: provider.displayName, serviceKind: provider.readiness.serviceKind, allowed: provider.allowed, policies: provider.policies, readiness: provider.readiness },
      offers: available ? offers : undefined, brandIcon: inventoryItem?.brandIcon,
    };
  }), [currentCatalog, inventory, targets, available]);
  const catalogNotice = !available || !currentCatalog ? "Catalog unavailable. Refresh to check current operation availability; previous service details may be out of date."
    : !services.length ? "No configured services are assigned to this identity. Ask an administrator to connect a provider and assign a policy."
    : !targets.some((target) => !target.blocker) ? "No browser operations are available. Inspect a service for its current reason." : "";

  function setEntitlementsWithReadiness(next: EntitlementsResponse | null) {
    setEntitlements(next);
    setAvailable(next !== null);
    if (next) setProviderReadiness(readinessMap(next.providers.map((item) => item.readiness)));
  }

  function mergeReadiness(readiness: ProviderReadiness[]) {
    setProviderReadiness((current) => ({ ...current, ...readinessMap(readiness) }));
  }

  return {
    providers,
    setProviders,
    routes,
    setRoutes,
    entitlements,
    setEntitlements: setEntitlementsWithReadiness,
    providerReadiness,
    setProviderReadiness,
    mergeReadiness,
    accessByProvider,
    services, inventory, inventoryMode, setInventoryMode, targets, catalogNotice,
    entitlementsAvailable: available && entitlements !== null,
    catalogAvailable: available && currentCatalog !== null, markUnavailable: () => setAvailable(false),
    models,
    serviceRoutes,
    query,
    setQuery,
    kind,
    setKind,
    selectedServiceId,
    setSelectedServiceId,
  };
}
