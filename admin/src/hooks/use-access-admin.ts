import { useState } from "react";
import { demo } from "../ui-config";
import type { AccessPolicy, AdminBootstrapResponse, ProviderReadiness, ProviderRow, ProxyCredential, RouteCatalog, SessionResponse } from "../ui-types";
import { useAssignmentAdmin } from "./access/use-assignment-admin";
import { useConnectionAdmin } from "./access/use-connection-admin";
import { useCredentialAdmin } from "./access/use-credential-admin";
import type { CredentialOperations } from "./use-credential-operations";
import type { ConsoleRequest } from "../dashboard-fetch";
import { useFusionAdmin } from "./access/use-fusion-admin";
import { usePolicyAdmin } from "./access/use-policy-admin";
import { usePrincipalAdmin } from "./access/use-principal-admin";
import { useUpstreamAdmin } from "./access/use-upstream-admin";

interface Dependencies {
  credentialOwner: CredentialOperations;
  request: ConsoleRequest;
  isCurrent: () => boolean;
  gatewayOrigin: string;
  session: SessionResponse;
  demoMode: boolean;
  providers: ProviderRow[];
  routes: RouteCatalog;
  setStatus: (status: string) => void;
  setProviderReadiness: React.Dispatch<React.SetStateAction<Record<string, ProviderReadiness>>>;
  refresh: () => Promise<void>;
  refreshPolicyMetadata: () => Promise<void>;
  refreshUpstreamMetadata: (ownsOperation: () => boolean) => Promise<void>;
  syncDemoAdmin: (policies: AccessPolicy[], credentials: ProxyCredential[], providers: ProviderRow[], routes: RouteCatalog, syncRows?: boolean) => void;
}

type AdminRecords = Omit<AdminBootstrapResponse, "providers" | "overview" | "tenants">;

export function useAccessAdmin(dependencies: Dependencies) {
  const { credentialOwner, request, isCurrent, gatewayOrigin, session, demoMode, providers, routes, setStatus, setProviderReadiness, refresh, refreshPolicyMetadata, refreshUpstreamMetadata, syncDemoAdmin } = dependencies;
  // A role change remounts the scoped controller. Never seed a member with admin demo records.
  const allowDemo = demoMode && session.role === "admin";
  const [loaded, setLoaded] = useState(allowDemo);
  const [error, setError] = useState("");
  const common = { request, allowDemo, gatewayOrigin, demoMode, setStatus, refresh };
  const policy = usePolicyAdmin({ ...common, session, providers, credentials: credentialOwner.rows.admin, routes, refresh: refreshPolicyMetadata, syncDemoAdmin });
  const policyEditor = { ...common, policies: policy.policies.items, selectedPolicyId: policy.policies.selectedId };
  const credentials = useCredentialAdmin(credentialOwner, policy.policies.items);
  const principal = usePrincipalAdmin({ ...policyEditor, session, setPolicyError: setError });
  const connection = useConnectionAdmin({ ...common, setProviderReadiness });
  const upstream = useUpstreamAdmin({ ...policyEditor, isCurrent, providers, refresh: refreshUpstreamMetadata });
  const assignment = useAssignmentAdmin({ ...common, setError });
  const fusion = useFusionAdmin(policyEditor);

  function captureHydration() {
    return { policy: policy.captureHydration(), upstream: upstream.captureHydration(), fusion: fusion.captureHydration() };
  }

  function hydrateAdmin(records: AdminRecords, background: boolean, sessionData: SessionResponse, providerRows: ProviderRow[], credentialSnapshot: number, snapshot: ReturnType<typeof captureHydration>) {
    policy.hydrate(records.policies, sessionData, snapshot.policy);
    credentialOwner.hydrate("admin", records.credentials, credentialSnapshot);
    connection.hydrate(records.connections);
    const policyId = records.policies.find((item) => item.policyId === policy.policies.selectedId)?.policyId ?? records.policies[0]?.policyId ?? "";
    principal.hydrate(records.users, records.bindings, background, policyId);
    upstream.hydrate(records.grants, policyId, providerRows, snapshot.upstream);
    assignment.hydrate(records.rules, background);
    fusion.hydrate(records.fusion, background, policyId, records.policies.map((item) => item.policyId), snapshot.fusion);
    setLoaded(true);
  }

  function hydrateDemo() {
    hydrateAdmin({ policies: demo.keys, credentials: demo.credentials, connections: demo.connections, users: demo.users, bindings: demo.bindings, grants: demo.upstreamGrants, rules: demo.assignmentRules, fusion: demo.fusion }, false, demo.session, demo.providers, credentialOwner.captureHydration(), captureHydration());
  }

  return {
    loaded,
    setLoaded,
    policies: policy.policies,
    error,
    captureHydration,
    credentials,
    connections: connection.connections,
    bindings: principal.bindings,
    upstream: upstream.upstream,
    assignments: assignment.assignments,
    fusion: fusion.fusion,
    users: principal.users,
    hydrateAdmin,
    hydrateDemo,
  };
}
