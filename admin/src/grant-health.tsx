import { refreshExpiryWarning } from "../../shared/refresh-expiry";
import { warningLabels } from "./grant-expiry";
import { modelEligibility, policyGrants } from "../../shared/subscription-pool";
import type { AccessPolicy, UpstreamGrant } from "./ui-types";

export function degradedPools(policies: AccessPolicy[], grants: UpstreamGrant[]) {
  return policies.filter(policy => policy.enabled).flatMap(policy => {
    const pool = policyGrants(policy, grants).filter(grant => !grant.revokedAt);
    return [...new Set(pool.map(grant => grant.provider))].flatMap(provider => {
      const members = pool.filter(grant => grant.provider === provider);
      const reauth = members.filter(requiresReauthorization);
      const blocked = members.filter(grant => !requiresReauthorization(grant) && !!grant.refreshDiagnosis?.failure && (!grant.usable || localSettlementPending(grant)));
      const models = policy.models?.filter(model => model.startsWith(`${provider}/`));
      // Evaluate actual policy models when restricted; otherwise include each
      // observed family, so scoped exhaustion is not hidden by another family.
      const families = models?.length ? models : [...new Set(["", ...members.flatMap(grant => grant.quotaWindows.flatMap(window => window.models ?? []))])];
      const usable = Math.min(...families.map(model => members.filter(grant => modelEligibility(grant, model, policy) === "eligible").length));
      return reauth.length || blocked.length || (members.length > 1 && usable <= 1) || usable === 0
        ? [{ policyId: policy.policyId, provider, total: members.length, usable, reauth, blocked }]
        : [];
    });
  });
}

export function GrantRefreshHealth({ grant, compact = false }: { grant: UpstreamGrant; compact?: boolean }) {
  const diagnosis = grant.refreshDiagnosis;
  if (!diagnosis && grant.credentialStatus !== "reauth_required" && !grant.hasRefreshToken) return null;
  const failure = diagnosis?.failure;
  const settling = localSettlementPending(grant);
  const status = grant.credentialStatus === "reauth_required" ? "Reauth required"
    : settling ? "Local settlement pending — provider refresh will not be replayed"
    : refreshAtRisk(grant) ? "Refresh at risk — automatic replay stopped"
    : !grant.usable ? "Refresh unavailable" : failure ? "Refresh delayed" : null;
  const lastGood = diagnosis?.lastSuccessfulRefreshAt;
  if (compact) return <p>
    {status}{failure && <> · {failure.oauthError} · <time dateTime={failure.lastFailureAt}>{new Date(failure.lastFailureAt).toLocaleString()}</time></>}
    {lastGood && <> · Last good refresh: <time dateTime={lastGood}>{new Date(lastGood).toLocaleString()}</time></>}
  </p>;
  return <div aria-label="Refresh ownership and health">
    {grant.hasRefreshToken ? <p>Login provenance: {grant.credentialProvenance === "clawrouter_oauth" ? "Minted by ClawRouter OAuth" : "Imported"}.
      {grant.credentialProvenance !== "clawrouter_oauth" ? " Imported refreshable tokens may also be refreshed by another program. Use a fresh dedicated login; never copy an active Claude Code login." : " ClawRouter owns refresh for this dedicated login."}</p> : null}
    <p>{status}
    {failure ? <> — {failure.oauthError} at <time dateTime={failure.lastFailureAt}>{new Date(failure.lastFailureAt).toLocaleString()}</time> · {failure.failureClass}{failure.httpStatus ? ` (HTTP ${failure.httpStatus})` : ""} · {failure.attemptCount} attempt(s)</> : null}
    {status ? " · " : null}{lastGood ? <>Last good refresh: <time dateTime={lastGood}>{new Date(lastGood).toLocaleString()}</time></>
      : status ? "Last good refresh: Unknown" : "No successful refresh recorded."}
    {failure?.settlement ? <> · Local stage: {failure.settlement.stage} · {failure.settlement.code} · Reference: {failure.settlement.correlationId}</> : null}
    {failure?.nextRetryAt ? <> · {settling ? "Next local retry" : "Next retry"}: <time dateTime={failure.nextRetryAt}>{new Date(failure.nextRetryAt).toLocaleString()}</time></> : null}
    {requiresReauthorization(grant) ? " · Replace with credentials from a fresh dedicated login in Access. Renaming or enabling this grant does not reauthorize it." : null}
  </p></div>;
}

