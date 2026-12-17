# Native CLI cohort: no edit-union gain

The four-task CLI cohort delivered one upstream-accepted result with either
whole-answer selection or edit union: **1/4 versus 1/4, a gain of zero**. Two
tasks stopped on operational failures; one completed with an ordering mismatch.
No task was replaced. Separate development runs recovered a cheap-model patch,
but do not replace the original outcomes or establish a fusion advantage.

[Machine report](../../benchmarks/fusion/native-prospective-report.json).

## Fixed cohort

Four bug-fix tasks from `cli/cli` were selected using a frozen seed and title
filter, excluding 17 previously selected or inspected task IDs. They are new
campaign tasks, not necessarily absent from model training. When automatic
source discovery succeeds, complete Luna and Sol drafts use the same selected
original source and task text. Both models are from OpenAI;
this is not a cross-provider comparison.

The whole-answer baseline chooses the cheapest original-test-passing candidate.
Edit union uses that same paid pool without additional model calls. Selections
are sealed before the complete upstream test overlay grades them. Original
regression tests and upstream acceptance tests remain separate.

| Task | Primary outcome | Calls | Estimated USD |
| --- | --- | ---: | ---: |
| [Executable location](https://github.com/cli/cli/pull/8238) | Identical Luna, Sol and union patch passes | 7 | 0.008762 |
| [Missing base branch](https://github.com/cli/cli/pull/9477) | Discovery exceeds prompt limit; no draft | 7 | 0.003883 |
| [Repository creation](https://github.com/cli/cli/pull/4904) | Verifier stops after candidate test panic | 10 | 0.043753 |
| [Label clone ordering](https://github.com/cli/cli/pull/5675) | Both drafts and union fail an ordering assertion | 9 | 0.013517 |
| Total | One accepted output; no union gain | 33 | 0.069915 |

The executable-location patch passes 26 original and 27 upstream test events.
Artifact deduplication requires one physical original-suite run and one
upstream-suite run. Discovery costs $0.001189; Luna costs $0.000394 and Sol
$0.007179. This is a successful repair, not complementary model behavior.

Transcript fitting was enabled for later cases after the missing-branch
discovery failure. A rejection-only verifier correction was adopted after the
repository-creation failure. Both changes apply equally to the compared
policies within their case; earlier failures remain in the denominator. This
is not a comparison of one unchanged runtime across all four cases.

## What failed

For missing-branch handling, a separate context-fitting run reached generation
for $0.014985. Both candidates passed 25 original events but failed the
26-event upstream suite on exact diagnostic wording. One failed leaf and its
parent account for two failed events. The required missing-branch rejection
was present; no semantic pass was predeclared or substituted for the strict score.

For repository creation, Luna returned edits with a source-line mismatch and
failed strict admission. Sol's admitted patch then made an unexpected
interactive prompt, triggering a test failure and recovered panic. The verifier
required an exact event roster even for rejection and stopped when later tests
never ran. No final baseline or union was selected in the original run.

A zero-model-call continuation reused those exact responses with the existing
Go event parser. Explicit failure of a known test in a closed failed package
could reject an early-terminated run; passing still required the complete
expected roster. Sol was rejected in both suites, and no union was available.
The original verifier interruption remains recorded.

For label cloning, both drafts passed all 67 original events and failed one of
67 upstream events. The union retained Luna because the donor edit overlapped.
Both patches sent `ASC`/`NAME`; the upstream mock required `ASC`/`CREATED_AT`.
The [public issue](https://github.com/cli/cli/issues/5673) lists both fields as
valid. This is an ordering-compatibility failure, not an invalid GraphQL enum.
The change can affect processing order and partial progress if cloning later
fails, so the strict rejection is retained. It does not establish that either
patch is fully correct or that it fails the issue's basic cloning requirement.

## Separate development evidence

Unique-anchor recovery applied Luna's six unchanged repository-creation edits
at their exact, unique source matches. That patch passed **28/28 original and
31/31 upstream events**, with no new model calls. Its $0.007232 seed attribution
is previously paid discovery plus Luna generation, not additional spending.
This is a post-hoc admission recovery, not a fresh fusion win. A secondary
recovery check was declared before inspecting the fourth task's source; it did
not trigger because both drafts already passed strict admission.

The earlier known-case review comparison also showed no gain. All three arms
used the same saved missing-branch patch and original task/caller context:

| Review arm | New calls | Incremental estimated USD | Original events | Upstream events |
| --- | ---: | ---: | ---: | ---: |
| Luna self-review | 1 | 0.000839 | 25/25 | 24/26 |
| Sol review, then Luna revision | 2 | 0.019609 | 25/25 | 24/26 |
| Direct Sol revision | 1 | 0.018816 | 25/25 | 24/26 |

Self-review returned no findings. Cross-review cost $0.000793 more than direct
revision with the same strict failure. The shared $0.005429 seed was attributed
to each arm, not charged three times. These arms used low-effort textual review;
they do not test a tool-using cross-provider critic.

A separate zero-call [behavioral probe qualification](../../benchmarks/fusion/fixtures/branch-contract/README.md)
accepted a handwritten positive control and rejected the unchanged source plus
three nearby regressions. It checks missing branches, valid branches, default
fallback and query-error propagation without imposing hidden error wording.
That qualifies limited test machinery, not probe completeness or model quality.

## Practical consequence

The evidence supports improving source admission, context and behavioral
verification before paying for more reviewers. The
[mentor context fix](https://github.com/openclaw/clawrouter/pull/1999) preserves
discovered read-only source through review and revision. The
[review-context adapter](https://github.com/openclaw/clawrouter/pull/2000) lets a
caller run bounded repository discovery before critique. Neither is scored as
a quality gain in this cohort.

The primary cohort and charged development runs total **47 calls / $0.124164**
in pinned gateway client estimates, with raw receipts retained. Offline
continuations and probe qualification add no provider calls. Native execution
cost is not assigned an invented dollar value. Test-event counts include parent
events and are not counts of independent tasks. No default routing or production
deployment changed.
