import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { captureTimeouts } from "../../test/helpers/timeout-capture.mjs";
import { createGrantAuthority } from "./grant-authority-fixture.mjs";

const { default: worker } = await import("../index.ts");
const { authorityCall } = await import("../authority.ts");
const { compatibilityResponse: respond, loadCompatibility: loadReport } = await import("../codex-compatibility.ts");
const { sha256Hex } = await import("../utils.ts");

const repository = "example-org/router-fork";
const compatibilityResponse = request => respond(request, repository);
const loadCompatibility = (signal, fetcher) => loadReport(repository, signal, fetcher);
const origin = "https://router.example.test";
const endpoint = "/v1/session/compatibility";
const workflowUrl = "https://api.github.com/repos/example-org/router-fork/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1";
const releaseUrl = "https://api.github.com/repos/openai/codex/releases/latest";
const runSha = "a".repeat(40);
const names = ["Native client through real router and ledgers", "Native steering and completion-race regression", "Codex file tasks over direct, single-account and pooled HTTP"];
const confirmations = ["Confirm Codex routing outcome", "Confirm Codex steering outcome", "Confirm Codex files outcome"];
const [confirmation] = confirmations;
const context = { waitUntil() {} };
const request = (suffix = "", headers = {}) => new Request(origin + endpoint + suffix, { headers });
const run = (changes = {}) => ({ head_branch: "main", event: "push", path: ".github/workflows/ci.yml", id: 123, run_attempt: 1, status: "completed", head_sha: runSha, run_started_at: "2026-12-31T00:00:00Z", ...changes });
const step = (name, status = "completed", conclusion = "success") => ({ name, status, conclusion });
const job = (version = "0.164.0", changes = {}) => ({ name: `native-codex (${version}, ${"b".repeat(64)})`, id: 456, run_id: 123, run_attempt: 1, head_sha: runSha, steps: [...names, ...confirmations].map(name => step(name)), ...changes });

function github({ selectedRun = run(), jobs = [job()], total = jobs.length, release = { tag_name: "rust-v0.169.0" }, fail = null } = {}) {
  const calls = [];
  const fetcher = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (fail === url) return new Response("unavailable", { status: 503 });
    if (url === workflowUrl) return Response.json({ workflow_runs: selectedRun ? [selectedRun] : [] });
    if (url === releaseUrl) return Response.json(release);
    if (url === `https://api.github.com/repos/example-org/router-fork/actions/runs/${selectedRun.id}/attempts/${selectedRun.run_attempt}/jobs?per_page=100`) return Response.json({ jobs, total_count: total });
    throw Error(`unexpected URL ${url}`);
  };
  return { fetcher, calls };
}

function installCache(t, options = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  t.after(() => previous ? Object.defineProperty(globalThis, "caches", previous) : delete globalThis.caches);
  const entries = new Map(), puts = [];
  let opens = 0, matches = 0;
  globalThis.caches = { async open(name) {
    opens++; assert.equal(name, "codex-compatibility-v2");
    if (options.openThrows) throw Error("cache open failed");
    return {
      async match(key) { matches++; if (options.matchThrows) throw Error("cache match failed"); return entries.get(key.url)?.clone(); },
      async put(key, value) { if (options.putThrows) throw Error("cache put failed"); puts.push({ key: key.url, response: value.clone() }); entries.set(key.url, value.clone()); },
    };
  } };
  return { entries, puts, get opens() { return opens; }, get matches() { return matches; } };
}

