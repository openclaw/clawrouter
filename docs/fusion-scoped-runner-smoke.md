# Scoped runner: fresh-response qualification

The first fresh-response smoke test of the integrated scoped runner failed its cost and latency gate. Both arms solved both cases, but both mixed-worker drafts needed a strong fallback after a malformed search anchor. The follow-up changes the prompt to state that search anchors must preserve leading tabs and spaces; admission remains strict.

These studies use the same [already exposed, two-file xstrings task](fusion-mixed-file-confirmation.md) and two counterbalanced pairs. The candidate assigns the camel-case file to Luna (`openai/gpt-6-luna`) and the range file to Sol (`openai/gpt-6.1-sol`), with one fresh Sol fallback. The strong-only control uses the same whole-task prompt, with at most one public-feedback repair. Each selected patch must pass all 31 tests, including the 28 original tests. This is a small native-API smoke test, not a new-source evaluation or live ClawRouter gateway qualification.

## Original prompt

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers | 2/2 | $0.083185 | $0.116797 | 73.122 s |
| Strong-only | 2/2 | $0.013212 | $0.060300 | 33.678 s |

Both Luna batches omitted indentation from otherwise unique search strings. The exact line-anchor contract correctly rejected them. Both Sol batches admitted. The runner consequently paid for two fresh strong fallbacks, then passed.

The requests also show a cache distinction: the candidate's first calls wrote caches, and the subsequent control calls read a cache shared with the fallback prompt. The usage-priced difference therefore combines extra calls and cache state; normalized costs also penalize the extra calls. Neither cost basis nor elapsed time passed the gate.

## Explicit indentation prompt

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers | 2/2 | $0.039212 | $0.055521 | 36.933 s |
| Strong-only | 2/2 | $0.042445 | $0.059838 | 30.709 s |

Both scoped drafts admitted and passed without fallback. Within this run, the candidate used 7.6% less usage-priced cost and 7.2% less normalized cost, but took 20.3% longer. The combined quality/cost/time gate therefore **still failed**. The observed reduction from two fallbacks to none supports the targeted prompt change; two pairs do not establish a general success rate.

Cache usage differed between the two studies. The original candidate had 34,744 cache-write and 34,744 cache-read input tokens; its control had no writes and 24,784 reads. In the corrected run, candidate totals were 22,416 writes and 22,416 reads, versus 12,424 of each for the control. Do not attribute the full before/after cost change solely to the prompt.

## Low-effort simple-file worker

A third two-pair run changed only Luna's reasoning effort from medium to low. Both routes again passed 2/2, and neither candidate required fallback.

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers, Luna low | 2/2 | $0.012511 | $0.055523 | 35.902 s |
| Strong-only | 2/2 | $0.012418 | $0.059628 | 30.224 s |

Usage-priced cost was 0.75% higher, normalized cost 6.88% lower, and recorded route time 18.79% longer. The combined gate failed; lower reasoning effort alone did not establish a win.

Inspection found a timing confound: only the second candidate arm executed fresh public compilation and tests. The other three public checks reused exact-bound receipts. Full grading was outside route timing. These are valid operational times for that harness, but they do not isolate the reasoning-effort change or constitute a matched end-to-end comparison. Subtracting a guessed verification duration would not repair the result.

A fourth attempt used fresh public verification for every arm, an untimed native reference warmup, and separate generation/verification timing. It stopped after the first candidate produced a source compilation error. Two model calls settled for $0.006248; the reference passed all 31 tests, but no tests ran on the rejected candidate. No completed comparison or performance gate is reported for this attempt.

The attempt exposed a runner contract gap: conclusive compiler rejection was treated like unknown or incomplete verification. The runner now accepts an explicit compiler-rejection outcome with zero assertions, allowing its existing bounded fallback without pretending that tests ran. Unknown, interrupted and contradictory verifier receipts still stop. An offline control-flow replay reaches a recorded passing fallback after the recorded compiler rejection; it is not a new model result.

