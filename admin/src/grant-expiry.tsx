import { refreshExpiryWarning, type RefreshExpiryWarning } from "../../shared/refresh-expiry";
import type { UpstreamGrant } from "./ui-types";

export const warningLabels = { unknown: "Refresh/session expiry unknown", none: "Refresh/session expiry", warning: "Session expires within 3 days", critical: "Session expires within 12 hours", expired: "Refresh/session expiry reached" };

export function GrantExpiry({ grant, warning = refreshExpiryWarning(grant.refreshTokenExpiresAt) }: { grant: UpstreamGrant; warning?: RefreshExpiryWarning }) {
  if (!grant.hasRefreshToken) return null;
  return <div aria-label="Refresh session lifetime">
    <p><strong>{warningLabels[warning]}</strong>{grant.refreshTokenExpiresAt ? <> · <time dateTime={grant.refreshTokenExpiresAt}>{new Date(grant.refreshTokenExpiresAt).toLocaleString()}</time></> : " · No provider deadline supplied."}</p>
    <p>Last manual authorization: {grant.lastManualAuthorizationAt ? <time dateTime={grant.lastManualAuthorizationAt}>{new Date(grant.lastManualAuthorizationAt).toLocaleString()}</time> : "Unknown"}. Automatic refresh does not reset this date.</p>
    {["warning", "critical", "expired"].includes(warning) ? <p>Replace this grant with credentials from a fresh dedicated login in Access. Keep-warm does not extend the session lifetime.</p> : null}
  </div>;
}
