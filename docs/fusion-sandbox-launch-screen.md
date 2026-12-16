# Fresh sandbox launch screen

A local paired screen did not qualify detached Docker launch as a Fusion
verifier optimization. No runtime default or launch implementation changes.
This screen consumed zero model calls and downloaded no image or source.

## Method

The baseline calls `docker create`, `docker start`, and the existing readiness
probe through `sandbox()` in `scripts/fusion-workloads.mjs`. The candidate's
injected command adapter changes `create` to `run --detach` and suppresses the
subsequent `start` only for that returned container ID. Both arms still execute
the readiness probe and remove the container after the workload.

Five paired rounds alternate baseline/candidate order. Each sample uses a new
container, with only one live at a time. Both arms use the same locally cached
immutable image, no network, read-only root, user 1000:1000, dropped capabilities,
no-new-privileges, 2 CPUs, 2 GiB memory and 128 PID limit. Both add the same empty,
read-only `/seed` tmpfs and empty `NODE_PATH`. There are no host bind mounts.
Inspection verifies these settings before the workload. A Node probe checks
user identity, empty seed, a fresh writable `/work`, round-trip contents of a
unique token, and rejection of a root-filesystem write.

Ready time includes launch and readiness. Lifecycle time adds the Node workload
and removal. Configuration inspection and exact-ID absence inspection are
recorded separately. Cleanup time remains in the result. Every sample passed
its workload and was confirmed absent before the next creation. The ten
container IDs were distinct.

The runtime was Node 26.13.0, Docker client/server 29.8.2, API 1.56, OrbStack,
Darwin ARM64 host and Linux ARM64 containers. The full runtime and source pins
were frozen before execution. Image ID:
`sha256:ca8be5ea0879c003d435a1e1b3dbad973a3b4c82fc863445b60060401374ac70`.

An earlier attempt stopped after its first baseline was successfully removed:
the absence checker expected capitalized Docker text, while this CLI returned
lowercase `error: no such object`. An exact-ID follow-up confirmed absence.
That sample is excluded. The amended protocol fixed the message comparison
and reduced six pairs to five before any candidate measurement, retaining the
same thresholds and requiring four faster pairs. Eleven containers were used
across both attempts, below the original twelve-container ceiling.

## Results

| Pair | Baseline ready (ms) | Detached ready (ms) | Baseline lifecycle (ms) | Detached lifecycle (ms) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 243.608 | 293.381 | 419.069 | 481.271 |
| 2 | 209.031 | 211.282 | 394.564 | 379.796 |
| 3 | 204.828 | 190.355 | 384.034 | 358.640 |
| 4 | 224.728 | 185.626 | 404.246 | 358.625 |
| 5 | 236.159 | 226.491 | 418.744 | 406.474 |

The gate required median paired detached/baseline ratios of at most 0.95 for
both readiness and lifecycle, and at least four faster lifecycles. Observed:

- Readiness ratio: **0.959064**, or 4.09% lower.
- Lifecycle ratio: **0.962572**, or 3.74% lower.
- Faster lifecycles: **4/5**.
- Gate: **failed** on both ratio thresholds.

The ratios are medians of per-pair ratios, not ratios of aggregate times.
This is a small fixed Node lifecycle screen. It does not measure repository
test suites, model quality or deployed request latency, and provides no
confidence interval or proof that detached launch is consistently faster.
The first candidate was slower. No multi-second lifecycle stall occurred in
these ten samples, so this screen does not explain the earlier route reversal.
A runtime switch is not supported by this evidence.

[Redacted phase timings](../benchmarks/fusion/sandbox-launch-screen.json)
include all ten samples, command phases, absence outcomes and the frozen
protocol/result hashes. Raw container identities and local paths are omitted.
The private executable and source receipts are retained; the published data
supports recomputing the gate but is not an independently executable benchmark.
