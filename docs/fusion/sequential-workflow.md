# Verified sequential workers

`runSequentialWorkflow` in `scripts/fusion-verified-workflow.mjs` runs one to
eight named workers in order. Each worker receives a copy of the last verified
artifact. This supports dependencies such as a shared API change followed by
its caller changes.

The caller supplies `stages: [{id, model}]`, an initial `artifact`, and two
callbacks:

- `invoke({stage, model, index, final, artifact, signal})` returns
  `{artifact, costMicros}` after provider admission and durable accounting.
- `verify({stage, model, index, final, artifact, signal})` returns
  `{runtimePassed, compilerPassed}` and may include `advisoryPassed`.
  All required checks must pass before the next worker receives the artifact.

Use `final` to select the appropriate verification contract. An intermediate
stage might require existing callers to compile and their preservation tests
to pass; the final stage must meet the complete requested behavior. The helper
does not decide which tests are sufficient. The caller owns that contract and
must validate native receipts before returning a passing verdict.

`publicPassed` is true only after every stage succeeds. Step records distinguish
`stagePassed` from `publicPassed`; an intermediate success never accepts the
whole task. A rejected or null artifact stops the sequence. The returned
artifact preserves the last attempted output for diagnosis, even on failure.

Stage IDs must be unique, lowercase names; every stage's model must be nonempty.
The complete plan is validated before invoking a provider. The plan, artifacts,
verification receipts and step callbacks are copied to prevent cross-stage
mutation. Models may differ between stages.

Costs accumulate across all completed generation receipts, including a failed
stage. `initialCostMicros` can include a previously paid prefix. The helper does
not reserve money or retry failed work: adapters own the ledger, request limits,
unknown charges and cancellation cleanup. The abort signal and deadline stop
further stages; provider and native adapters must cancel or drain their work.

This is a caller-side primitive. It makes no network requests and does not
change the gateway, CLI defaults or deployment configuration. A successful
sequence is not evidence that it outperforms a joint draft; benchmark both on
the same final checks and include every call's cost.
