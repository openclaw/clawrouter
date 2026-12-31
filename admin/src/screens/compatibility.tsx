import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, CheckCircle2, CircleAlert, Clock3, Minus, RefreshCw } from "lucide-react";
import { compatibilityRepository, type CheckResult, type CompatibilityReport } from "../../../shared/codex-compatibility";
import { useConsole } from "../console-controller-context";
import { DashboardRequestError } from "../dashboard-fetch";

const releases = "https://github.com/openai/codex/releases";
const results = {
  passed: ["Passed", CheckCircle2], failed: ["Failed", CircleAlert],
  pending: ["Pending", Clock3], unverified: ["Not verified", Minus],
} as const;
const columns = [["routing", "Routing"], ["files", "File tasks"], ["steering", "Steering"]] as const;

function Result({ status }: { status: CheckResult }) {
  const [label, Icon] = results[status];
  return <span className={"compatResult " + status}><Icon aria-hidden="true" />{label}</span>;
}

function Summary({ report }: { report: CompatibilityReport }) {
  const { checks, latest, run, sha, attempt } = report;
  const actions = "https://github.com/" + report.repository + "/actions";
  const newest = checks.find(row => row.routing === "passed");
  const current = checks.find(row => row.version === latest);
  const failed = checks.filter(row => columns.some(([key]) => row[key] === "failed"));
  const headline = failed.length ? "Checks failed on " + failed.map(row => row.version).join(", ")
    : !latest ? "Latest release unavailable"
    : current?.routing === "passed" ? "Routing passed on " + latest
    : current?.routing === "pending" ? "Routing check pending for " + latest
    : "Codex " + latest + " is not verified";
  const runUrl = actions + "/runs/" + run;
  return <>
    <section className="compatIntro panel" aria-label="Codex release coverage">
      <div><div className="compatKicker">Codex CLI · Linux</div>
        <h2>{headline}</h2>
        <p>{newest ? "Newest routing pass: " + newest.version + ". " : "No routing pass recorded. "}These are scripted checks, not live OpenAI results.</p>
      </div>
      <a href={latest ? releases + "/tag/rust-v" + latest : releases} target="_blank" rel="noreferrer">{latest ? "Release notes · " + latest : "Codex releases"} <ArrowUpRight aria-hidden="true" /></a>
    </section>
    <section className="compatMatrix panel" aria-labelledby="compat-heading">
      <header><div><h2 id="compat-heading">Checks by version</h2><p>{report.repository} · Latest main run{report.inProgress ? " in progress" : ""} · <time dateTime={report.startedAt}>{new Date(report.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></p></div>
        <a href={runUrl + "/attempts/" + attempt} target="_blank" rel="noreferrer">View run <code>{sha.slice(0, 7)}</code><ArrowUpRight aria-hidden="true" /></a>
      </header>
      {checks.length ? <table><thead><tr><th scope="col">Codex CLI</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}<th scope="col">Evidence</th></tr></thead>
        <tbody>{checks.map(row => <tr key={row.version}>
          <th scope="row">{row.version}</th>
          {columns.map(([key, label]) => <td key={key} data-label={label}><Result status={row[key]} /></td>)}
          <td>{attempt > 1 && <span>Attempt {row.attempt} · </span>}<a href={runUrl + "/job/" + row.job} target="_blank" rel="noreferrer" aria-label={"View Codex " + row.version + " job"}>Job log <ArrowUpRight aria-hidden="true" /></a></td>
        </tr>)}</tbody></table> : <p className="compatEmpty">No native Codex jobs reported for this run.</p>}
      <footer>Not verified means a check was skipped, missing or its original outcome could not be confirmed. It does not mean the feature is broken.</footer>
    </section>
    <section className="compatNotes" aria-label="What the checks cover">
      <div><h3>Routing</h3><p>HTTP streaming, WebSockets, reconnects and account continuity.</p></div>
      <div><h3>File tasks</h3><p>{checks.some(row => row.files !== "unverified")
        ? "Checks file reads and patches over direct, single-account and pooled HTTP."
        : "No results for file reads or patches in this run."}</p></div>
      <div><h3>Steering</h3><p>Interrupting an active turn, including when completion arrives first.</p></div>
    </section>
    <div className="compatSource"><span>Public results fetched {new Date(report.checkedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · Cached for up to 10 minutes</span>
      <a href={actions + "/workflows/ci.yml?query=branch%3Amain+event%3Apush"} target="_blank" rel="noreferrer">Run history <ArrowUpRight aria-hidden="true" /></a></div>
  </>;
}

export function CompatibilityScreen() {
  const { session, request } = useConsole();
  const [report, setReport] = useState<CompatibilityReport>();
  const [unconfigured, setUnconfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const back = useRef<HTMLButtonElement>(null);
  const { gatewayOrigin, demoMode } = session;
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (demoMode) { setLoading(false); return; }
    const abort = new AbortController();
    setLoading(true);
    setUnconfigured(false);
    request<CompatibilityReport>(gatewayOrigin, "/v1/session/compatibility", { signal: abort.signal })
      .then(value => {
        if (!compatibilityRepository(value?.repository)) throw Error("Missing CI repository");
        if (!abort.signal.aborted) setReport(value);
      })
      .catch(error => {
        if (abort.signal.aborted) return;
        setReport(undefined);
        setUnconfigured(error instanceof DashboardRequestError && error.code === "compatibility_not_configured");
      })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [request, gatewayOrigin, demoMode, revision]);
  function returnToCatalog() {
    flushSync(() => session.navigateTo("catalog"));
    document.querySelector<HTMLButtonElement>('button[data-return-focus="compatibility"]')?.focus({ preventScroll: true });
  }
  return <div className="compatPage">
    <div className="compatBar"><button ref={back} className="compatLink" type="button" onClick={returnToCatalog}><ArrowLeft aria-hidden="true" />Catalog</button>
      {!demoMode && <button className="buttonSecondary" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw aria-hidden="true" />{loading ? "Checking…" : "Refresh"}</button>}</div>
    {report ? <Summary report={report} /> : <section className="compatEmpty panel" role="status">
      <h2>{demoMode ? "Demo mode" : loading ? "Checking Codex compatibility…" : unconfigured ? "Compatibility not configured" : "Results unavailable"}</h2>
      {!loading && <p>{demoMode ? "Demo mode does not fetch public CI results." : unconfigured ? "Ask your administrator to configure a public GitHub repository for CI results." : "GitHub results could not be loaded. Retry in a few minutes."}</p>}
    </section>}
  </div>;
}
