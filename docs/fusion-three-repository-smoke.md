# Three-repository Fusion repair comparison

This development study extends the [two-repository comparison](fusion-repository-batch-smoke.md) with a cached semantic-versioning task. The candidate assigns ordered-map and semver repairs to low-effort Luna and exact byte parsing to medium-effort Sol. A medium-effort Sol control handles the whole batch. These are API-model workers with verified edit composition, not weight merging or a trained coordinator.

## Tasks and verification

| Repository snapshot | Task | Public/full selected tests |
| --- | --- | ---: |
| humanize `40736da3e8ed16369b5e6f109548f243d43a7e34` | Exact decimal byte parsing | 42 |
| JSON5 `26d9d39d556a377e79fbaa9f2ed2816f1572833d` | Ordered-map rename and move-before | 80 |
| go-semver `c16f28124668daf02b2a32a431dec2f183977ffc` | Numeric prerelease comparison without integer overflow | 13 |

Each accepted batch must pass all 135 selected tests across three isolated repository executions. Original runnable tests remain included. JSON5 keeps its previously declared `TestConformance` exclusion. The semver full contract contains 464 cases; its public contract contains three. All sources and contracts are exposed development material, not unseen evaluation data.

Four native checks qualified semver: its original implementation failed two public and 36 full-contract cases; the evaluation reference passed both stages with all 13 selected tests. The reference compares numeric strings without machine-integer conversion; the fixture oracle uses arbitrary-precision integers. Six further native executions qualified the combined three-repository reference in public and full grading. Dependencies came from the pinned local package bundle; these checks required no model calls or downloads.

## Shared comparison rules

Workers use line-range edits against frozen originals. The candidate can make one localized same-worker repair when exactly one eligible cheap-worker repository fails and every sibling passes, followed by at most one fresh whole-task fallback. The control can make at most one repair using public feedback. Incomplete or unknown verification stops dependent inference.

Two pairs run in opposite order after an untimed reference warmup. Public checks execute fresh. All route selections precede deferred full grading. Full receipts may be reused only for identical source, tests and toolchain. Every attempted model call is reserved and settled. Costs are pinned usage estimates, not invoice reconciliation; normalized costs expose cache effects. Route time includes provider calls, per-call local credential/process setup and public verification, while excluding compiler-workspace creation, reference warmups and deferred full grading. Model costs exclude local infrastructure cost.

## Initial three-repository result

Both routes passed both full batches. The mixed-worker policy failed its combined quality/cost/time gate.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers | 2/2 | $0.095755 | $0.117323 | 126.546 s |
| Whole-task control | 2/2 | $0.038528 | $0.068456 | 74.948 s |

The candidate cost 148.53% more by usage and 71.38% more normalized, and took 68.84% longer. Ten model calls and 33 native executions reconciled to $0.134283 of new estimated spend. No localized repair occurred.

Both initial candidates passed humanize and ordered-map checks but failed semver compilation. The cached-module verifier returned a source-bound native diagnostic without the structured `sourceSyntax` field required by the repair selector. Both candidates therefore took the whole-task fallback. This exposed a verifier-adapter gap; the passing final batches do not establish an efficient Fusion policy.

## Compiler-location follow-up

