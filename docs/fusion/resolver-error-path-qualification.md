# Qualifying feedback for a missed resolver error

The fresh `grpc__grpc-go-3119` candidate passed 23 original and nine expanded
public events but failed one of 24 official affected-package events. Static
reviewers did not repair it. This phase makes the observed resolver error
reproducible before spending more calls on feedback-directed repair.

This is **official-informed development**. The initial public probe failed to
reproduce the defect. After that failure, the already-graded official test setup
was inspected. Its relevant condition is an internal `pick_first` balancer that
rejects an empty address update. No golden implementation was copied. These
results cannot count as a fresh or held-out model score.

## What the probe exercises

The [public probe](../../benchmarks/fusion/probes/grpc-resolver-error-path_test.go)
retains the five original scenarios and the withdrawn-stream and identical-list
restoration checks. It adds a resolver callback counter and a test-local
`pick_first` adapter implementing `balancer.V2Balancer`. The adapter rejects empty
addresses and delegates other operations to the existing balancer, including
legacy implementations. Registration is restored when the test ends.

After establishing a remote-balanced RPC, the test withdraws balancer addresses,
keeps a usable backend, confirms fallback routing, and observes it for 600 ms.
An additional outer resolver request fails the new check. This is a bounded
observation of this error path; it does not prove permanent silence or all
possible asynchronous interleavings.

## Calibration, including the failed first attempt

All six executions used the existing cached Linux ARM64 image and Go 1.23.5,
with two CPUs, 2 GiB, disabled networking, and no downloads or provider calls.

| Probe phase | Candidate and suite | Passed | Failed |
| --- | --- | ---: | ---: |
| Initial | Original source, original suite | 23 | 0 |
| Initial | Reference, public suite | 10 | 0 |
| Initial | Old failed candidate, public suite | 7 | 3 |
| Initial | Fresh candidate, public suite | 10 | 0 |
| Corrected error path | Reference, public suite | 10 | 0 |
| Corrected error path | Fresh candidate, public suite | 9 | 1 |

The initial probe was rejected because it also passed the fresh candidate.
Ordinary empty-address handling did not exercise the necessary rejection path.
The corrected probe discriminates: the fresh candidate fails exactly
`TestFusionBackendOnlyDoesNotReresolve`, while the reference passes all ten
events. The corrected phase does not claim a new run of the original or old
candidate controls.

Each execution recorded its actual exit, complete event roster and output
hashes. All six containers and their materialized source/work directories were
retired; original sources and shared caches were unchanged. The
[summary](resolver-error-path-qualification.json) preserves both calibration
phases rather than replacing the failed attempt with the successful one.

## Reproduction and scope

The task base is `ff5f0e93f53629c7f9b27f8bfe99e60fcfbeefcb` in gRPC Go.
Apply the [fresh failed-candidate patch](../../benchmarks/fusion/patches/grpc-resolver-error-path-failed-seed.patch)
to that source, copy the public probe into `balancer/grpclb/fusion_test.go`, and
run in an isolated checkout with its dependencies available:

```sh
go test -count=1 -vet=off -timeout=120s -run '^TestFusion' ./balancer/grpclb
```

The patch and probe are benchmark fixtures, not an upstream gRPC fix. This phase
makes no model calls and establishes no fusion advantage. Future repair results
must report the exposed task, original regressions, public tests, sealed final
grading, and source review separately.

The [repair comparison](resolver-test-context-comparison.md) follows the same
failed draft through feedback-only and test-source repair attempts.
