import { MyUsageScreen } from "./screens/my-usage";
import { ConsoleRetryButton } from "./console-retry-button";
import { SubscriptionsScreen } from "./screens/subscriptions";
import React from "react";
import { Route } from "lucide-react";
import { ThemeToggle, navItems, viewTitle } from "./components";
import { DashboardScreen, CatalogScreen } from "./screens/dashboard-catalog";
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
  const { session: shell, request, catalog, access, usage, personalUsage, adminUsage, selfServiceKeys, credentialOwner, playground } = useConsole();
  const { view, value: session, status, lastUpdatedAt, demoMode, navigateTo } = shell;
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
  const personalReport = personalUsage.active && !demoMode ? personalUsage.report : null;
  const reportStatus = personalReport?.error ? (personalReport.value ? "Report stale" : "Report unavailable") : null;
  const { setForm: setPolicyForm, edit: editPolicy } = access.policies;
  const openAccessTab = (resource: AccessTab) => navigateTo("policies", { resource });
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
        </div>
      </div>
      <nav className="navTabs" aria-label="console" ref={navRef}>
        {navItems.filter(item => session.role === "admin" ? item.id !== "my-usage" : item.section === "workspace").map(navButton)}
      </nav>
      <div className="tenantSwitch" title={`${session.tenantId ?? "default"} tenant · ${session.role} · retention ${retentionLabel}`}>
        <div>
          <strong>{session.email ?? "not signed in"}</strong>
          <span>{session.tenantId ?? "default"} · {session.role} · retention {retentionLabel}</span>
        </div>
      </div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <div className="pageTitle">
          <h1 id="console-page-title">{pageTitle}</h1>
        </div>
        <div className="topActions">
          <span className={`connectionMeta connectionMeta-${reportStatus ? "error" : statusTone}`} title="Last successful access-data refresh. Access refreshes every 30 seconds while visible, on focus, and when the browser comes back online.">
            <span className="connectionDot" aria-hidden="true" />
            <strong>{reportStatus ?? statusPresentation.label}</strong>
            <span className="connectionSeparator" aria-hidden="true">·</span>
            <span>{personalReport ? "Access" : "Updated"}</span>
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

        {view === "home" ? <DashboardScreen /> : null}

        {view === "my-usage" ? <MyUsageScreen data={personalUsage} keys={selfServiceKeys.items} keyRead={credentialOwner.forSurface("personal").inventory?.keys} /> : null}

        {view === "catalog" ? (
          <CatalogScreen
            onOpenPolicy={openPolicy}
            onPlay={(offer) => {
              playground.selectTarget(offer);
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

        {view === "playground" ? <PlaygroundScreen /> : null}

        {view === "policies" && session.role === "admin" ? <PoliciesScreen /> : null}

        {view === "users" && session.role === "admin" ? <UsersScreen onOpenPolicy={openPolicy} /> : null}

        {view === "subscriptions" && session.role === "admin" ? <SubscriptionsScreen /> : null}

        {view === "usage" && session.role === "admin" ? <>
          <CompleteUsageScreen data={adminUsage} onOpenPersonal={() => navigateTo("my-usage")} />
          <details className="usageDiagnostics">
            <summary>Authoritative allowances and legacy diagnostics</summary>
            <UsageScreen request={request} keys={access.policies.items} credentials={access.credentials.items}
              services={catalog.inventory} overview={usage.adminOverview} tenants={usage.tenantSummaries}
              usageRows={usage.rows} usage={usage.snapshot} usageLoaded={usage.loaded} usageStale={usage.stale}
              usageError={usage.error} usageUpdatedAt={usage.updatedAt} />
          </details>
        </> : null}
      </main>
    </div>
  </div>;
}
