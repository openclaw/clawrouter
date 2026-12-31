import { compatibilityRepository, type CheckResult, type CodexCheck, type CompatibilityReport } from "../shared/codex-compatibility";
import { privateJson } from "./utils";

declare const __CLAWROUTER_BUILD_REPOSITORY__: string;
const buildRepository = typeof __CLAWROUTER_BUILD_REPOSITORY__ === "string" ? __CLAWROUTER_BUILD_REPOSITORY__ : undefined;
const workflow = "/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1";
const workflowPaths = new Set([".github/workflows/ci.yml", ".github/workflows/ci.yml@main", ".github/workflows/ci.yml@refs/heads/main"]);
const versionPattern = /^native-codex \((\d+\.\d+\.\d+)(?:, [a-f0-9]{64})?\)$/;

type Step = { name: string; status: string; conclusion: string | null };
type Job = { name: string; id: number; run_id: number; run_attempt: number; head_sha: string; steps?: Step[] };
type Run = { status: string; head_branch: string; head_sha: string; event: string; id: number; run_attempt: number; run_started_at: string; path: string };

function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function outcome(job: Job, name: string, kind: "routing" | "steering" | "files"): CheckResult {
  const rows = job.steps?.filter(step => step.name === name);
  if (rows?.length !== 1) return "unverified";
  const step = rows[0];
  if (["pending", "queued", "waiting", "in_progress"].includes(step.status)) return "pending";
  if (step.status !== "completed") return "unverified";
  if (step.conclusion === "success") {
    const confirmed = (suffix: string) => {
      const receipts = job.steps?.filter(row => row.name === "Confirm Codex " + kind + suffix);
      return receipts?.length === 1 && receipts[0].status === "completed" && receipts[0].conclusion === "success";
    };
    if (confirmed(" failure")) return "failed";
    if (confirmed(" outcome")) return "passed";
  }
  if (step.conclusion === "failure" || step.conclusion === "timed_out") return "failed";
  return "unverified";
}

export async function loadCompatibility(sourceRepository: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<CompatibilityReport> {
  const repository = compatibilityRepository(sourceRepository);
  if (!repository) throw Error("Invalid CI repository");
  async function get<T>(path: string): Promise<T> {
    const response = await fetcher("https://api.github.com/repos/" + path, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "ClawRouter-Compatibility" },
      signal, redirect: "error",
    });
    if (!response.ok) throw Error("GitHub evidence unavailable");
    return response.json<T>();
  }
  const release = get<{ tag_name: string }>("openai/codex/releases/latest").then(release => /^rust-v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1] ?? null).catch(() => null);
  const source = await get<{ workflow_runs: Run[] }>(repository + workflow);
  const run = source.workflow_runs[0];
  if (!run || run.head_branch !== "main" || run.event !== "push" || !workflowPaths.has(run.path) ||
      !positive(run.id) || !positive(run.run_attempt) || !/^[a-f0-9]{40}$/.test(run.head_sha) || !Number.isFinite(Date.parse(run.run_started_at))) {
    throw Error("Missing main run");
  }
  let remainingPages = 10;
  async function readJobs(attempt?: number) {
    const path = attempt ? "/attempts/" + attempt + "/jobs?per_page=100" : "/jobs?filter=all&per_page=100";
    const url = repository + "/actions/runs/" + run.id + path;
    const native: Job[] = [];
    const ids = new Set<number>();
    let total: number | undefined;
    for (let page = 1; ; page++) {
      if (remainingPages === 0) throw Error("Incomplete job list");
      remainingPages--;
      const { jobs, total_count } = await get<{ jobs: Job[]; total_count: number }>(page === 1 ? url : url + "&page=" + page);
      total ??= total_count;
      if (!Number.isSafeInteger(total) || total < 0 || total > (page + remainingPages) * 100 ||
          total !== total_count || !Array.isArray(jobs) ||
          jobs.length !== Math.min(100, total - ids.size)) throw Error("Incomplete job list");
      for (const job of jobs) {
        if (ids.has(job.id)) throw Error("Incomplete job list");
        ids.add(job.id);
        if (versionPattern.test(job.name)) native.push(job);
      }
      if (ids.size === total) break;
    }
    if (!attempt) return native;
    return native.map(job => {
      if (job.run_attempt !== undefined && job.run_attempt !== attempt) throw Error("Ambiguous CI evidence");
      return { ...job, run_attempt: attempt };
    });
  }
  let jobs = await readJobs(run.run_attempt === 1 ? 1 : undefined);
  if (jobs.some(job => job.run_attempt === undefined)) {
    if (run.run_attempt > remainingPages) throw Error("Incomplete job list");
    const attempts = Array.from({ length: run.run_attempt }, (_, i) => readJobs(i + 1));
    jobs = (await Promise.all(attempts)).flat();
  }
  const selected = new Map<string, Job>();
  const seen = new Set<string>();
  for (const job of jobs) {
    const version = versionPattern.exec(job.name)?.[1];
    if (!version) continue;
    const key = version + ":" + job.run_attempt;
    if (!positive(job.id) || job.head_sha !== run.head_sha || job.run_id !== run.id || !positive(job.run_attempt) ||
        job.run_attempt > run.run_attempt || seen.has(key)) throw Error("Ambiguous CI evidence");
    seen.add(key);
    if ((selected.get(version)?.run_attempt ?? 0) < job.run_attempt) selected.set(version, job);
  }
  const checks: CodexCheck[] = [];
  for (const [version, job] of selected) {
    checks.push({
      version, job: job.id, attempt: job.run_attempt,
      routing: outcome(job, "Native client through real router and ledgers", "routing"),
      steering: outcome(job, "Native steering and completion-race regression", "steering"),
      files: outcome(job, "Codex file tasks over direct, single-account and pooled HTTP", "files"),
    });
  }
  checks.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }));
  const latest = await release;
  return { repository, checkedAt: new Date().toISOString(), latest, run: run.id, attempt: run.run_attempt,
    sha: run.head_sha, startedAt: run.run_started_at, checks,
    inProgress: run.status !== "completed" || checks.some(row => [row.routing, row.steering, row.files].includes("pending")) };
}

export async function compatibilityResponse(request: Request, configuredRepository = buildRepository): Promise<Response> {
  const repository = compatibilityRepository(configuredRepository);
  if (!repository) return privateJson({ error: { code: "compatibility_not_configured", message: "No public CI repository configured." } }, 503);
  const cache = await globalThis.caches?.open?.("codex-compatibility-v2").catch(() => null);
  const key = new Request(new URL("/v1/session/compatibility?repository=" + encodeURIComponent(repository), request.url));
  const cached = await cache?.match(key).catch(() => undefined);
  const snapshot = await cached?.json<CompatibilityReport>().catch(() => null);
  if (snapshot?.repository === repository) return privateJson(snapshot);
  try {
    let requests = 0;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
    const data = await loadCompatibility(repository, signal, (input, init) => {
      requests++;
      return fetch(input, init);
    });
    const lifetime = (data.inProgress || !data.latest) && requests <= 4 ? 300 : 600;
    await cache?.put(key, Response.json(data, { headers: { "cache-control": "public, max-age=" + lifetime } })).catch(() => undefined);
    return privateJson(data);
  } catch {
    return privateJson({ error: { code: "compatibility_unavailable", message: "Cannot read public CI results." } }, 503);
  }
}
