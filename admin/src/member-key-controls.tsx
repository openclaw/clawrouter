import { grantedServiceTiers } from "../../shared/service-tiers";
import type { SessionPolicyLimits } from "../../shared/contracts";

export { credentialExpiryLabel, keyTierChoices } from "./member-key-options";
export function KeyTierControls({ policy, fast, ultrafast, onFast, onUltrafast }: { policy?: Pick<SessionPolicyLimits, "policyId" | "serviceTiers" | "models">; fast: boolean; ultrafast: boolean; onFast: (value: boolean) => void; onUltrafast: (value: boolean) => void }) {
  const models = Object.entries(policy?.serviceTiers?.models ?? {}).filter(([model, tiers]) => tiers.includes("ultrafast") && (policy?.models == null || policy.models.includes(model))).map(([model]) => model);
  const grants = grantedServiceTiers(policy ?? {});
  const allowsFast = grants.includes("priority");
  return <>
    <label className="checkLabel keyTierControl"><input type="checkbox" checked={allowsFast && fast} disabled={!allowsFast} onChange={event => onFast(event.target.checked)} /><span>Fast (priority)</span></label>
    {grants.includes("ultrafast") ? <label className="checkLabel keyTierControl"><input type="checkbox" checked={ultrafast} onChange={event => onUltrafast(event.target.checked)} /><span>Ultrafast · {models.join(", ") || "all allowed models"}</span></label> : null}
  </>;
}

// The inventory may come from an older server or a mutation response without usage.
export type KeyActivity = { calls: number; tokens: number; lastActiveAt: number | null; from: number };

export function KeyActivitySummary({ activity }: { activity?: KeyActivity }) {
  if (!activity) return <small>Activity unavailable</small>;
  const { calls, tokens, lastActiveAt, from } = activity;
  const last = lastActiveAt === null ? null : new Date(lastActiveAt).toISOString();
  return <span className="keyActivity" title={`Since ${new Date(from).toUTCString()}`}>
    <span>{calls.toLocaleString()} {calls === 1 ? "call" : "calls"} · {tokens.toLocaleString()} tokens</span>
    <small>Last active here: {last === null ? "Unknown" : <time dateTime={last}>{last.slice(0, 16).replace("T", " ")} UTC</time>}</small>
  </span>;
}
