import { GrantRefreshHealth } from "../grant-health";
import { isBindingDisableOnly } from "../hooks/access/use-principal-admin";
import { parseFusionAdviserDraft } from "../fusion-adviser-input";
import { fusionStrategy } from "../../../shared/fusion-strategy";
import { normalizeRequestCosts } from "../../../shared/request-pricing";
import { GrantExpiry } from "../grant-expiry";
import { credentialExpiryLabel, KeyTierControls } from "../member-key-controls";
import React, { type FormEvent, useLayoutEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CircleSlash2, KeyRound, LogIn, Plus, RefreshCw, Search, ServerCog, ShieldCheck, Users } from "lucide-react";
import { bindingKey, errorMessage, kindLabel, type CatalogModel } from "../domain";
import { EntityTable, Metric, EntityName, InlineError, InlineNote, InspectorHeader, Status } from "../components";
import { CredentialNotice, type CredentialFeedback } from "../credential-notice";
import { rolePresets } from "../ui-config";
import { optionalRequestPriceMicros, parsePolicyBudget, requestPricesMicros, type PolicyBudgetPeriod } from "../request-price-input";
import { credentialOutcome, groupedProviders } from "../ui-helpers";
import { formatMicros, presentCost } from "../cost-presentation";
import type {
  AccessPolicy,
  AccessTab,
  AssignmentRule,
  AssignmentRuleForm,
  BindingForm,
  CredentialForm,
  FusionConfig,
  FusionReadiness,
  OutcomeTone,
  PolicyBinding,
  PolicyForm,
  ProviderRow,
  ProxyCredential,
  UpstreamGrant,
  UpstreamGrantForm,
} from "../ui-types";

export function PoliciesScreen({ tab, setTab, keys, selected, credentials, selectedCredential, bindings, selectedBinding, bindingMissing, upstreamGrants, selectedUpstreamGrant, upstreamBusy, upstreamReady, upstreamError, assignmentRules, selectedAssignmentRule, fusionConfig, fusionReadiness, fusionPolicyId, onSelectFusionPolicy, setFusionConfig, fusionModels, providers, form, setForm, credentialForm, setCredentialForm, bindingForm, setBindingForm, upstreamGrantForm, setUpstreamGrantForm, assignmentRuleForm, setAssignmentRuleForm, credentialFeedback, error, policyError, policyDirty, policyMissing, policyReady, policyBusy, onDiscardPolicy, fusionError, onSave, onSetCredentialExpiry, onIssueCredential, onRevokeCredential, onRotateCredential, onNewCredential, onSaveBinding, onSaveUpstreamGrant, onRevokeUpstreamGrant, onRefreshUpstreamGrant, onRefreshUpstreamGrantQuota, onAuthorizeUpstreamGrant, onSaveAssignmentRule, onReconcileAssignments, onSaveFusion, onCheckFusion, onNew, onEdit, onEditCredential, onEditBinding, onNewBinding, onEditUpstreamGrant, onNewUpstreamGrant, onEditAssignmentRule, onNewAssignmentRule, onRevoke, onPreset, onToggleProvider, onSetProviderGroup, busy }: {
  tab: AccessTab;
  setTab: (tab: AccessTab) => void;
  keys: AccessPolicy[];
  selected?: AccessPolicy;
  credentials: ProxyCredential[];
  selectedCredential?: ProxyCredential;
  bindings: PolicyBinding[];
  selectedBinding?: PolicyBinding;
  bindingMissing: boolean;
  upstreamGrants: UpstreamGrant[];
  selectedUpstreamGrant?: UpstreamGrant;
  upstreamBusy: boolean;
  upstreamReady: boolean;
  upstreamError: string;
  assignmentRules: AssignmentRule[];
  selectedAssignmentRule?: AssignmentRule;
  fusionConfig: FusionConfig;
  fusionReadiness: FusionReadiness | null;
  fusionPolicyId: string;
  onSelectFusionPolicy: (policyId: string) => void;
  setFusionConfig: React.Dispatch<React.SetStateAction<FusionConfig>>;
  fusionModels: CatalogModel[];
  providers: ProviderRow[];
  form: PolicyForm;
  setForm: (patch: Partial<PolicyForm>) => void;
  credentialForm: CredentialForm;
  setCredentialForm: (form: CredentialForm) => void;
  bindingForm: BindingForm;
  setBindingForm: (form: BindingForm) => void;
  upstreamGrantForm: UpstreamGrantForm;
  setUpstreamGrantForm: (form: UpstreamGrantForm) => void;
  assignmentRuleForm: AssignmentRuleForm;
  setAssignmentRuleForm: (form: AssignmentRuleForm) => void;
  credentialFeedback: CredentialFeedback;
  error: string;
  policyError: string;
  policyDirty: boolean;
  policyMissing: boolean;
  policyReady: boolean;
  policyBusy: boolean;
  onDiscardPolicy: () => void;
  fusionError: string;
  onSave: (event: FormEvent) => void;
  onSetCredentialExpiry: (credential: ProxyCredential, expiresAt: string) => Promise<void>;
  onIssueCredential: (event: FormEvent) => void;
  onRevokeCredential: (credential: ProxyCredential) => void;
  onRotateCredential: (credential: ProxyCredential) => void;
  onNewCredential: () => void;
  onSaveBinding: (event: FormEvent) => void;
  onSaveUpstreamGrant: (event: FormEvent) => void;
  onRevokeUpstreamGrant: (grant: UpstreamGrant) => void;
  onRefreshUpstreamGrant: (grant: UpstreamGrant) => void;
  onRefreshUpstreamGrantQuota: (grant: UpstreamGrant) => void;
  onAuthorizeUpstreamGrant: () => void;
  onSaveAssignmentRule: (event: FormEvent) => void;
  onReconcileAssignments: () => void;
  onSaveFusion: (event: FormEvent) => void;
  onCheckFusion: () => void;
  onNew: () => void;
  onEdit: (policy: AccessPolicy) => void;
  onEditCredential: (credential: ProxyCredential) => void;
  onEditBinding: (binding: PolicyBinding) => void;
  onNewBinding: () => void;
  onEditUpstreamGrant: (grant: UpstreamGrant) => void;
  onNewUpstreamGrant: () => void;
  onEditAssignmentRule: (rule: AssignmentRule) => void;
  onNewAssignmentRule: () => void;
  onRevoke: (policyId: string) => void;
  onPreset: (role: keyof typeof rolePresets) => void;
  onToggleProvider: (id: string) => void;
  onSetProviderGroup: (ids: string[], checked: boolean) => void;
  busy: boolean;
}) {
  const resourceTabsRef = useRef<HTMLDivElement>(null);
  const resourceId = useId();
  const [focusedTab, setFocusedTab] = useState<AccessTab | null>(null);
  const resources: { id: AccessTab; label: string; count: number | string }[] = [
    { id: "policies", label: "Policies", count: keys.length },
    { id: "credentials", label: "Credentials", count: credentials.length },
    { id: "bindings", label: "Bindings", count: bindings.filter((binding) => binding.enabled).length },
    { id: "upstream", label: "Upstream", count: upstreamGrants.filter((grant) => grant.enabled).length },
    { id: "assignments", label: "Assignments", count: assignmentRules.filter((rule) => rule.enabled).length },
    { id: "fusion", label: "Fusion", count: fusionConfig.enabled ? "on" : "off" },
  ];
  const previousTab = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const tabs = resourceTabsRef.current;
    if (!tabs) return;
    const active = tabs.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    // Follow history if focus tracked the old selection, not if the user was exploring other tabs.
    if (document.activeElement === previousTab.current && active !== previousTab.current) active?.focus({ preventScroll: true });
    const reveal = () => revealResourceTab(tabs, tabs.querySelector<HTMLElement>('[role="tab"]:focus') ?? active);
    reveal();
    previousTab.current = active;
    // Loading fonts or resizing can move the tab after its first layout.
    const observer = new ResizeObserver(reveal);
    observer.observe(tabs);
    for (const button of tabs.children) observer.observe(button);
    return () => observer.disconnect();
  }, [tab]);

  function moveTabFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = event.key === "ArrowRight" ? (index + 1) % buttons.length
      : event.key === "ArrowLeft" ? (index + buttons.length - 1) % buttons.length
      : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
  }

  return (
    <div className="accessWorkspace">
      <div ref={resourceTabsRef} className="resourceTabs" role="tablist" aria-label="access resources" onKeyDown={moveTabFocus} onBlur={(event) => {
        // Keep the focused tab as the sole stop until focus leaves the list;
        // resetting on Tab would revisit a selected tab later in DOM order.
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null);
      }}>
        {resources.map(({ id, label, count }) => <button key={id} id={`${resourceId}-tab-${id}`} type="button" role="tab" aria-controls={`${resourceId}-panel-${id}`} aria-selected={tab === id} tabIndex={(focusedTab ?? tab) === id ? 0 : -1} className={tab === id ? "active" : ""} onFocus={(event) => { setFocusedTab(id); revealResourceTab(resourceTabsRef.current, event.currentTarget); }} onClick={() => setTab(id)}>{label} <span>{count}</span></button>)}
      </div>
      {resources.map(({ id }) => <div key={id} id={`${resourceId}-panel-${id}`} className="accessPanel" role="tabpanel" aria-labelledby={`${resourceId}-tab-${id}`} tabIndex={0} hidden={tab !== id}>
        {tab === id ? <>
          {id === "policies" ? <PolicyPanel keys={keys} selected={selected} providers={providers} form={form} setForm={setForm} error={policyError} dirty={policyDirty} missing={policyMissing} ready={policyReady} onDiscard={onDiscardPolicy} onSave={onSave} onNew={onNew} onEdit={onEdit} onRevoke={onRevoke} onPreset={onPreset} onToggleProvider={onToggleProvider} onSetProviderGroup={onSetProviderGroup} busy={policyBusy} /> : null}
          {id === "credentials" ? <CredentialPanel policies={keys} credentials={credentials} selected={selectedCredential} form={credentialForm} setForm={setCredentialForm} feedback={credentialFeedback} onSetExpiry={onSetCredentialExpiry} onIssue={onIssueCredential} onEdit={onEditCredential} onRevoke={onRevokeCredential} onRotate={onRotateCredential} onNew={onNewCredential} busy={busy || credentialFeedback.busy} /> : null}
          {id === "bindings" ? <BindingPanel policies={keys} bindings={bindings} selected={selectedBinding} missing={bindingMissing} form={bindingForm} setForm={setBindingForm} error={error} onSave={onSaveBinding} onEdit={onEditBinding} onNew={onNewBinding} busy={busy} /> : null}
          {id === "upstream" ? <UpstreamGrantPanel policies={keys} providers={providers} grants={upstreamGrants} selected={selectedUpstreamGrant} form={upstreamGrantForm} setForm={setUpstreamGrantForm} error={upstreamError} onSave={onSaveUpstreamGrant} onEdit={onEditUpstreamGrant} onNew={onNewUpstreamGrant} onRefresh={onRefreshUpstreamGrant} onRefreshQuota={onRefreshUpstreamGrantQuota} onAuthorize={onAuthorizeUpstreamGrant} onRevoke={onRevokeUpstreamGrant} ready={upstreamReady} busy={upstreamBusy} authorizationBusy={busy} /> : null}
          {id === "assignments" ? <AssignmentRulePanel policies={keys} rules={assignmentRules} selected={selectedAssignmentRule} form={assignmentRuleForm} setForm={setAssignmentRuleForm} error={error} onSave={onSaveAssignmentRule} onEdit={onEditAssignmentRule} onNew={onNewAssignmentRule} onReconcile={onReconcileAssignments} busy={busy} /> : null}
          {id === "fusion" ? <FusionPanel config={fusionConfig} readiness={fusionReadiness} policies={keys} policyId={fusionPolicyId} onSelectPolicy={onSelectFusionPolicy} setConfig={setFusionConfig} models={fusionModels} error={fusionError} onSave={onSaveFusion} onCheck={onCheckFusion} busy={busy} /> : null}
        </> : null}
      </div>)}
    </div>
  );
}

