# Deployed propagation: a narrow robustness gain

The frozen Fusion policy and one Sol call each passed all 42 planned checks.
Across three additional abort/deadline diagnostics, Fusion passed 3/3 and the Sol
control passed 1/3. That is a concrete robustness improvement on this sample,
at a 13.9% higher cache-neutral cost and 70.8% longer generation-and-verification time.
It is not evidence for default routing or general superiority.

| Arm | Calls | Observed estimate | Cache-neutral estimate | Frozen public + original | Later diagnostics | Generation + public verification |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sol control | 1 | $0.016169 | $0.034656 | 42/42 | 1/3 | 90.4 s |
| Three Luna drafts, one repair round, Sol fallback | 7 | $0.045796 | $0.039470 | 42/42 | 3/3 | 154.5 s |

Both candidates remain available for inspection. The control is rejected after
source review and the additional diagnostics; Fusion passes those checks. Neither
candidate changes production source. These are pinned client estimates, not
invoices. Timing includes synthetic deadline tests and excludes subsequent
original-test grading and the later diagnostics; it is not serving latency.

The [report](../../benchmarks/fusion/deployed-propagation-report.json) links hashes
for the [control](../../benchmarks/fusion/candidates/deployed-propagation-control.json),
[Fusion candidate](../../benchmarks/fusion/candidates/deployed-propagation-fusion.json),
and [public fixtures](../../benchmarks/fusion/probes/deployed-propagation/).

## Fixed comparison

The task is [PR #951](https://github.com/openclaw/clawrouter/pull/951), at source
`d49c284398ee4d51b4eb44108b37fff9f56ead78`, with reference
`e5e82b85cbeb71472c5cfaa96b1769866112d819`. Three smoke modules must tolerate valid
transient Worker-version fallbacks, preserve fatal missing/malformed proof,
never replay POSTs, and observe five consecutive spaced raw honored reads before
a provider smoke call.

Public fixtures were frozen before reference implementation access. The original
source passed 9/15 public checks and 27/27 preservation checks; the reference
passed 15/15 and 27/27. Replacing either retry handling or the stability gate with
its original version failed focused negative controls. Native tests used the
complete original import closure, frozen cached dependencies, network-disabled
containers, synthetic provider responses, and exact usage/request joins.

Before inference, the policy fixed three per-file Luna drafts, at most one
current-candidate repair round of three workers, and one Sol fallback. The
independent control used one Sol call with the same original files, task and
public fixtures. Fusion ran first; the previous asset task ran its control first.
Original tests were withheld from prompts and repair feedback and ran only after
public selection. No candidate, policy or public probe changed during inference.
All eight requests and 17 native qualification/trial containers were reconciled.

The initial worker combination failed compilation. Three repairs compiled but
passed only 7/15 public checks, including failures from a missing helper. The
joint fallback passed the frozen checks. This does not establish that splitting
these coupled files was worthwhile: it consumed six unsuccessful cheap calls
before the accepted fallback.

## Additional diagnostics

Independent source review found two defects in the control after public selection:

- An already-aborted request creates a second rejected promise that no caller
  consumes. A child process using strict unhandled-rejection handling reproduces
  the failure despite catching the returned request rejection.
- The stability gate awaits body cancellation without keeping that await inside
  its deadline. The full deployed CLI fixture stalls cancellation after credential
  inspection; the control never returns a bounded result. Fusion reaches its
  deadline and rejects without dispatching a provider call.

A later corrective variant exposed a third gap: a pending GET could outlive its
retry deadline. A separate child-process test keeps the event loop active, as a
real open request would, and requires bounded rejection. The control and original
Fusion candidate pass this check; the corrective variant fails.

All three diagnostics ran against the unchanged candidates. They were designed
after source review and remain separate from the prospective 42-check score.
They corroborate specific defects; they are not an unbiased estimate of average
quality. Source review reported no P0–P2 issue in the Fusion candidate.

## Exploratory follow-ups

A separate, exploratory Luna-only request reused the exact Sol control request,
changing only the model. It cost $0.002252 observed ($0.002009 cache-neutral), but
copied displayed line-number prefixes into its edits and failed admission. It is
not part of the frozen two-arm result. A later mechanical decoding experiment
also remains development evidence and does not revise that failed baseline.

Another follow-up reused the exact six-call Luna checkpoint and asked Sol once
to correct it, using current files, the task, public test names and compact public
failures. This corrected candidate passed 42/42 but only 2/3 later diagnostics.
Its pending-GET lifetime remains defective, so it is rejected. Including the
shared prefix, its cache-neutral estimate is $0.042176, 6.9% above the original
Fusion workflow. Reusing a checkpoint did not save cost in this experiment.
The new stage cost $0.038151 observed; the campaign did not pay for the prefix
a second time. Timing is a reused prefix plus a new stage, not a fresh
end-to-end run.

Keep the policy opt-in. The useful findings are narrower: verify abort and
cancellation lifetimes, preserve cross-file helper contracts, and compare a cheap
joint attempt before paying for several per-file drafts. The companion
[asset-propagation result](asset-propagation-results.md) rejected both terminal
candidates. This two-task pilot supports further controlled work, not promotion.
