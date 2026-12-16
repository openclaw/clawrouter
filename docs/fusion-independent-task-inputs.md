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
