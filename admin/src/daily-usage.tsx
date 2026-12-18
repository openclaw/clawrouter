import { useEffect, useState } from "react";
import type { CompleteUsageOutcome, DailyUsage } from "../../shared/usage-report";
import { DashboardRequestError } from "./dashboard-fetch";
import { installAutoRefresh } from "./auto-refresh";
import { useConsole } from "./console-controller-context";

const day = 86_400_000;
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const count = (n: number) => n.toLocaleString("en-US");

function valid(value: DailyUsage, owner: string | null) {
  if (value?.owner !== owner || !Number.isSafeInteger(value.readAt) || !Array.isArray(value.days) || value.days.length !== 30) return false;
  const from = (Math.floor(value.readAt / day) - 29) * day;
  return value.days.every((row, i) => row.dayStartMs === from + i * day && row.successes <= row.calls
    && [row.calls, row.successes, row.reportedTokens].every(n => Number.isSafeInteger(n) && n >= 0));
}

export function UsagePanel() {
  const { session } = useConsole();
  const admin = session.value.role === "admin";
  const [gateway, setGateway] = useState(admin);
  const [period, setPeriod] = useState(7);
  if (session.demoMode) return null;
  const owner = gateway && admin ? null : session.value.email!.trim().toLowerCase();
  return <section className="dashboardPanel dailyUsage" aria-label="Usage summary">
    <header>
      <h2>{owner === null ? "Gateway usage" : "Your usage"}</h2>
      {admin && <select aria-label="Usage scope" value={gateway ? "gateway" : "personal"} onChange={e => setGateway(e.target.value === "gateway")}>
        <option value="gateway">Gateway</option><option value="personal">Mine</option>
      </select>}
      <div className="usageDays" role="group" aria-label="Usage period">
        {[7, 30].map(n => <button type="button" key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>{n} days</button>)}
      </div>
    </header>
    <DailyTotals key={owner ?? "gateway"} owner={owner} period={period} />
  </section>;
}

function DailyTotals({ owner, period }: { owner: string | null; period: number }) {
  const { request, session: { gatewayOrigin } } = useConsole();
  const [data, setData] = useState<DailyUsage | string>("Loading usage…");
  useEffect(() => {
    const controller = new AbortController();
    const path = `/v1/${owner === null ? "admin" : "session"}/usage/daily`;
    let reading = false;
    async function refresh() {
      if (reading || document.hidden) return;
      reading = true;
      try {
        const result = await request<CompleteUsageOutcome<DailyUsage>>(gatewayOrigin, path, { signal: controller.signal, cache: "no-store" });
        if (controller.signal.aborted) return;
        if (result.kind === "no_access") setData("No access policies assigned.");
        else if (result.kind === "complete" && valid(result.value, owner)) setData(result.value);
        else throw new Error("Incomplete usage");
      } catch (error) {
        if (controller.signal.aborted) return;
        setData(error instanceof DashboardRequestError && error.status === 422 && error.code === "usage_unavailable"
          ? error.message : "Usage unavailable. This panel refreshes automatically.");
      } finally { reading = false; }
    }
    void refresh();
    const stop = installAutoRefresh(refresh);
    return () => { stop(); controller.abort(); };
  }, [gatewayOrigin, owner, request]);
  if (typeof data === "string") return <p role="status">{data}</p>;
  const days = data.days.slice(-period);
  const calls = days.reduce((n, d) => n + d.calls, 0);
  const tokens = days.reduce((n, d) => n + d.reportedTokens, 0);
  const failed = days.reduce((n, d) => n + (d.calls - d.successes), 0);
  const peak = Math.max(1, ...days.map(d => d.calls));
  if (![calls, tokens, failed].every(Number.isSafeInteger)) return <p role="status">Usage totals are outside the display range.</p>;
  return <>
    <dl>
      <div><dt>Calls</dt><dd>{count(calls)}</dd></div>
      <div><dt>Reported tokens</dt><dd>{count(tokens)}</dd></div>
      <div><dt>Unsuccessful</dt><dd>{count(failed)}</dd></div>
    </dl>
    <div className="dailyBars" aria-hidden="true">
      {days.map(d => <div key={d.dayStartMs} title={`${date.format(d.dayStartMs)} UTC · ${count(d.calls)} calls`}>
        <span style={{ height: `${100 * d.calls / peak}%`, minHeight: d.calls ? 2 : 0 }} />
      </div>)}
    </div>
    {period === 7 && <div className="dayLabels" aria-hidden="true">{days.map(row => <span key={row.dayStartMs}>{weekday.format(row.dayStartMs)}</span>)}</div>}
    <div className="dailyRange"><span>{date.format(days[0].dayStartMs)}</span><span>Calls per day · UTC</span><span>Today so far</span></div>
    <details>
      <summary>Daily totals <time dateTime={new Date(data.readAt).toISOString()}>Read {new Date(data.readAt).toISOString().slice(11, 16)} UTC</time></summary>
      <p>{owner === null ? "Current and tracked former policies." : "Calls attributed to your account on policies you can access now, including sessions, former keys and tools using your keys."} Unsuccessful calls include denials. Reported tokens can include cached input. Missing counts are not estimated.</p>
      <table aria-label="Usage by UTC day"><thead><tr><th>UTC date</th><th>Calls</th><th>Reported tokens</th><th>Unsuccessful</th></tr></thead>
        <tbody>{days.slice().reverse().map(d => <tr key={d.dayStartMs}><th scope="row">{date.format(d.dayStartMs)}</th><td>{count(d.calls)}</td><td>{count(d.reportedTokens)}</td><td>{count(d.calls - d.successes)}</td></tr>)}</tbody>
      </table>
    </details>
  </>;
}