function revealResourceTab(tabs: HTMLDivElement | null, active: HTMLElement | null) {
  if (!tabs || !active) return;
  // Scroll only the tablist horizontally; scrollIntoView also moves ancestors.
  const left = tabs.getBoundingClientRect().left + tabs.clientLeft;
  const right = left + tabs.clientWidth, bounds = active.getBoundingClientRect();
  if (bounds.left < left) tabs.scrollLeft -= Math.ceil(left - bounds.left);
  else if (bounds.right > right) tabs.scrollLeft += Math.ceil(bounds.right - right);
}

export function FusionPanel({ config, readiness, policies, policyId, onSelectPolicy, setConfig, models, error, onSave, onCheck, busy }: {
  config: FusionConfig;
  readiness: FusionReadiness | null;
  policies: AccessPolicy[];
  policyId: string;
  onSelectPolicy: (policyId: string) => void;
  setConfig: React.Dispatch<React.SetStateAction<FusionConfig>>;
  models: CatalogModel[];
  error: string;
  onSave: (event: FormEvent) => void;
  onCheck: () => void;
  busy: boolean;
}) {
  const choices = models.filter((model) => model.id !== config.modelId);
  const strategy = fusionStrategy(config);
  const { models: panelModels, error: adviserError } = parseFusionAdviserDraft(config.adviserModels);
  const advisers = strategy === "single" ? [] : panelModels;
  const canCheck = !busy && Boolean(policyId && config.aggregatorModel.trim()) && !adviserError;
  return (
    <div className="entityLayout fusionWorkspace">
      <section className="mainPane">
        <div className="overviewStrip">
          <Metric label="virtual model" value="fusion" meta={config.enabled ? "selectable now" : "disabled"} />
          <Metric label="parallel advisers" value={String(advisers.length)} meta={strategy === "single" ? "not used in single mode" : "maximum four"} />
          <Metric label="synthesizer" value={shortFusionModel(config.aggregatorModel)} meta="final answer authority" />
        </div>
        <div className="tableSectionHeader"><div><strong>On-demand intelligence route</strong><span>Select <code>{config.modelId}</code> to use this workflow.</span></div><Status label={config.enabled ? "active" : "disabled"} tone={config.enabled ? "active" : "neutral"} /></div>
        <div className="fusionPresets" role="group" aria-label="Fusion workflow">
          <button type="button" aria-pressed={strategy === "single"} onClick={() => setConfig((current) => ({ ...current, strategy: "single" }))}>
            <strong>Single</strong><span>One model, one answer.</span><small>1 call · no adviser overhead</small>
          </button>
          <button type="button" aria-pressed={strategy === "ensemble"} onClick={() => setConfig((current) => ({ ...current, strategy: "ensemble" }))}>
            <strong>Panel</strong><span>Independent proposals, one final answer.</span><small>Up to {panelModels.length + 1} calls · added time and cost</small>
          </button>
        </div>
        <div className={`fusionTopology${strategy === "single" ? " fusionTopology-single" : ""}`} aria-label="Fusion request flow">
          <div className="fusionInput"><span>01</span><strong>{config.modelId}</strong><small>explicit model selection</small></div>
          <div className="fusionArrow" aria-hidden="true"><span>→</span></div>
          {strategy === "ensemble" ? <>
            <div className="fusionAdvisers">
              {advisers.map((model, index) => <div key={`${model}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><strong>{model}</strong><small>private, bounded proposal</small></div>)}
              {!advisers.length ? <div><span>—</span><strong>No advisers</strong><small>Add at least one model</small></div> : null}
            </div>
            <div className="fusionArrow" aria-hidden="true"><span>→</span></div>
          </> : null}
          <div className="fusionOutput"><span>FINAL</span><strong>{config.aggregatorModel}</strong><small>{strategy === "single" ? "answer directly" : "verify, resolve, synthesize"}</small></div>
        </div>
        <div className="fusionPrinciples">
          <article><strong>Policy-native</strong><p>Every adviser and final call keeps normal provider grants, budgets, retention, and usage accounting.</p></article>
          <article><strong>{strategy === "single" ? "No fan-out" : "Fail-open advisers"}</strong><p>{strategy === "single" ? "Only the final model receives this request. Adviser choices are saved for Panel mode." : "Unavailable advisers are omitted; the configured synthesizer still answers."}</p></article>
          <article><strong>Tool-safe</strong><p>Tool definitions stay out of adviser requests and remain available to the final model.</p></article>
        </div>
        <FusionReadinessPanel readiness={readiness} />
      </section>
      <aside className="inspector wideInspector fusionInspector">
        <form onSubmit={onSave}>
          <InspectorHeader icon={ServerCog} title="Configure fusion" subtitle={strategy === "single" ? "one direct model call" : "one sparse adviser layer + one final synthesizer"} />
          {error ? <InlineError message={error} /> : null}
          <div className="formGrid compact">
            <label className="full"><span>readiness policy</span><select value={policyId} onChange={(event) => onSelectPolicy(event.target.value)}>{policies.map((policy) => <option key={policy.policyId} value={policy.policyId}>{policy.policyId}{policy.enabled ? "" : " · disabled"}</option>)}</select></label>
            <label className="full"><span>state</span><select value={config.enabled ? "enabled" : "disabled"} onChange={(event) => setConfig((current) => ({ ...current, enabled: event.target.value === "enabled" }))}><option value="enabled">enabled · advertise model</option><option value="disabled">disabled</option></select></label>
            <label className="full"><span>final synthesizer</span><input list="fusion-model-options" value={config.aggregatorModel} onChange={(event) => setConfig((current) => ({ ...current, aggregatorModel: event.target.value }))} placeholder="openai/gpt-4.1-mini" /></label>
            <label className="full">
              <span id="fusion-adviser-label">adviser models · one per line, maximum four</span>
              <textarea aria-labelledby="fusion-adviser-label" aria-invalid={adviserError ? true : undefined} aria-describedby={adviserError ? "fusion-adviser-error" : undefined}
                value={config.adviserModels.join("\n")} onChange={(event) => {
                  const adviserModels = event.currentTarget.value.split("\n");
                  setConfig((current) => ({ ...current, adviserModels }));
                }} placeholder={"local/qwen3:8b\nopenai/gpt-4.1-mini"} />
              {adviserError ? <small className="inlineError" id="fusion-adviser-error" role="alert">{adviserError}</small> : null}
            </label>
            <datalist id="fusion-model-options">{choices.map((model) => <option key={model.id} value={model.id}>{model.provider}</option>)}</datalist>
            <label><span>adviser timeout (ms)</span><input type="number" min="1000" max="120000" value={config.adviserTimeoutMs} onChange={(event) => setConfig((current) => ({ ...current, adviserTimeoutMs: Number(event.target.value) }))} /></label>
            <label><span>proposal tokens</span><input type="number" min="64" max="4096" value={config.maxOutputTokens} onChange={(event) => setConfig((current) => ({ ...current, maxOutputTokens: Number(event.target.value) }))} /></label>
            <label><span>local input chars</span><input type="number" min="1000" max="200000" value={config.maxInputChars} onChange={(event) => setConfig((current) => ({ ...current, maxInputChars: Number(event.target.value) }))} /></label>
            <label><span>injected chars / adviser</span><input type="number" min="256" max="20000" value={config.maxProposalChars} onChange={(event) => setConfig((current) => ({ ...current, maxProposalChars: Number(event.target.value) }))} /></label>
            <label className="full"><span>adviser temperature</span><input type="number" min="0" max="2" step="0.1" value={config.temperature} onChange={(event) => setConfig((current) => ({ ...current, temperature: Number(event.target.value) }))} /></label>
          </div>
          <InlineNote><code>local/*</code> targets the Local OpenAI-compatible provider. A hosted Cloudflare Worker cannot reach your laptop&apos;s loopback address; configure a network-reachable endpoint, or run ClawRouter locally with Ollama/LM Studio.</InlineNote>
          <div className="inspectorActions"><button type="button" className="buttonSecondary" disabled={!canCheck} onClick={onCheck}><RefreshCw className="buttonIcon" aria-hidden="true" /><span>Check readiness</span></button><button type="submit" disabled={!canCheck || (strategy === "ensemble" && !advisers.length)}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save fusion model</span></button></div>
        </form>
      </aside>
    </div>
  );
}

function FusionReadinessPanel({ readiness }: { readiness: FusionReadiness | null }) {
  if (!readiness) return <div className="fusionReadiness fusionReadiness-empty"><strong>Readiness pending</strong><span>Select a policy and check the draft profile before enabling it.</span></div>;
  const calls = readiness.calls.map((call) => ({ call, cost: presentCost(call.estimatedReservationMicros, call.estimateBasis, true) }));
  const estimate = readiness.executable && calls.some(({ call, cost }) => call.executable && cost.unavailable) ? "Price unavailable" : formatMicros(readiness.estimatedReservationMicros);
  const budgetNote = readiness.budgetConfigured
    ? `${readiness.remainingBudgetMicros == null ? "Budget unavailable" : `${formatMicros(readiness.remainingBudgetMicros)} remains this UTC calendar month`}${readiness.budgetSufficientForAll === false ? "; not enough for every eligible call" : ""}.`
    : "No monthly cap at this policy; provider limits still apply.";
  return (
    <section className="fusionReadiness" aria-label="Fusion readiness">
      <div className="fusionReadinessHeader">
        <div><strong>Policy preflight</strong><span><code>{readiness.policyId}</code> · {readiness.readyAdviserCount}/{readiness.adviserCount} advisers executable · {readiness.callCount} maximum calls</span></div>
        <Status label={readiness.executable ? readiness.advertisable ? "ready" : "executable" : "blocked"} tone={readiness.executable ? "active" : "revoked"} />
      </div>
      <div className="fusionReadinessCalls">
        {calls.map(({ call, cost }) => <article key={`${call.stage}-${call.index ?? "final"}`} className={call.executable ? "ready" : "blocked"}>
          <span>{call.stage === "synthesizer" ? "FINAL" : `A${call.index}`}</span>
          <div><strong>{call.model}</strong><small>{call.provider} · {call.status}</small><small>{cost.label}</small>{call.reasons.map((reason) => <em key={reason}>{reason}</em>)}</div>
          <b>{cost.value}</b>
        </article>)}
      </div>
      <div className="fusionReadinessEstimate"><span>Eligible-call reservation estimate</span><strong>{estimate}</strong><small>{readiness.estimateNote} {budgetNote}</small></div>
    </section>
  );
}

function shortFusionModel(model: string) {
  const value = model.split("/").at(-1) ?? model;
  return value.length > 18 ? `${value.slice(0, 16)}…` : value;
}

export function UpstreamGrantPanel({ policies, providers, grants, selected, form, setForm, error, onSave, onEdit, onNew, onRefresh, onRefreshQuota, onAuthorize, onRevoke, ready, busy, authorizationBusy }: {
  policies: AccessPolicy[];
  providers: ProviderRow[];
  grants: UpstreamGrant[];
  selected?: UpstreamGrant;
  form: UpstreamGrantForm;
  setForm: (form: UpstreamGrantForm) => void;
  error: string;
  onSave: (event: FormEvent) => void;
  onEdit: (grant: UpstreamGrant) => void;
  onNew: () => void;
  onRefresh: (grant: UpstreamGrant) => void;
  onRefreshQuota: (grant: UpstreamGrant) => void;
  onAuthorize: () => void;
  onRevoke: (grant: UpstreamGrant) => void;
  ready: boolean;
  busy: boolean;
  authorizationBusy: boolean;
}) {
  const mutationDisabled = !ready || busy;
  const active = grants.filter((grant) => grant.enabled).length;
  const usable = grants.filter((grant) => grant.usable && grant.quotaStatus !== "cooldown").length;
  const refreshable = grants.filter((grant) => grant.refreshConfigured && grant.hasRefreshToken).length;
  const selectedProvider = providers.find((provider) => provider.id === form.provider);
  const authorizationKind = selectedProvider?.auth?.authorization?.grantKind;
  const quotaProbe = Boolean(selectedProvider?.quota?.probes?.some((probe) => probe.grantKinds?.includes(form.kind) && (!probe.requiresRefreshToken || selected?.hasRefreshToken)));
  const keepWarmDefault = (provider: ProviderRow | undefined, kind: UpstreamGrant["kind"]) => kind === "subscription" && provider?.auth?.grantTransports?.subscription?.maintenance?.keepWarm?.defaultEnabled === true;
  return (
    <div className="entityLayout">
      <section className="mainPane">
        <div className="overviewStrip">
          <Metric label="active grants" value={String(active)} meta={`${grants.length} total`} />
          <Metric label="usable" value={String(usable)} meta="ready for routing" />
          <Metric label="refreshable" value={String(refreshable)} meta="rotatable OAuth grants" />
        </div>
        <div className="tableSectionHeader"><div><strong>Upstream credentials</strong><span>Policy and tenant scoped provider access</span></div><button type="button" onClick={onNew}><Plus className="buttonIcon" aria-hidden="true" /><span>New grant</span></button></div>
        <EntityTable
          columns={["connection", "scope", "provider", "priority", "state"]}
          columnTemplate="minmax(220px, 1.4fr) minmax(150px, 1fr) minmax(130px, .8fr) 90px 100px"
          rows={grants.map((grant) => { const state = grantRoutingState(grant); return { id: grant.key, active: selected?.key === grant.key, onClick: () => onEdit(grant), cells: [<EntityName icon={ServerCog} title={grant.label || grant.tokenRef} subtitle={`${grant.tokenRef} · ${grant.kind.replace("_", " ")}`} />, `${grant.scope === "policies" ? "policy" : "tenant"} · ${grant.scopeId}`, grant.provider ?? "legacy", String(grant.priority), <Status label={state.label} tone={state.tone} />] }; })}
        />
      </section>
      <aside className="inspector">
        <form onSubmit={onSave}>
          <InspectorHeader icon={ServerCog} title={selected ? "Edit upstream grant" : "New upstream grant"} subtitle={selected?.key ?? "provider credential"} />
          {!ready ? <InlineNote>Upstream accounts have not loaded. Wait for the refresh, or retry it, before saving.</InlineNote> : null}
          {error ? <InlineError message={error} /> : null}
          {selectedProvider?.id === "openai" && !authorizationKind ? <InlineNote><strong>OpenAI subscription Connect is unavailable in the bundled provider.</strong> Use an OpenAI Platform API key for ClawRouter, or sign in to Codex directly for subscription access. Saving a subscription token does not establish provider approval or upstream compatibility. <a href="https://github.com/openclaw/clawrouter/blob/main/docs/openai-subscriptions.md" target="_blank" rel="noreferrer">OpenAI setup and subscription limits</a></InlineNote> : null}
          {selected ? <GrantExpiry grant={selected} /> : null}
          <div className="formGrid compact">
            <label><span>scope</span><select value={form.scope} disabled={Boolean(selected)} onChange={(event) => setForm({ ...form, scope: event.target.value as UpstreamGrantForm["scope"], scopeId: event.target.value === "policies" ? policies[0]?.policyId ?? "" : "default" })}><option value="policies">policy</option><option value="tenants">tenant</option></select></label>
            <label><span>scope id</span>{form.scope === "policies" ? <select value={form.scopeId} disabled={Boolean(selected)} onChange={(event) => setForm({ ...form, scopeId: event.target.value })}>{!policies.some((policy) => policy.policyId === form.scopeId) ? <option value={form.scopeId}>{form.scopeId ? `${form.scopeId} (unavailable)` : "Select a policy"}</option> : null}{policies.map((policy) => <option key={policy.policyId} value={policy.policyId}>{policy.policyId}</option>)}</select> : <input value={form.scopeId} readOnly={Boolean(selected)} onChange={(event) => setForm({ ...form, scopeId: event.target.value })} />}</label>
            <label><span>provider</span><select value={form.provider} disabled={Boolean(selected)} onChange={(event) => { const provider = providers.find((item) => item.id === event.target.value); const kind = provider?.auth?.authorization?.grantKind ?? form.kind; setForm({ ...form, provider: event.target.value, kind, tokenRef: !form.tokenRef || form.tokenRef === form.provider ? event.target.value : form.tokenRef, keepWarm: keepWarmDefault(provider, kind) }); }}>{!selectedProvider ? <option value={form.provider}>{form.provider ? `${form.provider} (unavailable)` : "Select a provider"}</option> : null}{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.display_name}</option>)}</select></label>
            <label><span>kind</span><select value={form.kind} disabled={Boolean(selected)} onChange={(event) => { const kind = event.target.value as UpstreamGrant["kind"]; setForm({ ...form, kind, credential: "", credentialBundle: "", accessToken: "", refreshToken: "", keepWarm: keepWarmDefault(selectedProvider, kind) }); }}><option value="api_key">API key</option><option value="oauth">OAuth</option><option value="subscription">subscription</option></select></label>
            <label className="full"><span>token reference</span><input value={form.tokenRef} readOnly={Boolean(selected)} onChange={(event) => setForm({ ...form, tokenRef: event.target.value })} /></label>
            <label className="full"><span>label</span><input value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label>
            <label><span>pool priority</span><input inputMode="numeric" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} /></label>
            <label><span>routing weight</span><input inputMode="decimal" value={form.weight} onChange={(event) => setForm({ ...form, weight: event.target.value })} /></label>
            {form.kind === "api_key" ? <label className="full"><span>{selected?.hasCredential ? "replace API key" : "API key"}</span><input type="password" autoComplete="off" value={form.credential} onChange={(event) => setForm({ ...form, credential: event.target.value })} /></label> : <label className="full"><span>{selected?.hasAccessToken ? "replace access token" : "access token"}</span><input type="password" autoComplete="off" value={form.accessToken} onChange={(event) => setForm({ ...form, accessToken: event.target.value })} /></label>}
            {form.kind === "api_key" ? <label className="full"><span>{selected?.credentialFields.length ? "replace credential bundle JSON" : "credential bundle JSON"}</span><textarea value={form.credentialBundle} onChange={(event) => setForm({ ...form, credentialBundle: event.target.value })} placeholder={'{"accessKeyId":"...","secretAccessKey":"...","sessionToken":"..."}'} /></label> : null}
            {form.kind !== "api_key" ? <label className="full"><span>{selected?.hasRefreshToken ? "replace refresh token" : "refresh token"}</span><input type="password" autoComplete="off" value={form.refreshToken} onChange={(event) => setForm({ ...form, refreshToken: event.target.value })} /></label> : null}
            {form.kind === "subscription" ? <label className="full"><span>account id</span><input value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })} /></label> : null}
            {form.kind === "subscription" ? <label className="full"><span>keep warm</span><select value={form.keepWarm ? "enabled" : "disabled"} onChange={(event) => setForm({ ...form, keepWarm: event.target.value === "enabled" })}><option value="enabled">enabled · provider default</option><option value="disabled">disabled · quota polling only</option></select></label> : null}
            <label><span>expires at</span><input value={form.expiresAt} onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} placeholder="ISO-8601 or blank" /></label>
            <label><span>state</span><select value={form.enabled ? "enabled" : "disabled"} onChange={(event) => setForm({ ...form, enabled: event.target.value === "enabled" })}><option value="enabled">enabled</option><option value="disabled">disabled</option></select></label>
          </div>
          <InlineNote>Lower priorities are fallback tiers. The policy chooses how grants within the active tier rotate. Weight affects weighted and sticky selection. Claude setup tokens go in the access-token field with refresh token left blank. Claude keep-warm defaults on and can be disabled because it consumes provider capacity. Secret values are write-only.</InlineNote>
          {selected ? <GrantRefreshHealth grant={selected} /> : null}
          {selected ? <dl className="facts"><dt>primary secret</dt><dd>{selected.hasCredential || selected.hasAccessToken || selected.credentialFields.length ? "stored" : "missing"}</dd><dt>credential fields</dt><dd>{selected.credentialFields.length ? selected.credentialFields.join(", ") : "none"}</dd><dt>refresh token</dt><dd>{selected.hasRefreshToken ? "stored" : "none"}</dd><dt>refresh config</dt><dd>{selected.refreshConfigured ? "manifest approved" : "none"}</dd><dt>routing state</dt><dd>{grantRoutingState(selected).label}</dd><dt>selections</dt><dd>{selected.selectedCount}{selected.lastSelectedAt ? ` · last ${quotaTimestamp(selected.lastSelectedAt)}` : ""}</dd><dt>provider signal</dt><dd>{selected.lastProviderSignal ? `${selected.lastProviderSignal.replace("_", " ")} · ${quotaTimestamp(selected.quotaObservedAt)}` : "not observed"}</dd><dt>cooldown</dt><dd>{selected.cooldownUntil ? `until ${quotaTimestamp(selected.cooldownUntil)}` : "none"}</dd><dt>quota windows</dt><dd>{selected.quotaWindows.length ? selected.quotaWindows.map(quotaWindowLabel).join("; ") : "not reported"}</dd></dl> : null}
          <div className="inspectorActions">{authorizationKind ? <button type="button" disabled={mutationDisabled || authorizationBusy || !form.scopeId || !form.tokenRef || !form.provider} onClick={onAuthorize}><LogIn className="buttonIcon" aria-hidden="true" /><span>{selected ? "Reconnect" : "Connect"} with provider</span></button> : null}<button type="submit" className={authorizationKind ? "buttonSecondary" : undefined} disabled={mutationDisabled || !form.scopeId || !form.tokenRef || !form.provider}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save grant</span></button>{selected?.refreshConfigured && selected.hasRefreshToken ? <button type="button" className="buttonSecondary" disabled={mutationDisabled || !selected.enabled} onClick={() => onRefresh(selected)}><RefreshCw className="buttonIcon" aria-hidden="true" /><span>Refresh token</span></button> : null}{selected && quotaProbe ? <button type="button" className="buttonSecondary" disabled={mutationDisabled || !selected.enabled} onClick={() => onRefreshQuota(selected)}><RefreshCw className="buttonIcon" aria-hidden="true" /><span>Refresh quota</span></button> : null}{selected ? <button type="button" className="buttonDanger" disabled={mutationDisabled || Boolean(selected.revokedAt)} onClick={() => onRevoke(selected)}><CircleSlash2 className="buttonIcon" aria-hidden="true" /><span>Revoke</span></button> : null}</div>
        </form>
      </aside>
    </div>
  );
}

function grantRoutingState(grant: UpstreamGrant): { label: string; tone: OutcomeTone } {
  if (grant.revokedAt) return { label: "revoked", tone: "revoked" };
  if (!grant.enabled) return { label: "paused", tone: "neutral" };
  if (!grant.usable) return { label: "blocked", tone: "revoked" };
  if (grant.quotaStatus === "cooldown") return { label: "cooldown", tone: "neutral" };
  if (grant.quotaStatus === "limited") return { label: "limited", tone: "neutral" };
  return { label: "usable", tone: "active" };
}

function quotaTimestamp(value: string | null | undefined): string {
  if (!value) return "unknown";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function quotaWindowLabel(window: UpstreamGrant["quotaWindows"][number]): string {
  const remaining = window.remaining == null ? "?" : String(window.remaining), limit = window.limit == null ? "?" : String(window.limit);
  return `${window.id}${window.window ? ` (${window.window})` : ""} ${remaining}/${limit}${window.unit ? ` ${window.unit}` : ""}${window.resetAt ? ` resets ${quotaTimestamp(window.resetAt)}` : ""}`;
}

export function AssignmentRulePanel({ policies, rules, selected, form, setForm, error, onSave, onEdit, onNew, onReconcile, busy }: {
  policies: AccessPolicy[];
  rules: AssignmentRule[];
  selected?: AssignmentRule;
  form: AssignmentRuleForm;
  setForm: (form: AssignmentRuleForm) => void;
  error: string;
  onSave: (event: FormEvent) => void;
  onEdit: (rule: AssignmentRule) => void;
  onNew: () => void;
  onReconcile: () => void;
  busy: boolean;
}) {
  const ruleIdInput = useRef<HTMLInputElement>(null);
  function openNewRule() {
    // The same input is read-only until the new draft is rendered.
    flushSync(onNew);
    ruleIdInput.current?.focus();
  }
  return (
    <div className="entityLayout">
      <section className="mainPane">
        <div className="overviewStrip">
          <Metric label="active rules" value={String(rules.filter((rule) => rule.enabled).length)} meta={`${rules.length} total`} />
          <Metric label="email rules" value={String(rules.filter((rule) => rule.kind.startsWith("email") || rule.kind === "exact_email").length)} meta="reconcile on rule change" />
          <Metric label="GitHub rules" value={String(rules.filter((rule) => rule.kind.startsWith("github")).length)} meta="verified evidence only" />
        </div>
        <div className="tableSectionHeader"><div><strong>Automatic assignments</strong><span>Identity evidence to managed group access</span></div><div className="inlineActions"><button type="button" className="buttonSecondary" onClick={onReconcile} disabled={busy}><RefreshCw className="buttonIcon" aria-hidden="true" /><span>Reconcile all</span></button><button type="button" onClick={openNewRule} disabled={busy}><Plus className="buttonIcon" aria-hidden="true" /><span>New rule</span></button></div></div>
        <EntityTable columns={["rule", "match", "groups", "policies", "state"]} columnTemplate="minmax(180px, 1fr) minmax(220px, 1.4fr) 90px 90px 100px" rows={rules.map((rule) => ({ id: rule.ruleId, active: selected?.ruleId === rule.ruleId, onClick: () => onEdit(rule), cells: [<EntityName icon={Users} title={rule.ruleId} subtitle={rule.provenance} />, `${rule.kind.replaceAll("_", " ")} · ${rule.subject}`, String(rule.groups.length), String(rule.policyIds.length), <Status label={rule.enabled ? "active" : "disabled"} tone={rule.enabled ? "active" : "revoked"} />] }))} />
      </section>
      <aside className="inspector">
        <form onSubmit={onSave}>
          <InspectorHeader icon={Users} title={selected ? "Edit assignment rule" : "New assignment rule"} subtitle={selected?.generatedGroup ?? "managed identity access"} />
          {error ? <InlineError message={error} /> : null}
          <div className="formGrid compact">
            <label className="full"><span>rule id</span><input ref={ruleIdInput} value={form.ruleId} readOnly={Boolean(selected)} onChange={(event) => setForm({ ...form, ruleId: event.target.value })} /></label>
            <label><span>match kind</span><select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as AssignmentRule["kind"] })}><option value="exact_email">exact email</option><option value="email_domain">email domain</option><option value="github_org">GitHub organization</option><option value="github_team">GitHub team</option></select></label>
            <label><span>priority</span><input inputMode="numeric" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} /></label>
            <label className="full"><span>subject</span><input value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder={form.kind === "exact_email" ? "user@example.com" : form.kind === "email_domain" ? "example.com" : form.kind === "github_team" ? "org/team" : "organization"} /></label>
            <label className="full"><span>groups</span><input value={form.groups} onChange={(event) => setForm({ ...form, groups: event.target.value })} placeholder="maintainers, docs" /></label>
            <label className="full"><span>provenance</span><input value={form.provenance} onChange={(event) => setForm({ ...form, provenance: event.target.value })} /></label>
            <label><span>state</span><select value={form.enabled ? "enabled" : "disabled"} onChange={(event) => setForm({ ...form, enabled: event.target.value === "enabled" })}><option value="enabled">enabled</option><option value="disabled">disabled</option></select></label>
            <label className="checkLabel"><input type="checkbox" checked={form.revokeOnLoss} onChange={(event) => setForm({ ...form, revokeOnLoss: event.target.checked })} /><span>revoke on loss</span></label>
          </div>
          <div className="sectionTitle">Managed policies</div>
          <div className="serviceMatrix">{policies.map((policy) => <label key={policy.policyId}><input type="checkbox" checked={form.policyIds.includes(policy.policyId)} onChange={() => setForm({ ...form, policyIds: form.policyIds.includes(policy.policyId) ? form.policyIds.filter((id) => id !== policy.policyId) : [...form.policyIds, policy.policyId].sort() })} /><span>{policy.policyId}</span><small>{policy.providers.length ? `${policy.providers.length} services` : "all services"}</small></label>)}</div>
          <div className="inspectorActions"><button type="submit" disabled={busy || !form.ruleId || !form.subject.trim() || !form.provenance.trim()}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save rule</span></button></div>
        </form>
      </aside>
    </div>
  );
}

export function CredentialPanel({ policies, credentials, selected, form, setForm, feedback, onSetExpiry, onIssue, onEdit, onRevoke, onRotate, onNew, busy }: {
  policies: AccessPolicy[];
  credentials: ProxyCredential[];
  selected?: ProxyCredential;
  form: CredentialForm;
  setForm: (form: CredentialForm) => void;
  feedback: CredentialFeedback;
  onSetExpiry: (credential: ProxyCredential, expiresAt: string) => Promise<void>;
  onIssue: (event: FormEvent) => void;
  onEdit: (credential: ProxyCredential) => void;
  onRevoke: (credential: ProxyCredential) => void;
  onRotate: (credential: ProxyCredential) => void;
  onNew: () => void;
  busy: boolean;
}) {
  const outcomes = new Map(credentials.map((credential) => [credential.credentialId, credentialOutcome(credential, policies)]));
  const selectedOutcome = selected ? outcomes.get(selected.credentialId) : undefined;
  const policyAvailable = policies.some((policy) => policy.policyId === form.policyId && policy.enabled);
  return (
    <div className="entityLayout">
      <section className="mainPane">
        <div className="overviewStrip">
          <Metric label="active credentials" value={String(Array.from(outcomes.values()).filter((outcome) => outcome.active).length)} meta={`${credentials.length} total`} />
          <Metric label="bound policies" value={String(new Set(credentials.map((credential) => credential.policyId)).size)} meta={`${policies.length} available`} />
          <Metric label="inactive" value={String(Array.from(outcomes.values()).filter((outcome) => !outcome.active).length)} meta="revoked, stale, or policy-disabled" />
        </div>
        <div className="tableSectionHeader"><div><strong>Issued credentials</strong><span>Machine access bound to policies</span></div><button type="button" onClick={onNew}><Plus className="buttonIcon" aria-hidden="true" /><span>New credential</span></button></div>
        <EntityTable columns={["credential", "policy", "owner", "state"]} columnTemplate="minmax(190px, 1.25fr) minmax(150px, .9fr) minmax(180px, 1fr) 110px" rows={credentials.map((credential) => { const outcome = outcomes.get(credential.credentialId)!; return { id: credential.credentialId, active: selected?.credentialId === credential.credentialId, onClick: () => onEdit(credential), cells: [<EntityName icon={KeyRound} title={credential.credentialId} subtitle={credentialExpiryLabel(credential.expiresAt).label} />, credential.policyId, credential.principalId ?? "unassigned", <Status label={outcome.label} tone={outcome.tone} />] }; })} />
      </section>
      <aside className="inspector">
        <InspectorHeader icon={KeyRound} title={selected ? "Selected credential" : "New credential"} subtitle={selected ? "rotate its secret or revoke access" : "creates a new secret for one policy"} />
        <CredentialNotice state={feedback} />
        {selected ? <>
          <dl className="facts"><dt>id</dt><dd>{selected.credentialId}</dd><dt>policy</dt><dd>{selected.policyId}</dd><dt>owner</dt><dd>{selected.principalId ?? "unassigned"}</dd><dt>state</dt><dd>{selectedOutcome?.label ?? "inactive"}</dd><dt>expiry</dt><dd>{selected.expiresAt ?? "Legacy · no expiry"}</dd><dt>service tiers</dt><dd>{selected.serviceTiers?.join(", ") ?? "inherit policy"}</dd></dl>
          <CredentialExpiryEditor key={selected.credentialId + selected.expiresAt} credential={selected} busy={busy} onSave={onSetExpiry} />
          <InlineNote>Renewal replaces the secret and resets its expiry. The policy and owner stay the same; the previous secret stops working.</InlineNote>
          <div className="inspectorActions"><button type="button" className="buttonSecondary" disabled={busy || !selected.enabled || selected.policyEnabled === false || selected.generationMatches === false || selected.principalEnabled === false} onClick={() => onRotate(selected)}>Renew credential</button><button type="button" className="buttonDanger" disabled={busy || !selected.enabled} onClick={() => onRevoke(selected)}><CircleSlash2 className="buttonIcon" aria-hidden="true" /><span>Revoke credential</span></button></div>
        </> : <form onSubmit={onIssue}>
          <div className="formGrid compact">
            <label className="full"><span>credential id</span><input value={form.credentialId} maxLength={128} onChange={(event) => setForm({ ...form, credentialId: event.target.value })} placeholder="auto-generated when blank" /></label>
            <label className="full"><span>policy</span><select value={form.policyId} onChange={(event) => setForm({ ...form, policyId: event.target.value })}>{!policies.some((policy) => policy.policyId === form.policyId) ? <option value={form.policyId}>{form.policyId ? `${form.policyId} · unavailable` : "Select a policy"}</option> : null}{policies.map((policy) => <option key={policy.policyId} value={policy.policyId} disabled={!policy.enabled}>{policy.policyId}{policy.enabled ? "" : " · disabled"}</option>)}</select></label>
            <label className="full"><span>Expires at (UTC)</span><input type="datetime-local" value={form.expiresAt} onChange={event => setForm({ ...form, expiresAt: event.target.value })} /></label>
            <KeyTierControls policy={policies.find(policy => policy.policyId === form.policyId)} fast={form.fast} ultrafast={form.ultrafast} onFast={fast => setForm({ ...form, fast })} onUltrafast={ultrafast => setForm({ ...form, ultrafast })} />
            <label className="full"><span>owner email</span><input type="email" value={form.principalId} onChange={(event) => setForm({ ...form, principalId: event.target.value })} placeholder="required for per-user retention exemption" /></label>
          </div>
          {form.policyId && !policyAvailable ? <InlineNote>This policy is unavailable. Choose an enabled policy before issuing the credential.</InlineNote> : null}
          <InlineNote>The owner sees policy retention status through the token profile and response header. Their exemption wins before content is stored.</InlineNote>
          <div className="inspectorActions"><button type="submit" disabled={busy || !policyAvailable}><Plus className="buttonIcon" aria-hidden="true" /><span>Issue credential</span></button></div>
        </form>}
      </aside>
    </div>
  );
}

export function BindingPanel({ policies, bindings, selected, missing, form, setForm, error, onSave, onEdit, onNew, busy }: {
  policies: AccessPolicy[];
  bindings: PolicyBinding[];
  selected?: PolicyBinding;
  missing: boolean;
  form: BindingForm;
  setForm: (form: BindingForm) => void;
  error: string;
  onSave: (event: FormEvent) => void;
  onEdit: (binding: PolicyBinding) => void;
  onNew: () => void;
  busy: boolean;
}) {
  const policiesById = new Map(policies.map((policy) => [policy.policyId, policy]));
  const target = policiesById.get(form.policyId);
  const editing = Boolean(selected) || missing;
  const canSave = !missing && (Boolean(target) || isBindingDisableOnly(form, selected));
  return (
    <div className="entityLayout">
      <section className="mainPane">
        <div className="overviewStrip">
          <Metric label="enabled bindings" value={String(bindings.filter((binding) => binding.enabled).length)} meta={`${bindings.length} total`} />
          <Metric label="users" value={String(new Set(bindings.filter((binding) => binding.principalType === "user").map((binding) => binding.principalId)).size)} meta="direct principals" />
          <Metric label="groups" value={String(new Set(bindings.filter((binding) => binding.principalType === "group").map((binding) => binding.principalId)).size)} meta="inherited principals" />
        </div>
        <div className="tableSectionHeader"><div><strong>Principal bindings</strong><span>Explicit policy assignment and priority</span></div><button type="button" onClick={onNew} disabled={busy}><Plus className="buttonIcon" aria-hidden="true" /><span>New binding</span></button></div>
        <EntityTable columns={["principal", "type", "policy", "priority", "state"]} columnTemplate="minmax(220px, 1.4fr) 90px minmax(170px, 1fr) 80px 120px" rows={bindings.map((binding) => {
          const policy = policiesById.get(binding.policyId);
          const state = !binding.enabled ? "disabled" : !policy ? "unavailable" : !policy.enabled ? "policy disabled" : "enabled";
          return { id: bindingKey(binding), active: selected ? bindingKey(selected) === bindingKey(binding) : false, onClick: () => onEdit(binding), cells: [<EntityName icon={Users} title={binding.principalId} subtitle={binding.principalType === "group" ? "inherited by group members" : "direct identity binding"} />, binding.principalType, binding.policyId, binding.priority, <Status label={state} tone={state === "enabled" ? "active" : state === "disabled" ? "revoked" : "neutral"} />] };
        })} />
      </section>
      <aside className="inspector">
        <form onSubmit={onSave}>
          <InspectorHeader icon={Users} title={editing ? "Edit binding" : "New binding"} subtitle="assign one policy to one principal" />
          {error ? <InlineError message={error} /> : null}
          {missing ? <InlineNote>This binding is no longer listed. Select another binding or start a new one.</InlineNote> : null}
          <div className="formGrid compact">
            <label><span>principal type</span><select value={form.principalType} disabled={editing} onChange={(event) => setForm({ ...form, principalType: event.target.value as BindingForm["principalType"] })}><option value="group">group</option><option value="user">user</option></select></label>
            <label><span>priority</span><input inputMode="numeric" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} /></label>
            <label className="full"><span>principal</span><input value={form.principalId} readOnly={editing} onChange={(event) => setForm({ ...form, principalId: event.target.value })} placeholder={form.principalType === "group" ? "maintainers" : "user@example.com"} /></label>
            <label className="full"><span>policy</span><select value={form.policyId} disabled={editing} onChange={(event) => setForm({ ...form, policyId: event.target.value })}>
              {!target ? <option value={form.policyId} disabled>{form.policyId ? `${form.policyId} · unavailable` : policies.length ? "Select a policy" : "No policies available"}</option> : null}
              {policies.map((policy) => <option key={policy.policyId} value={policy.policyId}>{policy.policyId}{policy.enabled ? "" : " · disabled"}</option>)}
            </select></label>
            <label className="full"><span>state</span><select value={form.enabled ? "enabled" : "disabled"} onChange={(event) => setForm({ ...form, enabled: event.target.value === "enabled" })}><option value="enabled">enabled</option><option value="disabled">disabled</option></select></label>
          </div>
          {!missing && form.policyId && !target ? <InlineNote>{!selected ? "Choose an available policy to save this binding." : selected.enabled ? `This policy isn’t listed. To ask the server to disable the binding, keep priority at ${selected.priority}.` : "This binding is disabled. Its policy must be available before you can change it."}</InlineNote> : null}
          <div className="inspectorActions"><button type="submit" disabled={busy || !canSave || !form.principalId.trim()}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save binding</span></button></div>
        </form>
      </aside>
    </div>
  );
}

export function PolicyPanel({ keys, selected, providers, form, setForm, error, dirty, missing, ready, onDiscard, onSave, onNew, onEdit, onRevoke, onPreset, onToggleProvider, onSetProviderGroup, busy }: {
  keys: AccessPolicy[];
  selected?: AccessPolicy;
  providers: ProviderRow[];
  form: PolicyForm;
  setForm: (patch: Partial<PolicyForm>) => void;
  error: string;
  dirty: boolean;
  missing: boolean;
  ready: boolean;
  onDiscard: () => void;
  onSave: (event: FormEvent) => void;
  onNew: () => void;
  onEdit: (key: AccessPolicy) => void;
  onRevoke: (policyId: string) => void;
  onPreset: (role: keyof typeof rolePresets) => void;
  onToggleProvider: (id: string) => void;
  onSetProviderGroup: (ids: string[], checked: boolean) => void;
  busy: boolean;
}) {
  const policyFormId = useId();
  const firstEditable = useRef<HTMLInputElement>(null);
  const returnAfterDiscard = useRef(false);
  function discardChanges(event: React.MouseEvent<HTMLButtonElement>) {
    // The button disappears on reset. Don't scroll pointer users away from the actions.
    returnAfterDiscard.current = event.detail === 0;
    onDiscard();
  }
  React.useLayoutEffect(() => {
    if (!dirty && returnAfterDiscard.current) {
      returnAfterDiscard.current = false;
      firstEditable.current?.focus();
    }
  }, [dirty]);
  const [providerQuery, setProviderQuery] = useState("");
  const providerGroups = groupedProviders(providers, providerQuery);
  const visibleProviderCount = providerGroups.reduce((total, group) => total + group.providers.length, 0);
  const formServiceLabel = form.allProviders ? "all services" : `${form.providers.length} selected service${form.providers.length === 1 ? "" : "s"}`;
  const formSelectionLabel = form.allProviders ? `all services · ${visibleProviderCount} shown` : `${form.providers.length} selected · ${visibleProviderCount} shown`;
  const activeGrantCount = keys.filter((key) => key.enabled).length;
  const tenantCount = new Set(keys.map((key) => key.tenantId ?? "default")).size;
  const coveredServiceCount = keys.some((key) => key.enabled && key.providers.length === 0)
    ? providers.length
    : new Set(keys.filter((key) => key.enabled).flatMap((key) => key.providers)).size;
  return (
    <div className="entityLayout grantsLayout">
      <section className="mainPane grantListPane">
        <div className="overviewStrip grantOverview">
          <Metric label="active policies" value={String(activeGrantCount)} meta={`${keys.length} total`} />
          <Metric label="tenants" value={String(tenantCount)} meta="with configured policies" />
          <Metric label="service coverage" value={String(coveredServiceCount)} meta={`${providers.length} available`} />
        </div>
        <div className="tableSectionHeader grantListHeader"><div><strong>Access policies</strong><span>{keys.length} configured policies</span></div><button type="button" onClick={onNew}><Plus className="buttonIcon" aria-hidden="true" /><span>New policy</span></button></div>
        <EntityTable
          columns={["policy", "tenant", "scope", "retention", "state"]}
          columnTemplate="minmax(170px, 1.35fr) minmax(90px, 0.7fr) minmax(96px, 0.75fr) 86px 88px"
          rows={keys.map((key) => ({ id: key.policyId, active: selected?.policyId === key.policyId, onClick: () => onEdit(key), cells: [<EntityName icon={KeyRound} title={key.policyId} subtitle={key.tokenRole ?? "custom"} />, key.tenantId ?? "default", key.providers.length ? `${key.providers.length} services` : "all services", <Status label={key.retainRequestContent ? "30 days" : "off"} tone={key.retainRequestContent ? "active" : "neutral"} />, <Status label={key.enabled ? "active" : "revoked"} tone={key.enabled ? "active" : "revoked"} />] }))}
        />
      </section>
      <aside className="inspector wideInspector grantEditor" aria-busy={busy}>
        <form id={policyFormId} onSubmit={onSave}>
          <fieldset className="grantEditorFields">
          <div className="grantEditorHeader">
            <InspectorHeader icon={KeyRound} title={form.policyId || "New access policy"} subtitle={`${form.tenantId || "default"} · ${form.tokenRole || "custom"}`} />
            <Status label={form.enabled ? "active" : "disabled"} tone={form.enabled ? "active" : "revoked"} />
          </div>
          {error ? <InlineError message={error} /> : null}
          {missing ? <InlineError message="This policy is no longer available. Your draft is preserved. Select another policy or start a new one." /> : null}
          {!ready ? <InlineNote>Saving is unavailable until policies load. You can keep editing your draft; use Retry refresh if loading fails.</InlineNote> : null}
          {dirty ? <InlineNote>Unsaved policy changes.</InlineNote> : null}
          <div className="grantSummary">
            <strong>{form.tenantId || "default"}</strong>
            <span>{form.enabled ? "will have" : "would have"} access to {formServiceLabel} under the {form.tokenRole || "custom"} role.</span>
          </div>
          <div className="editorSectionHeader"><strong>Policy template</strong><span>Apply a starting scope</span></div>
          <div className="presetRow" aria-label="policy templates">{Object.keys(rolePresets).map((role) => <button key={role} type="button" className="buttonSecondary" onClick={() => onPreset(role as keyof typeof rolePresets)}>{role}</button>)}</div>
          <div className="editorSectionHeader"><strong>Policy details</strong><span>Tenant, role, and limits</span></div>
          <div className="formGrid compact" style={{ alignItems: "start" }}>
            <label><span>policy id</span><input ref={selected ? undefined : firstEditable} value={form.policyId} readOnly={Boolean(selected) || missing} onChange={(event) => setForm({ policyId: event.target.value })} /></label>
            <label><span>tenant</span><input ref={selected ? firstEditable : undefined} value={form.tenantId} onChange={(event) => setForm({ tenantId: event.target.value })} /></label>
            <label><span>role</span><input value={form.tokenRole} onChange={(event) => setForm({ tokenRole: event.target.value })} /></label>
            <label><span>status</span><select value={form.enabled ? "active" : "disabled"} onChange={(event) => setForm({ enabled: event.target.value === "active" })}><option value="active">active</option><option value="disabled">disabled</option></select></label>
            <PolicyAmountField kind="Daily" label="daily budget ($, UTC)" value={form.dailyBudgetMicros} onChange={value => setForm({ dailyBudgetMicros: value })} />
            <PolicyAmountField kind="Weekly" label="weekly budget ($, Monday UTC)" value={form.weeklyBudgetMicros} onChange={value => setForm({ weeklyBudgetMicros: value })} />
            <label className="full"><span>Allowed service tiers · comma separated</span><input value={form.serviceTierAllowed} onChange={event => setForm({ serviceTierAllowed: event.target.value })} /></label>
            <label className="full"><span>Per-model service tiers · JSON object</span><textarea value={form.serviceTierModels} onChange={event => setForm({ serviceTierModels: event.target.value })} placeholder='{"openai/gpt-6.1-sol":["default","flex","priority","ultrafast"]}' /></label>
            <label className="full"><span>Limit hint</span><textarea maxLength={300} value={form.limitHint} onChange={event => setForm({ limitHint: event.target.value })} /></label>
            <PolicyAmountField kind="Monthly" label="monthly budget ($)" value={form.monthlyBudgetMicros} onChange={value => setForm({ monthlyBudgetMicros: value })} />
            <PolicyAmountField kind="fixed" label="Fixed request cost ($)" value={form.requestCostDollars} onChange={value => setForm({ requestCostDollars: value })} placeholder="blank = manifest-priced routes only" title="Price in US dollars, using up to six decimal places. Required for any budgeted route without manifest pricing; blank uses versioned list pricing where available." />
            <PolicyAmountField kind="capabilities" label="Price per request by capability ($) · JSON object" value={form.requestCostsDollars} onChange={value => setForm({ requestCostsDollars: value })} placeholder={'{"search.web":0.001}'} title="Enter a JSON object with prices in US dollars, using up to six decimal places. Overrides the fixed request cost for each listed capability. Blank uses the policy-wide cost or manifest pricing." />
            <label className="full"><span>model access</span><select value={form.allModels ? "all" : "selected"} onChange={event => setForm({ allModels: event.target.value === "all" })}><option value="all">all models of allowed services</option><option value="selected">selected catalog models only</option></select></label>
            {!form.allModels ? <label className="full"><span>allowed model ids · comma separated</span><textarea value={form.models} onChange={event => setForm({ models: event.target.value })} placeholder="anthropic/claude-opus-5-5" /><small>Empty denies every model. Use full catalog IDs.</small></label> : null}
            <label className="full"><span>pool status for policy holders</span><select value={form.poolStatus} onChange={event => setForm({ poolStatus: event.target.value as PolicyForm["poolStatus"] })}><option value="hidden">hidden</option><option value="visible">visible · includes pool account emails</option></select></label>
            <label className="full"><span>budget mode</span><select value={form.budgetMode} onChange={event => setForm({ budgetMode: event.target.value as PolicyForm["budgetMode"] })}><option value="soft">Soft: forward and check in parallel (fastest)</option><option value="reserve">Reserve before forwarding (hard cap)</option></select></label>
            <label className="full"><span>budget quota</span><select value={form.budgetScope} onChange={(event) => setForm({ budgetScope: event.target.value as PolicyForm["budgetScope"] })}><option value="policy">shared by policy</option><option value="principal">per maintainer</option></select></label>
            <label className="full"><span>request content retention</span><select value={form.retainRequestContent ? "enabled" : "disabled"} onChange={(event) => setForm({ retainRequestContent: event.target.value === "enabled" })}><option value="enabled">enabled · retain 30 days</option><option value="disabled">disabled</option></select></label>
          </div>
          <InlineNote>Enabled by default. Users see this setting before use. A per-user exemption always overrides the policy.</InlineNote>
          <div className="editorSectionHeader"><strong>Grant routing</strong><span>Active-tier selection and quota freshness</span></div>
          <div className="formGrid compact">
            <label><span>selection</span><select value={form.grantStrategy} onChange={(event) => setForm({ grantStrategy: event.target.value as PolicyForm["grantStrategy"] })}><option value="priority">priority · stable order</option><option value="round_robin">round robin</option><option value="least_used">least used</option><option value="most_remaining">most remaining</option><option value="threshold">threshold · consume then switch</option><option value="weighted_random">weighted random</option></select></label>
            <label><span>stickiness</span><select value={form.grantStickiness} onChange={(event) => setForm({ grantStickiness: event.target.value as PolicyForm["grantStickiness"] })}><option value="none">none</option><option value="identity">user / credential</option><option value="session">session header</option></select></label>
            <label><span>Paid environment fallback</span><select value={form.grantEnvironmentFallback ? "enabled" : "disabled"} onChange={event => setForm({ grantEnvironmentFallback: event.target.value === "enabled" })}><option value="disabled">disabled</option><option value="enabled">enabled when pool is unavailable</option></select></label>
            <label><span>Included quota reserve (%)</span><input type="number" min="0" max="50" step="1" value={form.grantIncludedQuotaReservePercent} onChange={event => setForm({ grantIncludedQuotaReservePercent: event.target.value })} /></label>
            <label><span>same-provider failover</span><select value={form.grantFailover ? "enabled" : "disabled"} onChange={(event) => setForm({ grantFailover: event.target.value === "enabled" })}><option value="enabled">enabled</option><option value="disabled">disabled</option></select></label>
            <label><span>stale quota state</span><select value={form.grantStaleState} onChange={(event) => setForm({ grantStaleState: event.target.value as PolicyForm["grantStaleState"] })}><option value="allow">fail open · allow stale</option><option value="deny">fail closed · require fresh</option></select></label>
            <label><span>fresh for (seconds)</span><input inputMode="numeric" min="30" max="86400" value={form.grantStaleAfterSeconds} onChange={(event) => setForm({ grantStaleAfterSeconds: event.target.value })} /></label>
            <label><span>switch at used (%)</span><input type="number" inputMode="decimal" min="0" max="100" step="any" value={form.grantSwitchAtUsedPercent} disabled={form.grantStrategy !== "threshold"} onChange={(event) => setForm({ grantSwitchAtUsedPercent: event.target.value })} /></label>
            <label><span>switch margin (%)</span><input type="number" inputMode="decimal" min="0" max="100" step="any" value={form.grantHysteresisPercent} disabled={form.grantStrategy !== "threshold"} onChange={(event) => setForm({ grantHysteresisPercent: event.target.value })} /></label>
            <label className="full"><span>eligible grants · optional JSON map</span><textarea value={form.eligibleGrants} onChange={(event) => setForm({ eligibleGrants: event.target.value })} placeholder={'{"openai":["team-a","team,b"],"anthropic":["production"]}'} /></label>
          </div>
          <InlineNote>Priority always defines fallback tiers; the selection mode applies within the lowest available tier. An empty provider allowlist denies every grant for that provider. Fail-closed stale state requires a fresh response-header or provider-probe observation.</InlineNote>
          </fieldset>
        </form>
        <div className="editorSectionHeader serviceAccessHeader"><div><strong>Service access</strong><span>{formSelectionLabel}</span></div>{form.allProviders ? <span className="wildcardScope">Wildcard scope · all current and future services</span> : null}</div>
        <div className="inputWithIcon providerFilter"><Search aria-hidden="true" /><input value={providerQuery} onChange={(event) => setProviderQuery(event.target.value)} placeholder="filter services" /></div>
        <div className="serviceGroups">
          {providerGroups.length ? providerGroups.map((group) => {
            const groupIds = group.providers.map((provider) => provider.id);
            const selectedCount = form.allProviders ? group.providers.length : groupIds.filter((id) => form.providers.includes(id)).length;
            return (
              <section className="serviceGroup" key={group.kind}>
                <div className="serviceGroupHeader">
                  <strong>{kindLabel(group.kind)}</strong>
                  <span>{selectedCount}/{group.providers.length}</span>
                  <button type="button" className="buttonSecondary" onClick={() => onSetProviderGroup(groupIds, true)}>All</button>
                  <button type="button" className="buttonSecondary" onClick={() => onSetProviderGroup(groupIds, false)}>None</button>
                </div>
                <div className="serviceMatrix">{group.providers.map((provider) => <label key={provider.id} title={provider.id}><input type="checkbox" form={policyFormId} checked={form.allProviders || form.providers.includes(provider.id)} onChange={() => onToggleProvider(provider.id)} /><span>{provider.display_name}</span><small>{provider.id}</small></label>)}</div>
              </section>
            );
          }) : <p>No services match this filter.</p>}
        </div>
        <div className="inspectorActions">{dirty ? <button type="button" className="buttonSecondary" disabled={missing} onClick={discardChanges}>Discard changes</button> : null}<button type="submit" form={policyFormId} disabled={!ready || busy || missing || (!form.allProviders && !form.providers.length)}><ShieldCheck className="buttonIcon" aria-hidden="true" /><span>Save policy</span></button>{selected ? <button type="button" className="buttonDanger" disabled={!ready || !selected.enabled || busy} onClick={() => onRevoke(selected.policyId)}><CircleSlash2 className="buttonIcon" aria-hidden="true" /><span>Disable policy</span></button> : null}</div>
      </aside>
    </div>
  );
}

function PolicyAmountField({ kind, label, value, onChange, placeholder = "unlimited", title }: {
  kind: PolicyBudgetPeriod | "fixed" | "capabilities"; label: string; value: string; onChange: (value: string) => void;
  placeholder?: string; title?: string;
}) {
  const id = useId();
  const [reported, setReported] = useState(false);
  const message = React.useMemo(() => {
    try {
      if (kind === "fixed") optionalRequestPriceMicros(value);
      else if (kind === "capabilities") {
        const prices = requestPricesMicros(value);
        // Amounts and count are already valid; the shared check also verifies the capability IDs.
        try { normalizeRequestCosts(prices); }
        catch { return "Use dotted capability IDs such as search.web (up to 128 characters)."; }
      } else {
        const result = parsePolicyBudget(value, kind);
        return "error" in result ? result.error : "";
      }
      return "";
    }
    catch (error) { return errorMessage(error); }
  }, [kind, value]);
  const showError = reported && Boolean(message);
  type Control = HTMLInputElement | HTMLTextAreaElement;
  const control = {
    value, title, placeholder, "aria-labelledby": id,
    "aria-invalid": showError || undefined, "aria-describedby": showError ? id + "-error" : undefined,
    ref: (input: Control | null) => { input?.setCustomValidity(message); },
    onInvalid: (event: React.InvalidEvent<Control>) => {
      event.preventDefault(); // Explain the error next to the field instead of showing a transient popup.
      setReported(true);
      if (event.currentTarget === event.currentTarget.form?.querySelector("input:invalid, select:invalid, textarea:invalid")) event.currentTarget.focus();
    },
    onChange: (event: React.ChangeEvent<Control>) => { setReported(false); onChange(event.target.value); },
  };
  return <label className={kind === "capabilities" ? "full" : undefined}>
    <span id={id}>{label}</span>
    {kind === "capabilities" ? <textarea {...control} /> : <input inputMode="decimal" {...control} />}
    {showError ? <small className="inlineError" id={id + "-error"} role="alert">{message}</small> : null}
  </label>;
}

function CredentialExpiryEditor({ credential, busy, onSave }: { credential: ProxyCredential; busy: boolean; onSave: (credential: ProxyCredential, expiresAt: string) => Promise<void> }) {
  const [value, setValue] = useState(credential.expiresAt ?? "");
  return <form onSubmit={event => { event.preventDefault(); void onSave(credential, value); }}><label><span>Expiry (ISO-8601 UTC)</span><input required value={value} onChange={event => setValue(event.target.value)} placeholder="2027-01-01T00:00:00Z" /></label><button type="submit" disabled={busy || !value}>Set expiry</button></form>;
}
