# Detecting a false-positive fallback repair

The earlier `grpc__grpc-go-3119` candidate passed all six public checks but
failed one of 24 official affected-package checks. Four conditional repair
policies retained that same candidate because their public gate passed. Those
four policy labels therefore do not represent four independently successful
repairs.

An independent source review, without consulting the golden source or official
test contents, identified two lifecycle defects:

- After the resolver withdraws every balancer address, an old stream can still
  deliver a different server list and take routing away from fallback backends.
- Re-adding a balancer with its previous identical list can leave routing stuck
  in fallback because the cached-list equality check returns too early.

The new [public probe](../../benchmarks/fusion/probes/grpc-withdrawn-balancer_test.go)
adds both transitions to the original five scenarios. It tracks individual
server streams, targets late delivery at the withdrawn stream, and accepts
stream closure as valid. The restoration scenario re-adds the balancer before
sending the list and reissues it after a replacement handshake. A correct
implementation may safely reuse or replace the stream.

Send completion does not acknowledge client processing. The late-list test
observes subsequent RPC routing for 600 ms after targeted delivery or closure;
this remains a bounded asynchronous observation. The retained bad candidate
must fail that check during calibration before it can serve as a useful gate.

## Calibration

Three fresh serial native runs used the existing cached image and Go toolchain.
No model, image, toolchain or dependency download was made.

| Candidate and suite | Passed | Failed | Result |
| --- | ---: | ---: | --- |
| Original source, original suite | 23 | 0 | Existing behavior preserved |
| Reference candidate, expanded public suite | 9 | 0 | Positive control passes |
| Old model candidate, expanded public suite | 6 | 3 | Both new leaves and their parent fail |

The bad candidate failed exactly `late_server_list`,
`identical_list_restores`, and their parent `TestFusionWithdrawnBalancer`.
The six existing public events still passed. The controls require this exact
failure set, so an unrelated failure cannot qualify the new checks.

Each run checked the pinned Linux ARM64 image, used disabled networking, two
CPUs and 2 GiB, recorded its actual exit and complete event roster, and retired
its container and materialized source/work directories. The toolchain was
Go 1.23.5. Original sources and shared caches stayed unchanged.

## Reproduction and limits

The task base is `ff5f0e93f53629c7f9b27f8bfe99e60fcfbeefcb` in gRPC Go.
The [retained failed-candidate patch](../../benchmarks/fusion/patches/grpc-withdrawn-balancer-failed-seed.patch)
applies to that source. In an isolated checkout with its dependencies available,
copy the probe into `balancer/grpclb/fusion_test.go` and run:

```sh
go test -count=1 -vet=off -timeout=120s -run '^TestFusion' ./balancer/grpclb
```

The [qualification summary](withdrawn-balancer-qualification.json) records the
source revision, probe and patch hashes, observed counts, log hashes and runtime
limits. It records three new native executions and **zero new provider calls**.
The old seed's nine calls and 6,276 micro-USD remain historical costs.

This phase strengthens the public gate on an already exposed task. It does not
change the old six-event result, rerun official grading, establish a new model
score or prove a fusion advantage. Future candidates still need original
regression checks, final official grading after selection is sealed, and source
review. These files are benchmark fixtures, not a proposed upstream gRPC fix.
