# Native repair comparison: no fusion gain yet

The first two rows of a fixed four-task CLI cohort show **no edit-union gain**.
One row passes with identical single-model and union patches; the other fails
during source discovery, before candidate generation. Two rows remain pending.
Separate development experiments improved discovery completion but did not
turn the second row into a strict upstream-test pass.

[Machine report](../../benchmarks/fusion/native-prospective-report.json).

## Fixed cohort

The cohort uses four bug-fix tasks from `cli/cli`, a frozen title filter and a
fixed seed. Seventeen previously selected or inspected task IDs were excluded.
It measures new campaign tasks, not absence from model training. Failed tasks
are not replaced, and development reruns do not replace primary outcomes.

| Task | Primary outcome | Calls | Estimated USD |
| --- | --- | ---: | ---: |
| [Executable location](https://github.com/cli/cli/pull/8238) | Luna, Sol and union produce the same accepted patch | 7 | 0.008762 |
| [Missing base branch](https://github.com/cli/cli/pull/9477) | Discovery exceeds its prompt limit; no draft generated | 7 | 0.003883 |
| [Repository creation](https://github.com/cli/cli/pull/4904) | Pending source qualification | 0 | 0 |
| [Label clone ordering](https://github.com/cli/cli/pull/5675) | Pending source qualification | 0 | 0 |

For the completed first row, each model generated a complete repair from the
same automatically selected source and task text. The whole-answer baseline
selected the cheapest candidate passing unchanged original tests. Edit union
used those same candidates without additional model calls. All selections were
sealed before grading against the complete upstream test overlay.

The identical first-row patch passed 26 original and 27 upstream test events.
Artifact deduplication required only one physical original-suite run and one
upstream-suite run. Discovery cost $0.001189; Luna cost $0.000394 and Sol cost
$0.007179. This is a successful repair, not evidence of complementary models.

## Development after the discovery failure

[Bounded transcript fitting](https://github.com/openclaw/clawrouter/pull/1997)
allowed the second task to reach source selection and generation without
raising its 32 KiB prompt cap. The development run made ten new calls for
$0.014985. Both complete candidates passed all 25 original test events but
failed the 26-event upstream suite. Their missing-branch behavior was present;
the failure was an exact diagnostic-string mismatch. The upstream suite reports
one failing leaf and its parent as two failed events. Union retained Luna's
candidate and failed the same check.

That result prompted a controlled review comparison from the same saved Luna
patch. All arms received the same original task, caller context and original
package error conventions. No upstream assertion or reference patch was sent
to the models. This remained known-case development: the experiment designer
had already inspected the failure.

| Review arm | New calls | Incremental estimated USD | Original events | Upstream events |
| --- | ---: | ---: | ---: | ---: |
| Luna review, then Luna revision if needed | 1 | 0.000839 | 25/25 | 24/26 |
| Sol review, then Luna revision | 2 | 0.019609 | 25/25 | 24/26 |
| Direct Sol revision | 1 | 0.018816 | 25/25 | 24/26 |

Self-review returned no findings. Cross-review and direct revision both added
repository context to the error, but neither matched the strict contract.
Cross-review cost $0.000793 more than direct revision with no acceptance gain.
The shared seed had already cost $0.005429; adding it to each logical arm gives
$0.006268, $0.025038 and $0.024245 respectively. Those logical costs must not be
summed as physical spending. The four new calls cost $0.039264 total.

## What this changes

An unchanged regression suite can accept a patch without demonstrating that
the requested behavior is complete. More reviewers did not close that gap in
this case. Further paid rerolls on the revealed diagnostic would not establish
fresh efficacy, so this review recipe is not being promoted.

A zero-model-call qualification now exercises a task-specific behavioral
[probe and reproducible controls](../../benchmarks/fusion/fixtures/branch-contract/README.md)
against the real branch-lookup API. All five native runs compiled, had the
expected test roster and produced these outcomes:

| Control | Probe outcome |
| --- | --- |
| Unchanged original source | Rejects missing-branch behavior |
| Handwritten positive repair | Passes all four behavioral cases |
| Repair that also rejects unspecified branches | Rejects broken default fallback |
| Always use the default branch | Rejects ignored explicit branches |
| Swallow query errors | Rejects missing error propagation |

The probe uses mocked HTTP and checks returned identifiers and error presence;
it deliberately imposes no hidden diagnostic wording. Its four behavioral
cases plus their parent form five test events. This shows that the probe can
expose one gap in the original regression suite and discriminate these controls.
It does not prove probe completeness or a fusion gain. The witness and mutants
are hand-authored development controls, not model candidates or fresh tasks.

The next selection experiment can require both original tests and qualified
probes, using the same saved candidate pool for the treatment and baseline.
Original regressions, probe qualification and final upstream grading remain
separate. The fixed four-task cohort keeps its original policy and scoring.

These are offline research results. Costs are pinned gateway client estimates,
not invoices; all 28 calls across the two primary rows and two development runs
settled, with raw receipts retained. No production routing or deployment changed.
