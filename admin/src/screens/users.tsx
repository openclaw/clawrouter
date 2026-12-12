import { type FormEvent, useState } from "react";
import { Plus, Search, ShieldCheck, Users } from "lucide-react";
import { bindingKey, effectiveAccess, kindLabel } from "../domain";
import { EntityTable, EntityName, InlineError, InlineNote, InspectorHeader, MiniListItem, Status } from "../components";
import { effectiveProviderCount } from "../ui-helpers";
import { CapsView } from "./caps";
import type { AccessForm, AccessPolicy, AccessUser, PolicyBinding, ServiceItem } from "../ui-types";

function directoryEmail(email: string) {
  const at = email.lastIndexOf("@");
  return at < 0 ? email : <>{email.slice(0, at)}<wbr />{email.slice(at)}</>;
}

export function UsersScreen({ users, selected, policies, bindings, services, form, setForm, error, onOpenPolicy, onSelect, onNew, onSave, busy }: {
  users: AccessUser[];
  selected?: AccessUser;
  policies: AccessPolicy[];
  bindings: PolicyBinding[];
  services: ServiceItem[];
  form: AccessForm;
  setForm: (form: AccessForm) => void;
  error: string;
  onOpenPolicy: (policy: AccessPolicy) => void;
  onSelect: (user: AccessUser) => void;
  onNew: () => void;
  onSave: (event: FormEvent) => void;
  busy: boolean;
}) {
  const [userQuery, setUserQuery] = useState("");
  const [caps, setCaps] = useState(false);
  const accessForUser = (user: AccessUser | undefined) => effectiveAccess(user, policies, bindings, services);
  const selectedAccess = accessForUser(selected);
  const selectedGroups = new Set(selected?.groups ?? []);
  const selectedBindings = bindings
    .filter((binding) => binding.enabled && selected && (binding.principalType === "user" ? binding.principalId === selected.email : selectedGroups.has(binding.principalId)))
    .sort((a, b) => a.priority - b.priority || a.policyId.localeCompare(b.policyId));
  if (caps) return <CapsView onBack={() => setCaps(false)} />;
  const visibleUsers = users.filter((user) => !userQuery.trim() || [user.email, user.tenantId, user.groups.join(" ")].join(" ").toLowerCase().includes(userQuery.trim().toLowerCase()));
  return (
    <div className="entityLayout">
      <section className="mainPane userDirectory">
        <div className="tableSectionHeader userListHeader">
          <label className="inputWithIcon"><Search aria-hidden="true" /><input aria-label="Search identities or groups" value={userQuery} onChange={(event) => setUserQuery(event.target.value)} placeholder="search identities or groups" /></label>
          <button className="buttonSecondary" type="button" onClick={() => setCaps(true)}>Caps</button>
          <button type="button" onClick={onNew} disabled={busy}><Plus className="buttonIcon" aria-hidden="true" /><span>New identity</span></button>
        </div>
        <EntityTable columns={["identity", "role", "policies", "services", "retention", "status"]} columnTemplate="minmax(200px, 1.5fr) 72px 72px 72px 88px 100px" rows={visibleUsers.map((user) => {
          const access = accessForUser(user);
          return { id: user.email, active: selected?.email === user.email, onClick: () => onSelect(user), cells: [<EntityName icon={Users} title={directoryEmail(user.email)} subtitle={user.tenantId ?? "default"} />, user.role, String(access.policies.length), String(access.services.length), <Status label={user.contentRetentionDisabled ? "exempt" : "policy"} tone={user.contentRetentionDisabled ? "neutral" : "active"} />, <Status label={user.enabled ? "enabled" : "disabled"} tone={user.enabled ? "active" : "revoked"} />] };
        })} />
        {userQuery.trim() && !visibleUsers.length ? <p role="status" className="emptyTable">No matching identities or groups.</p> : null}
      </section>
      <aside className="inspector">
        <form onSubmit={onSave}>
          <InspectorHeader icon={Users} title="Access user" subtitle={selected?.email ?? "new user"} />
          {error ? <InlineError message={error} /> : null}
          {!selected && <InlineNote>New identities, including admins, need a user or group policy to call services.</InlineNote>}
          <div className="formGrid compact">
            <label className="full"><span>email</span><input type="email" value={form.email} readOnly={Boolean(selected)} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            <label><span>tenant</span><input value={form.tenantId} onChange={(event) => setForm({ ...form, tenantId: event.target.value })} /></label>
            <label><span>status</span><select value={form.enabled ? "enabled" : "disabled"} onChange={(event) => setForm({ ...form, enabled: event.target.value === "enabled" })}><option value="enabled">enabled</option><option value="disabled">disabled</option></select></label>
            <label className="full"><span>groups</span><input value={form.groups} onChange={(event) => setForm({ ...form, groups: event.target.value })} placeholder="maintainers, docs" /></label>
            <label className="full"><span>request content retention</span><select value={form.contentRetentionDisabled ? "exempt" : "policy"} onChange={(event) => setForm({ ...form, contentRetentionDisabled: event.target.value === "exempt" })}><option value="policy">follow policy · retained by default</option><option value="exempt">exempt · never retain</option></select></label>
          </div>
          <InlineNote>Exemption overrides policy for all sessions and proxy keys.</InlineNote>
          <details><summary>Direct policies · {form.policyIds.length} selected</summary>
            <div className="serviceMatrix">{policies.map((policy) => <label key={policy.policyId}><input type="checkbox" checked={form.policyIds.includes(policy.policyId)} onChange={() => setForm({ ...form, policyIds: form.policyIds.includes(policy.policyId) ? form.policyIds.filter((id) => id !== policy.policyId) : [...form.policyIds, policy.policyId].sort() })} /><span>{policy.policyId}</span><small>{effectiveProviderCount(policy.providers, services)} services</small></label>)}</div>
          </details>
          <div className="sectionTitle">Effective policies</div>
          <div className="miniList">{selectedBindings.length ? selectedBindings.map((binding) => {
            const policy = policies.find((item) => item.policyId === binding.policyId);
            return <MiniListItem key={bindingKey(binding)} onClick={policy ? () => onOpenPolicy(policy) : undefined}>{binding.policyId}<span>{binding.principalType === "user" ? "direct" : `via ${binding.principalId}`} · priority {binding.priority}</span></MiniListItem>;
          }) : <p>No user or group policies assigned.</p>}</div>
          {selectedAccess.services.length > 0 && <details><summary>Effective access · {selectedAccess.services.length} services</summary>
            <div className="miniList">{selectedAccess.services.map(service => <MiniListItem key={service.id}>{service.name}<span>granted · {kindLabel(service.kind)}</span></MiniListItem>)}</div>
          </details>}
          <div className="inspectorActions"><button type="submit" disabled={busy}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save user</span></button></div>
        </form>
      </aside>
    </div>
  );
}
