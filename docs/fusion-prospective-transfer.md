# Prospective repository repair comparison

These comparisons test scoped Fusion across four repository repair tasks,
preserving original package tests and adding separate public and full-grading
regressions. They use the OpenAI gateway route and do not qualify the native
Claude path.

## Initial tasks and qualification

| Repository snapshot | Requested correction | Original / public / full tests |
| --- | --- | ---: |
| [xstrings v1.5.0](https://github.com/huandu/xstrings/tree/1040c040a86302c5a4de066f5653bccdff2ecd2f) | Replace trailing invalid UTF-8 runs once without duplicating a valid prefix. | 28 / 30 / 32 |
| [go-querystring v1.2.0](https://github.com/google/go-querystring/tree/59c17d91d3d41ba66bc4db00b458acc8c3220835) | Encode signed Unix milliseconds correctly for negative fractional instants and distant dates. | 13 / 15 / 17 |

Sources are bound to module-archive checksums. The linked Git revisions are
recorded module origin metadata, not independently tree-verified checkouts.
Both original suites pass on the original source. Both original sources fail the
new public and full regression sets. Both reference fixes pass all 49 full tests.
The tests run as compiled Go binaries in isolated Linux ARM64 containers; the
compiler is Go 1.27.3 on Darwin ARM64. The original tests are retained. A single
129,773-byte missing go-cmp v0.6.0 archive was acquired and verified against its
existing go.sum checksum; no model or image download was needed.

These are prospective requirements, not historical patch-reconstruction tasks.
xstrings was used earlier in the campaign. The updated querystring audit verified
31,504 baseline records and scanned 609 additional records, but found common
helper-name collisions such as `isEmptyValue`. That conservative audit does not
establish a clean source exclusion. **Neither task is claimed as unseen.**

## Fixed comparison

The candidate assigns one editable file to each of two Luna workers and may use
one fresh Sol whole-task fallback. The control uses a Sol whole-task draft and at
most one fresh Sol fallback. All requests receive the relevant original source,
public regressions and module context. No full-grading result enters a prompt.
Both arms use the same two-slot native verifier. Full grading runs only after all
four arm selections are fixed.

The order is candidate/control, then control/candidate. The strict smoke gate
requires both arms to pass both full suites, lower candidate aggregate cost, and
a faster candidate in both pairs. This is a small development comparison; it
cannot establish broad quality or stable production latency.

## Medium-effort, 2,048-token workers

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 49/49 | 3 | 22,029 | 24,040.446 |
| 1 | Control | 49/49 | 1 | 2,964 | 6,225.439 |
| 2 | Control | 49/49 | 1 | 2,904 | 6,175.843 |
| 2 | Candidate | 49/49 | 3 | 4,158 | 18,029.193 |

Both candidates needed the whole-task fallback. One first-pair Luna response
used all 2,048 output tokens for reasoning; its finish reason was not retained,
so truncation is not conclusively recorded. In the second pair, the xstrings
worker failed compilation while querystring passed. Localized repair was disabled.

Candidate totals were 26,187 microUSD and 42,069.638 ms; control totals were
5,868 microUSD and 12,401.281 ms. The strict gate failed. Cache-neutral estimates,
which preserve total input/output tokens while pricing all input as uncached,
were also worse: 36,423 versus 32,364 microUSD. Cache creation and later reuse
explain why actual and normalized cost differ; the observed cost advantage of
the control is not presented as a general cache-independent ratio.

The run completed eight model calls and twenty native repository checks.
Every call settled; both compiler workspaces closed before result publication.
Costs are client estimates from pinned gateway catalog tariffs, not invoices.

## Evidence fingerprints

| Artifact | SHA-256 |
| --- | --- |
| Medium-effort protocol | `51a63bed24da2c028d1d3d10696d8c4f10ddbfd3109ae22034c7304a7297439b` |
| Medium-effort result | `0be9b49c562665f7564445a4731d1689fc89f8be45cfb0b6283a08617d0ca27c` |

The earlier warm-up was rejected before inference because its expected compiled
file list included a file excluded by build tags. The corrected run binds those
lists to the qualified reference compiler receipts. Earlier plans with capture
or cleanup defects were superseded before execution. No failed warm-up is counted
as a model result.

## Low-effort workers with localized compiler repair

A second frozen policy lowered Luna effort, raised the output cap to 4,096 tokens
for both arms, and enabled the existing single-worker compiler-repair path.
These changes were tested together, so the result cannot attribute an effect to
any one setting. The compiler hint came only from the initial public verifier;
full-grading failures never guided a repair.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 49/49 | 3 | 1,583 | 1,626 | 13,761.968 |
| 1 | Control | 49/49 | 1 | 2,864 | 16,112 | 6,460.224 |
| 2 | Control | 49/49 | 1 | 3,114 | 16,362 | 7,077.149 |
| 2 | Candidate | 49/49 | 4 | 3,515 | 17,664 | 17,740.451 |

The candidate's aggregate cost fell to 5,098 microUSD versus 5,978 for the
control, with cache-neutral totals of 19,290 versus 32,474. Both arms passed both
full suites. The first candidate succeeded with three small-model calls; the
second still needed the strong whole-task fallback. This is evidence that the
localized repair can rescue a live task while retaining a sibling's work.

Latency remained worse in both pairs: 31,502.419 ms total versus 13,537.372 ms.
The strict gate failed. The observed cost improvement is not a speed win or a
production recommendation. This run completed nine model calls and twenty-four
native checks, with all charges settled and workspaces closed before publication.

| Artifact | SHA-256 |
| --- | --- |
| Low-effort policy protocol | `b8c4670cd677863c706e10ad2b6e4c55d6a897d0cc7459832d3ddf56ef226fd7` |
| Low-effort policy result | `fe7e717d1ce17edf75a85b9da189dad198fa49b5a25f1878519083f216b55ae1` |

## Anchored edits with the same low-effort repair policy

A third frozen comparison kept the second policy's models, effort, output cap
and localized compiler repair, but used exact-text anchors with unique-search
relocation for both arms. Empty edit arrays passed unchanged files to the same
public verifier in both arms.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 49/49 | 2 | 1,231 | 1,049 | 7,932.452 |
| 1 | Control | 49/49 | 1 | 20,629 | 17,150 | 7,468.632 |
| 2 | Control | 49/49 | 1 | 3,942 | 17,160 | 8,333.101 |
| 2 | Candidate | 49/49 | 3 | 5,241 | 19,111 | 17,258.226 |

The first candidate completed with two small-model calls and no repair or
fallback. The second needed the strong fallback. Candidate totals were 6,472
microUSD versus 24,571, and cache-neutral totals were 20,160 versus 34,310.
The actual cost difference is strongly affected by cache creation and reuse;
the cache-neutral reduction was 41.2% on this sample.

Latency again failed the strict gate: 25,190.678 ms versus 15,801.734 ms, with
neither candidate faster than its paired control. The first pair was close,
but that does not establish parity. This run completed seven model calls and
eighteen native checks. All costs settled and both workspaces closed.

| Artifact | SHA-256 |
| --- | --- |
| Anchored policy protocol | `ed2e6176b8496051836c094ed39128dbf2454080ba3e22807ac3da665b73bd2b` |
| Anchored policy result | `a287f9923f6c7bf608efdbc3e7e25852733ece108fd2427f22836251708fc27a` |

## Focused source windows

An optional worker source view now limits a prompt to selected original line
ranges. It preserves the full-file digest and original coordinates; edits still
pass whole-file admission and repository verification. The whole-task fallback
continues to receive the complete source.

For the same two tasks, the selected windows cover `Scrub` lines 134–175 and
`valueString` lines 278–312. Serialized worker request sizes fall from 8,795 to
3,915 bytes and from 16,698 to 4,267 bytes. These are byte counts, not token or
latency measurements. The fallback request is byte-identical to the previous
anchored comparison.

The focused-view comparison kept the previous anchored policy's models,
low effort, 4,096-token cap and compiler-repair setting. Only the worker source
views changed; the control and fallback requests remained byte-identical.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 49/49 | 3 | 4,762 | 17,980 | 17,834.211 |
| 1 | Control | 49/49 | 1 | 4,212 | 17,430 | 10,224.803 |
| 2 | Control | 49/49 | 1 | 3,982 | 17,200 | 10,147.830 |
| 2 | Candidate | 49/49 | 3 | 4,453 | 17,671 | 16,155.212 |

Both candidates needed the whole-task fallback. In the first pair, xstrings
failed admission with `source_anchor_not_unique`; querystring admitted. In the
second pair both initial batches admitted, but the public verifier rejected the
combined result. Admission alone does not establish correctness.

Candidate totals were 9,215 microUSD, 35,651 cache-neutral microUSD and
33,989.423 ms, versus 8,194, 34,630 and 20,372.634 ms for the control. The strict
gate failed. Smaller requests did not produce a cost or latency win in this
sample. Eight model calls and twenty native checks completed, all calls settled,
and both compiler workspaces closed before result publication.

| Artifact | SHA-256 |
| --- | --- |
| Focused-view protocol | `94210fe51f00dc4a416b0d5c3ae76c4c701dfa5f7e444144bc4f2fca718a1cda` |
| Focused-view result | `29ba0cdea2fbf67dd3faef9cd330d4bda6b8ff2f48409aea3c4e361613e46863` |

## Admission repair enabled

The next frozen comparison enabled the single-worker admission correction.
Initial worker, fallback and control requests stayed byte-identical to the
focused-view run. All four initial worker batches admitted and passed public
verification, so neither correction nor fallback was used. This run measures
the successful small-worker path; it cannot attribute improvement to the new
repair option.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 49/49 | 2 | 488 | 488 | 6,365.314 |
| 1 | Control | 49/49 | 1 | 3,842 | 17,060 | 8,208.039 |
| 2 | Control | 49/49 | 1 | 4,082 | 17,300 | 9,185.775 |
| 2 | Candidate | 49/49 | 2 | 537 | 537 | 5,453.644 |

Candidate totals were 1,025 microUSD and 11,818.958 ms, versus 7,924 microUSD
and 17,393.814 ms for the control. Cache-neutral costs were 1,025 versus 34,360.
The strict smoke gate passed: both candidates passed all full tests, cost less
and finished faster than their paired controls. Aggregate observed cost fell
87.1%, cache-neutral cost 97.0%, and route time 32.1%. Six calls and eighteen
native checks completed; all charges settled and both workspaces closed.

This is a development win on two repeated tasks, not stable generalization.
Across the two focused-view runs together, only two of four candidates avoided
fallback and finished faster than the control. Their combined route time was
45,808.381 ms versus 37,766.448 ms for the controls. The pooled latency result
still loses. Keep this policy opt-in until broader fixed-task qualification
establishes a reliable gain.

| Artifact | SHA-256 |
| --- | --- |
| Admission-repair policy protocol | `f456aec5c7755edca4b9402a948ebed6b338e456bcdec2e37ef580429a0cd2d8` |
| Admission-repair policy result | `db989e7565482ecb9f2b78587f5f2f4c0e4ff8368a7f158f8601fb48a7cf7cc3` |

## Additional repository tasks

The next comparison keeps the successful-path policy fixed and changes the task
batch. Both archives were already cached and checked against their module ZIP
checksums; no source, model or container image download was needed. The recorded
checksums also match the public Go checksum database over HTTPS:
[go-humanize](https://sum.golang.org/lookup/github.com/dustin/go-humanize@v1.1.0)
and [decimal](https://sum.golang.org/lookup/github.com/shopspring/decimal@v1.4.0).
This cross-check did not independently verify the database signatures.

| Repository snapshot | Requested correction | Original / public / full tests |
| --- | --- | ---: |
| [go-humanize v1.1.0](https://github.com/dustin/go-humanize/tree/40736da3e8ed16369b5e6f109548f243d43a7e34), English package | Pluralize regular `-nch` words without changing singular quantities, explicit plurals or non-sibilant `-ch` words. | 4 / 6 / 8 |
| [decimal v1.4.0](https://github.com/shopspring/decimal/tree/a2e78c6cff3451d68a784428ce443e5a9021a89f) | Make cash rounding independent of global division precision and clear nullable validity after failed Scan/JSON conversion. | 106 / 108 / 111 |

The requirements come from [go-humanize issue 196](https://github.com/dustin/go-humanize/issues/196)
and [Decimal PR 443](https://github.com/shopspring/decimal/pull/443). The English
source file matches the issue's snapshot by Git blob hash. The Decimal snapshot
predates `DecodeSpanner`, so that API is outside this task. Module origin Git
revisions remain metadata; the complete checkouts were not independently
reconstructed. go-humanize appeared earlier in the campaign, and no unseen-source
claim is made for either repository.

All original selected-package tests and runnable examples are retained. Both
original suites pass. Both baselines fail only the added regressions, and both
reference fixes pass their complete suites. Ten unique native checks establish
these facts. A qualification-runner receipt-field mismatch interrupted the first
attempt after two checks; their saved results were validated against source
closures, events, test names, image and toolchain, then reused. Only the eight
remaining checks ran on resume. No model calls were made during qualification.

The batch has 114 public and 119 full tests. The worker views cover the complete
98-line English file and the original Decimal cash/nullable method windows;
whole-task control and fallback receive complete editable source. Original
package tests run in verification but do not enter the prompts. Separate full
regressions remain withheld until all four arm selections are fixed.

| Artifact | SHA-256 |
| --- | --- |
| Additional-task input | `43f80fc6bca2ccc942185dc996a33113f6ad4fb9b5d7b948c486a005ac2c683a` |
| Qualification result | `3c47a2673dd3415fc362e6ca2205ca73ae4cf19bf145105516132f29b20cf477` |
| Expanded comparison protocol | `044e29a673b467f54da3c47d1afafb843f70d66cae3ac9795c20924c3b89b7ee` |

### Small-worker result on the added tasks

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 119/119 | 2 | 1,213 | 1,132 | 26,214.289 |
| 1 | Control | 119/119 | 1 | 81,274 | 65,688 | 13,601.593 |
| 2 | Control | 119/119 | 1 | 7,074 | 66,298 | 15,016.675 |
| 2 | Candidate | 119/119 | 2 | 516 | 808 | 12,153.419 |

All four initial small-worker batches admitted and passed public verification;
no local repair or fallback ran. All four selected artifacts passed the 119-test
full suite. Candidate totals were 1,729 microUSD and 38,367.707 ms, versus 88,348
microUSD and 28,618.267 ms for the control. Cache-neutral totals were 1,940 versus
131,986 microUSD, a 98.5% reduction. The candidate was faster in only one pair
and was 34.1% slower in aggregate, so the strict gate failed.

The first Decimal worker call took 19,540.461 ms, versus 3,306.211 ms for its
English sibling. This identifies an observed bottleneck; it does not establish
that a different worker model will improve it. The large difference between
control costs reflects cache creation and reuse, so the normalized estimate
remains necessary alongside actual usage pricing.

Six calls and eighteen native checks completed. Every charge settled and both
compiler workspaces closed before result publication.

| Artifact | SHA-256 |
| --- | --- |
| Expanded small-worker result | `eeaa5c8d64bd2ba6f7dc0564c83abdf9eb054cefd98f9ca6419a46f078e249ce` |

### Mixed worker pool

A further comparison assigned English to Luna and Decimal to Sol. Prompts,
source views, effort, token caps, tests and the full-source control stayed fixed.
Local corrections explicitly used Luna to bound reservation cost. The existing
compiler-hint selector still targeted Luna workers; a Sol compiler failure would
use the fresh fallback. Neither correction nor fallback occurred in this run.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 119/119 | 2 | 6,314 | 5,712 | 13,553.276 |
| 1 | Control | 119/119 | 1 | 6,784 | 66,008 | 13,877.068 |
| 2 | Control | 119/119 | 1 | 6,724 | 65,948 | 13,581.518 |
| 2 | Candidate | 119/119 | 2 | 2,611 | 5,648 | 11,385.651 |

Candidate totals were 8,925 microUSD and 24,938.927 ms, versus 13,508 microUSD
and 27,458.586 ms. Cache-neutral totals were 11,360 versus 131,956 microUSD.
Both candidates passed full grading and were faster than their controls, so the
strict smoke gate passed. Aggregate latency improved 9.2%, observed cost 33.9%,
and cache-neutral cost 91.4%. The first pair's latency margin was only 324 ms;
this is not evidence of a stable production speedup.

This comparison still gives the candidate much less source than the control.
A focused single-model control is needed to distinguish model composition from
context reduction. Six calls and eighteen native checks completed; charges
settled and compiler workspaces closed before result publication.

| Artifact | SHA-256 |
| --- | --- |
| Mixed-pool protocol | `0233fe58d01dca4186161291131b44a442a90b058829f4e25faf5b308be66535` |
| Mixed-pool result | `6a184318f2f27337bb0a638b9ce30f5e41393b1ce75f2189d57c27aa97d5f983` |

### Single-model control with matched source views

The final comparison keeps the mixed candidate unchanged and gives the single
Sol control exactly the union of worker source windows, public tests, module
context and task requirements. The control's schema permits edits to both
files. Candidate fallback still receives full original source. This removes
full-source prompt volume as the explanation for any observed advantage.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 119/119 | 2 | 2,637 | 5,674 | 11,971.177 |
| 1 | Focused control | 119/119 | 1 | 10,684 | 9,232 | 12,486.545 |
| 2 | Focused control | 119/119 | 1 | 3,627 | 9,142 | 12,813.476 |
| 2 | Candidate | 119/119 | 2 | 2,587 | 5,623 | 11,668.954 |

All four selections passed all 119 full tests. Candidate totals were 5,224
microUSD and 23,640.131 ms; focused control totals were 14,311 microUSD and
25,300.022 ms. Cache-neutral costs were 11,297 versus 18,374 microUSD. The strict
smoke gate passed: the candidate cost less and finished faster in both pairs.
Aggregate cache-neutral cost fell 38.5% and route time 6.6%. Observed usage cost
fell 63.5%, with cache order still affecting that larger difference.

Neither candidate used local repair or fallback. The result supports a narrow
efficiency gain from this mixed worker assignment under matched information,
not an improvement in tested accuracy or proof of generalization. Latency
margins were 515 ms and 1,145 ms; two pairs are too few for a stable production
latency claim. Six calls and eighteen native checks completed, charges settled,
and both compiler workspaces closed before result publication.

| Artifact | SHA-256 |
| --- | --- |
| Matched-view protocol | `cecfaf1e02ba43fee0b7d838652e530a5fcb9f0a21cc277009d2552ddc6a1fb0` |
| Matched-view result | `0c4061dc4c1863aaa94a2a6818de707ebd9ebe4f68762bccbecfd211d76fc0f3` |

### Receipt-bound follow-up

A fresh run keeps the matched-view policy while adding unique local attempt IDs
and full-verification digests bound to each selected artifact. The new
[public audit](fusion-comparison-audit.md) checks complete row coverage, exact
call occurrences, settled prices and the artifact/verdict association after
all compiler workspaces close. Earlier reports do not satisfy this stronger
receipt contract and are not retroactively certified by it.

| Pair | Arm | Full tests | Model calls | Cost (microUSD) | Cache-neutral cost | Route time (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Candidate | 119/119 | 2 | 2,614 | 5,650 | 13,831.314 |
| 1 | Focused control | 119/119 | 1 | 4,187 | 9,702 | 17,492.167 |
| 2 | Focused control | 119/119 | 1 | 3,987 | 9,502 | 13,156.043 |
| 2 | Candidate | 119/119 | 2 | 2,629 | 5,665 | 14,115.871 |

All four selections passed the full suite. Candidate totals were 5,243
microUSD, 11,315 cache-neutral microUSD and 27,947.185 ms; control totals were
8,174, 19,204 and 30,648.210 ms. The candidate cost less and was faster in
aggregate, but the second pair was slower. The strict smoke gate failed.
This repeat tempers the earlier latency win; it does not justify changing
defaults. Six calls and eighteen native checks completed, charges settled,
and the receipt audit accepted the complete evidence while retaining the
failed performance gate.

| Artifact | SHA-256 |
| --- | --- |
| Receipt-bound protocol | `a4c19dbccd34c09b6264d3c8185c39a77a99cebf761cfc1d0b2b99f038b9d54c` |
| Receipt-bound result | `953a1955dae98e14f1af284aaa9e72a2cfe4689df5bd1a951c35adc39850ad53` |
| Receipt audit | `27c489b6bfa098c0248683daecc1843ac99e84f7ccc75ec7d1fdd1c9071053e2` |

## Interpretation and limits

Using tiny models for every worker preserved tested correctness and reduced
cost, but failed the aggregate latency gate on the additional tasks. Assigning
the stronger model to Decimal passed a narrow efficiency gate against both
full-source and matched-view controls. The matched-view comparison removes prompt volume as the main confounder,
but its receipt-bound repeat failed the per-pair latency gate.

These are development results on four selected tasks with repeated draws.
They support further fixed-task qualification of heterogeneous worker pools;
they do not justify a default routing change. Admission correction is
implemented and tested, but its live contribution remains unmeasured in these
runs because all the later initial worker batches admitted successfully.

Across all nine comparisons, 62 model calls cost 245,994 microUSD ($0.245994).
They used 172 native repository checks, separate from twenty unique initial
qualification checks and the earlier rejected two-repository warm-up. Two of
the new qualification receipts were validated and reused after the runner fix;
they are counted once. Model calls and paired repeats are not independent tasks.

Runtime and request sources, input hashes, native receipts, usage records and
results are retained in private study artifacts. The source snapshots are
archived by content hash. The capture buffers bounded responses for accounting
and is not latency-transparent. Route timing includes that capture, model calls,
local coordination and public native verification; it excludes the later full
grading. These are harness measurements, not a deployed gateway latency SLO or
invoice reconciliation. The private artifacts are not attached to this report,
so this document alone does not provide an independently runnable benchmark.

## Verifier launch follow-up

A [fresh-sandbox lifecycle screen](fusion-sandbox-launch-screen.md) compared
create/start with detached launch without model calls. Detached launch missed
the fixed improvement thresholds. The verifier launch default remains unchanged;
these timings do not qualify a faster repository-repair route.

A separate [independent regression cohort](fusion-independent-regressions.md)
adds Levenshtein overflow and Unicode environment expansion coverage. Its
original/public/full suites contain 23/27/32 top-level tests. Baseline and
reference qualification is complete; it contributes no new model comparison
or latency result to the totals above.