test("binds results to the selected main push run, attempt, SHA and fixed GitHub URLs", async () => {
  const fixture = github({ jobs: [job("0.9.0", { id: 457 }), job("0.10.0"), job("9.0.0", { name: "unrelated", id: 999 })] });
  const report = await loadCompatibility(new AbortController().signal, fixture.fetcher);
  assert.deepEqual({ run: report.run, attempt: report.attempt, sha: report.sha, startedAt: report.startedAt, latest: report.latest }, { run: 123, attempt: 1, sha: runSha, startedAt: "2026-12-31T00:00:00Z", latest: "0.169.0" });
  assert.ok(Number.isFinite(Date.parse(report.checkedAt)));
  assert.deepEqual(report.checks, [
    { version: "0.10.0", job: 456, attempt: 1, routing: "passed", steering: "passed", files: "passed" },
    { version: "0.9.0", job: 457, attempt: 1, routing: "passed", steering: "passed", files: "passed" },
  ]);
  assert.deepEqual(fixture.calls.map(call => call.url).sort(), [workflowUrl, releaseUrl, "https://api.github.com/repos/example-org/router-fork/actions/runs/123/attempts/1/jobs?per_page=100"].sort());
  for (const { init } of fixture.calls) {
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.headers.Accept, "application/vnd.github+json");
    assert.equal(Object.keys(init.headers).some(name => /authorization|cookie/i.test(name)), false);
  }
});

test("maps passed, failed, timed out, pending, skipped, missing and ambiguous steps conservatively", async () => {
  const cases = [
    [step(names[0]), "passed"],
    [step(names[0], "completed", "failure"), "failed"],
    [step(names[0], "completed", "timed_out"), "failed"],
    [step(names[0], "pending", null), "pending"],
    [step(names[0], "queued", null), "pending"],
    [step(names[0], "in_progress", null), "pending"],
    [step(names[0], "completed", "skipped"), "unverified"],
    [step(names[0], "completed", "cancelled"), "unverified"],
    [step(names[0], "unknown", "success"), "unverified"],
  ];
  for (const [row, expected] of cases) {
    const fixture = github({ jobs: [job("0.164.0", { steps: [row, step(confirmation)] })] });
    const [check] = (await loadCompatibility(new AbortController().signal, fixture.fetcher)).checks;
    assert.equal(check.routing, expected, JSON.stringify(row));
    assert.equal(check.steering, "unverified");
    assert.equal(check.files, "unverified");
  }
  for (const steps of [undefined, [], [step(names[0]), step(names[0])]]) {
    const [check] = (await loadCompatibility(new AbortController().signal, github({ jobs: [job("0.164.0", { steps })] }).fetcher)).checks;
    assert.equal(check.routing, "unverified");
  }
});

