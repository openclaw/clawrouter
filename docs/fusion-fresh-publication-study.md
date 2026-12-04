# Fresh generation versus mentor fusion

A fresh strong model beat mentor fusion on cost and time for this task. All
three policies passed all three trials, so the mentor added no measured quality
gain. The [recorded data](fusion-fresh-publication-study.json) retains all calls,
failed intermediate attempts, policy totals, and frozen acceptance checks.

| Policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Tiny generation, one public-failure repair allowed | 3/3 | $0.007981 | $0.009424 | 52.178 s |
| Independent strong generation, same repair allowance | 3/3 | $0.041059 | $0.064468 | 76.903 s |
| Same tiny chain, strong mentor, tiny revision and one repair | 3/3 | $0.080589 | $0.069325 | 117.994 s |

Fusion cost 96.3% more than independent strong generation, used 7.5% more
normalized cost, and took 53.4% more summed workflow time. It cost about 10.1
times tiny-only. The frozen candidate gate required all trials to pass, no lost
strong successes, at least 10% savings in both cost measures, and at most 20%
extra workflow time. The candidate failed all three efficiency checks and
rescued no tiny failures. Production qualification remains false.

## Comparison design

The task comes from Gitcrawl commit
[`69ae756`](https://github.com/openclaw/gitcrawl/commit/69ae7568141be7f3ea13803ba876862675089d69),
which preserves REST binding and handles absent review nodes. Only the author
commit title was available as the task instruction. Three existing production
files in `internal/github` were editable. This is one exposed task with three
fresh trials, not three independent tasks or an unseen evaluation.

Before model calls, the original parent failed and the reference passed public,
withheld and full checks. The public slice contained rows 0–3 of the original
eight-row publication test; rows 4–7 were withheld. Full grading retained the
unchanged author test and all nine test observations. All nine policy selections
were fixed before full grading. Public feedback alone could trigger a repair.

Both models used low reasoning effort through the same provider: tiny
`gpt-6-luna` and strong `gpt-6.1-terra`. Every trial generated an independent
strong draft from the original source. The mentor workflow started from the
same complete tiny draft/repair chain used by tiny-only, then requested a strong
diagnosis and tiny revision with at most one public-feedback repair. No previous
successful artifact replaced a failed final attempt.

Two tiny first drafts failed public checks and passed after repair. All three
strong first drafts passed. One mentor revision was not a valid public result;
its permitted repair passed. Every intermediate call remains charged. Across
the study, 15 new provider calls cost $0.121648. The shared tiny chain appears in
both relevant policy totals but was billed only once.

Normalized cost removes cache discounts using recorded tokens. Times add model
and public-verification durations, including failed attempts; they exclude
native warmup and final full grading. These small descriptive totals are not
latency guarantees or statistical noninferiority evidence.

## Interpretation and limits

Earlier [mentor experiments](fusion-mentor-worker-study.md) compared against a
strong model reviewing and repairing a tiny draft. This experiment uses an
independent strong generation baseline. Their savings answer different
questions and must not be pooled as evidence that fusion beats fresh strong
generation.

All three mentor diagnoses mentioned the direct GraphQL client path. This
fixture does not establish correctness on every client path; a review finding
is not a demonstrated rescue. Passing this suite also does not establish that
the final artifacts have identical behavior outside it.

The pinned public [mentor helper](fusion-mentored-workflow.md) remains opt-in.
These results argue against unconditional mentoring. They do not justify
skipping review solely because public tests pass: earlier exposed tasks had
public passes followed by full-test failures.

## Post-hoc direct-client coverage

After the original result, the three mentor diagnoses prompted a separate
direct-client diagnostic. It retained the original test unchanged and cloned
all eight rows and assertions into a direct HTTP transport fixture. All nine
saved final artifacts, the original parent, and the author's reference were
tested. There were no new model calls or selected replacements.

The first diagnostic used the relay fixture's GitHub pagination URL. That
caused the direct client's cursor validation to reject the fixture before the
behavior under investigation. Those eleven failed outcomes were retained and
excluded from quality conclusions. A separately frozen correction used the
local test server's origin; it changed neither the assertions nor model outputs.

| Saved policy | Original full suite | Original suite plus direct-client cases |
| --- | ---: | ---: |
| Tiny | 3/3 | 0/3 |
| Independent strong | 3/3 | 1/3 |
| Mentor fusion | 3/3 | 2/3 |

The original parent failed and the author's reference passed the corrected
diagnostic. All eleven variants produced the exact eighteen expected test
observations without skips. Original-suite outcomes remained unchanged.
Mentoring repaired the newly exercised behavior in two saved trials, including
one where the independent strong output also failed. One mentor output still
failed, so this does not establish reliable coverage or production readiness.

This is a post-hoc diagnostic selected after reading mentor findings. It is
not a fresh held-out result and does not replace the frozen 3/3 scores or
reverse the original cost and time comparison. The next comparison must freeze
its coverage before generating outputs.

The existing `autoresearch-swarm` native BudgetLedger replay validated every
reservation and settlement, rejected changed idempotent settlements and
overspending, and ended with no reserved or uncertain charges. This was local
accounting validation, not live Swarm scheduling, authenticated workers, or
promotion. No deployment or default routing change is part of this report.