export function GrantPoolIncidents({ policies, grants, ready, error, onOpenGrant }: {
  policies: AccessPolicy[]; grants: UpstreamGrant[]; ready: boolean; error: string; onOpenGrant: (grant: UpstreamGrant) => void;
}) {
  const incidents = degradedPools(policies, grants);
  const now = Date.now();
  const issues = new Map<string, { grant: UpstreamGrant; policies: Set<string>; failed: boolean }>();
  function include(grant: UpstreamGrant, policyId: string, failed: boolean) {
    const row = issues.get(grant.key) ?? { grant, policies: new Set<string>(), failed: false };
    row.policies.add(policyId);
    row.failed ||= failed;
    issues.set(grant.key, row);
  }
  for (const incident of incidents) {
    for (const grant of [...incident.reauth, ...incident.blocked]) include(grant, incident.policyId, true);
  }
  function deadline(grant: UpstreamGrant) {
    if (!grant.enabled || grant.revokedAt || !grant.hasRefreshToken) return;
    const warning = refreshExpiryWarning(grant.refreshTokenExpiresAt, now);
    if (warning !== "unknown" && warning !== "none") return warning;
  }
  const expiring = grants.filter(deadline);
  for (const policy of policies) {
    if (!policy.enabled) continue;
    for (const grant of policyGrants(policy, expiring)) include(grant, policy.policyId, false);
  }
  const stale = !ready || !!error;
  if (!stale && !issues.size && !incidents.length) return null;
  const rows = [...issues.values()].map(row => ({ ...row, warning: deadline(row.grant) }));
  const reached = rows.filter(row => row.warning === "expired").length;
  const approaching = rows.filter(row => row.warning && row.warning !== "expired").length;
  const count = (n: number, label: string) => n ? `${n} deadline${n === 1 ? "" : "s"} ${label}. ` : "";
  const list = rows.map(({ grant, policies, warning, failed }) => <article key={grant.key} className="loginIssue">
    <div>
      <strong>{grant.label || grant.tokenRef}</strong>
      <p>{[...policies].join(" · ")}</p>
      {warning && grant.refreshTokenExpiresAt && <div aria-label="Refresh session lifetime">
        <strong>{warningLabels[warning]}</strong> · <time dateTime={grant.refreshTokenExpiresAt}>{new Date(grant.refreshTokenExpiresAt).toLocaleString()}</time>
      </div>}
      {failed && <GrantRefreshHealth grant={grant} compact />}
    </div>
    <button type="button" className="buttonSecondary" onClick={() => onOpenGrant(grant)}>
      {failed ? "Repair" : "Renew"}<span className="srOnly"> {grant.label || grant.tokenRef}</span>
    </button>
  </article>);
  const deadlines = reached + approaching > 0;
  return <section className="dashboardPanel poolHealth" aria-label="Credential maintenance incidents">
    <section aria-label={deadlines || stale ? "Pool refresh expiry health" : undefined}>
      <h2>{deadlines ? "Pool health · login deadlines" : "Credential maintenance · degraded pools"}</h2>
      {stale && <p role="status">Pool health unavailable or stale. Last known incidents and deadlines may have changed.</p>}
      {deadlines && <p>{count(reached, "reached")}{count(approaching, "approaching")}Shared logins count once. Fallback does not extend these sessions.</p>}
      {incidents.map(incident => <p className="poolSummary" key={`${incident.policyId}/${incident.provider}`}>
        <strong>{incident.policyId} · {incident.provider}</strong> {incident.usable}/{incident.total} grants eligible in the least-available model lane · {incident.blocked.length} refresh-blocked · {incident.reauth.length} require reauthorization
      </p>)}
      {incidents.length > 0 && <p>Fallback serving traffic does not resolve this incident.</p>}
      {list.length > 3 ? <details><summary>Review {list.length} logins</summary>{list}</details> : list}
    </section>
  </section>;
}

function refreshAtRisk(grant: UpstreamGrant): boolean {
  return ["ambiguous", "provider_ok_persist_failed"].includes(grant.refreshDiagnosis?.failure?.failureClass ?? "");
}

function localSettlementPending(grant: UpstreamGrant): boolean {
  const failure = grant.refreshDiagnosis?.failure;
  return failure?.failureClass === "provider_ok_persist_failed" && !!failure.settlement && !!failure.nextRetryAt;
}

function requiresReauthorization(grant: UpstreamGrant): boolean {
  return grant.credentialStatus === "reauth_required" || refreshAtRisk(grant) && !localSettlementPending(grant);
}