test("the native workflow confirms original outcomes, never post-policy conclusions", async () => {
  const ci = parse(await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"));
  const steps = ci.jobs["native-codex"].steps;
  const ids = ["codex_routing", "codex_steering", "codex_files"];
  for (const [index, name] of names.entries()) {
    const receipts = steps.filter(row => row.name === confirmations[index]);
    assert.equal(receipts.length, 1);
    const [receipt] = receipts;
    const check = steps.find(row => row.name === name);
    assert.equal(check.id, ids[index]);
    assert.ok(steps.indexOf(check) < steps.indexOf(receipt));
    assert.equal(receipt.if.trim(), "always() && steps." + check.id + ".outcome == 'success'");
    const failure = steps.filter(row => row.name === confirmations[index].replace(" outcome", " failure"));
    assert.equal(failure.length, 1);
    assert.ok(steps.indexOf(check) < steps.indexOf(failure[0]));
    assert.equal(failure[0].if.trim(), "always() && steps." + check.id + ".outcome == 'failure'");
  }
});

test("file tasks and steering run after routing and need only a successful engine setup", async () => {
  const ci = parse(await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"));
  const steps = ci.jobs["native-codex"].steps;
  assert.equal(steps.find(row => row.name === "Fetch pinned official native engines").id, "codex_engines");
  for (const [id, version] of [["codex_files", "0.169.0"], ["codex_steering", "0.164.0"]]) {
    const check = steps.find(row => row.id === id);
    assert.ok(steps.indexOf(check) > steps.findIndex(row => row.id === "codex_routing"));
    assert.equal(check.if, "!cancelled() && steps.codex_engines.outcome == 'success' && matrix.version == '" + version + "'");
  }
});

test("a successful conclusion without confirmed raw outcomes never produces a pass", async () => {
  for (const receipts of [[], [step(confirmation, "completed", "skipped")], [step(confirmation, "completed", "failure")],
    [step(confirmation, "in_progress", null)], [step(confirmation), step(confirmation)]]) {
    const steps = [...names.map(name => step(name)), ...receipts];
    const fixture = github({ jobs: [job("0.169.0", { steps })] });
    const [check] = (await loadCompatibility(new AbortController().signal, fixture.fetcher)).checks;
    assert.deepEqual([check.routing, check.steering, check.files], ["unverified", "unverified", "unverified"]);
  }
});

test("a sibling failure neither hides a confirmed pass nor verifies a masked failure", async () => {
  for (const [index, kind] of ["routing", "steering", "files"].entries()) {
    const failed = (index + 1) % names.length;
    const steps = names.map((name, i) => step(name, "completed", i === failed ? "failure" : "success"));
    steps.push(step("Confirm Codex " + kind + " outcome"));
    const fixture = github({ jobs: [job("0.169.0", { steps })] });
    const [row] = (await loadCompatibility(new AbortController().signal, fixture.fetcher)).checks;
    assert.deepEqual([row.routing, row.steering, row.files], names.map((_, i) =>
      i === index ? "passed" : i === failed ? "failed" : "unverified"));
  }
});

test("original failure confirmations expose a masked failure without affecting siblings", async () => {
  for (const [index, name] of confirmations.entries()) {
    const steps = [...names, ...confirmations.filter(item => item !== name), name.replace(" outcome", " failure")].map(item => step(item));
    const fixture = github({ jobs: [job("0.169.0", { steps })] });
    const [row] = (await loadCompatibility(new AbortController().signal, fixture.fetcher)).checks;
    assert.deepEqual([row.routing, row.steering, row.files], names.map((_, i) => i === index ? "failed" : "passed"));
  }
});

test("explicit test failures and pending steps survive missing confirmation", async () => {
  const steps = [step(names[0], "completed", "failure"), step(names[1], "queued", null), step(names[2])];
  const fixture = github({ jobs: [job("0.169.0", { steps })] });
  const [check] = (await loadCompatibility(new AbortController().signal, fixture.fetcher)).checks;
  assert.deepEqual([check.routing, check.steering, check.files], ["failed", "pending", "unverified"]);
});

test("rejects each mismatched job binding and duplicate versions", async () => {
  for (const changes of [{ run_id: 124 }, { run_attempt: 2 }, { head_sha: "c".repeat(40) }, { id: 0 }, { id: 1.5 }, { id: Number.MAX_SAFE_INTEGER + 1 }]) {
    await assert.rejects(loadCompatibility(new AbortController().signal, github({ jobs: [job("0.164.0", changes)] }).fetcher), /Ambiguous CI evidence/);
  }
  await assert.rejects(loadCompatibility(new AbortController().signal, github({ jobs: [job(), job("0.164.0", { id: 457, name: "native-codex (0.164.0)" })] }).fetcher), /Ambiguous CI evidence/);
});

test("recognizes explicit main workflow refs without accepting a different branch", async () => {
  const load = suffix => loadCompatibility(new AbortController().signal, github({
    selectedRun: run({ path: ".github/workflows/ci.yml" + suffix }),
  }).fetcher);
  for (const ref of ["@main", "@refs/heads/main"]) assert.equal((await load(ref)).run, 123);
  for (const ref of ["@topic", "@refs/tags/main", "@main-other"]) await assert.rejects(load(ref), /Missing main run/);
});

test("rejects invalid run identity and incomplete job lists", async () => {
  for (const invalid of [null, run({ head_branch: "other" }), run({ event: "pull_request" }), run({ path: ".github/workflows/other.yml" }), run({ id: 0 }), run({ id: 1.5 }), run({ id: "123/../../attacker" }), run({ run_attempt: 0 }), run({ run_attempt: "2?target=attacker" }), run({ head_sha: "a".repeat(39) }), run({ head_sha: "A".repeat(40) }), run({ run_started_at: "invalid" })]) {
    await assert.rejects(loadCompatibility(new AbortController().signal, github({ selectedRun: invalid }).fetcher), /Missing main run/);
  }
  for (const total of [0, 2, -1]) await assert.rejects(loadCompatibility(new AbortController().signal, github({ total }).fetcher), /Incomplete job list/);
});

test("never uses supplied HTML URLs or malformed versions as links or as native jobs", async () => {
  const fixture = github({ selectedRun: run({ html_url: "https://attacker.example.test/run", jobs_url: "https://attacker.example.test/jobs" }),
    jobs: [job("0.164.0", { html_url: "https://attacker.example.test/job" }), job("0.165.0", { name: "native-codex (0.165.0, ../../attacker)", id: 457 })],
    release: { tag_name: "rust-v0.169.0/../../attacker", html_url: "https://attacker.example.test/release" } });
  const report = await loadCompatibility(new AbortController().signal, fixture.fetcher);
  assert.equal(report.latest, null);
  assert.deepEqual(report.checks.map(row => row.version), ["0.164.0"]);
  assert.equal(JSON.stringify(report).includes("attacker"), false);
  assert.ok(fixture.calls.every(({ url }) => new URL(url).origin === "https://api.github.com"));
});

test("release lookup failure degrades to unknown; workflow and jobs failures reject", async () => {
  const release = github({ fail: releaseUrl });
  assert.equal((await loadCompatibility(new AbortController().signal, release.fetcher)).latest, null);
  const workflow = github({ fail: workflowUrl });
  await assert.rejects(loadCompatibility(new AbortController().signal, workflow.fetcher), /GitHub evidence unavailable/);
  const jobs = github({ fail: "https://api.github.com/repos/example-org/router-fork/actions/runs/123/attempts/1/jobs?per_page=100" });
  await assert.rejects(loadCompatibility(new AbortController().signal, jobs.fetcher), /GitHub evidence unavailable/);
});

test("public CI data is cached internally but client responses are private and no-store", async t => {
  const cache = installCache(t), fixture = github();
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  const first = await compatibilityResponse(request("?ignored=one"));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("x-content-type-options"), "nosniff");
  const body = await first.json();
  assert.equal(cache.puts.length, 1);
  assert.equal(cache.puts[0].key, origin + endpoint + "?repository=example-org%2Frouter-fork");
  assert.equal(cache.puts[0].response.headers.get("cache-control"), "public, max-age=600");
  assert.deepEqual(await cache.puts[0].response.json(), body);
  const second = await compatibilityResponse(request("?ignored=two"));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("cache-control"), "no-store");
  assert.deepEqual(await second.json(), body);
  assert.equal(fixture.calls.length, 3);
});

