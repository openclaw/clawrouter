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
`original`, followed by original, reference, no-op and overbroad-registration tracing probes. Every phase has two CPUs, 2 GiB memory, 256 PIDs, `GOMAXPROCS=2`,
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

## Public behavior gate

The first source-bound hosted profile passed both full rounds in
[run 49943470079](https://github.com/openclaw/clawrouter/actions/runs/49943470079):
2,195 original and 2,199 reference test identities per round, with all 63
regressions present. Raw-name qualification remained false because random child
labels differ between runs. This was environment qualification, not a model gain.

A new profile also adds the hash-pinned `TestFusionTraceIgnore` probe only for
its four separate behavior runs. The original implementation must fail an
isolated required child; the reference implementation must pass both children.
No-op and overbroad registration controls must also fail. The existing public
contract assessor checks each contrast alongside the normalized original suite.
A source-only pass cannot admit model work.

This is an explicitly calibrated, name-neutral **registration API contract**.
A Go AST inspector compares active, non-test source in the original and changed
handler package. It selects exactly one newly added exported package function
accepting `string` or `...string`, with no receiver, type parameters or results.
Zero matches leave an absence stub for an explicit availability failure; multiple
matches fail as ambiguous. The evaluator never tries functions until one passes.
The inspector parses source; it does not execute project code.

A generated evaluator-owned bridge calls the selected function. Names and source
stay private to evaluation; only bridge/inspection hashes appear in receipts.
Actors must be told the registration API shape, but must not receive the
reference symbol name or implementation. This shape was selected after inspecting
the reference API: it is a development contract, not a pristine held-out test or
support for every possible trace-filtering API. The earlier path-list proposal
was rejected before execution because it could not accept this reference.

Default configuration must trace `/healthz`, `/orders` and `/healthz/extra`.
Registering `/healthz` must suppress only that exact span name; the other two
routes still produce one span. Status and body stay unchanged. Default behavior
runs before registration, and each contrast has a fresh process because the
registration API can maintain global state. The probe uses the original
middleware's route-path span names and a synchronous in-memory OpenTelemetry
exporter, with no telemetry service or modification of original tests.
