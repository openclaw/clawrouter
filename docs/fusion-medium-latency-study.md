# Small-model effort and Fusion latency

Medium reasoning effort recovered one small-model failure without the full
latency cost of high effort. In a subsequent fresh three-arm comparison,
medium-first Fusion preserved all five strong-model successes at lower cost,
but missed the workflow latency gate. This is development evidence on five
previously exposed sources, not production qualification.

The [scrubbed measurements](fusion-medium-latency-study.json) include immutable
protocol/result digests, public source references, per-arm totals, and per-task
outcomes. Costs apply frozen tariffs to observed usage; they are not invoices.
Normalized cost prices input tokens without cache discounts. Model identities
are the requested API identifiers, not independently verified weights.

## Small-model component

The cheap model was `openai/gpt-6-luna`, with an 8,192-token output allowance.
Low and high effort each received five fresh requests in alternating order.
Medium received five subsequent fresh requests on the same sources; its low/high
controls are the prior samples, not rerun or time-randomized controls. There was
one attempt per task, no model repair, and no lost high-effort success at medium.

| Effort | Full passes | Usage-tariff cost | Normalized cost | Model-call time |
| --- | --- | --- | --- | --- |
| Low | 2/5 | $0.012775 | $0.010669 | 34.287s |
| High | 3/5 | $0.019158 | $0.017054 | 119.793s |
| Medium | 3/5 | $0.014966 | $0.012862 | 62.669s |

Medium used 21.9% less tariff cost, 24.6% less normalized cost, and 47.7% less
model-call time than high on these draws. The component comparison does not
establish end-to-end Fusion behavior or a reliable population effect.

## Medium-first cascade

Each of the five sources received a new cheap-only, strong-only, and Fusion
attempt. Cheap used medium effort; strong used `openai/gpt-6.1-terra` at low
effort with the same output cap. Both strong-only and Fusion could make one
strong repair after a public failure. All fifteen selections completed before
full grading. Arm order rotated across sources. Ten current-runner reference
preflights passed before inference and were excluded from workflow time.

| Strategy | Full passes | Usage-tariff cost | Normalized cost | Workflow time |
| --- | --- | --- | --- | --- |
| Cheap-only | 3/5 | $0.005143 | $0.012725 | 100.155s |
| Strong-only | 5/5 | $0.125719 | $0.104660 | 104.830s |
| Fusion | 5/5 | $0.030516 | $0.050856 | 143.729s |

Fusion repaired two cheap-model failures and lost no strong-model success. It
saved 75.7% in tariff cost and 51.4% in normalized cost, but took 37.1% longer.
The frozen gate permits at most 20% more workflow time, so the development-lead
verdict is **false**. Seventeen calls cost $0.161378 in total.

Workflow time includes model calls and public verification, excluding shared
reference warmup and final grading. Of the 38.899s extra workflow time, 38.807s
came from model calls. Compiler optimization does not address this measured
gap. These summed timings come from one draw per arm and are sensitive to
provider latency and sample variation.

The next development hypothesis is to skip the cheap first attempt on
multi-file tasks. It must be evaluated prospectively: retrospectively selecting
arms from this result would not establish a usable policy. The earlier
low-effort file-count rule failed confirmation; better small-model effort does
not erase that failure.

## Research and framework use

[ARoute](https://arxiv.org/abs/2611.13209) studies task-aligned model selection
before generation, including the sequential-latency cost of cascades.
[CRE-Router](https://arxiv.org/abs/2606.27457) combines pre-generation routing
with post-generation escalation. They motivate candidate policies; their
reported results are not evidence for this implementation.

The installed [autoresearch-swarm](https://github.com/vincentkoc/autoresearch-swarm)
evaluation and budget modules validated the measured panels, rejected wrong
input digests and missing members, and checked idempotent settlement. Receipts
remain exploratory and self-reported. This used existing modules locally; it
did not launch a distributed campaign scheduler, train a router, or allocate
additional workers or hardware.

No routing defaults or deployment changed. Production promotion still requires
the separate 30-unseen-task, three-trial qualification and independent
confirmation. Repeated measurements on these five sources cannot satisfy it.
