# Reserve-drain study: no quality gain yet

On a five-file routing task, the cheap draft passed 16/20 public checks and an
independent Sol control passed 17/20. Automatic localization failed to produce
an admissible selection. Full-candidate corrections and a bounded anchor replay
did not improve the 16/20 result. No model candidate passed the public gate, so
none was accepted or advanced to the 67-test preservation gate.

This is a failed comparison, not a Fusion win. The
[machine-readable report](../../benchmarks/fusion/reserve-drain-report.json)
retains the failed attempts, request/input bindings, fixture corrections and
costs. No production routing default changed.

## Task and qualification

[Task #1349](https://github.com/openclaw/clawrouter/pull/1349) makes the included
quota reserve a soft floor while preserving real exhaustion, credential and
cooldown restrictions. It also requires reserve-scaled selection behavior,
normal-capacity policy precedence and accurate pool eligibility.

The experiment uses base `3e7d86b80f5a775dc64e343c760f630dd01cfc61`, with five
editable implementation files totaling 76,905 bytes. Its final public fixture
has 20 checks. The base passes 5/20; the reference passes 20/20. Both pass 67
retained original tests. Two original assertions explicitly required the old
hard-reserve behavior and were excluded before reading the reference.

Fixture corrections remain visible. Before reference access, the local-session
case needed the declared manifest route and request envelope. Reference
qualification then exposed an unsupported expectation about missing environment
credentials, missing pool listing/usage mocks, and an unsupported requirement
that a drainable grant's exclusion-reason field become null. Independent review
confirmed those corrections. Earlier fixture versions and their failures were
retained; no model inference occurred before the final fixture was qualified.

All native runs used the same cached Node 24.22.1 image. Exact `stream-chain`
4.4.1 and `stream-json` 3.8.0 dependencies came from the local package cache, with
zero downloads. The later runner preloads the repository's own TypeScript
resolver before linking test modules.

## Model results

Costs below are client-side estimates, not invoices. Path costs include the
original cheap draft where it was reused. Campaign accounting also includes
failed exploratory paths. Review and orchestration costs are not included.

| Path | Calls in path | Observed estimate | Cache-neutral estimate | Public checks |
| --- | ---: | ---: | ---: | ---: |
| Direct Luna | 1 | $0.003424 | $0.002880 | 16/20 |
| Luna + 12-call planner + Sol fallback | 14 | $0.084860 | $0.070985 | 16/20 |
| Independent original-source Sol | 1 | $0.015193 | $0.056546 | 17/20 |
| Luna + two cheap corrections + unique-anchor replay | 3 | $0.009873 | $0.008219 | 16/20 |
| Luna + full-candidate Sol correction | 2 | $0.066645 | $0.055132 | 16/20 |

The planner's final request used all 1,024 completion tokens for reasoning and
returned no action. The driver originally omitted that settled truncation from
its fallback handling, so execution stopped after 13 calls. A separately bound
continuation issued the remaining original Sol fallback and independent control
requests without repeating the draft or planning calls. This interruption and
recovery prevent treating the run as a clean prospective policy result.

The first fallback's test module failed to link an extensionless import before
any assertion ran. Preloading `scripts/typescript-resolver.mjs` fixed the harness;
exact saved base, reference and model bytes were re-evaluated. That runtime
failure is retained separately from the fallback's later 16/20 quality result.

A one-call follow-up changed only the planner's final reasoning effort from
medium to low. The preceding 11 tool actions were replayed locally and matched
their saved results. The new response selected a read-only helper absent from
the supplied source pool, so normal selection validation rejected it.

Two cheap correction attempts were rejected by strict edit anchoring. In the
second, all search text matched exactly and uniquely, but one import had the
wrong line number. The existing opt-in unique-anchor resolver admitted that
saved response without another model call. Its full candidate still passed
only 16/20.

## What the failures imply

Source review found omitted reserve-scaled selection and cross-policy precedence
in the initial outputs. It also found a real-exhaustion bypass in the cheap
draft and inconsistent pool reporting in the fallback. The strong correction still has exhaustion, threshold and private-streaming
precedence defects. Public partial scores are insufficient to accept these
candidates.

The next experiment should improve context supply before spending more on the
same recipe. The planner explicitly requested `shared/grant-quota.ts`, but the
candidate-only pool contained just the five editable files. That is direct
evidence of a context gap, not proof that adding the helper will improve quality.
A prospective follow-up should supply bounded, read-only dependency context to
all compared paths and keep the same full-candidate verification.

[PR #1945](https://github.com/openclaw/clawrouter/pull/1945) preserves a bounded
response disposition on incomplete discovery errors. It lets a caller
recognize settled truncation without weakening refusal or unknown-charge stops.
It does not retry automatically.

This cycle used 19 model calls costing $0.171717 in observed estimates. No new
charge remained unresolved; all historical unknown-cost holds stay reserved.
No candidate is promoted.

## Reproduction assets

The [public fixture](../../benchmarks/fusion/probes/reserve-drain/reserve-drain.test.mjs)
and [contract](../../benchmarks/fusion/probes/reserve-drain/contract.json) accompany
patches for the [cheap draft](../../benchmarks/fusion/patches/reserve-drain-luna.patch),
[fallback](../../benchmarks/fusion/patches/reserve-drain-fallback.patch),
[independent control](../../benchmarks/fusion/patches/reserve-drain-control.patch),
[anchor replay](../../benchmarks/fusion/patches/reserve-drain-relocated.patch) and
[strong correction](../../benchmarks/fusion/patches/reserve-drain-strong-repair.patch).
Apply one patch to a clean copy of the pinned base. Place the fixture at
`worker/test/fusion-reserve-drain.test.mjs`, then run:

```sh
node --import ./scripts/typescript-resolver.mjs --test --test-concurrency=1 worker/test/fusion-reserve-drain.test.mjs
```

The report names the five original test files and two superseded assertions for
separate preservation verification. Keep source revisions, dependency versions
and the resolver profile pinned when comparing results.
