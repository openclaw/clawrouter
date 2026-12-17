# Repository context for a candidate review

`runGatewayReviewContext` lets a model search a verified repository snapshot
before reviewing a candidate. It reuses the metered source-discovery loop and
returns selected read-only windows. It does not edit files, execute commands,
make a correctness decision, or require invented test-failure feedback.

Import it from `scripts/fusion-gateway-review-context.mjs`. Supply:

- the shared `transport`, pinned `pricing`, `ledger`, `trialId` and `signal`;
- `model` and the original issue-only `modelInput`;
- `repositoryFiles`, the verified original `{path, content}` inventory;
- the unchanged `task` edit scope and matching editable `originals`;
- `files`, the current candidate for every editable path.

The adapter checks that each editable original matches the repository snapshot
before any model call. Discovery sees current candidate contents at those paths
and unchanged originals everywhere else. All other repository paths are
read-only. Caller-supplied evaluator metadata and hints in `modelInput` are not
forwarded; never supply hidden tests through source files or public requirements.

By default, discovery can make three calls, with a 32 KiB prompt ceiling and
8 KiB limits for tool results and selected source. Read pages shrink to fit the
remaining transcript budget. `maxSourceBytes` bounds handoff materialization
including selected candidate files; its maximum and default are 512 KiB.
The existing source-discovery inventory limits also apply. No extra model call
is made to turn the selection into context.

The result includes `contextFiles`, `contextDigests`, the discovery selection,
attempts, usage receipts and cost. `binding.originalManifestSha256` identifies
the original repository inventory; `binding.candidateDigests` identifies every
editable candidate. Returned context excludes candidate paths, including those
the model selected as read-only anchors. Each returned dependency contains only
selected windows with original line numbers. Treat its text as transient prompt
input; persist hashes and accounting metadata when raw-source retention is not
intended.

## Compose with a mentor

After validating the initial candidate, use the same ledger, trial ID and
caller-owned deadline signal for discovery and review. The mentor's
`contextFiles` input carries the selected windows into both critique and
revision without granting edit authority:

```js
const context = await runGatewayReviewContext(contextOptions);
const reviewed = await runGatewayMentoredRepair({
  ...mentorOptions,
  contextFiles: context.contextFiles,
  initialCostMicros: candidateCostMicros + context.costMicros,
});
```

Here `contextOptions` and `mentorOptions` share `ledger`, `trialId`, `signal`,
`task`, `originals` and `files`. `initialCostMicros` attributes earlier work to
the logical workflow; it does not reserve or charge it again. Keep the discovery
receipt alongside the mentor receipt. A discovery error retains the candidate
binding in `error.reviewContext` and the existing discovery/accounting details.
An unknown charge remains reserved; do not retry it automatically.

## Plan a repair across additional files

Use `runGatewayReviewPlan` from the same module when the initial draft may have
missed a file. It requires an explicit `readOnlyPaths` policy over the original
repository inventory. Protected paths cannot become edit targets. All existing
candidate paths remain in the returned scope; newly selected paths start with
their verified original contents. Discovery does not generate replacement code.

The result adds `task`, `originals`, `files`, `expectedDigests` and
`expandedPaths`. Its combined scope is limited to eight files, and
`maxSourceBytes` bounds the larger of original or candidate source plus returned
read-only context. The input candidate is preserved. Use the returned scope for
both the reviewer and revision, and expose complete candidate files so findings
can address newly added, unchanged source:

```js
const plan = await runGatewayReviewPlan({...contextOptions, readOnlyPaths});
const reviewed = await runGatewayMentoredRepair({
  ...mentorOptions,
  task: plan.task,
  originals: plan.originals,
  files: plan.files,
  contextFiles: plan.contextFiles,
  contextMode: 'prefer-full-after',
  initialCostMicros: candidateCostMicros + plan.costMicros,
});
```

Complete-file context still respects request limits and may fall back to changed
regions; an omitted new file cannot receive a grounded finding. Size the review
budget for the returned scope. Supply the same protected-file policy used for
initial discovery, including tests and fixtures where applicable. Retain the
original candidate and evaluate the expanded repair separately before choosing
it. A larger scope alone establishes no quality gain.

This is a two-stage discovery-then-review workflow. The CLI does not start this
additional discovery automatically. Use its normal discovery-selected context
for the existing CLI path. This adapter makes no claim of a quality or cost gain;
compare the complete workflow against a same-budget control on untouched tasks
before promoting a new review policy.

## Optional Go helper context

`goDependencyContext` from `scripts/fusion-go-context.mjs` can add read-only
source for direct, unqualified calls to named functions and calls on a named
enclosing method receiver in the same Go package and directory. It makes no model or filesystem calls and does not expand the
editable scope.

```js
const context = goDependencyContext({
  repositoryFiles,
  originals: plan.originals,
  files: plan.files,
  contextFiles: plan.contextFiles,
  maxFiles: 8,
  maxBytes: 60000,
});

const result = await runGatewayMentoredRepair({
  ...options,
  contextFiles: context.contextFiles,
});
```

Existing context counts toward both limits. Added files retain their exact source
bytes, with hashes and matched function names in `added`. Files that do not fit
are listed in `omitted`; no file is truncated. Complete serialized request limits
still apply in the receiving workflow.

This is best-effort lexical retrieval, not a Go dependency graph. It ignores
comments and literals, excludes tests and fixture directories, and skips ambiguous
definitions and possible local shadowing. For `func (lb *Balancer) Update()`,
a call to `lb.refresh()` can resolve a unique `Balancer.refresh` method in a
sibling file; pointer and value receivers share the same named type. Receiver
parameters, local declarations and nested-function bindings can cause abstention.
A nested signature with unsupported type braces also causes abstention.
Arbitrary selectors, selector chains, method expressions, qualified receiver types
and explicit generic calls are not resolved. `exhaustive` is always false; `unresolved` includes at most 256 entries,
with the full count in `unresolvedCount`. Keep the returned provenance with the
experiment rather than treating an empty result as proof that no dependency exists.

For a scoped CLI job with discovery enabled, set `goDependencyContext` to
`true` to add helper context before the first cheap worker call and refresh it
from the current candidate if mentor review runs. The CLI reuses its loaded
source inventory and writes `go-discovery-context.json` and, when reviewed,
`go-context.json` with provenance.
The switch defaults to off and requires discovery; it performs no filesystem
traversal and grants no additional edit authority. During mentor refresh, `maxContextBytes` also bounds retrieval. Worker and mentor
complete serialized request limits still apply.

Enabled CLI jobs preflight the entire loaded inventory before inference: up to
4,096 files, 32 MiB total and 256 KiB per file. The eight largest production Go directories, counted separately by files and
bytes, must fit 256 files and 8 MiB. At most eight editable files can select
directories, so this bounds every possible scan without rejecting a larger
repository merely for having many unrelated packages. This conservative check also covers unselected
source, preventing known inventory-limit failures after paid discovery.
