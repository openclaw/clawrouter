# Matched-feedback graph-copy controls

This follow-up tests one narrower question than the original fusion study: once its accumulated public tests and diagnostics are available, can a single model produce the same behavior directly from the original source?

The fully informed direct Sol control passed all **52 original tests and 30 added cases**. The direct Luna control passed **78 of 82**: it failed the hidden pointer-map-key case and all three supplied pointer-normalization cases. More context alone did not make the cheap one-shot answer reliable.

The direct Sol control cost an estimated **$0.065651**. The earlier mixed-model workflow, including its indexing repair, cost **$0.047559** in contributing model calls, about **28% less**. That is a recorded development-cost comparison, not a prospective controlled saving: the direct controls were given diagnostics created during the earlier development, and the accounting excludes test development and review.

## Protocol

Luna and Sol each receive one request with identical task information, the original `copystructure.go`, the original four public graph cases, five typed-view cases, three pointer-normalization cases, the graph-scaling fixture, and the accumulated public diagnostics. They receive no previous candidate implementation. Both responses are collected before either is graded. Each request allows 8,192 output tokens at medium reasoning effort.

The original 52 tests, fourteen hidden graph cases, three named-pointer cases and one revisit case are withheld from these requests. All seven correctness groups are checked before timing any passing candidate. Timing uses the same five graph sizes and old → passing controls → old bracket as the [indexed-memo study](fusion-graph-scale.md). The comparison uses the pre-index scan implementation as its old baseline.

## Results

| Candidate | Original | Public graph | Hidden graph | Named pointers | Typed views | Revisit | Normalization | Estimated model cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct Luna, matched public information | 52/52 | 4/4 | 13/14 | 3/3 | 5/5 | 1/1 | 0/3 | $0.004170 |
| Direct Sol, matched public information | 52/52 | 4/4 | 14/14 | 3/3 | 5/5 | 1/1 | 3/3 | $0.065651 |
| Earlier mixed workflow, indexed candidate | 52/52 | 4/4 | 14/14 | 3/3 | 5/5 | 1/1 | 3/3 | $0.047559 |

The historical row is a reference, not another arm generated in this run. Luna's failure on supplied normalization examples is a reason to execute the checks before accepting a candidate. Its failing artifact is retained; timing was skipped because correctness failed.

The passing direct Sol candidate took **2.594 ms** at 4,096 distinct nodes. The old scan candidate measured **62.998 ms before** and **58.543 ms after**, for a conservative **22.57×** speedup. Its 4,096/1,024 growth was **5.26×**, below the frozen 8× threshold; old-baseline drift at 4,096 was **1.076×**, below 2×. It passed the same local gate as the earlier indexed candidate. At 256 nodes it was slower than the old candidate, and small-size samples were noisy. The earlier mixed timing was collected in a different run, so this report does not rank their latency directly.

The run used **two model calls and 17 native executions**, with no repair retries. Total new estimated model spend was **$0.069821**. Cache-normalized prices were **$0.003912** for Luna and **$0.060498** for Sol, versus **$0.041329** for the earlier mixed workflow. The [machine-readable results](fusion-graph-matched-results.json) retain samples, verification summaries, accounting and receipt hashes.

Both patches apply to the same pinned [copystructure source](https://github.com/mitchellh/copystructure/tree/d4ce1f938f7a7ea2a40bff4544b56be9c00b5e84): [failing direct Luna](fusion-graph-direct-cheap-matched.patch) and [passing direct Sol](fusion-graph-direct-strong-matched.patch). Each was applied to the original and compared byte-for-byte with the recorded candidate. Keep the [upstream license](fusion-graph-copy-LICENSE.txt). Reproduce correctness using the [existing fixture instructions](fusion-graph-copy-results.md#reproduce), and timing with the [scaling helper](fusion-graph-scale.md#reproduce).

The next useful comparison is a cheap draft plus deterministic test feedback. A stronger reviewer should earn its extra cost against that baseline, rather than receiving credit for a benefit that executable tests can supply.

## Limits

This is one exposed development task. The diagnostics include Sol critique and developer feedback from earlier work; marginal direct-call prices exclude the work that produced that information. Matching the supplied specification does not recreate the earlier discovery process. The older critique result did not bind its raw journal hash; this follow-up replays its native audit and checks the decoded response, while validating recorded predecessor hashes where available. These checks do not establish historical cryptographic authenticity for the legacy journal.

No router default, deployment, provider configuration or production qualification changes.

The [subsequent test-feedback repair](fusion-graph-test-repair.md) fixes the cheap draft's four failures in one additional Luna call and compares its cost and timing with the direct Sol reference.
