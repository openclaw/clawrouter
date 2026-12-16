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

Two pairs run in opposite order after an untimed reference warmup. Public checks execute fresh. All route selections precede deferred full grading. Full receipts may be reused only for identical source, tests and toolchain. Every attempted model call is reserved and settled. Costs are pinned usage estimates, not invoice reconciliation; normalized costs expose cache effects. Route time includes provider calls, local credential/process setup and public verification, while excluding the reference warmup and deferred full grading.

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

## Reproducibility and limits

- Initial comparison protocol: `22357b70e990eecd6cc35369e3a984e59d629a501c73bcca84e6bbc1682acae9`.
- Initial comparison result: `960abeb9695c6f4ac831156bbf297f7303d17453326f0d1f9423c3b313949e5f`.
- Compiler-location comparison protocol: `b6984a58ce88d586db0b0b86656dc1cad5b3475c65cd16dca5087b121a815a19`.
- Incomplete comparison failure record: `7c527629886c8a6d00ced0f0b248e80f17a8b36404ac2bb16b04d74ac385a2aa`.
- Native panic diagnostic result: `b8689821a8e09b8dbc6d1b754277c82c83096e1dfb57cd0da8df1b94ec600ce1`.
- Panic-metadata replay result: `d1b516a05600f8303f10c27bf51721fd0e90a36828ae104b34cc94b8a8bd51d7`.
- Own-context comparison protocol: `716df2601fedd1d7a7ddd861d4122242d1aceb1bcfbda099225ddb4dc57a47a4`.
- Own-context comparison result: `cce2a24be33a445e03c19af04010e3741a23c1f3c53f182ed07fb82168582e29`.
- Three-repository input: `49f0c4069c2d527ced61cf4a7d22f004e4f74b7a61ec52d3ac4ccd5b54543218`.

These studies use native API adapters around the caller-side runner, not a deployed ClawRouter gateway. Raw receipts remain private. Small repeated samples on exposed code do not establish generalization, and no production default or deployment changes follow from this report.
