# Verified edit union: evaluation

Verified edit union recovered a complete repair from complementary failing
drafts in four fresh runs of one known TOML case. A separate SSH configuration
case showed no quality gain: the small model already solved it. These results
support further evaluation, not a production routing change.

[Machine-readable results](fusion-edit-union-results.json) contain costs,
source revisions and receipt hashes. The [TOML replay instructions](#replay-the-four-toml-pairs)
use the eight original edit lists. Raw provider responses stay private.

## Method

The operator starts with the cheapest complete candidate that passes public
tests. It then tries donor edits in their original order, retaining an addition
only when its anchors do not overlap and the public tests still pass. It does
not generate new code. Every retained edit comes from a supplied candidate.

Both studies used GPT-6 Luna and GPT-6.1 Sol at medium reasoning, the Responses
API, standard service tier and an 8,192-token output limit. Whole-answer
selection and edit union used the same two drafts and were charged for both
calls. Public and hidden checks retained the original upstream tests and their
declared environment-dependent skips. Models could not edit tests. All choices
were saved before hidden grading.

## Known-case replication

The [TOML fix](https://github.com/pelletier/go-toml/commit/35f78d5908f1ccf0b5b3fd7927b3aeb538c352af)
concerns commented multiline output and indentation. The public probe covers
one multiline string; hidden grading adds the upstream option matrix. This
case had already informed development of the operator.

Four fresh pairs produced the following full-suite outcomes. Costs sum across
all four runs, in USD.

| Policy | Passed | Actual cost | Cache-neutral cost |
| --- | ---: | ---: | ---: |
| Luna alone | 0/4 | $0.006251 | $0.009906 |
| Sol alone | 0/4 | $0.073198 | $0.150813 |
| Whole-answer selection | 0/4 | $0.079449 | $0.160719 |
| Verified edit union | 4/4 | $0.079449 | $0.160719 |

The eight model calls were made once; the two pooled policies reuse their
outputs. Their table costs must not be added together as physical spend.
There were 28 distinct native evaluations across the study. Each successful
union passed 921 top-level tests and 2,777 terminal test events, retaining the
original NaN fuzz-seed skip.

In every pair, the operator retained Luna's public-passing draft, accepted one
complementary Sol edit, rejected another on public-test failure, and rejected
two overlapping edits. All eight generations and four selections preceded
every hidden grade. The predeclared case-specific threshold was at least two
additional successes and no losses against whole-answer selection; this run
met that threshold.

## Separate-source check

The [SSH configuration fix](https://github.com/kevinburke/ssh_config/commit/04e0fd693c75ffbe3377458a77e19c414b11193c)
returns unquoted lookup values while preserving quotes when serializing.
The source was excluded from the recorded prior input inventory before model
calls. It predates the models' published cutoffs, so training exposure remains
unknown. The public probe covers quoted host lookup; hidden grading adds the
upstream identity, unquoted-value and exact-roundtrip checks.

| Policy | Passed | Actual cost | Cache-neutral cost |
| --- | ---: | ---: | ---: |
| Luna alone | 1/1 | $0.001926 | $0.001609 |
| Sol alone | 1/1 | $0.035864 | $0.029520 |
| Luna self-review | 1/1 | $0.002784 | $0.003601 |
| Sol review of Luna | 1/1 | $0.007736 | $0.031369 |
| Sol self-review | 1/1 | $0.042034 | $0.059628 |
| Whole-answer selection | 1/1 | $0.037790 | $0.031129 |
| Verified edit union | 1/1 | $0.037790 | $0.031129 |

Five physical calls cost $0.050628; review policies include their shared draft
costs. Ten distinct native evaluations covered the seven policies. Every
passing full suite retained 42 original tests, the public probe, the upstream
regression and three original filesystem-dependent include skips. Union added
an edit but did not improve the outcome over Luna alone.

## Limits and next gate

The TOML result demonstrates repeatability on one exposed case. Four fresh
calls per model are not four independent source tasks, and the operator was
designed after the first failure analysis. The single SSH case adds no positive
quality evidence. Neither study establishes a general success-rate, latency or
total system-cost advantage. Native verification time is not included in the
model prices above. Cache-neutral prices charge all input tokens at the ordinary
input rate, removing both cache-read discounts and cache-write premiums. They
can be higher or lower than actual charges and are not additional charges.

Keep the operator experimental. Before changing defaults, require a frozen
multi-source evaluation with equal generation budgets, whole-answer and
same-model controls, hidden tests untouched by selection, and measured
verification time. Include cases with no public-passing draft, overlapping
repairs and misleading public tests. Preserve negative results alongside wins.

A separate [function-transfer development experiment](fusion-function-graft-evaluation.md)
examines the no-passing-draft case and incompatible helper signatures. It uses
a different operator and must not be pooled with the edit-union results above.

## Broader follow-up

The [eight-source replay and generator-repair replication](fusion-multisource-evaluation.md) found no additional success over whole-answer selection. Both cached-pool union variants scored 7/8; the independent generator task scored 3/3 for both union and the stronger model. These remain development results.

A [retrospective same-model control](fusion-same-model-controls.md) now compares every within-model pair from the four-run TOML pool and checks compatibility with the published retained-digest API.

## Replay the four TOML pairs

The [published source patches](fusion-same-model-patches/) show the net changes.
The replay fixture retains each worker's original search and replacement
boundaries. A single original edit can span several diff hunks. Replaying the
boundaries matters when the verifier accepts one edit and rejects the next.

A fresh offline run reproduced all 16 public proposal verdicts and all 12
full-suite outcomes on the original source and test snapshots. The four fused
outputs each passed 921 top-level tests with the expected fuzz-seed skip.
The eight individual drafts each failed at least one full-suite test. This
rerun used the same eight historical generations and made zero model calls.
A [separate edit-subset experiment](fusion-verified-edit-subset.md) recovered
all four Sol drafts by dropping an edit, so this case also has a single-model
recovery path.

Use Node.js and a local checkout of [go-toml](https://github.com/pelletier/go-toml)
containing the base and reference commits. Run from ClawRouter's root with
`TOML_REPO` set to that checkout. The first command replays selection using
the recorded public verdicts. The example then emits the first fused source
and runs the Go tests against it in a disposable directory.

```sh
(
  set -eu
  fixture="$PWD/benchmarks/fusion/fixtures/toml-edit-union"
  base=25fc13019c367a8ea52cd47afa862a7a60025d26
  reference=35f78d5908f1ccf0b5b3fd7927b3aeb538c352af
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  git -C "$TOML_REPO" show "$base:marshaler.go" > "$scratch/base.src"
  node "$fixture/replay.mjs" "$scratch/base.src"

  mkdir "$scratch/package"
  git -C "$TOML_REPO" archive -o "$scratch/base.tar" "$base"
  tar -xf "$scratch/base.tar" -C "$scratch/package"
  cp "$fixture/fusion_comments_test.go" "$scratch/package/"
  git -C "$TOML_REPO" show "$reference:audit_flags_test.go" > "$scratch/package/audit_flags_test.go"
  node "$fixture/replay.mjs" "$scratch/base.src" --emit 1 union > "$scratch/package/marshaler.go"
  (cd "$scratch/package" && GOWORK=off GOPROXY=off go test -count=1 .)
)
```

Choose pairs 1–4 and `cheap`, `strong`, or `union` to test any of the twelve
outputs. The original public suite omits the reference test overlay and keeps
`fusion_comments_test.go`. The replay checks the base SHA-256, looks up each
proposed source in that pair's four public verdicts, and checks the final
source hashes against the three recorded full-suite results. An unrecognized
source fails the replay. The printed booleans summarize recorded runs. The
`go test` command executes the chosen source independently.
