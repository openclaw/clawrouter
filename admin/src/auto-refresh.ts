export const AUTO_REFRESH_INTERVAL_MS = 30_000;

type RefreshWindow = Pick<Window, "addEventListener" | "removeEventListener" | "setInterval" | "clearInterval">;
type RefreshDocument = Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;

export function installAutoRefresh(
  refresh: (event?: Event) => void,
  windowTarget: RefreshWindow = window,
  documentTarget: RefreshDocument = document,
) {
  const refreshWhenVisible = (event?: Event) => {
    if (documentTarget.visibilityState === "visible") refresh(event);
  };
  const interval = windowTarget.setInterval(refreshWhenVisible, AUTO_REFRESH_INTERVAL_MS);
  windowTarget.addEventListener("focus", refreshWhenVisible);
  windowTarget.addEventListener("online", refreshWhenVisible);
  documentTarget.addEventListener("visibilitychange", refreshWhenVisible);

  return () => {
    windowTarget.clearInterval(interval);
    windowTarget.removeEventListener("focus", refreshWhenVisible);
    windowTarget.removeEventListener("online", refreshWhenVisible);
    documentTarget.removeEventListener("visibilitychange", refreshWhenVisible);
  };
}
