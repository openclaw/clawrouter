import { MyUsageScreen, PersonalUsageSummary } from "./screens/my-usage";
import { ConsoleRetryButton } from "./console-retry-button";
import { GrantExpiryPools } from "./grant-expiry";
import { SubscriptionsScreen } from "./screens/subscriptions";
import React from "react";
import { Route } from "lucide-react";
import { accessFormFromUser } from "./domain";
import { ThemeToggle, navItems, viewIcon, viewSubtitle, viewTitle } from "./components";
import { DashboardScreen, CatalogScreen, UserAvatar } from "./screens/dashboard-catalog";
import { PlaygroundScreen } from "./screens/playground";
import { PoliciesScreen } from "./screens/access";
import { UsageScreen } from "./screens/users-usage";
import { UsersScreen } from "./screens/users";
import { CompleteUsageScreen } from "./screens/complete-usage";
import { applyTheme, readTheme } from "./theme";
import { formatTimestamp } from "./ui-helpers";
import { useConsole } from "./console-controller-context";
import { consoleStatusPresentation } from "./status-display";
import type { AccessPolicy, AccessTab } from "./ui-types";

export function AppShell() {
  const [theme, setTheme] = React.useState(readTheme);
  React.useEffect(() => { applyTheme(theme); }, [theme]);
  const { session: shell, catalog, access, usage, personalUsage, adminUsage, request, subscriptions, selfServiceKeys, credentialOwner, playground: playgroundDomain } = useConsole();
  const { view, accessTab, value: session, status, lastUpdatedAt, demoMode, busy, navigateTo } = shell;
  const pageTitle = viewTitle(view);
  React.useLayoutEffect(() => {
    const consoleTitle = document.title;
    document.title = `${pageTitle} · ${consoleTitle}`;
    return () => { document.title = consoleTitle; };
  }, [pageTitle]);
  const navRef = React.useRef<HTMLElement>(null);
  const contentRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const current = nav.querySelector<HTMLElement>("[aria-current]");
    if (!current) return;
    const reveal = () => {
      if (nav.scrollWidth <= nav.clientWidth || (nav.contains(document.activeElement) && document.activeElement !== current)) return;
      const rail = nav.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.left < rail.left || item.right > rail.right) {
        // Reveal the destination without scrolling the page or taking keyboard focus.
        nav.scrollLeft += item.left - rail.left + (item.width - rail.width) / 2;
      }
    };
    reveal();
    if (document.fonts.status !== "loading") return;
    // The fallback font may have a shorter rail. Respect any scrolling since the first reveal.
    const initialScroll = nav.scrollLeft;
    const afterFonts = () => { if (nav.scrollLeft === initialScroll) reveal(); };
    document.fonts.addEventListener("loadingdone", afterFonts, { once: true });
    return () => document.fonts.removeEventListener("loadingdone", afterFonts);
  }, [view, session.role]);
  const refreshError = [shell.refreshError, usage.error].filter(Boolean).join("; ");
  const usageLabel = session.role === "admin" ? "Usage" : "Quota";
  const statusPresentation = consoleStatusPresentation(status, demoMode, Boolean(refreshError), shell.refreshing);
  const statusTone = statusPresentation.tone;
  const { providers, providerReadiness, accessByProvider, services, models, serviceRoutes, query, setQuery, kind, setKind, kinds, filteredServices, selectedService, setSelectedServiceId } = catalog;
  const { policies, credentials: credentialState, connections: connectionState, bindings: bindingState, upstream, assignments, fusion, users: userState } = access;
  const { items: keys, selected: selectedPolicy, form: policyForm, setForm: setPolicyForm, error: policyError, save: savePolicy, revoke, edit: editPolicy, startNew: startNewPolicy, applyPreset, toggleProvider: togglePolicyProvider, setProviderGroup: setPolicyProviderGroup } = policies;
  const { items: credentials, selected: selectedCredential, form: credentialForm, setForm: setCredentialForm, issue: issueCredential, rotate: rotateCredential, revoke: revokeCredential, edit: editCredential, startNew: startNewCredential, setExpiry: setCredentialExpiry } = credentialState;
  const { items: connections, pendingProviderIds, budgetAttempts, discardBudgetAttempt, setEnabled: setProviderConnection, setBudget: setProviderBudget } = connectionState;
  const { items: bindings, selected: selectedBinding, form: bindingForm, setForm: setBindingForm, save: saveBinding, edit: editBinding, startNew: startNewBinding } = bindingState;
  const { items: upstreamGrants, selected: selectedUpstreamGrant, form: upstreamGrantForm, setForm: setUpstreamGrantForm, save: saveUpstreamGrant, revoke: revokeUpstreamGrant, refresh: refreshUpstreamGrant, refreshQuota: refreshUpstreamGrantQuota, authorize: authorizeUpstreamGrant, edit: editUpstreamGrant, startNew: startNewUpstreamGrant } = upstream;
  const { items: assignmentRules, selected: selectedAssignmentRule, form: assignmentRuleForm, setForm: setAssignmentRuleForm, save: saveAssignmentRule, reconcile: reconcileAssignments, edit: editAssignmentRule, startNew: startNewAssignmentRule } = assignments;
  const { config: fusionConfig, setConfig: setFusionConfig, policyId: fusionPolicyId, setPolicyId: setFusionPolicyId, readiness: fusionReadiness, error: fusionError, save: saveFusion, check: checkFusion } = fusion;
  const { items: users, selected: selectedUser, setSelectedEmail: setSelectedUserEmail, form: accessForm, setForm: setAccessForm, error: userError, save: saveUser, startNew: startNewUser } = userState;
  const openAccessTab = (resource: AccessTab) => navigateTo("policies", { resource });
  const { adminOverview, tenantSummaries, rows: usageRows, snapshot: usageSnapshot, loaded: usageLoaded } = usage;
  const { form: playground, setForm: setPlayground, turns: playgroundTurns, selectedTurnId: selectedPlaygroundTurnId, setSelectedTurnId: setSelectedPlaygroundTurnId, requestMode, setRequestMode, error: playgroundError, selectedServiceRoute, running: playgroundRunning, run: runPlayground, resetConversation } = playgroundDomain;
  const retentionLabel = session.contentRetention ? session.contentRetention.enabled ? `${session.contentRetention.retentionDays}d` : "off" : "pending";
  function openPolicy(policy: AccessPolicy) {
    if (!editPolicy(policy)) return;
    openAccessTab("policies");
  }
  function navButton({ id, label, icon: Icon }: (typeof navItems)[number]) {
    // Administrators reach personal usage inside Usage, not from a second sidebar item.
    const inUsageSection = session.role === "admin" && view === "my-usage" && id === "usage";
    const current = view === id ? "page" : inUsageSection ? "location" : undefined;
    return (
      <button key={id} data-console-view={id} aria-current={current} className={current ? "active" : ""} type="button" onClick={() => navigateTo(id)}>
        <Icon className="navIcon" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }
  return <div className="appShell">
    <button className="skipNavigation" type="button" onClick={() => contentRef.current?.focus()}>Skip to main content</button>
    <aside className="sidebar">
      <div className="brandBlock">
        <span className="brandMark"><Route aria-hidden="true" /></span>
        <div>
          <strong>ClawRouter</strong>
          <span>access gateway</span>
        </div>
      </div>
      <nav className="navTabs" aria-label="console" ref={navRef}>
        <div className="navGroup">
          <span className="navGroupLabel">Workspace</span>
          {navItems.filter((item) => item.section === "workspace" && (item.id !== "my-usage" || session.role !== "admin")).map(navButton)}
        </div>
        {session.role === "admin" ? (
          <div className="navGroup">
            <span className="navGroupLabel">Administration</span>
            {navItems.filter((item) => item.section === "admin").map(navButton)}
          </div>
        ) : null}
      </nav>
      <div className="tenantSwitch" title={`${session.tenantId ?? "default"} tenant · ${session.role} · retention ${retentionLabel}`}>
        <UserAvatar email={session.email} />
        <div>
          <strong>{session.email ?? "not signed in"}</strong>
          <span>{session.tenantId ?? "default"} · {session.role} · retention {retentionLabel}</span>
        </div>
      </div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <div className="pageTitle">
          <span className="pageIcon">{React.createElement(viewIcon(view), { className: "pageIconSvg" })}</span>
          <div>
            <h1 id="console-page-title">{pageTitle}</h1>
            <p>{viewSubtitle(view)}</p>
          </div>
        </div>
        <div className="topActions">
          <span className={`connectionMeta connectionMeta-${statusTone}`} title="Last successful access-data refresh. While visible, this tab refreshes every 30 seconds, on focus, and when the browser comes back online.">
            <span className="connectionDot" aria-hidden="true" />
            <strong>{statusPresentation.label}</strong>
            <span className="connectionSeparator" aria-hidden="true">·</span>
            <span>Updated</span>
            {lastUpdatedAt ? <time dateTime={new Date(lastUpdatedAt).toISOString()}>{formatTimestamp(lastUpdatedAt)}</time> : <span>pending</span>}
          </span>
          <ThemeToggle value={theme} onChange={setTheme} />
        </div>
      </header>

      <main className="consoleContent" ref={contentRef} tabIndex={-1} aria-labelledby="console-page-title">
        {statusPresentation.showBar ? (
          <div className={`statusBar statusBar-${statusTone}${refreshError ? " refreshNotice" : ""}`} role="status" aria-live="polite">
            {refreshError ? <>
              <div className="refreshNoticeCopy">
                <strong className="refreshNoticeCaption">Refresh failed</strong>
                {shell.refreshError ? <p className="refreshNoticeImpact">{lastUpdatedAt === null ? "Some console data is unavailable." : "Displayed data may be out of date."}</p> : null}
                {usage.error ? <p className="refreshNoticeImpact">{usageLabel} data {usage.loaded ? "may be out of date." : "is unavailable."}</p> : null}
              </div>
              <ConsoleRetryButton label="Retry refresh" />
              <div className="refreshNoticeDetail">
                {shell.refreshing ? <p>Refreshing console data</p> : status !== "connected" ? <p>{status}</p> : null}
                <p>{refreshError}</p>
              </div>
            </> : <>
              <strong>{statusPresentation.label}</strong>
              <span>{shell.refreshing ? "Refreshing console data" : status}</span>
            </>}
            {demoMode ? <em>demo</em> : null}
          </div>
        ) : null}

        {view === "home" && session.role === "admin" ? <GrantExpiryPools policies={keys} grants={upstreamGrants} ready={upstream.ready} error={shell.refreshError} onOpenGrant={grant => { editUpstreamGrant(grant); openAccessTab("upstream"); }} /> : null}
        {view === "home" ? (
          <DashboardScreen
            personalUsageSummary={session.role !== "admin" ? <PersonalUsageSummary data={personalUsage} keys={selfServiceKeys.items} onOpen={() => navigateTo("my-usage")} /> : undefined}
            session={session}
            grants={upstreamGrants}
            grantsReady={upstream.ready}
            grantsError={shell.refreshError}
            onOpenGrant={(grant) => { editUpstreamGrant(grant); openAccessTab("upstream"); }}
            services={services}
            catalogNotice={catalog.catalogNotice}
            inventory={catalog.inventory}
            catalogAvailable={catalog.catalogAvailable}
            entitlementsAvailable={catalog.entitlementsAvailable}
            gatewayReadiness={catalog.gatewayReadiness}
            policies={keys}
            credentials={credentials}
            users={users}
            tenants={tenantSummaries}
            overview={adminOverview}
            usageRows={usageRows}
            usage={usageSnapshot}
            usageLoaded={usageLoaded}
            usageStale={usage.stale}
            usageError={usage.error}
            usageUpdatedAt={usage.updatedAt}
            myCredentials={selfServiceKeys.items}
            myPolicyLimits={catalog.entitlements?.policies}
            myPolicyIds={selfServiceKeys.policyIds}
            myKeyFeedback={credentialOwner.forSurface("personal")}
            myKeyScope={credentialOwner.scopeEpoch}
            myKeysBusy={busy || credentialOwner.busy}
            onMyKeyDraftChange={credentialOwner.invalidatePresentation}
            onIssueMyKey={selfServiceKeys.issue}
            onRevokeMyKey={selfServiceKeys.revoke}
            onRenameMyKey={selfServiceKeys.rename}
            onOpenCatalog={() => navigateTo("catalog")}
            onOpenPlayground={() => navigateTo("playground")}
            onOpenUsage={() => navigateTo("usage")}
            onOpenAccess={() => navigateTo("policies")}
          />
        ) : null}

        {view === "my-usage" ? <MyUsageScreen data={personalUsage} keys={selfServiceKeys.items} keyRead={credentialOwner.forSurface("personal").inventory?.keys} /> : null}

        {view === "catalog" ? (
          <CatalogScreen
            services={filteredServices}
            allServices={catalog.displayedServices}
            targets={catalog.targets}
            notice={catalog.catalogNotice}
            inventoryMode={catalog.inventoryMode}
            setInventoryMode={catalog.setInventoryMode}
            selected={selectedService}
            explicitlySelected={selectedService?.id === catalog.selectedServiceId}
            models={models}
            serviceRoutes={serviceRoutes}
            policies={keys}
            connections={connections}
            pendingProviderIds={pendingProviderIds}
            budgetAttempts={budgetAttempts}
            discardBudgetAttempt={discardBudgetAttempt}
            query={query}
            setQuery={setQuery}
            kind={kind}
            setKind={setKind}
            kinds={kinds}
            canAdminister={session.role === "admin"}
            onOpenPolicy={openPolicy}
            onSelect={(service) => setSelectedServiceId(service.id)}
            onSetConnection={setProviderConnection}
            onSetProviderBudget={setProviderBudget}
            onPlay={(offer) => {
              playgroundDomain.selectTarget(offer);
              navigateTo("playground");
            }}
            onAdd={(service) => {
              setPolicyForm((current) => ({
                allProviders: current.allProviders,
                providers: current.allProviders || current.providers.includes(service.provider) ? current.providers : [...current.providers, service.provider].sort(),
              }));
              openAccessTab("policies");
            }}
          />
        ) : null}

        {view === "playground" ? (
          <PlaygroundScreen
            form={playground}
            setForm={setPlayground}
            targets={catalog.targets}
            selection={playgroundDomain.selection}
            onSelect={playgroundDomain.selectTarget}
            assess={playgroundDomain.assess}
            advisory={playgroundDomain.advisory}
            catalogNotice={catalog.catalogNotice}
            blocker={playgroundDomain.blocker}
            selectedServiceRoute={selectedServiceRoute}
            accessByProvider={accessByProvider}
            readinessByProvider={providerReadiness}
            requestMode={requestMode}
            setRequestMode={setRequestMode}
            turns={playgroundTurns}
            selectedTurnId={selectedPlaygroundTurnId}
            setSelectedTurnId={setSelectedPlaygroundTurnId}
            error={playgroundError}
            onRun={runPlayground}
            onNewConversation={resetConversation}
            busy={busy || playgroundRunning}
          />
        ) : null}

        {view === "policies" && session.role === "admin" ? (
          <PoliciesScreen
            tab={accessTab}
            setTab={openAccessTab}
            keys={keys}
            selected={selectedPolicy}
            credentials={credentials}
            selectedCredential={selectedCredential}
            bindings={bindings}
            selectedBinding={selectedBinding}
            bindingMissing={bindingState.missing}
            upstreamGrants={upstreamGrants}
            selectedUpstreamGrant={selectedUpstreamGrant}
            upstreamBusy={upstream.busy}
            upstreamReady={upstream.ready}
            upstreamError={upstream.error}
            assignmentRules={assignmentRules}
            selectedAssignmentRule={selectedAssignmentRule}
            fusionConfig={fusionConfig}
            fusionReadiness={fusionReadiness}
            fusionPolicyId={fusionPolicyId}
            onSelectFusionPolicy={setFusionPolicyId}
            setFusionConfig={setFusionConfig}
            fusionModels={models}
            providers={providers}
            form={policyForm}
            setForm={setPolicyForm}
            credentialForm={credentialForm}
            setCredentialForm={setCredentialForm}
            bindingForm={bindingForm}
            setBindingForm={setBindingForm}
            upstreamGrantForm={upstreamGrantForm}
            setUpstreamGrantForm={setUpstreamGrantForm}
            assignmentRuleForm={assignmentRuleForm}
            setAssignmentRuleForm={setAssignmentRuleForm}
            credentialFeedback={credentialOwner.forSurface("admin")}
            error={access.error}
            policyError={policyError}
            policyDirty={policies.dirty}
            policyMissing={policies.missing}
            policyReady={policies.ready}
            policyBusy={policies.busy}
            onDiscardPolicy={policies.discard}
            fusionError={fusionError}
            onSave={savePolicy}
            onSetCredentialExpiry={setCredentialExpiry}
            onIssueCredential={issueCredential}
            onRevokeCredential={revokeCredential}
            onRotateCredential={rotateCredential}
            onNewCredential={startNewCredential}
            onSaveBinding={saveBinding}
            onSaveUpstreamGrant={saveUpstreamGrant}
            onRevokeUpstreamGrant={revokeUpstreamGrant}
            onRefreshUpstreamGrant={refreshUpstreamGrant}
            onRefreshUpstreamGrantQuota={refreshUpstreamGrantQuota}
            onAuthorizeUpstreamGrant={authorizeUpstreamGrant}
            onSaveAssignmentRule={saveAssignmentRule}
            onReconcileAssignments={reconcileAssignments}
            onSaveFusion={saveFusion}
            onCheckFusion={checkFusion}
            onNew={startNewPolicy}
            onEdit={editPolicy}
            onEditCredential={editCredential}
            onEditBinding={editBinding}
            onNewBinding={startNewBinding}
            onEditUpstreamGrant={editUpstreamGrant}
            onNewUpstreamGrant={startNewUpstreamGrant}
            onEditAssignmentRule={editAssignmentRule}
            onNewAssignmentRule={startNewAssignmentRule}
            onRevoke={revoke}
            onPreset={applyPreset}
            onToggleProvider={togglePolicyProvider}
            onSetProviderGroup={setPolicyProviderGroup}
            busy={busy}
          />
        ) : null}

        {view === "users" && session.role === "admin" ? (
          <UsersScreen
            users={users}
            selected={selectedUser}
            policies={keys}
            bindings={bindings}
            services={catalog.inventory}
            form={accessForm}
            setForm={setAccessForm}
            error={userError}
            onOpenPolicy={openPolicy}
            onSelect={(user) => {
              setSelectedUserEmail(user.email);
              setAccessForm(accessFormFromUser(user, bindings));
            }}
            onNew={startNewUser}
            onSave={saveUser}
            busy={busy}
          />
        ) : null}

        {view === "subscriptions" && session.role === "admin" ? <SubscriptionsScreen data={subscriptions} policies={keys} grants={upstreamGrants} providers={providers} refreshQuota={refreshUpstreamGrantQuota} busy={upstream.busy} actionError={upstream.error} /> : null}

        {view === "usage" && session.role === "admin" ? <><div className="personalActions"><button type="button" className="buttonSecondary" onClick={() => navigateTo("my-usage")}>My usage</button></div><CompleteUsageScreen data={adminUsage}/><details><summary>Authoritative allowances and legacy diagnostics</summary><UsageScreen request={request} keys={keys} credentials={credentials} services={catalog.inventory} overview={adminOverview} tenants={tenantSummaries} usageRows={usageRows} usage={usageSnapshot} usageLoaded={usageLoaded} usageStale={usage.stale} usageError={usage.error} usageUpdatedAt={usage.updatedAt} /></details></> : null}
      </main>
    </div>
  </div>;
}
