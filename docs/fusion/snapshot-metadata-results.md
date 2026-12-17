# Snapshot metadata cost comparison

The cheap-first route and strong control each fixed a real snapshot-compression
bug in one model call. Both passed the original integration test, the canonical
regression test and four public cases. The small-model route cost **95.1% less**
by both observed and cache-neutral estimates. No repair or fallback was needed.

| Workflow | Calls | Observed estimated cost | Cache-neutral cost | Measured active time |
| --- | ---: | ---: | ---: | ---: |
| Luna-low | 1 | $0.000302 | $0.000272 | 6.494 s |
| Sol-low | 1 | $0.006111 | $0.005512 | 10.118 s |

This is one small retrospective component task, separate from the earlier
CI-classifier module. It supports a cheaper verified path for this task. It does
not establish a general success rate, latency improvement or production-routing
gain. A single successful small-model call also does not demonstrate a benefit
from collaboration between models. No default routing changed.

## Task and evidence

[PR #1006](https://github.com/openclaw/clawrouter/pull/1006) describes a build
fingerprint mismatch caused by gzip operating-system metadata. The task asks for
the existing deployed encoding: OS byte 19. Both generated patches normalize
that byte before encoding the compressed payload. The strong patch also adds
a redundant assertion; both preserve the native loader and snapshot contents.

The task was the sole eligible exact script/test pair in a local commit-metadata
inventory, frozen before test outcomes. Both models received the same original
script, original test, public task narrative and public requirements, with low
reasoning effort and the same output and correction limits. Canonical changes
were withheld from the models.

The public probe exercises empty, nested, Unicode and larger JSON values. It
captures the gzip payload consumed by the emitted module, checks byte 19,
decompresses it, and verifies lossless loading and deterministic output. It
restores its temporary builtin interception in `finally`.

The original source passes its integration test and fails all four new public
cases on Linux. It also fails the canonical regression assertion. The reference
fix passes all controls, including the unchanged original test. Each final model
patch passes the same original, public and canonical checks. Running original
and public tests together produces five passing tests.

All two model calls cost $0.006413. Usage was joined to each attempt and repriced
from the pinned catalog. These are client estimates, not invoices. Source
selection, review and local verification compute are unpriced. The measured
times are individual workflow observations, not a general speed result.

## Reproduction

The [machine-readable report](../../benchmarks/fusion/snapshot-metadata-report.json),
[cheap patch](../../benchmarks/fusion/patches/snapshot-cheap.patch),
[strong patch](../../benchmarks/fusion/patches/snapshot-strong.patch) and
[public probe](../../benchmarks/fusion/probes/snapshot-metadata.test.mjs) accompany
this report. Use a disposable checkout at
`ce9705a11b28c5f9d028127d617e8b5a1c168601`, Linux ARM64, Node 24.22.1 and the
checkout's frozen dependencies. Apply one candidate patch and copy the public
probe to `test/fusion-public.test.mjs`, then run:

```sh
node --test test/large-http-provider-snapshot.test.mjs test/fusion-public.test.mjs
```

For canonical grading, use the test file from
`2b89f2dd9ca6710558716f540dcf9049548e0f2c` and run it alone. Original and
canonical grading are separate checks.

The measured runs used a network-disabled, read-only source fixture with the
original generated snapshot and a minimal projection of unchanged package
files: esbuild 0.28.2, its Linux ARM64 binary, and wrangler 4.156.0's package
metadata. The latter locates esbuild in the original test. The projection is
not a complete dependency installation; its hashes and lock integrity are
recorded in the report. No live provider traffic or deployment was tested.
