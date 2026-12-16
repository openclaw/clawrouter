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
  titles and bodies. It excludes PR descriptions, hints, patches, test names and
  recorded outcomes. Pass **only this field** to the actor, together with a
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

```sh
node --test test/fusion-go-qualification.test.mjs
```
