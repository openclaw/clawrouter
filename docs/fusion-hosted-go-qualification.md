# Hosted Go qualification

The manual `Fusion hosted Go qualification` workflow qualifies one frozen
Multi-SWE-bench task (`zeromicro__go-zero-2363`) on standard `ubuntu-24.04`.
It makes no model calls and receives no provider secrets. This is an environment
qualification, not evidence of a Fusion capability or cost improvement.

The source archive, dataset revision/bytes, row, patches, Go 1.21.13 AMD64 archive
and base container image have fixed identities in
`benchmarks/fusion/go-zero-hosted-qualification.json`. Setup downloads those
public inputs once, installs Debian runtime utilities, and records the generated
image ID and preparation output hash before testing. Package installation uses
the base image's configured repositories; exact installed versions are retained
in private preparation output. Different preparations can produce different
images and must be treated as different runtime profiles.

Setup compiles the original source with `go test -exec=/bin/true` to create a
fresh x64 build seed without executing package initialization or test binaries. It does not
use any local ARM cache, reference patch or previous successful run. Every phase
gets an independent copy of that seed; module and seed inventories are checked
before use. Source is read-only during execution. Network access ends after
preparation. The sandbox configures a dummy interface, drops to a non-root user
with no supplementary groups or capabilities, then verifies those properties
before running tests.

Each profile requires two ordered rounds of `base`, `empty`, `reference` and
`original`. Every phase has two CPUs, 2 GiB memory, 256 PIDs, `GOMAXPROCS=2`,
serial package execution and a 300-second test deadline. A failed positive phase,
incomplete event stream or failed round assessment stops the job. No automatic
retry or replacement task is allowed. The prior failed local profiles remain
failed; a hosted success would qualify only the new profile.

The source-bound entropy contract maps 93 randomly named children in 23 parents
to their audited call sites. The source audit covered fixed, unaliased literal
case lists, direct `stringx.Rand`/`RandId` naming, and the once-only test wrapper.
Hashes bind the source files and random helper. The 63 required regression
identities include all 12 source-derived URL subtests represented by two shortened
dataset labels. Neither mapping selects children using reference outcomes.
This contract applies only to the pinned source; changes require a fresh audit.

Reports retain both raw-strict and source-bound qualification results. The public
artifact contains bounded JSON receipts, test identities and hashes only; raw
test output, source, datasets, preparation logs and caches stay on the ephemeral
runner. A successful source-bound result does not imply raw-strict qualification,
production readiness, a model gain, or comparable latency across runtime profiles.

To run locally on an already authorized Linux AMD64 Docker host:

```sh
node scripts/fusion-hosted-go-qualification.mjs /path/to/new-private-run
```

The output path must not exist. The command downloads public inputs and builds
an image during preparation. Do not run it on the local ARM host to retry the
failed local profiles. Use the manual workflow for the new hosted profile.
