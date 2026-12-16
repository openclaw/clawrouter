import { usePersonalUsage, useUsageReport } from "./hooks/use-personal-usage";
import { useSubscriptions } from "./hooks/use-subscriptions";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, readinessMap } from "./domain";
import { useAccessAdmin } from "./hooks/use-access-admin";
import { browserCatalog } from "./catalog-offers";
import { useCatalog } from "./hooks/use-catalog";
import { usePlayground } from "./hooks/use-playground";
import type { useSession } from "./hooks/use-session";
import { useUsage } from "./hooks/use-usage";
import { useSelfServiceKeys } from "./hooks/use-self-service-keys";
import type { CredentialOperations } from "./hooks/use-credential-operations";
import type { ConsoleRequest } from "./dashboard-fetch";
import type { CapturedSessionScope } from "./session-scope";
import { installAutoRefresh } from "./auto-refresh";
import { demo } from "./ui-config";
import { demoReadiness, projectUserDemo } from "./demo-data";
import { oauthCallbackStatus, settled, usagePolicyId } from "./ui-helpers";
import type {
  AdminBootstrapResponse,
  AdminUsageRow,
  EntitlementsResponse,
  ProviderReadiness,
  ProviderResponse,
  RefreshOptions,
  RouteCatalog,
  SessionResponse,
  UsageSnapshot,
} from "./ui-types";

type ManualRetry = { quota?: Promise<void> };

function quotaLocations(rows: AdminUsageRow[]) {
  return rows.filter(row => row.enabled).map(row => [row.tenantId ?? "default", usagePolicyId(row)]).sort();
}