for (const failure of ["openThrows", "matchThrows", "putThrows"]) test(`cache ${failure} does not prevent fresh results`, async t => {
  installCache(t, { [failure]: true });
  const fixture = github();
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  const response = await compatibilityResponse(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).run, 123);
});

test("failed GitHub requests return a sanitized 503 and are not cached", async t => {
  const cache = installCache(t), fixture = github({ fail: workflowUrl });
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  const response = await compatibilityResponse(request());
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: { code: "compatibility_unavailable", message: "Cannot read public CI results." } });
  assert.equal(cache.puts.length, 0);
});

test("malformed GitHub JSON returns the sanitized failure without caching", async t => {
  const cache = installCache(t);
  t.mock.method(globalThis, "fetch", async url => String(url) === releaseUrl
    ? Response.json({ tag_name: "rust-v0.169.0" })
    : new Response("{", { headers: { "content-type": "application/json" } }));
  const response = await compatibilityResponse(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: "compatibility_unavailable", message: "Cannot read public CI results." } });
  assert.equal(cache.puts.length, 0);
});

test("the eight-second deadline aborts hung GitHub requests", { timeout: 2000 }, async t => {
  installCache(t);
  const timeouts = captureTimeouts(t, 20), signals = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    signals.push(init.signal);
    return new Promise((resolve, reject) => {
      if (init.signal.aborted) reject(init.signal.reason);
      else init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    });
  });
  const keepAlive = setTimeout(() => {}, 1000);
  t.after(() => clearTimeout(keepAlive));
  const response = await compatibilityResponse(request());
  assert.equal(response.status, 503);
  assert.deepEqual(timeouts, [8000]);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal.aborted));
});

