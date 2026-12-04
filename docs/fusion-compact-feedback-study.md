# Compact feedback repair smoke test

Compact failed-test feedback repaired one selected failed draft in all three
draws. The legacy feedback repaired it in two of three draws. Both used the
same small model and source. Compact feedback removed exactly 800 input
tokens per call. This is a development lead on an exposed task, not evidence
of general quality superiority or production readiness.

## Protocol

The seed was the second cheap attempt from the
[contact-import study](fusion-go-import-study.md): a compiling draft that
failed the public Discord identity case. Each cell began with that exact
draft. It was selected after the earlier study; this is not a fresh task.

Six one-call repairs used `openai/gpt-6-luna`. The order was legacy/compact,
compact/legacy, legacy/compact. Actual request bodies were identical except
for their feedback object. The legacy arm retained the existing public-output
tail; the compact arm used [validated failed-test feedback](fusion-go-failure-feedback.md).
Model settings, edit format, source, task request, public tests and call limits
were held constant. No strong model was called.

Public validation retained 29 observations. Full grading retained all 31
original observations, including the two withheld source rows, and ran after
all inference. The unsuccessful legacy cell failed public validation and
received no full execution; it counts as unsuccessful. Every executed
receipt had the expected test identities and no skips.

## Results

| Arm | Complete repairs | New calls | Input tokens | Output tokens | New inference cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Legacy | 2/3 | 3 | 53,613 | 1,534 | $0.006131 |
| Compact | 3/3 | 3 | 51,213 | 1,727 | $0.005987 |

Compact input use was 4.48% lower. Its measured repair cost was 2.35% lower;
output sampling partly offset the input saving. The six calls cost
**$0.012118** in total. Each workflow also reports the same $0.003622
inherited two-call draft cost. That historical cost was not charged again.

Measured repair-workflow time totaled 31.526 seconds for legacy and 28.026
seconds for compact. These tiny, sequential samples do not establish a
latency advantage. Time includes public validation; full grading is separate.

The legacy failure again missed the public Discord case. All five accepted
candidates passed the full original test partition. Three repeated draws of
one selected failure are too small to establish a reliable quality difference.
The broader gain gate remains closed, and production routing is unchanged.

The [machine-readable results](fusion-compact-feedback-study.json) include
every cell, inherited and new costs, usage, timing, test outcomes and evidence
hashes. The audit checked frozen sources, request equality outside feedback,
six unique completed responses, per-stage reservations, journal/state
consistency, exact test identities and integer usage-cost arithmetic.
The native `autoresearch-swarm` budget ledger also reconciled all six actual
reservations and settlements, rejecting changed settlements and overspending.
The existing Fusion harness owned execution; the full Swarm runner was not used.

## Next decision

Keep compact feedback available as an opt-in research mechanism. Test it
prospectively across different unexposed failures before changing defaults.
Do not reroll this seed to present a larger sample as independent evidence.