## Fresh verification with compiler fallback

The completed retry kept the low/medium worker settings and ran fresh public verification for every admitted arm, following an untimed reference warmup. Both routes passed 2/2.

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers, Luna low | 2/2 | $0.016677 | $0.084592 | 42.850 s |
| Strong-only | 2/2 | $0.011878 | $0.059088 | 29.322 s |

The candidate cost 40.4% more by usage, 43.2% more normalized, and took 46.1% longer. The first candidate needed a fresh fallback because a search string omitted `bool` from the original declaration. The second candidate admitted and passed without fallback; it was cheaper and faster than its paired control, but the aggregate gate failed. Seven model calls and six fresh native executions reconciled to $0.028555. No compiler rejection occurred in this completed retry, so compiler-fallback behavior remains supported by the recorded replay and unit tests, rather than newly exercised by this run.

Generation occupied 39.717 s of candidate route time and 26.012 s of control time; public verification occupied 3.096 s and 3.304 s respectively. The failed candidate's additional model call explains the dominant time difference. These timings include the native adapter and are not gateway latency.

## Line-range format

The next frozen comparison used the opt-in line-range response format for both scoped workers and the strong-only control. It kept the low/medium worker settings, medium control, same task, two counterbalanced pairs, fresh public verification and untimed reference warmup. Both candidate drafts passed without fallback.

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers, line ranges | 2/2 | $0.036208 | $0.052540 | 26.843 s |
| Strong-only, line ranges | 2/2 | $0.041886 | $0.059302 | 46.661 s |

The candidate was 13.56% cheaper by usage, 11.40% cheaper normalized, and 42.47% faster. Both individual pairs favored it on all three measures, and the frozen quality/cost/time gate passed. Six model calls and seven new native executions reconciled to $0.078094. All four public checks executed fresh; any full-receipt reuse happened after selection.

Candidate route time contained 23.259 s of generation and 3.540 s of public verification, versus 41.555 s and 5.097 s for the control. The observed advantage is for this complete native route, not deployed gateway latency. Cache state affects usage-priced estimates; normalized cost also favored the candidate.

This is a useful smoke-test win on one already exposed source, not broad qualification. It does not isolate the causal effect of changing from anchored to line-range prompts: the earlier anchored runs used different fresh responses and cache states. No production defaults are changed on this evidence.

## Shared-only worker context

A follow-up used the caller's read-only file selector to omit sibling editable files from the two worker prompts, retaining the three shared files. The control and fresh fallback prompts remained byte-identical to the preceding line-range run. Worker request sizes fell from 36,544/36,226 bytes to 21,385/20,022 bytes. Models, efforts, two-pair schedule and fresh verification policy stayed the same.

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers, shared-only context | 2/2 | $0.030342 | $0.063053 | 49.126 s |
| Strong-only, full context | 2/2 | $0.012450 | $0.059722 | 42.120 s |

The gate failed: candidate cost was 143.71% higher by usage, 5.58% higher normalized, and time was 16.63% longer. The first candidate passed directly, but the second required a fresh fallback. Seven calls and eight new native executions reconciled to $0.042792. All public checks ran fresh; full-receipt reuse followed selection.

Both second-pair worker edits admitted. The camel-case replacement omitted a trailing newline, joining an assignment to the following statement and causing compilation to fail. The explicit compiler-rejection path then reached a passing fresh fallback. No tests were counted as executed for that compiler rejection. This provides fresh execution evidence for the bounded compiler fallback added earlier.

The worker had both the relevant source and the newline instruction. This run does not establish that omitting sibling context caused the formatting error. Nor does it establish that smaller requests improve end-to-end cost: cache state and the additional fallback matter. The context selector remains opt-in, and the line-range win above is not replaced by a claim that every narrower configuration wins.

## Recorded line-boundary repair

