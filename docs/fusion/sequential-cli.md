# Sequential workers from a CLI job

The existing scoped-repair command accepts an explicit `sequential` block.
Each stage owns one file and runs after the preceding stage passes native
verification. All other editable files are read-only context, including changes
from preceding stages.

```json
{
  "version": 1,
  "root": "./source",
  "files": ["src/library.ts", "src/caller.ts"],
  "instruction": "Implement the requested behavior while preserving existing callers.",
  "expectedTests": 40,
  "verifierModule": "./verify.mjs",
  "budget": {
    "trialBudgetMicros": 100000,
    "campaignBudgetMicros": 100000,
    "priorCostMicros": 0
  },
  "options": {
    "requireCompilerVerification": true,
    "maxCompletionTokens": 1536,
    "deadlineMs": 300000
  },
  "sequential": {
    "stages": [
      {
        "id": "library",
        "path": "src/library.ts",
        "model": "provider/model-a",
        "instruction": "Update the shared API and preserve compatibility.",
        "expectedTests": 30
      },
      {
        "id": "caller",
        "path": "src/caller.ts",
        "model": "provider/model-b",
        "instruction": "Implement the caller using the supplied shared API.",
        "expectedTests": 40
      }
    ]
  }
}
```

Select models present in the supplied gateway catalog and use the existing CLI
credentials. Run the job with the ordinary command:

```sh
node scripts/fusion-scoped-repair-cli.mjs --config job.json --catalog catalog.json --out run-output
```

The shared `instruction` is included in every request, followed by the stage's
instruction. Stages execute in array order; every `files` path must have exactly
one owner. IDs are unique lowercase names. Per-stage `maxCompletionTokens`,
`reasoningEffort` and `sourceWindows` override the common settings where
supported. `contextFiles`, `nativeMessages` and per-model `outputTokenFields`
work as in ordinary jobs.

Use the same verifier export, `verify(files, context)`. It receives the complete
candidate and `{root, stage, index, final, expectedTests, signal}`. The test count
comes from the current stage; the last stage's count must equal top-level
`expectedTests`. Return the existing conclusive receipt with `valid`, `passed`,
`compilerPassed` and `assertions`. Intermediate checks must verify the newly
implemented behavior that the next stage relies on, as well as preserve existing
behavior. Include both in that stage's `expectedTests`. For example, a worker
that preserves selection state needs a check that changes state and observes the
next selection; an old suite that never exercises that transition is insufficient.
A passing compiler or an unused field declaration does not establish the handoff.
Final checks must establish the complete requested behavior.

The CLI validates the complete stage configuration and model inventory before
spending. The adapter then preflights requests and rechecks each actual request
against current context and the remaining ledger budget. Unknown charges remain
reserved, and cancellation drains started provider and verifier work before
recording failure.

The summary adds `completedStages` and `stageCount`; `passed` becomes true only
after the final stage succeeds. `result.json` retains stage outcomes, request
preflights and worker receipts. An intermediate pass does not produce accepted
files. The output directory must be new, as for ordinary scoped jobs.

Sequential jobs do not accept `workers`, fallback or repair models, discovery,
mentor configuration, or worker-repair options. These combinations are rejected
rather than changing the requested sequence. This mode is opt-in and does not
change existing jobs or establish a model-quality advantage.

## Recorded-response qualification

The [CLI replay](../../benchmarks/fusion/sequential-cli-replay.json) runs three
file-based jobs using six previously generated responses. It reproduces the
exact request hashes and historical costs, verifies against the existing
artifact-bound native receipts, accepts pairs 1 and 3, and rejects pair 2's
draft-recovery failure. It makes no new provider calls or native test runs.

This proves the configuration, staged handoff and persisted result behavior on
those saved outputs. It does not add independent model draws, new benchmark
scores or evidence of a heterogeneous-model quality gain.