test("caller cancellation aborts in-flight GitHub requests", { timeout: 2000 }, async t => {
  installCache(t);
  const abort = new AbortController(), signals = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    signals.push(init.signal);
    return new Promise((resolve, reject) => {
      if (init.signal.aborted) reject(init.signal.reason);
      else init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    });
  });
  const work = compatibilityResponse(new Request(origin + endpoint, { signal: abort.signal }));
  await new Promise(resolve => setImmediate(resolve));
  abort.abort();
  const response = await work;
  assert.equal(response.status, 503);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal.aborted));
});

test("a malformed cached body is discarded rather than escaping as an exception", async t => {
  const cache = installCache(t), fixture = github();
  cache.entries.set(origin + endpoint + "?repository=example-org%2Frouter-fork", new Response("{", { headers: { "content-type": "application/json" } }));
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  const response = await compatibilityResponse(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).run, 123);
});

test("the Worker route requires a verified session, including when public results are cached", async t => {
  const cache = installCache(t), fixture = github();
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  const token = "a".repeat(64), email = "user@example.test";
  const env = { CLAWROUTER_GITHUB_REPO: repository, CLAWROUTER_LOCAL_AUTH: "enabled", POLICY_KV: { async get(key, type) {
    assert.equal(key, "local/sessions/" + await sha256Hex(token)); assert.equal(type, "json");
    return { email, role: "user", createdAt: "2026-12-30T00:00:00Z", expiresAtMs: Date.now() + 60_000 };
  } } };
  const authority = createGrantAuthority(undefined, env);
  env.ACCESS_CONTROL = { idFromName: name => name, get: () => ({ fetch: authority.fetch }) };
  await authorityCall(env, "/users/put", { email, record: { enabled: true, role: "user", tenantId: "default", groups: [] } });
  const noSession = await worker.fetch(request(), env, context);
  assert.equal(noSession.status, 401);
  assert.equal((await noSession.json()).error.code, "access_session_required");
  assert.equal(cache.opens, 0);
  assert.equal(fixture.calls.length, 0);
  const session = await worker.fetch(request("", { cookie: `clawrouter_session=${token}` }), env, context);
  assert.equal(session.status, 200, await session.clone().text());
  assert.equal((await session.json()).run, 123);
  assert.equal(fixture.calls.length, 3);
  const stillDenied = await worker.fetch(request(), env, context);
  assert.equal(stillDenied.status, 401);
  assert.equal(cache.opens, 1);
});


test("reads later job pages before selecting native results, including partial reruns", async () => {
  for (const attempt of [1, 2]) {
    const fixture = github({ selectedRun: run({ run_attempt: attempt }) });
    const url = "https://api.github.com/repos/example-org/router-fork/actions/runs/123/" +
      (attempt === 1 ? "attempts/1/jobs?" : "jobs?filter=all&") + "per_page=100";
    const jobs = Array.from({ length: 100 }, (_, id) => ({ name: "other", id: id + 1 }));
    if (attempt === 2) jobs[0] = job();
    const latest = job("0.164.0", { id: 501, run_attempt: attempt, steps: [step(names[0], "completed", "failure")] });
    const load = page => loadCompatibility(new AbortController().signal, (input, init) => {
      if (input === url) return Response.json({ jobs, total_count: 101 });
      if (input === url + "&page=2") return Response.json(page);
      return fixture.fetcher(input, init);
    });
    const report = await load({ jobs: [latest], total_count: 101 });
    assert.deepEqual(report.checks.map(row => [row.job, row.attempt, row.routing]), [[501, attempt, "failed"]]);
    for (const page of [{ jobs: [], total_count: 101 }, { jobs: [jobs[1]], total_count: 101 }, { jobs: [latest], total_count: 102 }]) {
      await assert.rejects(load(page), /Incomplete job list/);
    }
    await assert.rejects(load({ jobs: [{ ...latest, run_id: 124 }], total_count: 101 }), /Ambiguous CI evidence/);
  }
});

