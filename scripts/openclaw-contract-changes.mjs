import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import consumers from "./openclaw-consumers.json" with { type: "json" };

export function affectsOpenClawContract(path) {
  return (path.startsWith("worker/") && !/^worker\/test\/[^/]+\.test\.mjs$/.test(path))
    || path.startsWith("shared/")
    || path.startsWith("packages/provider-plugin-contract/src/")
    || path === "packages/provider-plugin-contract/tsconfig.json"
    || path === "packages/provider-plugin-contract/copy-manifest-schema.mjs"
    || path.startsWith("providers/")
    || path.startsWith("scripts/provider-validation/")
    || /^test\/openclaw-[^/]*\.test\.mjs$/.test(path)
    || /^test\/fixtures\/openclaw-[^/]*-contract\.test\.ts$/.test(path)
    || ["test/helpers/openclaw-consumer.mjs", "test/helpers/workerd.mjs", "test/helpers/catalog-diagnostic-harness.mjs",
      "test/helpers/cloudflare-response-clones.ts",
      "wrangler.toml",
      "scripts/provider-compiler.mjs",
      "scripts/provider-auth.mjs",
      "scripts/provider-catalogs.mjs",
      "scripts/provider-endpoints.mjs",
      "scripts/provider-lifecycles.mjs",
      "scripts/provider-models.mjs",
      "scripts/provider-offers.mjs",
      "scripts/provider-pricing.mjs",
      "scripts/provider-products.mjs",
      "scripts/provider-quota.mjs",
      "test/helpers/fixture-cleanup.mjs",
      "test/helpers/openclaw-catalog-variant.mjs",
      "test/helpers/openclaw-google-text.mjs",
      "test/helpers/qianfan-memory.mjs",
      "test/helpers/openclaw-guard-source-files.mjs",
      "test/helpers/openclaw-baseten-guard-observer.mjs",
      "test/helpers/openclaw-pixverse-guard-observer.mjs",
      "test/helpers/openclaw-vydra-guard-observer.mjs",
      "test/helpers/openclaw-private-execution-observer.mjs",
      "test/helpers/openclaw-qwen-callsite-observer.mjs",
      "test/helpers/openclaw-runner-reporter.mjs",
      ".github/workflows/openclaw-contract.yml", "scripts/openclaw-contract-changes.mjs", "scripts/openclaw-consumers.json",
      "test/openclaw-contract-changes.test.mjs", "pnpm-lock.yaml", "pnpm-workspace.yaml", "test/helpers/worker-outcome-fixture.mjs"].includes(path)
    || /(^|\/)package\.json$/.test(path)
    || /(^|\/)\.npmrc$/.test(path)
    || /(^|\/)\.pnpmfile\.[^/]+$/.test(path)
    || /(^|\/)patches\//.test(path);
}

function mergeChanges(cwd) {
  try {
    const git = (args) => execFileSync("git", args, {
      cwd, encoding: "utf8", timeout: 10_000, maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // pull_request checks out GitHub's synthetic merge. Depth two includes both
    // parent trees: compare the merged result to its base, without an API file cap.
    const parents = git(["rev-list", "--parents", "-n", "1", "HEAD"]).trim().split(/\s+/);
    if (parents.length !== 3) return { reason: "merge parents unavailable" };
    // Disable rename detection so both sides remain visible when a runtime file
    // moves into an excluded test path. NUL separates even newline-bearing names.
    const diff = git(["diff", "--name-status", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", "HEAD^1", "HEAD", "--"]);
    if (!diff || !diff.endsWith("\0")) return { reason: "changed paths unavailable" };
    const fields = diff.slice(0, -1).split("\0");
    const paths = [];
    for (let i = 0; i < fields.length; i += 2) {
      // --no-renames exposes any move as a deletion plus an addition.
      if (!["A", "M"].includes(fields[i]) || !fields[i + 1]) return { reason: "deletion or ambiguous change" };
      paths.push(fields[i + 1]);
    }
    return { paths };
  } catch {
    return { reason: "change detection unavailable" };
  }
}

// Worker tests directly consume admin TS modules (personal/complete usage).
// Limit the shortcut to presentation, its tests and accompanying screenshots.
export function presentationOnly(paths) {
  const ui = /^admin\/(?:src\/[\w./-]+\.(?:tsx|css)|browser\/[\w./-]+\.(?:ts|png)|test\/[\w./-]+\.test\.mjs)$/;
  return paths.some(path => ui.test(path)) && paths.every(path =>
    ui.test(path) || /^docs\/redesign\/[\w-]+\.(?:png|webp)$/.test(path));
}

// Only audited leaf harnesses/fixtures. Other fixtures can be donors for
// multiple consumers (e.g. Qianfan), and even harnesses can be read as text.
const leaves = ["radius", "deepseek-vision", "mythos5"];
export function selectPaths(paths) {
  const leaf = leaves.find(name => paths.length && paths.every(path =>
    path === `test/openclaw-${name}.test.mjs` || path === `test/fixtures/openclaw-${name}-contract.test.ts`));
  if (leaf) return { required: true, reason: `isolated ${leaf} contract`, leaf };
  const required = !paths.length || paths.some(path => affectsOpenClawContract(path) ||
    !/^(?:admin\/|docs\/|worker\/test\/[^/]+\.test\.mjs$|README\.md$|CHANGELOG\.md$)/.test(path));
  return { required, reason: required ? "consumer inputs changed or unknown" : "consumer inputs unchanged" };
}

export function selectOpenClawContract(cwd = process.cwd()) {
  const { paths, reason } = mergeChanges(cwd);
  return paths ? selectPaths(paths) : { required: true, reason };
}

export function consumerMatrix(leaf) {
  const selected = consumers.filter(row => row.consumer === leaf);
  const rows = selected.length === 1 ? selected : consumers;
  const include = [];
  for (const { consumer, ref, test } of rows) {
    if (!/^[a-f0-9]{40}$/.test(ref) || !/^test\/openclaw-[\w-]+\.test\.mjs$/.test(test)) {
      throw new Error(`Invalid pinned consumer: ${consumer}`);
    }
    // Bound retry cost. Never share installs across different source pins.
    const batch = include.find(row => row.ref === ref && row.tests.length < 3);
    if (batch) {
      batch.consumer += `, ${consumer}`;
      batch.tests.push(test);
    } else include.push({ consumer, ref, tests: [test] });
  }
  return { include: include.map(row => ({ ...row, tests: row.tests.join(" ") })) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--presentation") {
    const { paths } = mergeChanges(process.cwd());
    appendFileSync(process.env.GITHUB_OUTPUT, `presentation=${presentationOnly(paths ?? [])}\n`);
  } else {
    const { required, reason, leaf } = selectOpenClawContract();
    console.log(`OpenClaw consumer contract: ${required ? "run" : "skip"} (${reason})`);
    appendFileSync(process.env.GITHUB_OUTPUT, `required=${required}\n`);
    if (process.argv[2] === "--matrix" && required) {
      appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(consumerMatrix(leaf))}\n`);
    }
  }
}
