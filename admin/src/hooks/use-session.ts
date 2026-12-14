import { type Dispatch, type SetStateAction, useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { consoleStatusPresentation } from "../status-display";
import { adminViews, emptySession, initialAccessTab, initialViewFromPath, viewPaths } from "../ui-config";
import { isLocalDemoAllowed } from "../ui-helpers";
import { sessionScopeKey, type CapturedSessionScope, type SessionScope } from "../session-scope";
import type { AccessTab, SessionResponse, View } from "../ui-types";

export function useSession() {
  const gatewayOrigin = window.location.origin;
  const allowDemo = isLocalDemoAllowed();
  const [view, setView] = useState<View>(initialViewFromPath);
  const [accessTab, setAccessTab] = useState<AccessTab>(initialAccessTab);
  const [value, setValue] = useState<SessionResponse>(emptySession);
  const [status, setStatusValue] = useState("connecting");
  const statusRevision = useRef(0);
  const setStatus = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    // Admission, including same-text writes, retires older refresh publications before React renders.
    statusRevision.current += 1;
    setStatusValue(next);
  }, []);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshError, setRefreshError] = useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [scopeEpoch, setScopeEpoch] = useState(0);
  const scopeRef = useRef<SessionScope>({ origin: gatewayOrigin, demo: false, session: emptySession, epoch: 0 });
  // History gets opaque keys, not service or account details. One key per launcher per scope.
  const launchFocus = useRef({ epoch: -1, byTarget: new Map<string, string>() });
  const statusPresentation = useMemo(() => consoleStatusPresentation(status, demoMode, false, refreshing), [demoMode, status, refreshing]);
  const busy = statusPresentation.tone === "pending";

  function captureScope(): CapturedSessionScope {
    const scope = scopeRef.current;
    return { ...scope, isCurrent: () => scopeRef.current.epoch === scope.epoch };
  }

  function captureStatusPublisher(): Dispatch<SetStateAction<string>> {
    const revision = statusRevision.current;
    const scope = captureScope();
    return (next) => {
      if (scope.isCurrent() && statusRevision.current === revision) setStatus(next);
    };
  }

  function accept(next: SessionResponse, demo: boolean): boolean {
    const previous = scopeRef.current;
    const changed = sessionScopeKey(previous) !== sessionScopeKey({ origin: gatewayOrigin, demo, session: next });
    scopeRef.current = { origin: gatewayOrigin, demo, session: next, epoch: previous.epoch + Number(changed) };
    setValue(next);
    setDemoMode(demo);
    if (changed) {
      setAccessTab(initialAccessTab());
      setScopeEpoch(scopeRef.current.epoch);
      setRefreshing(!demo);
      setStatus(demo ? "local demo data loaded" : "connected");
      setRefreshError("");
      setLastUpdatedAt(null);
    }
    return changed;
  }

  function invalidate(scope: CapturedSessionScope): boolean {
    if (!scope.isCurrent()) return false;
    // Reauthentication of the same account is a new lifetime, including drafts.
    scopeRef.current = { origin: gatewayOrigin, demo: false, session: emptySession, epoch: scopeRef.current.epoch + 1 };
    setScopeEpoch(scopeRef.current.epoch);
    setValue(emptySession);
    setDemoMode(false);
    setStatus("sign-in required");
    setRefreshError("");
    setLastUpdatedAt(null);
    setRefreshing(false);
    return true;
  }

  function navigateTo(nextView: View, { replace = false, resource = accessTab }: { replace?: boolean; resource?: AccessTab } = {}) {
    setView(nextView);
    const sameAccessPage = nextView === "policies" && initialViewFromPath() === "policies";
    if (nextView === "policies") setAccessTab(resource);
    if (sameAccessPage ? resource === initialAccessTab() : window.location.pathname === viewPaths[nextView]) return;
    const nextUrl = new URL(window.location.href);
    if (!sameAccessPage) nextUrl.pathname = viewPaths[nextView];
    if (nextView === "policies" && resource !== "policies") nextUrl.searchParams.set("resource", resource);
    else if (nextUrl.searchParams.has("resource")) nextUrl.searchParams.delete("resource");
    if ((view === "home" || view === "catalog") && !replace) {
      const state = window.history.state ?? {};
      const button = document.activeElement;
      const launch = (view === "home" && nextView === "catalog") || (view === "catalog" && nextView === "playground");
      const target = launch && button instanceof HTMLButtonElement && button.matches(":focus-visible")
        ? button.dataset.returnFocus : undefined;
      if (target) {
        const epoch = scopeRef.current.epoch;
        if (launchFocus.current.epoch !== epoch) launchFocus.current = { epoch, byTarget: new Map() };
        const keys = launchFocus.current.byTarget;
        const key = keys.get(target) ?? crypto.getRandomValues(new Uint32Array(4)).join("-");
        keys.set(target, key);
        window.history.replaceState({ ...state, launchFocusKey: key }, "");
      } else if (state.launchFocusKey) {
        // Leaving the same history entry a different way must not resurrect an earlier launch.
        const updated = { ...state };
        delete updated.launchFocusKey;
        window.history.replaceState(updated, "");
      }
    }
    if (replace) window.history.replaceState(null, "", nextUrl);
    else window.history.pushState(null, "", nextUrl);
    if (!sameAccessPage) window.scrollTo(0, 0);
  }

  function enforceRoleView() {
    if (value.authenticated && value.role !== "admin" && adminViews.has(view)) navigateTo("catalog", { replace: true });
  }

  function syncViewFromPath() {
    const next = initialViewFromPath();
    if (next === "policies") setAccessTab(initialAccessTab());
    const focused = document.activeElement;
    // Only follow keyboard focus tracking the departing page (or its parent section).
    const nav = focused?.matches("button[data-console-view][aria-current]:focus-visible") ? focused.closest("nav") : null;
    const key = window.history.state?.launchFocusKey;
    if ((next === "home" || next === "catalog") && key && !nav && launchFocus.current.epoch === scopeRef.current.epoch) {
      // This popstate listener runs outside React. Remount the destination before finding the exact launcher.
      flushSync(() => setView(next));
      if (document.activeElement === document.body) {
        const buttons = document.querySelectorAll<HTMLButtonElement>("button[data-return-focus]:enabled");
        const launch = Array.from(buttons).find(button => launchFocus.current.byTarget.get(button.dataset.returnFocus!) === key);
        launch?.focus({ preventScroll: true });
      }
      return;
    }
    setView(next);
    if (!nav || !focused) return;
    const rail = nav.getBoundingClientRect();
    const source = focused.getBoundingClientRect();
    // A clipped source is no longer tracking the keyboard: preserve the independently scrolled rail.
    if (source.left < rail.left || source.right > rail.right || source.top < rail.top || source.bottom > rail.bottom) return;
    const target = nav.querySelector<HTMLButtonElement>(`button[data-console-view="${next}"]`)
      // Administrators reach personal usage through Usage; members have a direct item.
      ?? (next === "my-usage" ? nav.querySelector<HTMLButtonElement>('button[data-console-view="usage"]') : null);
    // The shell reveals the current item in a horizontal rail without moving the document.
    if (target && target !== focused) target.focus({ preventScroll: nav.scrollWidth > nav.clientWidth });
  }

  return {
    gatewayOrigin,
    allowDemo,
    view,
    accessTab,
    setView,
    value,
    accept,
    invalidate,
    captureScope,
    scopeEpoch,
    status,
    setStatus,
    captureStatusPublisher,
    refreshing,
    setRefreshing,
    refreshError,
    setRefreshError,
    lastUpdatedAt,
    setLastUpdatedAt,
    demoMode,
    busy,
    navigateTo,
    enforceRoleView,
    syncViewFromPath,
  };
}