test("oversized job lists fail without spending the remaining request budget", async () => {
  const jobs = Array.from({ length: 100 }, (_, i) => ({ name: "other", id: i + 1 }));
  const fixture = github({ jobs, total: 1001 });
  await assert.rejects(loadCompatibility(new AbortController().signal, fixture.fetcher), /Incomplete job list/);
  assert.equal(fixture.calls.length, 3);
});

test("partial reruns keep only the newest job for each version at the selected SHA", async () => {
  const selectedRun = run({ run_attempt: 3 });
  const fixture = github({ selectedRun });
  const jobs = [job("0.169.0", { id: 500, run_attempt: 2, steps: [step(names[0], "completed", "failure")] }),
    job("0.169.0", { id: 499 }), job("0.164.0"), job("0.155.0", { id: 501, run_attempt: 3, name: "unrelated" })];
  const fetcher = (url, init) => url === "https://api.github.com/repos/example-org/router-fork/actions/runs/123/jobs?filter=all&per_page=100"
    ? Response.json({ jobs, total_count: jobs.length }) : fixture.fetcher(url, init);
  const load = () => loadCompatibility(new AbortController().signal, fetcher);
  const report = await load();
  assert.equal(report.attempt, 3);
  assert.deepEqual(report.checks.map(row => [row.version, row.job, row.attempt, row.routing]), [
    ["0.169.0", 500, 2, "failed"], ["0.164.0", 456, 1, "passed"],
  ]);
  for (const changes of [{ run_attempt: 4 }, { run_attempt: 0 }, { run_attempt: 2 }, { head_sha: "d".repeat(40) }]) {
    jobs.push(job("0.169.0", { id: 502, ...changes }));
    await assert.rejects(load(), /Ambiguous CI evidence/);
    jobs.pop();
  }
});

test("larger active runs spend less than the hourly anonymous quota at regular refresh intervals", async t => {
  const cache = installCache(t);
  const fixture = github({ selectedRun: run({ status: "in_progress" }) });
  const fetcher = t.mock.method(globalThis, "fetch", (url, init) => {
    if (!url.includes("/jobs?")) return fixture.fetcher(url, init);
    const page = Number(new URL(url).searchParams.get("page") || 1);
    const jobs = Array.from({ length: 100 }, (_, id) => ({ name: "other", id: page * 100 + id }));
    return Response.json({ jobs, total_count: 500 });
  });
  assert.equal((await compatibilityResponse(request())).status, 200);
  assert.equal(fetcher.mock.callCount(), 7);
  assert.equal(cache.puts[0].response.headers.get("cache-control"), "public, max-age=600");
});

test("pending jobs and unfinished runs use a five-minute cache lifetime on a single page", async t => {
  const cache = installCache(t);
  const source = run({ status: "in_progress" });
  const fixture = github({ selectedRun: source, jobs: [job("0.169.0", { steps: [] })] });
  t.mock.method(globalThis, "fetch", fixture.fetcher);
  assert.equal((await compatibilityResponse(request())).status, 200);
  assert.equal(cache.puts[0].response.headers.get("cache-control"), "public, max-age=300");
  cache.entries.clear();
  const pending = github({ jobs: [job("0.169.0", { steps: [step(names[0], "pending", null)] })] });
  globalThis.fetch.mock.mockImplementation(pending.fetcher);
  const result = await compatibilityResponse(request());
  assert.equal((await result.json()).checks[0].routing, "pending");
  assert.equal(cache.puts[1].response.headers.get("cache-control"), "public, max-age=300");
});