The [compiler-location helper](https://github.com/openclaw/clawrouter/pull/1817) binds explicit native Go syntax diagnostics to one permitted candidate file and validates the reported line and UTF-8 byte column. A zero-model replay recovered the recorded location against its exact source hash without changing source. It established classification behavior, not a repair gain.

A fresh comparison then kept the initial prompts, sources and worker assignments unchanged while adding that source-bound metadata. It stopped during the second candidate's initial verification. All nine model calls settled to $0.078223, but full grading never ran; there is no completed paired quality/cost/time result to score.

A bounded three-execution replay diagnosed the stop. The generated semver edit changed a raw-string regex from an escaped literal dot to an extra escape, causing ordinary dotted identifiers to fail parsing. The original `TestCompare` then dereferenced a nil version and panicked. Ordered-map independently had a syntax error; humanize passed. The panic adapter discarded native source and event metadata, and the batch validator rejected the unbound incomplete receipt.

The evidence fix retains the panic's source closure, binary hash, runtime pins and events while keeping `valid: false`. It also makes the rejected batch available to the caller for persistence. One native replay verified that metadata survives and the result remains rejected. No partial test run was promoted to a pass or authorized a fallback.

## Own-repository worker context

The next prospective policy uses the existing `readOnlyPaths` option to give each worker only its own module's `go.mod` alongside its editable source. Previously, every worker received the other two repositories' editable files and all three module files. Shared instructions, editable source, model assignments and efforts stayed unchanged. The whole-task control and fallback request were byte-identical.

Worker requests shrank from 23,899 / 24,038 / 24,396 bytes to 9,374 / 10,625 / 12,806 bytes; the control remained 25,905 bytes. The primary context-policy gate required complete candidate quality and lower aggregate usage-priced cost, normalized cost and route time. Repair contribution was tracked separately rather than required to establish a context improvement. Both gates remained false because the candidate was slower.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Workers with own-repository context | 2/2 | $0.030658 | $0.035822 | 76.983 s |
| Whole-task control | 2/2 | $0.037868 | $0.067797 | 73.499 s |

The candidate used 19.04% less model cost and 47.16% less normalized cost, but took 4.74% longer. Each candidate pair was cheaper and slower than its paired control. These are observed cost gains on the exposed batch, not a combined cost-and-speed win or a causal estimate from the earlier runs.

Both candidates used one successful localized repair and retained their two siblings. Pair 1 repaired a semver compiler error at line 27, column 1; the repair call cost $0.000347. Pair 2 repaired 20 forward-move failures caught by the ordered-map contract; that call cost $0.000520. Neither candidate needed the whole-task fallback. Both controls passed on their initial call. All 135 full-grading tests passed for every selected batch.

Ten calls and 33 native executions reconciled to $0.068526 of new estimated spend. Candidate generation occupied 61.831 s versus 64.854 s for the control; public verification occupied 15.122 s versus 8.636 s. The model work was faster in aggregate, but additional verification erased that time gain. Reverification remains included in the route timing.

The trial also preserved source/event metadata for native panics and saved unverified receipts before error wrapping. These changes improve failure diagnosis without accepting incomplete tests or permitting extra inference. Fresh generations and cache behavior differed across studies; the latest policy's paired control is the relevant comparison.

## Fresh parallel verification

The next change runs independent repository checks concurrently through the [bounded verification pool](fusion-parallel-verification.md). Each execution slot has a separate compiler workspace and cache. Every selected test still executes; this is not reuse of a passing sibling's earlier result. The pool preserves repository order and joins all active callbacks before returning an error or cancellation.

Local qualification warmed every workspace and compared two reference pairs in opposite order, then checked full grading and retained compiler/test failures. All reference batches passed 135 tests. Compiler failure retained 122 executed tests and an incomplete batch; the complete failed-test case remained rejected. Parallel stages demonstrated the configured peak concurrency and one active check per workspace.

| Local qualification | Fresh native executions | Sequential reference time | Parallel reference time |
| --- | ---: | ---: | ---: |
| Two execution slots | 27 | 7.448 s | 5.452 s |
| Three execution slots | 30 | 9.104 s | 5.239 s |

The times sum two warmed reference measurements within each qualification. They are not a direct comparison between two and three slots, nor a model-route performance result. Three-slot execution permits up to three bounded containers, each limited to two CPUs and 2 GB of memory, plus host compilation resources. It trades higher peak local resource use for concurrent work.

The model comparison uses three slots for both candidate and control, warming each workspace before timing. Model request bodies, source snapshots, context selection and the 135-test verifier remain identical to the preceding own-context trial. The primary gate still requires full candidate correctness and lower aggregate usage-priced cost, normalized cost and complete-route time. Repair contribution remains a separate gate.

## First parallel model comparison

With three warmed execution slots on both routes, both candidates and controls passed all 135 full-grading tests in two oppositely ordered pairs.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers, parallel verification | 2/2 | $0.024500 | $0.037373 | 73.741 s |
| Whole-task control, parallel verification | 2/2 | $0.038988 | $0.068916 | 101.533 s |

The recorded candidate used 37.16% less model cost and 45.77% less normalized cost, and finished 27.37% faster in aggregate. Nine model calls and 36 native executions reconciled to $0.063488. One localized ordered-map repair recovered a compiler rejection.

This run passed its frozen aggregate gate, but does not establish a repeatable speed advantage. One second-pair control semver check took 33.876 s, while its other two concurrent checks took about 2.7 s each. That excess alone was larger than the aggregate route-time advantage. Both recorded pairs favored the candidate, but the second pair contains that unexplained control delay. Physical native timing confirms the delay was included, but that run did not record enough subphase timing to explain its cause. No outlier was removed and no score was recomputed without it.

A subsequent zero-model diagnostic warmed a fresh workspace and replayed that exact retained semver artifact twice, with preparation, compilation, sandbox, upload, test, receipt and cleanup timers. Both replays passed all 13 selected tests in 1.511 s and 1.166 s; compilation took 0.391 s and 0.408 s. The earlier delay did not reproduce and its cause remains unresolved.

A prospective four-pair replication keeps all model requests unchanged and records those native subphase timers. Its frozen primary gate requires four complete candidate passes, lower aggregate model cost, normalized cost and route time, a faster candidate in at least three pairs, and median paired latency below the control. An isolated slow control cannot satisfy that paired-win requirement by itself.

## Four-pair replication result

The prospectively frozen replication completed 21 model calls and 72 native executions. Its strict combined gate **failed**. The candidate was faster in 1 of four pairs; median paired latency ratio was 1.387 (candidate/control).

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers | 4/4 | $0.082921 | $0.138909 | 198.223 s |
| Whole-task control | 4/4 | $0.075646 | $0.135502 | 139.722 s |

| Pair | Candidate full pass | Control full pass | Candidate/control cost | Candidate/control time |
| --- | --- | --- | ---: | ---: |
| 1 | Yes | Yes | 0.636 | 1.057 |
| 2 | Yes | Yes | 1.423 | 1.718 |
| 3 | Yes | Yes | 1.711 | 1.848 |
| 4 | Yes | Yes | 0.570 | 0.996 |

The candidate cost 9.62% more by usage and 2.51% more normalized, and took 41.87% longer. There were 3 localized worker-repair calls and 2 successful repair rescues. All attempted calls reconciled to $0.158567 of new usage-priced model cost. Native subphase totals and physical execution spans were audited alongside source, test, toolchain, model-request and selection bindings. No pair or outlier was removed.

The mixed-worker strategy remains unqualified for a combined quality/cost/speed claim on this replication. Cost savings alone do not satisfy the gate, and the earlier two-pair aggregate result does not override this outcome.

## Stronger-model localized repair

The next prospective comparison uses the [repair-model option](https://github.com/openclaw/clawrouter/pull/1820) to send the existing localized repair to Sol. It keeps that worker's original effort, source, schema and context. Initial worker, control and whole-task fallback requests are byte-identical to the preceding replication. Repair eligibility, the one-repair limit, all tests and the four-pair gate are unchanged.

The strict gate **failed**. The candidate was faster in 1 of four pairs, with median paired latency ratio 1.082.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers, stronger localized repair | 4/4 | $0.090652 | $0.144428 | 175.411 s |
| Whole-task control | 4/4 | $0.075026 | $0.134882 | 153.515 s |

| Pair | Candidate full pass | Control full pass | Candidate/control cost | Candidate/control time |
| --- | --- | --- | ---: | ---: |
| 1 | Yes | Yes | 1.112 | 1.026 |
| 2 | Yes | Yes | 0.552 | 0.582 |
| 3 | Yes | Yes | 1.701 | 1.860 |
| 4 | Yes | Yes | 1.477 | 1.139 |

The trial reconciled 19 model calls and 66 native executions to $0.165678 of new estimated model spend. There was one localized repair and one successful rescue; 2 candidate batches still required a fresh whole-task fallback, included in these costs and times. Source, request, accounting, native receipt, timing and selection bindings were audited. All calls and native checks settled and compiler workspaces closed before the result was written. No pair or outlier was removed.

Fresh generations differ between studies; each study's paired control is the relevant comparison. These exposed development tasks do not establish unseen-task reliability, a deployed gateway result, or total infrastructure economics.

## More reasoning for the small workers

A prospective two-pair screening run returns to the original same-worker repair policy and changes only the two Luna workers from low to medium reasoning. Sol remains at medium effort; source, context, tests and fresh parallel verification are unchanged. The frozen smoke gate requires complete quality, lower aggregate usage-priced and normalized cost, and a faster candidate in both pairs. A passing smoke would still require a separate four-pair replication.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Medium-effort small workers | 2/2 | $0.021331 | $0.033295 | 66.383 s |
| Whole-task control | 2/2 | $0.036968 | $0.066896 | 69.675 s |

| Pair | Candidate/control cost | Candidate/control time |
| --- | ---: | ---: |
| 1 | 0.561 | 1.255 |
| 2 | 0.594 | 0.614 |

Both candidates passed all 135 full-grading tests without localized repair or whole-task fallback. Usage-priced cost fell 42.30% and normalized cost fell 50.23%; aggregate route time fell 4.73%. However, only one pair was faster, so the **strict smoke gate failed**. Eight calls and 33 native executions reconciled to $0.058299 of new estimated model cost. These are cost gains on two exposed batches, not a replicated cost-and-speed claim.

The first candidate spent 18.542 s in generation and 27.528 s in public verification. Native phase timers localized the delay to container lifecycle work: across the three concurrent repositories, sandbox startup took 13.19–13.53 s and cleanup took 11.18–12.02 s, while the tests themselves took 0.054–0.074 s. The paired control's verification took 2.885 s. Those times remain included in the result; no outlier was removed. The phase measurements identify where time was spent, not the underlying engine cause.

A zero-model replay then instrumented the existing container command path without changing isolation, limits or cleanup. It reused the exact passing candidate, warmed three independent compiler workspaces, and ran two parallel and two serial batches in opposite orders. All 21 native executions passed their selected tests; 126 container operations were checked against complete receipts. The two parallel batches totaled 5.242 s and the two serial batches totaled 8.414 s. These are local verification measurements, not new model-route results.

The longest recorded container operations were 1.657 s for creation, 0.422 s for start, 0.124 s for execution, and 0.662 s for removal. The earlier lifecycle delay did not reproduce. The original phase timings locate the delay within container lifecycle work; its underlying cause remains unresolved, and no engine fix is established. No model spend, shared-daemon changes or new host allocation were involved.

## Reproducibility and limits

- Initial comparison protocol: `22357b70e990eecd6cc35369e3a984e59d629a501c73bcca84e6bbc1682acae9`.
- Initial comparison result: `960abeb9695c6f4ac831156bbf297f7303d17453326f0d1f9423c3b313949e5f`.
- Compiler-location comparison protocol: `b6984a58ce88d586db0b0b86656dc1cad5b3475c65cd16dca5087b121a815a19`.
- Incomplete comparison failure record: `7c527629886c8a6d00ced0f0b248e80f17a8b36404ac2bb16b04d74ac385a2aa`.
- Native panic diagnostic result: `b8689821a8e09b8dbc6d1b754277c82c83096e1dfb57cd0da8df1b94ec600ce1`.
- Panic-metadata replay result: `d1b516a05600f8303f10c27bf51721fd0e90a36828ae104b34cc94b8a8bd51d7`.
- Own-context comparison protocol: `716df2601fedd1d7a7ddd861d4122242d1aceb1bcfbda099225ddb4dc57a47a4`.
- Own-context comparison result: `cce2a24be33a445e03c19af04010e3741a23c1f3c53f182ed07fb82168582e29`.
- Two-slot native qualification result: `f7d981a926d30d736d28dc90999cc2b32d5b684d39d0699b0f54e3b5144a4fa2`.
- Three-slot native qualification result: `542b574752a3f0668c6cf159faec921707bddc44b8f1c033299621ff48b8b816`.
- First parallel model comparison protocol: `6811f2c7c4c8c72c319c854b35232d3f161f01a133adf8cd6cc0da6e6878ae47`.
- First parallel model comparison result: `586130ca1c110d9da06f1a222329ae4e2fab31f367532b87ecdb5a9e7cec4f7a`.
- Native outlier replay result: `e721a91673345a66e8353cfb50843d4263ed0b73f53181448984aeedede4ae1e`.
- Four-pair replication protocol: `6beef7675d2087012421638c64ece6bf8a4f3c161732c02737a8ab71f8094a2a`.
- Four-pair replication result: `2d8e6e1c263196e18d06cedcd3929c32723c1df4e16435fc1ad1d5e36e4325b7`.
- Stronger-model repair comparison protocol: `c61c3a546106ce46f546d62516a402cfc5e9e7545fa27ddb0da1d98836cc15fb`.
- Stronger-model repair comparison result: `cd2e6289dfc7710cabb86886e40a355526af6ffd4ca55f5cbf7bedeafab982d6`.
- Small-worker effort smoke protocol: `1f7239968be1deb3cf76d0ab093bee4111cf828a102aa51c29621b551571d2ed`.
- Small-worker effort smoke result: `ae43f418c1425c321d662095a9a9c26dd5cf53e16fd5ecb3bfb5b77b11b007db`.
- Container lifecycle replay protocol: `ed998624eca4ee724bacf1aa65303104ec0496c28939fd5e664a53abbaf3aa13`.
- Container lifecycle replay result: `80da0c9cba8e8ff0abe93da0271483dfe6062cc765248f220559e8b11c86f140`.
- Three-repository input: `49f0c4069c2d527ced61cf4a7d22f004e4f74b7a61ec52d3ac4ccd5b54543218`.

These studies use native API adapters around the caller-side runner, not a deployed ClawRouter gateway. Raw receipts remain private. Small repeated samples on exposed code do not establish generalization, and no production default or deployment changes follow from this report.
