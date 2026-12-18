import { useState } from "react";
import { useConsole } from "../console-controller-context";
import { grantRuntimeFresh } from "../../../shared/grant-quota";
import { GrantRefreshHealth } from "../grant-health";
import { GrantExpiry } from "../grant-expiry";
import { Status } from "../components";
import { canProbeGrant, currentSubscriptions, modelHeadroom, planLabel, policyGrants, quotaFree, resetLabel, subscriptionFamilies } from "../subscriptions-data";
import type { AccessPolicy, UpstreamGrant } from "../ui-types";

const number = (value: number) => value.toLocaleString();
const money = (micros: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(micros / 1e6);
const familyLabel = (family: string) => family.charAt(0).toUpperCase() + family.slice(1);
const freeLabel = (free: number) => `${free > 0 && free < 1 ? "<1" : Math.round(free)}% free`;

export function SubscriptionsScreen() {
  const { subscriptions: data, access } = useConsole();
  const policies = access.policies.items;
  const { items: grants, error: actionError } = access.upstream;
  const policy = data.visiblePolicies.find(policy => policy.policyId === data.policyId);
  const pool = policyGrants(policy, grants).filter(grant => data.showRetired || !grant.revokedAt);
  const subscriptions = currentSubscriptions(pool);
  const families = subscriptionFamilies(subscriptions);
  const lanes = data.usage?.lanes.filter(lane => lane.provider === "anthropic");
  const included = lanes?.filter(lane => lane.grantLane === "subscription").reduce((sum, lane) => sum + lane.requests, 0);
  const fallback = lanes?.filter(lane => lane.grantLane === "environment" || lane.grantLane === "api_key").reduce((sum, lane) => ({ requests: sum.requests + lane.requests, costMicros: sum.costMicros + lane.costMicros }), { requests: 0, costMicros: 0 });
  return <div className="subscriptionsScreen">
    <section className="panel subscriptionSummary">
      <div className="subscriptionToolbar">
        <label>Policy<select disabled={!data.visiblePolicies.length} value={data.policyId} onChange={event => data.setPolicyId(event.target.value)} aria-label="Subscription policy">{data.visiblePolicies.map(policy => <option key={policy.policyId} value={policy.policyId}>{policy.policyId}{!policy.enabled ? " (disabled)" : ""}</option>)}</select></label>
        <label>Usage range<select value={data.days} onChange={event => data.setDays(Number(event.target.value))}><option value={1}>24 hours</option><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option><option value={31}>31 days</option></select></label>
        <button type="button" className="buttonSecondary consoleRetry" disabled={!policy} aria-disabled={data.loading || !policy} aria-busy={data.loading}
          onClick={() => { if (!data.loading) data.refresh(); }}>Refresh usage</button>
        <label className="checkLabel"><input type="checkbox" checked={data.showRetired} onChange={event => data.setShowRetired(event.target.checked)} /><span>Show retired / disabled history</span></label>
      </div>
      <h2>Claude included quota first</h2>
      <p>Reserve {policy?.grantRouting.includedQuotaReservePercent ?? 0}% · Paid environment fallback {policy?.grantRouting.environmentFallback ? "enabled" : "disabled"}. Quota is the latest provider reading; in-flight requests can cross the reserve.</p>
      <div className="subscriptionHeadroom">{policy && families.map(family => {
        const headroom = subscriptions.map(grant => modelHeadroom(grant, family, policy));
        const eligible = headroom.filter(row => row.eligible);
        const known = eligible.flatMap(row => row.free === null || row.stale ? [] : [row.free]);
        return <div key={family}><strong>{familyLabel(family)}</strong><span>{eligible.length}/{subscriptions.length} subs eligible</span><small>{known.length ? `Best ${freeLabel(Math.max(...known))}` : eligible.length ? "Quota unknown or stale" : "No eligible accounts"}</small></div>;
      })}</div>
      <div className="subscriptionMetrics"><span><strong>{data.usage ? number(included ?? 0) : "—"}</strong> included requests</span><span><strong>{data.usage ? number(fallback?.requests ?? 0) : "—"}</strong> paid fallback requests</span><span><strong>{data.usage ? money(fallback?.costMicros ?? 0) : "—"}</strong> paid fallback cost</span></div>
      {data.loading ? <p role="status">Loading usage…</p> : null}
      {data.error ? <p role="alert">Usage unavailable: {data.error}{data.usage ? " Displayed usage may be stale." : ""}</p> : null}
      {data.usage && data.days > data.usage.retentionDays ? <p>Usage is retained for {data.usage.retentionDays} days; the oldest requested day may be incomplete.</p> : null}
      {actionError ? <p role="alert">{actionError}</p> : null}
    </section>
    {!policies.length ? <section className="panel"><h2>No policies yet</h2><p>Create a policy in Access, then attach Claude subscriptions.</p></section>
      : !data.visiblePolicies.length ? <section className="panel"><h2>No enabled policies</h2><p>Show retired / disabled history to inspect disabled policies, or enable a policy in Access.</p></section>
      : !subscriptions.length ? <section className="panel"><h2>No current Claude subscriptions in this policy</h2><p>Add a subscription grant in Access or choose another policy.</p></section> : null}
    <ConnectionList key={data.policyId} policy={policy} pool={pool} families={families} />
  </div>;
}

function ConnectionList({ policy, pool, families }: { policy?: AccessPolicy; pool: UpstreamGrant[]; families: string[] }) {
  const { subscriptions: data, access, catalog: { providers } } = useConsole();
  const { refreshQuota, busy } = access.upstream;
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = pool.filter(grant => !query || [grant.label || grant.tokenRef, grant.account?.email, grant.provider].some(value => value?.toLowerCase().includes(query)));
  return <>
    {(pool.length > 3 || search) && <div className="subscriptionSearch">
      <h2>Connections <small>{filtered.length} of {pool.length}</small></h2>
      <input type="search" aria-label="Filter connections" placeholder="Find a connection or account" value={search} onChange={event => setSearch(event.target.value)} />
    </div>}
    {query && !filtered.length && <p role="status">No connections match this search.</p>}
    <div className="subscriptionGrid">{filtered.map(grant => {
      const totals = data.usage?.grants.find(row => row.grantKey === grant.key);
      const canRefresh = canProbeGrant(grant, providers.find(provider => provider.id === grant.provider));
      return <section className="panel subscriptionCard" key={grant.key}>
        <header><div><h2>{grant.label || grant.tokenRef}</h2><p>{grant.account?.email ?? "Account not observed"}</p></div><Status label={grant.revokedAt ? "Revoked" : grant.credentialStatus === "reauth_required" ? "reauth required" : !grant.enabled ? "Paused" : grant.usable ? "active" : "unavailable"} tone={grant.revokedAt || !grant.usable ? "revoked" : grant.enabled ? "active" : "neutral"} /></header>
        <GrantRefreshHealth grant={grant} />
        <p>{planLabel(grant.account?.rateLimitTier)} · {grant.provider} · {grant.account?.subscriptionStatus ?? "Status unknown"} · {grant.enabled ? "enabled" : "disabled"} · {grant.kind === "api_key" ? "api_key" : "subscription"} lane</p>
        <GrantExpiry grant={grant} />
        <div className="subscriptionQuota">{policy && grant.quotaWindows.filter(window => window.kind === "subscription").map(window =>
          <QuotaReading key={window.id} window={window} observedAt={grant.quotaObservedAt} staleAfterSeconds={policy.grantRouting.staleAfterSeconds} />
        )}{!grant.quotaWindows.some(window => window.kind === "subscription") ? <p>Quota not yet observed.</p> : null}</div>
        <p className="subscriptionEligibility">{policy && grant.provider === "anthropic" && families.map(family => { const value = modelHeadroom(grant, family, policy); return <span key={family}>{familyLabel(family)}: {grant.revokedAt ? "revoked" : value.reason?.replaceAll("_", " ") ?? "eligible"}{value.reason === "stale_quota" || value.reason === "quota_unknown" ? "" : value.free === null ? " (quota unknown)" : value.stale ? " (stale quota)" : ""}</span>; })}</p>
        <p>Extra usage: {grant.extraUsage?.enabled ?? grant.account?.extraUsageEnabled ? "enabled" : "disabled / unknown"}{grant.extraUsage ? ` · ${creditMoney(grant.extraUsage.usedCredits, grant.extraUsage.currency)} / ${creditMoney(grant.extraUsage.monthlyLimit, grant.extraUsage.currency)}${grant.extraUsage.spendLimitReached ? " · limit reached" : ""}` : ""}</p>
        <div className="subscriptionMetrics"><span><strong>{data.usage ? number(totals?.requests ?? 0) : "—"}</strong> requests</span><span><strong>{data.usage ? number((totals?.inputTokens ?? 0) + (totals?.outputTokens ?? 0)) : "—"}</strong> tokens</span><span><strong>{data.usage ? money(totals?.costMicros ?? 0) : "—"}</strong> API-equivalent value</span></div>
        <p><small>Last selected: {grant.lastSelectedAt ? new Date(grant.lastSelectedAt).toLocaleString() : "Never"} · Quota observed: {grant.quotaObservedAt ? new Date(grant.quotaObservedAt).toLocaleString() : "Never"}</small></p>
        <button type="button" className="buttonSecondary" disabled={busy || !canRefresh} onClick={() => void refreshQuota(grant)}>Refresh quota</button>
        {grant.revokedAt ? <small> Retired credential; quota probing is disabled.</small> : !canRefresh ? <small> Quota probing is unavailable for this credential; inference headers can still supply quota readings.</small> : null}
      </section>;
    })}</div>
  </>;
}

function QuotaReading({ window, observedAt, staleAfterSeconds }: {
  window: UpstreamGrant["quotaWindows"][number]; observedAt: UpstreamGrant["quotaObservedAt"]; staleAfterSeconds: number;
}) {
  const now = Date.now();
  const free = quotaFree(window, now);
  // This row describes one window, not the eligibility of its entire model family.
  const current = free !== null && grantRuntimeFresh({ observedAt: observedAt ?? "", windows: [window] }, staleAfterSeconds * 1000, now, window.models?.[0]);
  const label = window.models?.length ? `${window.models.map(familyLabel).join(" / ")} weekly` : window.window === "five_hour" ? "5-hour" : "Weekly";
  return <div>
    <div className="quotaLabel"><strong>{label}</strong><span>{free === null ? "Unknown" : current ? freeLabel(free) : `Stale · last reported ${freeLabel(free)}`}</span></div>
    {current ? <progress max={100} value={free} aria-label={`${label} percent free`} aria-valuetext={freeLabel(free)} /> : null}
    <small>{resetLabel(window.resetAt, now)}{window.resetAt ? <> · <time dateTime={window.resetAt}>{new Date(window.resetAt).toLocaleString()}</time></> : null}</small>
  </div>;
}

function creditMoney(value?: number, currency?: string) {
  if (value === undefined) return "unknown";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: currency ?? "USD" }).format(value / 100); }
  catch { return `${(value / 100).toFixed(2)} ${currency ?? "USD"}`; }
}