test("attempt-specific jobs may omit the attempt, but cannot contradict it", async () => {
  const first = github({ jobs: [job("0.164.0", { run_attempt: undefined })] });
  assert.equal((await loadCompatibility(new AbortController().signal, first.fetcher)).checks[0].attempt, 1);
  const base = github({ selectedRun: run({ run_attempt: 2 }) });
  const original = job("0.164.0", { run_attempt: undefined });
  const retry = job("0.164.0", { id: 500, run_attempt: undefined, steps: [step(names[0], "completed", "failure")] });
  const fetcher = async (url, init) => {
    const jobs = url.endsWith("/jobs?filter=all&per_page=100") ? [retry, original]
      : url.endsWith("/attempts/2/jobs?per_page=100") ? [retry]
      : url.endsWith("/attempts/1/jobs?per_page=100") ? [original] : null;
    return jobs ? Response.json({ jobs, total_count: jobs.length }) : base.fetcher(url, init);
  };
  const load = () => loadCompatibility(new AbortController().signal, fetcher);
  const result = await load();
  assert.deepEqual(result.checks.map(row => [row.attempt, row.job, row.routing]), [[2, 500, "failed"]]);
  retry.run_attempt = 1;
  await assert.rejects(load(), /Ambiguous CI evidence/);
});

test("attempt recovery uses the shared job page budget instead of a separate attempt cap", async () => {
  for (const count of [6, 9, 10]) {
    const base = github({ selectedRun: run({ run_attempt: count }) });
    const jobs = Array.from({ length: count }, (_, i) => job("0.169.0", { id: 501 + i, run_attempt: undefined }));
    let pages = 0;
    const fetcher = (url, init) => {
      if (!url.includes("/jobs?")) return base.fetcher(url, init);
      pages++;
      const attempt = url.match(/attempts\/(\d+)\//)?.[1];
      const rows = attempt ? [jobs[Number(attempt) - 1]] : jobs;
      return Response.json({ jobs: rows, total_count: rows.length });
    };
    const result = loadCompatibility(new AbortController().signal, fetcher);
    if (count === 10) await assert.rejects(result, /Incomplete job list/);
    else assert.equal((await result).checks[0].attempt, count);
    assert.equal(pages, count === 10 ? 1 : count + 1);
  }
});

test("an absent or invalid source cannot select a repository through the request", async t => {
  const cache = installCache(t);
  const fetcher = t.mock.method(globalThis, "fetch", async () => { throw Error("unexpected request"); });
  for (const source of [undefined, "", "   ", "https://example.test/a/b", "foo/..", "foo/.", "foo/a/b", "x/a?b", "owner/repo#x", "foo/%2e%2e", "foo/@bar"]) {
    const response = await respond(request("?repository=web/other"), source);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "compatibility_not_configured");
  }
  assert.equal(fetcher.mock.callCount(), 0);
  assert.equal(cache.opens, 0);
});

test("switching repositories isolates the cache and only changes the Actions requests", async t => {
  const cache = installCache(t), source = "another-org/different.router";
  const first = github(), second = github({ jobs: [job("0.170.0")] });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/repos/" + source + "/")) return second.fetcher(url.replace(source, repository), init);
    return first.fetcher(input, init);
  });
  const get = async repo => (await respond(request("?repository=web/other"), repo)).json();
  const one = await get(repository), two = await get(source);
  assert.equal(one.repository, repository);
  assert.equal(two.repository, source);
  assert.equal(two.checks[0].version, "0.170.0");
  assert.equal(calls.filter(url => url === releaseUrl).length, 2);
  assert.equal(calls.filter(url => url.startsWith("https://api.github.com/repos/" + source + "/actions/")).length, 2);
  assert.equal(cache.puts.length, 2);
  assert.deepEqual(await get(repository), one);
  assert.equal(calls.length, 6);
  cache.entries.set(cache.puts[0].key, Response.json(two));
  assert.equal((await get(repository)).repository, repository);
  assert.equal(calls.length, 9);
});
