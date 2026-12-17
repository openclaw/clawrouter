# Independent Fusion task inputs

The previous candidate-source smoke used two exposed repositories. Independent
tasks need a separate input path before further model calls. The adapter in
`scripts/fusion-multi-swe-dataset.mjs` prepares that path for
[Multi-SWE-bench](https://github.com/multi-swe-bench/multi-swe-bench), using its
[published dataset schema](https://huggingface.co/datasets/ByteDance-Seed/Multi-SWE-bench).

`decodeMultiSweDataset(bytes, {revision, sha256})` requires an immutable dataset
revision and a trusted SHA-256 of the exact downloaded JSONL artifact. It checks
the hash before parsing and binds each row to its own content hash. Obtain the
expected artifact hash independently: hashing an unchecked download and passing
that same hash only records its identity, not upstream integrity.

Each decoded entry has three distinct surfaces:

- `modelInput`: repository, instance ID, base commit and resolved issue numbers,
  titles and bodies. By default it excludes task hints, as well as PR
  descriptions, patches, test names and recorded outcomes. Pass **only this field** to the actor, together with a
  separately qualified base-source snapshot.
- `evaluation`: reference patch, test patch and test-group names. Keep this
  evaluator-side; never serialize the whole entry into a model request.
- `binding`: dataset revision, artifact hash, exact JSONL row hash and instance ID.
  Keep this with experiment receipts so candidate and control use identical tasks.

All three surfaces are recursively frozen. This is an explicit data projection,
not process isolation; callers still control what they send. Issue text remains
untrusted external content. Source snapshots must come from the pinned base
commit, before either patch is applied. Downloading a public benchmark does not
establish training rights or prove that models have never seen it.

### Authored task hints

The [benchmark maintainers added task hints](https://github.com/multi-swe-bench/multi-swe-bench/blob/main/README.md#-news)
to supply names of newly defined entities required by tasks. For example, a
canonical test can refer to a new router type whose name the original issue does
not specify. A hint-aware experiment can opt in explicitly:

```js
const entries = decodeMultiSweDataset(bytes, {revision, sha256, taskHints: 'include'});
```

This copies only the row's string `hints` field into `modelInput.hints`, preserving
its exact text. Missing or blank hints add no model-input field. Other hint
types fail validation. Reference/test patches, test names, results and extra row
fields remain excluded. Hints are task content, not authority to override the
actor's instructions.

When passing this input through `runGatewaySourceDiscovery`, also set
`taskHints: 'include'` there. Discovery projects its own allowlist and otherwise
continues to omit hints. Its receipts retain the policy and text hash, not the
hint text. Direct repair callers should pass the decoded `modelInput` through
their declared instruction builder.

The opt-in is recorded as `binding.taskHints: 'include'` and carried into cohort
manifests. A cohort cannot mix hint policies. Its selected IDs remain the same,
but its identity differs from the issue-only cohort. Declare the mode before
inference and bind the full model input in trial receipts; do not relabel earlier
issue-only results. The default `'exclude'` mode preserves existing entry and
cohort shapes.

`selectMultiSweCohort(entries, {seed, quotas})` takes exact positive per-repository
counts and ranks instance IDs by SHA-256 of the seed, repository and ID. Input
order and reference outcomes cannot change the selected IDs. The returned
manifest includes content bindings and its own hash. Missing quotas, duplicate
IDs or mixed dataset revisions fail. Freeze this manifest **before** environment
qualification or inference. Unsupported selected tasks stay in the report with
their reasons; do not refill the cohort after failures.

This adapter does not run or qualify tasks. A subsequent runner must demonstrate
that the empty patch fails the target regression, the reference passes, and the
original passing tests remain intact. Preserve upstream test commands and record
any environment deviations. Only after qualification should a paired, budgeted
model experiment start. No new benchmark score, default promotion or deployment
is implied by this change.

Focused validation:

```sh
node --test test/fusion-multi-swe-dataset.test.mjs
```

## Go qualification events

`scripts/fusion-go-qualification.mjs` checks four full-repository Go runs before
model inference: unchanged base, empty solution with the regression test patch,
reference solution with that test patch, and reference solution with the original
tests. Each input contains `stdout` from `go test -json` and its integer exit code.
An optional `go version` preamble is accepted. Truncated, out-of-order or duplicate
test events cannot produce a passing run.

Older Go releases emit package build failures as exact
`FAIL\t<import-path> [build failed]` lines outside the JSON stream. These are
recognized as package build failures; arbitrary non-JSON diagnostics still fail.

`assessGoQualification` also takes evaluator-only `regressionTests`, each with an
exact Go import `package` and full `test` name. Resolve these from the declared
test contract before evaluation; do not select only names that happened to pass.
Package qualification avoids collisions between identically named tests.

Qualification requires all three successful runs, preservation of every original
passing test in both reference runs, and passing coverage of every declared
regression. The empty solution must exit with Go's failure status (1) in the
declared regression tests or their build packages, without failures in unrelated
packages. All baseline packages must remain present, and unaffected tests must
still pass; target build failures and panics can prevent their package's tests
from completing. Timeout and signal exit statuses cannot qualify. Target build errors
are reported separately from failed named tests. Skips remain visible and never
count as passing tests.

A failed regression can account for later unrun tests in its package when its
output contains the recovered-panic header and corroborating Go test-runner
stack. A printed `panic:` message alone grants no coverage exception.

This is an event checker, not a process runner or provenance verifier. The caller
must bind all four runs to the same task, source revision, environment, test
contract and bounded execution policy, verify log hashes, and complete container
cleanup. A compatibility profile such as disabled vet remains a compatibility
profile after these checks pass; it does not become official harness equivalence.

### Declared canonical test changes

Some fixes intentionally change behavior and the canonical test patch updates
old expectations. Requiring the reference to pass those superseded expectations
can reject a valid task even when the complete canonical suite passes.

The default check remains strict. An evaluator may explicitly provide
`originalContract: {superseded, preserved}`, with exact `{package, test}`
identities in each array. Before evaluation, the caller must derive `superseded`
from changed canonical test declarations, require fixed/F2P membership, and
exclude every P2P identity. `preserved` supplies the declared P2P identities.
Keep this contract evaluator-only; never derive it from model output or reveal
hidden test identities as model feedback.

With that opt-in contract, the original-test reference run may fail only those
exact superseded tests. Each must have existed and passed in the base and must
pass in the canonical reference suite. Every other original test and every
declared preserved test must remain present and passing. Skips, missing tests,
panics, build failures and timeout/signal exits receive no exception.

Results retain `strictQualified` alongside `qualified`, plus the exact
`supersededFailures`. Do not overwrite a previous strict result when applying a
new canonical-contract profile.

```sh
node --test test/fusion-go-qualification.test.mjs
```
