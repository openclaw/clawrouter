import React from "react";
import { LogIn, Route } from "lucide-react";
import { InlineError } from "../components";
import { localLogin } from "../dashboard-fetch";

export type AccessGate =
  | { kind: "checking" }
  | { kind: "denied" | "unavailable"; message: string }
  | { kind: "sign-in"; method: "loading" | "local" | "managed" | "unavailable"; message: string };

const gateTitle = { checking: "Checking access", denied: "Access denied", unavailable: "Access check unavailable", "sign-in": "Sign in" };

function guidance(gate: AccessGate) {
  switch (gate.kind) {
    case "checking": return "Waiting for the gateway to verify your session.";
    case "denied": return "If you expected access, contact your console administrator. Retry after your access changes.";
    case "unavailable": return "The gateway could not confirm your session. Check your connection and retry.";
    case "sign-in":
      switch (gate.method) {
        case "loading": return "Loading sign-in options for this console.";
        case "unavailable": return "Sign-in options could not be loaded. Retry access to check again.";
        case "local": return "This self-hosted console uses local sign-in. Paste the admin token configured for this deployment.";
        case "managed": return "Reload the console to sign in, or retry after restoring your session.";
      }
  }
}

export function LoginScreen({ gatewayOrigin, gate, onRetry }: { gatewayOrigin: string; gate: AccessGate; onRetry: () => Promise<void> }) {
  const [token, setToken] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const local = gate.kind === "sign-in" && gate.method === "local";
  const managed = gate.kind === "sign-in" && gate.method === "managed";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!local || busy || !token.trim()) return;
    setBusy(true);
    setError("");
    try {
      const failure = await localLogin(gatewayOrigin, token.trim());
      if (failure) setError(failure);
      else { setToken(""); await onRetry(); }
    } catch {
      setError("sign-in request failed; gateway unreachable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="loginShell">
      <form className="loginCard" onSubmit={submit}>
        <div className="brandBlock">
          <span className="brandMark"><Route aria-hidden="true" /></span>
          <div>
            <strong>ClawRouter</strong>
            <span>access gateway</span>
          </div>
        </div>
        <h1>{gateTitle[gate.kind]}</h1>
        <p aria-live="polite">{guidance(gate)}</p>
        {gate.kind !== "checking" && <InlineError message={gate.message} />}
        {local && error && <InlineError message={error} />}
        {local ? <><label>
          <span>admin token</span>
          <input type="password" autoComplete="current-password" autoFocus value={token} onChange={(event) => setToken(event.target.value)} />
        </label>
        <button type="submit" disabled={busy || !token.trim()}>
          <LogIn className="buttonIcon" aria-hidden="true" />
          <span>Sign in</span>
        </button></> : null}
        {managed && <button type="button" onClick={() => window.location.reload()}>Reload to sign in</button>}
        {gate.kind !== "checking" && <button type="button" className={local || managed ? "buttonSecondary" : undefined} disabled={busy} onClick={() => { setError(""); void onRetry(); }}>Retry access</button>}
      </form>
    </main>
  );
}
