# Recovering a cheap sequential CLI repair

On one previously exposed Go task, a cheap sequential implementation needed a
small behavioral repair before it matched a strong model's qualification. The
repair response was initially rejected for copied line labels. Replaying that
same response through stricter source-bound label recovery produced a candidate
that passed all 122 checks and independent source review.

A later fresh two-stage run under a frozen policy also qualified. These are
development results on an exposed task, compared with a historical strong
baseline, not a fresh paired or held-out benchmark. Default routing is unchanged.

A [fresh current-policy joint-versus-sequential comparison](cli-current-policy-comparison.md)
now supplies a cheap solo baseline. Both passed; sequential had lower observed
cost, but joint was cheaper after ordinary-rate normalization.

## Results and costs

The task adds interactive “Submit as draft” to `gh pr create`, while preserving
normal submission, issue menus, existing draft flags, and recovery after a push
failure. It uses `cli__cli-5569`, based on upstream source commit
`b352648259403c0b81dc969512354ec3cb64871e`. Only
`pkg/cmd/pr/shared/survey.go` and `pkg/cmd/pr/create/create.go` are editable.

| Route | Estimated inference cost (USD) | Outcome |
| --- | ---: | --- |
| Luna joint implementation | $0.002755 | Rejected source anchor |
| Luna sequential implementation | $0.004768 | Passed the initial 120 checks; source review found lost recovery state |
| Sol joint implementation | $0.049701 | Passed the final 122 checks and source review |
| One Luna repair of the sequential candidate | $0.002360 | Correct behavioral change, initially rejected copied search label |
| Exact saved-response replay with label recovery | $0 new | Passed the final 122 checks and source review |

The recovered cheap total is **$0.009883**, including the failed joint attempt,
both sequential calls, and the repair call. That is **80.1% lower** than the
$0.049701 strong baseline. The replay adds no model call and does not charge the
historical repair twice. These are client estimates from observed usage and
pinned catalog prices; invoice-settled charges are not evidenced. Earlier
campaign exploration and native execution costs are outside both totals. Calls ran after prior exploration; prompt-cache state and order were not controlled. These figures do not establish cold-cache costs.

The initial comparison used `openai/gpt-6-luna` and `openai/gpt-6.1-sol`, medium
reasoning, and 4,096 output tokens per route. Sequential Luna splits that allowance
into two 2,048-token stages. The first stage's candidate passes 106 original test
events before being supplied as context to the second. The later Luna repair has
a separate 1,024-token allowance. These recovered totals therefore compare
successful paths with different call counts, not equal inference budgets.

The initial frozen comparison had **no qualified fusion win**. Its result remains
unchanged; subsequent repairs and a better test fixture do not retroactively
turn that experiment into a success.

## What the original tests missed

The sequential candidate set the draft flag but did not mark the state dirty.
If the title and body remained unchanged, a push failure could skip persisting
the new draft selection. A source reviewer identified that gap despite 120
passing checks.

Two clean-input recovery cases were added. The first calibration accidentally
changed the commit-derived body while answering the survey, which marked state
dirty and concealed the defect. Both the positive witness and defective candidate
passed that invalid calibration; it was rejected and retained as a failed
experiment.

The corrected fixture accepts the existing body with `AnswerDefault()`. A
handwritten positive witness passes all 122 checks, the uncorrected sequential
candidate fails both new leaf cases and their parent (119/122), and the strong
candidate passes 122/122. The witness was never supplied to a model.

The final roster comprises 106 preserved original test events and 16
public/preservation events, including nested subtests. One original menu
assertion is adapted to the requested new menu and replaced by public probes;
these are not 122 wholly unmodified upstream assertions. Native Go tests run
serially in cached Linux ARM64 containers with networking disabled, two CPUs,
2 GiB, and a pinned Go 1.23.5 toolchain. Source review remains part of acceptance.

## Why recovery worked

The tiny repair proposed `state.MarkDirty()` in the draft-selection branch before
push, but copied the displayed search label as `338| ` followed by the source
line. The original run did not enable label recovery. Offline diagnosis showed that
the old recovery helper would remove the label but leave the display separator
space, so enabling it alone would still reject this exact anchor.

