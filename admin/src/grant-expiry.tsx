import { refreshExpiryWarning, type RefreshExpiryWarning } from "../../shared/refresh-expiry";
import { policyGrants } from "../../shared/subscription-pool";
import type { AccessPolicy, UpstreamGrant } from "./ui-types";

const warningLabels = { unknown: "Refresh/session expiry unknown", none: "Refresh/session expiry", warning: "Session expires within 3 days", critical: "Session expires within 12 hours", expired: "Refresh/session expiry reached" };

export function GrantExpiry({ grant, warning = refreshExpiryWarning(grant.refreshTokenExpiresAt) }: { grant: UpstreamGrant; warning?: RefreshExpiryWarning }) {
  if (!grant.hasRefreshToken) return null;
  return <div aria-label="Refresh session lifetime">
    <p><strong>{warningLabels[warning]}</strong>{grant.refreshTokenExpiresAt ? <> · <time dateTime={grant.refreshTokenExpiresAt}>{new Date(grant.refreshTokenExpiresAt).toLocaleString()}</time></> : " · No provider deadline supplied."}</p>
    <p>Last manual authorization: {grant.lastManualAuthorizationAt ? <time dateTime={grant.lastManualAuthorizationAt}>{new Date(grant.lastManualAuthorizationAt).toLocaleString()}</time> : "Unknown"}. Automatic refresh does not reset this date.</p>
    {["warning", "critical", "expired"].includes(warning) ? <p>Replace this grant with credentials from a fresh dedicated login in Access. Keep-warm does not extend the session lifetime.</p> : null}
  </div>;
}

function deadlineCount(count: number, state: "reached" | "approaching") {
  return count ? `${count} deadline${count === 1 ? "" : "s"} ${state}. ` : "";
}

/** Separate from readiness: fallback can serve traffic while logins approach expiry. */
export function GrantExpiryPools({ policies, grants, ready, error, onOpenGrant }: {
  policies: AccessPolicy[]; grants: UpstreamGrant[]; ready: boolean; error: string; onOpenGrant: (grant: UpstreamGrant) => void;
}) {
  const now = Date.now();
  const pools = policies.filter(policy => policy.enabled).flatMap(policy => {
    const expiring = policyGrants(policy, grants).flatMap(grant => {
      if (!grant.enabled || grant.revokedAt || !grant.hasRefreshToken) return [];
      const warning = refreshExpiryWarning(grant.refreshTokenExpiresAt, now);
      return warning === "unknown" || warning === "none" ? [] : [{ grant, warning }];
    });
    const reached = expiring.filter(({ warning }) => warning === "expired").length;
    return expiring.length ? [{ policyId: policy.policyId, expiring, reached }] : [];
  });
  if (ready && !error && !pools.length) return null;
  return <section className="dashboardPanel" aria-label="Pool refresh expiry health">
    <h2>Pool health · login deadlines</h2>
    {!ready || error ? <p role="status">Refresh expiry health unavailable or stale. Last known deadlines remain visible.</p> : null}
    {pools.map(pool => <article key={pool.policyId}><h3>{pool.policyId}</h3><p>{deadlineCount(pool.reached, "reached")}{deadlineCount(pool.expiring.length - pool.reached, "approaching")}Working fallback does not extend these sessions.</p>
      {pool.expiring.map(({ grant, warning }) => <div key={grant.key}><button type="button" className="buttonSecondary" onClick={() => onOpenGrant(grant)}>Renew {grant.label || grant.tokenRef}</button><GrantExpiry grant={grant} warning={warning} /></div>)}
    </article>)}
  </section>;
}