An offline replay re-admitted the two original worker responses from the failed second shared-context pair. With `preserveLineBoundaries: true`, the caller completed exactly one missing newline. The original files again failed compilation; the corrected files passed all 31 full tests in a fresh native execution. No model response was regenerated and no model calls were made.

This supports the bounded formatting repair and its full-task acceptance check. It does not establish a fresh success rate, cost saving or latency improvement. The option remains off by default and preserves caller-supplied joins between adjacent edited ranges.

- Replay protocol SHA-256: `b1b363d92d17cd85fc3517aebde5ec9e8c55095f9a5738405056abc27c91a089`.
- Replay result SHA-256: `5048556789128c78cc34661bc98baaae05f2aedd6143e03c9dd126fd5e14b707`.

## Reproducibility

The original run made eight fresh native Chat Completions calls and six new native test executions. The corrected run made six fresh calls and four new test executions. The low-effort run made six fresh calls and two new test executions. Identical file/test/toolchain receipts were reused, and all selections were written before full grading. No new source/model downloads or hosts were used.

- Original protocol SHA-256: `fdf43c95e7217177acce7bd8f8221377038f412d6e2983577ab66708facbd46e`.
- Original result SHA-256: `2970c27289145ffacb76d8e38cb1503b90e10b5908c95c0c91461d47da143bb8`.
- Corrected protocol SHA-256: `aed3e657074f79562e5bdcc1944fbb74bc3dffaeef99f1320f6908fd3c11a058`.
- Corrected result SHA-256: `88466d93c8a28dc2f34f6190ea2b8cf5d14c0f7dab7e68378fded3e9e3c43cc0`.

Private raw receipts bind request bodies, response IDs, prices, stage-to-file hashes, complete test results and total spending. They are not bundled here; this report is not a public raw-receipt archive.

- Low-effort protocol SHA-256: `698d7c444254c83ced60f2a0480612eef5ee5d34175444d1dbf2db483fd4d189`.
- Low-effort result SHA-256: `f3898127ce1edb1a2bd0e5d100e1160386944cd467082ed126e9c2b323a189f6`.

- Matched-verification attempt protocol SHA-256: `5183b2a660715da52947c7f003f5d60412f7231722416313ac13770641e133d5`.
- Matched-verification failure SHA-256: `b61eeec21a8456158b2f6a771c980765134736ac24275d1bf28740eeeabd2c55`.

## Limits

The indentation clarification and opt-in line-range format retain exact source binding, complete-task verification and the existing call limits. They do not trim source whitespace or change the test suite. Native request planning, reservations, raw usage and terminal responses are retained in private receipts. Prices are published-tariff estimates, not invoice reconciliation.

Complete-route timing includes the private native adapter's credential/process setup and verification, and is not deployed gateway latency. Reused verification receipts require identical source/test/toolchain bindings. Results from an already exposed task and two pairs do not establish broad superiority or justify changing deployment defaults.

- Compiler-fallback retry protocol SHA-256: `eead8a4416814dc6bd9a79e2c17db432933b5d549c1c154b51917cd115bfae86`.
- Compiler-fallback retry result SHA-256: `92f56378cb6feaf1338b5c75c89e6c02c03bc7dea6f47bf754b6e4f296494405`.

- Line-range protocol SHA-256: `5abf178da05b62db2789387755f2bdf089973e9b195a9861740f7f3cb8728363`.
- Line-range result SHA-256: `edade4ad5e5c47ec3c5db1b877501f251232a8250e524aa169c709bee72ccc87`.

- Shared-context protocol SHA-256: `db26439967fbe7f18bcbe4c76d971d6b35ce1a74dd38bc7f415a000a0de30826`.
- Shared-context result SHA-256: `f23fd84a6fc204db97be0fdc684197f9e736a7c77e06a91d53bf5c6f45d8d1e3`.

The [prospective repository repair comparison](fusion-prospective-transfer.md) adds two concrete regression tasks, retains full native grading, and separates cost gains from failed latency gates.