The [opt-in label recovery helper](../../scripts/fusion-anchored-edits.mjs) now
tries removing one ASCII separator space after each valid consecutive label only
when the original label-stripping attempt fails. Recovery still requires an
exact match at the declared position in the frozen source. Literal source,
real indentation, replacement bytes, and the complete compiler/test gate remain
protected. It does not trim arbitrary whitespace or search for another location.

The final experiment replays the exact historical request and response, enables
`recoverSearchLabels`, replaces only that helper in the frozen runtime, and
executes one fresh native qualification. It reports one recovered search and the same model-proposed
behavioral change. There is no new generation, manual candidate replacement,
or inferred test success. The complete two-file candidate has SHA-256
`ad0ece8848a0fbf1ed15f29615896da1f2267650c1808e9e51d9198a84915247`
over the retained 34,146 UTF-8 bytes from `JSON.stringify(files, null, 2) + '\n'`,
including the retained array and property order.

## Fresh repairs of the saved candidate

After freezing the improved label-recovery policy, one new Luna call used the
same saved defective candidate, request, feedback, 1,024-token allowance, and
122-event qualification. It cost $0.000337. Search-label recovery admitted the
edit, but the model copied numbered labels into the replacement itself; the
native compiler rejected it. No redraw followed.

This is **0/1 successful fresh repairs** under that fixed policy. The new cost
brings all cheap exploration in this sequence to $0.010220, with no additional
qualified candidate. It does not change the $0.009883 historical recovery path
or establish a repeatable cost advantage. The anchored prompt explicitly
addresses search labels but does not explicitly forbid them in replacement
text.

A second policy makes that instruction explicit for both strings. One fresh
Luna call under this revised policy costs $0.002330 and passes all 122 checks;
independent source review finds no P0–P2 issue. It adds only `state.MarkDirty()`
before pushing a newly selected draft. The full selected-artifact and usage
joins were independently audited, and the native container was retired.

All cheap exploration in this sequence now totals **$0.012550**, including the
failed joint attempt, original sequential draft, original repair, failed fresh
repair, and successful fresh repair. That is 74.7% below the historical
$0.049701 strong baseline. This is one successful fresh repair of an exposed
saved candidate, not a new end-to-end implementation or an estimate of success
rate. The two fresh calls used different policies; do not pool them as repeated
trials of one policy.

## Fresh end-to-end generation

The first fresh two-stage attempt under the literal-source prompt stopped at
its library stage. One search omitted a leading tab at the correct source
line, so admission rejected it. It cost $0.002321, with no caller generation,
repair, or native test. This is an admission failure, not a compiler failure.

An offline check of that response confirmed that the existing
`completePartialLineIndentation` option recovers only the missing prefix at
that exact source position. This diagnostic is not native qualification.

A subsequent fresh run enabled that existing option before generation and
started again from original source. Two Luna calls cost **$0.003265**, passed
106 original preservation events after the library stage and all 122 events
after the caller stage, and passed independent source review. No conditional
repair was needed. Neither search-label nor indentation recovery activated in
this successful draw: its edits were admitted directly. This result cannot
establish that normalization caused the success.

The selected fresh path costs 93.4% less than the historical $0.049701 strong
baseline. Including every cheap call listed in this report, the total is
**$0.018136**, 63.5% below that baseline. Earlier campaign exploration and native
execution remain excluded. One fresh qualified candidate does not establish a
success rate; the baseline was not regenerated alongside it.

The fresh policy uses two 2,048-token stages, with at most one 1,024-token repair
only after a complete final candidate fails verification. It stops if the first
stage fails or the final response cannot be admitted. The successful draw used
only the two stages. Both native containers were retired.

## Limits and next decision

The task, failure, repair, and normalization policy were all exposed during
development. This single task cannot establish a success rate, expected cost
advantage, latency benefit, or cross-task generalization. Fresh sequential
execution used two native runs; the comparison prices exclude native execution.

The useful result is a reusable recovery mechanism plus a test that detects a
real state-persistence regression. The next comparison should repeat
the frozen policy on independent cases,
regenerate the baseline alongside it, retain every failed attempt, and use known
negative and positive controls. Default routing remains unchanged. The [machine-readable summary](cli-draft-recovery-results.json)
separates the original experiment from later qualification and replay.
