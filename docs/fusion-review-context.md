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

This is a two-stage discovery-then-review workflow. The CLI does not start this
additional discovery automatically. Use its normal discovery-selected context
for the existing CLI path. This adapter makes no claim of a quality or cost gain;
compare the complete workflow against a same-budget control on untouched tasks
before promoting a new review policy.
