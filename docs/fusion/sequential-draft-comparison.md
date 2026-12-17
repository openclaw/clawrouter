# Joint and sequential workers on draft submission

Both workflows passed the original 115-check contract in all three pairs.
Subsequent source review found a recovery defect in one artifact per workflow.
The joint draft cost less in every pair. This study supports retaining a joint baseline; it does not
establish a quality or cost advantage for sequential workers.

| Workflow | Original contract passed | Calls | Observed cost | Cache-neutral estimate |
| --- | ---: | ---: | ---: | ---: |
| Joint Luna draft | 3/3 | 3 | $0.002462 | $0.006842 |
| Sequential Luna workers | 3/3 | 6 | $0.006418 | $0.011013 |

The sequential workflow is functional: one worker updates the shared API,
106 preservation checks verify that intermediate artifact, and the next worker
receives its actual source to update the caller. The experiment required the final 115-check result before recording a pass. All six final artifacts changed both files and passed those
checks. Intermediate success is not counted as a solved task.

## Fixed comparison

[CLI issue 1614](https://github.com/cli/cli/issues/1614) requests an interactive
“Submit as draft” choice when `--draft` was not supplied. The frozen source is
`cli/cli` at `b352648259403c0b81dc969512354ec3cb64871e`.

Both workflows use `openai/gpt-6-luna`, medium reasoning, the same original
source and issue text, exact search anchors, unique-anchor relocation and
copied-label recovery. Joint output is capped at 3,072 tokens; each of the two
sequential stages gets 1,536. All arms start from the original source. No
fallbacks or repair calls are enabled.

The sequential stages receive role-specific instructions and a verified
handoff. The comparison therefore evaluates complete workflow recipes, not
the isolated effect of call ordering. The three pairs run in these fixed orders:

| Pair | Order | Joint cost | Sequential cost |
| --- | --- | ---: | ---: |
| 1 | Sequential, joint | $0.000766 | $0.000820 |
| 2 | Joint, sequential | $0.000906 | $0.002705 |
| 3 | Sequential, joint | $0.000790 | $0.002893 |

All nine repeat calls cost $0.008880. The
[machine-readable report](../../benchmarks/fusion/interactive-draft-comparison-report.json)
includes request hashes, stage verdicts, cache-neutral costs and exact recorded
patches. Costs are gateway usage estimates, not provider invoices. Local native
verification and development time are not included.

## Qualification

The original source passes 106 test identities across PR creation, shared PR
helpers and issue creation. Nine additional public identities cover initial
and post-metadata draft selection, outgoing `draft: true`, ordinary submission,
existing `--draft`, cancellation without a mutation, and the unchanged issue
menu. The independent positive passes all 115 identities.

The unmodified source and four deliberately incomplete variants establish
that the probe rejects missing draft support, menu-only implementations,
missing post-metadata support, issue-menu leakage and incorrect `--draft`
eligibility. Every control uses the same exact public roster. The two public
probe files are [PR draft checks](../../benchmarks/fusion/probes/cli-interactive-draft_test.go)
and [issue-menu preservation](../../benchmarks/fusion/probes/cli-issue-menu_test.go).

One original assertion enumerates the exact old PR menu. Since the requested
feature adds a menu item, its assertion is explicitly replaced by the new
complete-menu checks; the surrounding original test remains. The
[adapter](../../benchmarks/fusion/interactive-draft-preservation-adapter.json)
records the exact change. This exception is not hidden inside a pass count.
Published probe copies are formatted with `gofmt`; the report retains hashes
for both qualified and formatted sources.

## Post-experiment recovery defect

Independent source review found that pair 2's sequential artifact and pair 3's
joint artifact assign the selected draft status after `handlePush`. If Git push
fails first, saved recovery input loses that choice. The original probes bypassed
push with `-H feature`, so their passing scores did not exercise this path.

These two artifacts are rejected by source review. The original 3/3 test scores
remain reported as observed; after this review each workflow has 2/3 usable
artifacts on the reviewed scope. The recorded patches are retained unchanged.
The result still establishes no sequential quality advantage.

A post-experiment regression probe exercises a failing push after both initial
and post-metadata draft selection, and preserves an existing `--draft` control.
It requires reaching the push, no PR mutation, and saved recovery JSON retaining
the draft choice, title and edited body. This probe was designed after seeing the
artifacts and is not part of the original 115-check score.

The [recovery probe](../../benchmarks/fusion/probes/cli-draft-recovery_test.go)
is injected into the PR creation package alongside the draft probe. It adds
three subcases and their parent identity. Future comparisons must pass the
expanded 119-check contract; the earlier results keep their original denominator.

The independent positive passes all 119 checks. The deliberately late assignment
passes only the existing `--draft` recovery subcase. Each of the six recorded
artifacts matches the source review: four pass all four recovery identities;
pair 2 sequential and pair 3 joint fail the two selected-draft cases and their
parent identity. No new model calls were needed.

The first recovery fixture kept the template body unchanged, so input was never
marked dirty and its positive control failed. That failed qualification is
retained in the report. The corrected fixture edits the body explicitly before
asserting its persisted content; the negative control confirms it detects the
intended ordering defect.

## Earlier failed attempts remain counted

The first line-range smoke failed compilation for both the joint draft and
the initial sequential worker; no dependent worker ran. It cost $0.004791.
A subsequent anchored pilot rejected the joint draft for an ambiguous anchor,
while the sequential path passed at $0.004469. Including the failed joint call,
that pilot cost $0.007008. Its apparent quality advantage did not recur in the
three repeatability pairs.

The full model investigation, including both pilots and the repeats, cost
$0.020679. No rejected calls were discarded from that total.

## Scope

The [sequential workflow primitive](https://github.com/openclaw/clawrouter/pull/2034)
remains opt-in. A zero-new-call replay through that exact implementation also
reproduces the pilot's verified handoff. These results do not justify changing
the existing gateway or CLI default.

This is one source-scoped task, with repeated draws after a pilot. It is not
fresh-task generalization, a heterogeneous-model gain, a latency comparison or
a SWE-bench score. A verified dependency chain may be useful, but on this task
its additional call did not buy a measurable quality improvement over the
repeated joint baseline.