export function useConsoleController({ session, credentialOwner, request, scope, verifySession }: {
  session: ReturnType<typeof useSession> & { setValue: (value: SessionResponse) => void };
  credentialOwner: CredentialOperations;
  request: ConsoleRequest;
  scope: CapturedSessionScope;
  verifySession: () => Promise<SessionResponse | null>;
}) {
  const catalog = useCatalog(session.demoMode, session.value.email);
  // Gateway coverage has one live authority: /v1/admin/bootstrap, not session entitlements.
  const [gatewayReadiness, setGatewayReadiness] = useState<Record<string, ProviderReadiness>>(() =>
    session.demoMode && session.value.role === "admin" ? readinessMap(demo.providers.map((provider) => demoReadiness(provider, demo.routes))) : {},
  );
  const usage = useUsage(session.demoMode && session.value.role === "admin", request);
  // Independent report instance and caches: the selected user is never the actor.
  const adminUsage = useUsageReport({ request, scope, active: session.view === "usage" && session.value.role === "admin", full: true }, "admin");
  const memberQuotaRead = useRef<{ generation: number; controller?: AbortController }>({ generation: 0 });
  useEffect(() => () => memberQuotaRead.current.controller?.abort(), []);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const backgroundPhase = useRef<"session" | "metadata" | "refocus" | null>(null);
  const manualRetry = useRef<ManualRetry | null>(null);
  const [retryPending, setRetryPending] = useState(false);
  const catalogLoadedRef = useRef(false);
  // Older Workers ignore the access projection and already supplied the full
  // response. Otherwise reverify scope as we load details alongside static data.
  const initialSession = useRef<SessionResponse | null>(session.value.accessView ? null : session.value);
  const refreshRef = useRef<(options?: RefreshOptions) => Promise<void>>(async () => undefined);
  const refreshCurrent = useCallback(() => refreshRef.current(), []);
  const refreshMetadataAfterMutation = useCallback(async (ownsScope: () => boolean) => {
    // The current read may predate the mutation and fail its resource hydration fence.
    await refreshPromiseRef.current;
    if (ownsScope()) await refreshRef.current({ background: true });
  }, []);
  const selfServiceKeys = useSelfServiceKeys(credentialOwner);
  const access = useAccessAdmin({
    credentialOwner,
    request,
    isCurrent: scope.isCurrent,
    gatewayOrigin: session.gatewayOrigin,
    session: session.value,
    demoMode: session.demoMode,
    providers: catalog.providers,
    routes: catalog.routes,
    setStatus: session.setStatus,
    setProviderReadiness: (update) => {
      catalog.setProviderReadiness(update);
      if (session.demoMode) setGatewayReadiness(update);
    },
    refresh: refreshCurrent,
    refreshUpstreamMetadata: refreshMetadataAfterMutation,
    refreshPolicyMetadata: async () => {
      if (!scope.isCurrent()) return;
      // Retire pre-commit ledger reads before waiting for metadata already in flight.
      usage.invalidate();
      await refreshMetadataAfterMutation(scope.isCurrent);
    },
    syncDemoAdmin: usage.syncDemoAdmin,
  });
  const [adminLocations, setAdminLocations] = useState<string[][]>();
  const [adminGrants, setAdminGrants] = useState<Awaited<ReturnType<typeof readPersonalPolicies>>>();
  const personalActive = session.view === "my-usage" || (session.view === "home" && session.value.role !== "admin");
  function personalPolicyScope() {
    if (!personalActive) return;
    const held = (session.value.entitlements?.policies ?? catalog.entitlements?.policies)?.map(policy => policy.policyId).sort();
    if (session.value.role === "admin") {
      const granted = new Set(adminGrants?.ids ?? held);
      const locations = adminLocations?.filter(([, id]) => granted.has(id));
      const confirmed = adminGrants !== undefined && locations?.length === granted.size
        && (!held || (held.length === granted.size && held.every(id => granted.has(id))))
        && (!adminGrants.quota || JSON.stringify(adminGrants.quota) === JSON.stringify(locations));
      return {key: JSON.stringify([held, adminGrants, locations]), confirmed};
    }
    const locations = usage.loaded && !usage.error
      ? quotaLocations(usage.rows)
      : !usage.error && held?.length === 0 ? [] : undefined;
    const granted = new Set(held);
    const confirmed = locations !== undefined && (!held || (locations.length === granted.size && locations.every(([, id]) => granted.has(id))));
    return {key: JSON.stringify([held, locations]), confirmed};
  }
  const personalUsage = usePersonalUsage({ request, scope, policyScope: personalPolicyScope(), active: personalActive, full: session.view === "my-usage" });
  const subscriptions = useSubscriptions({ request, isCurrent: scope.isCurrent, gatewayOrigin: session.gatewayOrigin,
    active: session.view === "subscriptions" && session.value.role === "admin", demoMode: session.demoMode,
    policies: access.policies.items, grants: access.upstream.items });
  credentialOwner.observePresentation(session.view === "home" ? "personal" : session.view === "policies" && session.accessTab === "credentials" && session.value.role === "admin" ? "admin" : null);
  const playground = usePlayground({
    gatewayOrigin: session.gatewayOrigin,
    demoMode: session.demoMode,
    setStatus: session.setStatus,
    targets: catalog.targets,
    catalogAvailable: catalog.catalogAvailable,
    catalogNotice: catalog.catalogNotice,
    models: catalog.models,
    serviceRoutes: catalog.serviceRoutes,
    accessByProvider: catalog.accessByProvider,
    providerReadiness: catalog.providerReadiness,
  });
  const busyRef = useRef(session.busy);
  busyRef.current = session.busy;

  useEffect(() => {
    if (session.demoMode) {
      if (session.value.role === "user") loadUserDemo();
      else loadAdminDemo();
      return;
    }
    void refresh();
  }, []);

  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    if (session.demoMode) return;
    return installAutoRefresh(event => {
      if (busyRef.current || manualRetry.current) return;
      if (event?.type === "focus" && backgroundPhase.current === "metadata") backgroundPhase.current = "refocus";
      if (!refreshPromiseRef.current) void refreshRef.current({ background: true });
    });
  }, [session.demoMode]);

  useEffect(() => {
    const onPopState = () => { credentialOwner.invalidatePresentation(); session.syncViewFromPath(); };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [session.setView]);

  useEffect(() => {
    session.enforceRoleView();
  }, [session.value.authenticated, session.value.role, session.view]);

  useEffect(() => {
    if ((session.view === "home" || session.view === "usage") && session.value.role === "admin" && access.loaded && !session.demoMode && (!usage.loaded || usage.stale) && !usage.error) {
      void usage.refreshLedger(session.gatewayOrigin);
    }
  }, [access.loaded, session.demoMode, session.value.role, session.view, usage.loaded, usage.stale, usage.error, usage.revision]);

  async function retryRefresh() {
    if (manualRetry.current || !scope.isCurrent()) return;
    const retry: ManualRetry = {};
    manualRetry.current = retry;
    setRetryPending(true);
    try {
      await refresh(); // Includes the foreground read queued behind an automatic read.
      await retry.quota;
    } finally {
      manualRetry.current = null;
      if (scope.isCurrent()) setRetryPending(false);
    }
  }

  function refresh(options: RefreshOptions = {}): Promise<void> {
    if (!scope.isCurrent()) return Promise.resolve();
    if (refreshPromiseRef.current) {
      if (!options.background && backgroundPhase.current) return refreshPromiseRef.current.then(() => refresh(options));
      return refreshPromiseRef.current;
    }
    backgroundPhase.current = options.background ? "session" : null;
    const operation = refreshData(options).finally(() => {
      if (refreshPromiseRef.current === operation) {
        const refocus = backgroundPhase.current === "refocus";
        refreshPromiseRef.current = null;
        backgroundPhase.current = null;
        if (refocus && scope.isCurrent() && !busyRef.current && !manualRetry.current && !document.hidden) {
          void refreshRef.current({ background: true });
        }
      }
    });
    refreshPromiseRef.current = operation;
    return operation;
  }

  async function refreshData({ background = false }: RefreshOptions) {
    const publishStatus = background ? null : session.captureStatusPublisher();
    if (!session.demoMode && session.value.role === "admin") setGatewayReadiness({});
    if (!background) {
      session.setRefreshing(true);
      access.setLoaded(false);
    }
    // Invalidate before reads begin so later navigation keeps its new ledger read.
    if (!background || (session.view !== "home" && session.view !== "usage" && !usage.error)) usage.invalidate();
    const failUsageRefresh = usage.captureRefreshFailure();
    const keySnapshot = credentialOwner.captureHydration();
    const accessSnapshot = session.value.role === "admin" ? access.captureHydration() : null;
    let catalogVerified = false;
    try {
      const staticCatalog = catalogLoadedRef.current
        ? Promise.resolve({ providerData: { providers: catalog.providers }, routeData: catalog.routes })
        : Promise.all([
          request<ProviderResponse>(session.gatewayOrigin, "/v1/providers"),
          request<RouteCatalog>(session.gatewayOrigin, "/v1/routes"),
      ]).then(([providerData, routeData]) => ({ providerData, routeData }));
      const sessionRead = initialSession.current ? Promise.resolve(initialSession.current) : verifySession();
      initialSession.current = null;
      const [sessionData, { providerData, routeData }] = await Promise.all([
        sessionRead,
        staticCatalog,
      ]);
      if (!sessionData || !scope.isCurrent()) return;
      if (background) backgroundPhase.current = "metadata";
      catalog.setProviders(providerData.providers);
      catalog.setRoutes(routeData);
      catalogLoadedRef.current = true;
      let warnings = sessionData.entitlementsError ? [`entitlements unavailable: ${sessionData.entitlementsError}`] : [];
      const sessionEntitlements: EntitlementsResponse | null = sessionData.entitlements
        ? {
          session: sessionData,
          providers: sessionData.entitlements.providers,
          catalog: sessionData.entitlements.catalog,
          policies: sessionData.entitlements.policies,
          contentRetention: sessionData.contentRetention ?? { enabled: false, retentionDays: 30, policyEnabled: false, userExempt: false },
        }
        : null;
      if (sessionEntitlements) catalog.setEntitlements(sessionEntitlements);
      else {
        const entitlementResult = await settled(() => request<EntitlementsResponse>(session.gatewayOrigin, "/v1/entitlements"));
        if (!scope.isCurrent()) return;
        if (entitlementResult.ok) catalog.setEntitlements(entitlementResult.value);
        else {
          catalog.setEntitlements(null);
          warnings = [...warnings, `entitlements unavailable: ${entitlementResult.error}`];
        }
      }
      catalogVerified = true;
      // Entitlement waits cannot adopt a credential scope invalidated by another read.
      if (!scope.isCurrent()) return;
      const result = sessionData.role === "admin" && accessSnapshot
        ? await loadAdminData(sessionData, providerData, background, warnings, keySnapshot, accessSnapshot)
        : await loadUserData(sessionData, warnings, keySnapshot, background ? null : manualRetry.current);
      if (!scope.isCurrent()) return;
      session.setRefreshError(result.warnings.join("; "));
      if (result.complete) session.setLastUpdatedAt(Date.now());
      publishStatus?.(oauthCallbackStatus() ?? "connected");
    } catch (caught) {
      if (!scope.isCurrent()) return;
      if (session.value.role === "admin") setAdminLocations(undefined);
      if (!catalogVerified) catalog.markUnavailable();
      const message = errorMessage(caught);
      if (!catalogVerified) credentialOwner.reportPersonal(keySnapshot, null, null);
      // Refresh health is separate from the mutation result that the caller reports.
      session.setRefreshError(`Console data refresh failed: ${message}`);
      failUsageRefresh(`Usage was not refreshed: ${message}`);
    } finally {
      if (!background) session.setRefreshing(false);
    }
  }

  function readPersonalCredentials() {
    return settled(() => request<{ credentials: AdminBootstrapResponse["credentials"] }>(session.gatewayOrigin, "/v1/session/credentials?activity=1"));
  }

  function readQuota(signal?: AbortSignal) {
    return request<{ policies: AdminUsageRow[]; usage: UsageSnapshot }>(session.gatewayOrigin, "/v1/session/usage?budgets_only=true", { signal });
  }

  async function readPersonalPolicies({ entitlements, entitlementsError, email }: SessionResponse) {
    // Admin key creation only needs held policy IDs. The full session projects the
    // same enabled bindings; older or incomplete projections still need the read.
    if (!entitlementsError && Array.isArray(entitlements?.policies)
      && entitlements.policies.every(policy => typeof policy?.policyId === "string" && policy.policyId.length > 0)
      && browserCatalog(entitlements.catalog, email)) {
      return {ids: entitlements.policies.map(policy => policy.policyId).sort(), quota: undefined};
    }
    const quota = quotaLocations((await readQuota()).policies);
    return {ids: quota.map(([, id]) => id), quota};
  }

  async function loadAdminData(sessionData: SessionResponse, providerData: ProviderResponse, background: boolean, initialWarnings: string[], keySnapshot: number, accessSnapshot: ReturnType<typeof access.captureHydration>) {
    let warnings = initialWarnings;
    // Publish each verdict as it arrives: a lost policy cannot wait for the key
    // list. Bootstrap can fail first, retiring publication but not auth checks.
    const operation = refreshPromiseRef.current;
    const ownsRead = () => scope.isCurrent() && refreshPromiseRef.current === operation;
    let pendingKeys = true, pendingPolicies = true;
    const [data, personalPolicies, sessionCredentialsResult] = await Promise.all([
      request<AdminBootstrapResponse>(session.gatewayOrigin, "/v1/admin/bootstrap").then(data => {
        if (ownsRead()) setAdminLocations(data.policies.filter(policy => policy.enabled)
          .map(policy => [policy.tenantId ?? "default", policy.policyId]).sort());
        return data;
      }).catch(error => {
        // A rejected bootstrap retires the operation before pending reads can publish.
        if (ownsRead()) credentialOwner.reportPersonal(keySnapshot, pendingKeys ? null : undefined, pendingPolicies ? null : undefined);
        throw error;
      }),
      settled(() => readPersonalPolicies(sessionData)).then(result => {
        pendingPolicies = false;
        if (ownsRead()) {
          setAdminGrants(result.ok ? result.value : undefined);
          credentialOwner.reportPersonal(keySnapshot, undefined, result.ok ? result.value.ids : null);
        }
        return result;
      }),
      readPersonalCredentials().then(result => {
        pendingKeys = false;
        if (ownsRead()) credentialOwner.reportPersonal(keySnapshot, result.ok ? result.value.credentials : null);
        return result;
      }),
    ]);
    if (!ownsRead()) return { warnings, complete: false };
    access.hydrateAdmin(data, background, sessionData, providerData.providers, keySnapshot, accessSnapshot);
    setGatewayReadiness(readinessMap(data.providers));
    catalog.mergeReadiness(data.providers);
    usage.setAdminOverview(data.overview);
    usage.setTenantSummaries(data.tenants);
    if (!sessionCredentialsResult.ok) warnings = [...warnings, "personal credentials unavailable"];
    if (!personalPolicies.ok) warnings = [...warnings, "personal policies unavailable"];
    const includeUsage = session.view === "home" || session.view === "usage" || Boolean(usage.error);
    const usageFresh = includeUsage ? await usage.refreshLedger(session.gatewayOrigin) : true;
    return { warnings, complete: !warnings.length && usageFresh };
  }

  async function loadUserData(sessionData: SessionResponse, initialWarnings: string[], keySnapshot: number, retry: ManualRetry | null) {
    let warnings = initialWarnings;
    // Budget-only metadata explicitly skips legacy usage snapshot scans. It cannot
    // gate personal reports, navigation, credential metadata or member refresh completion.
    memberQuotaRead.current.controller?.abort();
    const controller = new AbortController();
    const generation = memberQuotaRead.current.generation + 1;
    memberQuotaRead.current = { generation, controller };
    const ownsQuota = () => scope.isCurrent() && memberQuotaRead.current.generation === generation;
    const quotaRead = settled(() => readQuota(controller.signal)).then(result => {
      if (ownsQuota()) {
        if (result.ok) usage.hydrate(result.value.policies, result.value.usage);
        else usage.fail("Quota status unavailable: " + result.error);
      }
      return result;
    });
    const credentialResult = await readPersonalCredentials();
    if (!scope.isCurrent()) return { warnings, complete: false };
    const inlinePolicies = sessionData.entitlements?.policies?.map(policy => policy.policyId);
    credentialOwner.reportPersonal(keySnapshot, credentialResult.ok ? credentialResult.value.credentials : null, inlinePolicies);
    if (!credentialResult.ok) warnings = [...warnings, "personal credentials unavailable: " + credentialResult.error];
    const quotaPublished = quotaRead.then(result => {
      if (!ownsQuota()) return;
      if (result.ok) credentialOwner.reportPersonal(keySnapshot, undefined, result.value.policies.filter(policy => policy.enabled).map(usagePolicyId));
      else if (!inlinePolicies) credentialOwner.reportPersonal(keySnapshot, undefined, null);
    });
    // Only a manual retry waiting for quota/policy recovery owns this extra wait.
    // Keep metadata, navigation and ordinary background refresh independent of it.
    if (retry && (!inlinePolicies || usage.error)) retry.quota = quotaPublished;
    return { warnings, complete: !warnings.length };
  }

  function loadAdminDemo() {
    access.hydrateDemo();
    credentialOwner.hydrate("personal", demo.credentials.filter((credential) => credential.principalId === demo.session.email), credentialOwner.captureHydration(), demo.keys.filter((policy) => policy.enabled).map((policy) => policy.policyId));
    session.setRefreshError("");
    session.setLastUpdatedAt(Date.now());
    session.setStatus("local demo data loaded");
  }

  function loadUserDemo() {
    const user = demo.users.find((candidate) => candidate.email === "research@example.com") ?? demo.users.find((candidate) => candidate.role === "user")!;
    const personal = projectUserDemo(demo, user);
    session.setValue(personal.entitlements.session);
    catalog.setEntitlements(personal.entitlements);
    usage.hydrate(personal.usageRows, personal.usage);
    credentialOwner.hydrate("personal", personal.credentials, credentialOwner.captureHydration(), personal.policyIds);
    session.setRefreshError("");
    session.setLastUpdatedAt(Date.now());
    session.setStatus("local user demo loaded");
  }

  function navigateTo(...args: Parameters<typeof session.navigateTo>) {
    if (args[0] !== session.view || (args[0] === "policies" && args[1]?.resource && args[1].resource !== session.accessTab)) credentialOwner.invalidatePresentation();
    session.navigateTo(...args);
  }

  return { session: { ...session, navigateTo }, catalog: { ...catalog, gatewayReadiness }, access, usage, personalUsage, adminUsage, subscriptions, selfServiceKeys, credentialOwner, playground, request, retryRefresh, retryPending, refreshMetadataAfterMutation };
}

export type ConsoleController = ReturnType<typeof useConsoleController>;
