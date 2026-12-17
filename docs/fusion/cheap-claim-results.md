# Cheap-pool claim repair: no fresh win, useful development result

On the fresh claim-propagation task, the fixed Fusion cascade and a single Sol
call each passed 13 public checks and 26 original regressions. Fusion cost 10.3%
more after removing cache discounts and took 112.2% longer through public
selection. Source review then rejected both candidates for an ownership gap.
Keep this policy opt-in.

| Frozen arm | Calls | Observed estimate | Cache-neutral estimate | Public + original | Generation + public verification |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sol control | 1 | $0.031409 | $0.027172 | 39/39 | 19.6 s |
| Groq 20B draft, Luna repair, Sol fallback | 3 | $0.014110 | $0.029984 | 39/39 | 41.7 s |

The observed discount does not establish savings: the two arms received different
cache treatment. These are pinned client tariff estimates, not provider invoices.
Timing excludes original-test grading, subsequent review and later diagnostics.

The [report](../../benchmarks/fusion/cheap-claim-report.json) includes candidate
hashes, native receipts and artifact hashes. Candidates are benchmark outputs;
this change does not install them into deployment code or change routing defaults.

## Fixed comparison and qualification

The task is [PR #1654](https://github.com/openclaw/clawrouter/pull/1654), at source
`3519d0754b8a1818cbe98974fa5d1c52b80a7cb8`, with reference
`20ae68ef0eff5840872e3fb4909b3bcb94965252`. A newly listed KV namespace can reject
a release-owner PUT with a definite 404 while its values API propagates. Only
that idempotent claim may be retried, at bounded intervals for five minutes.
Uncertain outcomes and other mutations must not be replayed. Dependent resources
require the exact observed owner; diagnostics must retain numeric API codes
without exposing raw errors.

The complete original source snapshot contained 3,108 files (42,733,786 bytes).
Native tests used a read-only source overlay, frozen cached dependencies, Node
24.22.1 and network-disabled containers. There were no package or model downloads.
The base passed 9/13 public checks and 26/26 original tests; the reference passed
13/13. Negative controls for missing observation, broad retry and wrong ownership
passed only 1/13, 8/13 and 1/13 respectively.

Public fixtures were initially frozen before reading the reference implementation.
Reference qualification exposed an incorrect timing assumption: the observer reads
immediately, so its fifth observation occurs at four seconds, followed by five-second
intervals. That fixture was corrected before inference. This reference-assisted
correction is retained in provenance; the final suite is not strictly pre-oracle.
Reference test bodies were never model inputs. All 42 owned native qualification,
trial and diagnostic containers were removed and verified absent.

Before inference, the policy fixed control-first ordering, one Groq GPT-OSS 20B
draft, at most one Luna repair, then one Sol fallback. All calls used anchored
edits, 4,096 completion tokens and low reasoning effort where supported. Original
tests were withheld from model feedback and ran only after public selection.
Groq's draft failed compilation; Luna reached 12/13 public checks but omitted a
numeric diagnostic. The fallback and control passed the frozen suite. All four
calls, including unsuccessful drafts, cost $0.045519 observed ($0.057156 neutral).

## Later diagnostics and repairs

Independent source review found that both selected candidates could overwrite a
foreign owner appearing after a 404. Fusion could also echo arbitrary transport
error metadata. Two additional diagnostics reproduced control 1/2 and Fusion 0/2.
These findings do not revise the original 39/39 score; they invalidate acceptance.

The exact Groq/Luna prefix was then reconstructed without repeating its calls.
Additional Luna corrections used the current candidate and public feedback. This
was development on an already inspected task, not a new prospective comparison.
The lineage retains failed stages and their costs:

| Additional stage | Observed | Cache-neutral | Outcome |
| --- | ---: | ---: | --- |
| Repair ownership and error metadata | $0.001123 | $0.000951 | 41 checks passed; rejected because non-404 numeric codes were lost |
| Correct numeric-code parsing | $0.000284 | $0.000284 | 13 public checks and 3/6 diagnostics; rejected |
| Correct two logging sites | $0.000292 | $0.000292 | 45 checks passed; rejected after source review found repeated reads of mutable getters |
| Capture error metadata once | $0.000614 | $0.000614 | 13 public + 8 diagnostics + 26 original checks passed; source review accepted |

The final correction reads each error field once, handles throwing getters, then
branches and logs only validated numeric snapshots. Two new diagnostics reproduce
the previous candidate's inconsistent getter reads for claim and namespace writes.
The final [repaired candidate](../../benchmarks/fusion/candidates/cheap-claim-repaired.json)
passes all 47 checks and independent source review. On the same expanded eight
later diagnostics, the unchanged control passes 5/8 and the original Fusion
output passes 4/8. That acceptance covers this
component and these checks, not production readiness in general.

Including the two-call shared prefix and all four additional corrections, this
six-call development path costs $0.005119 observed and $0.004723 cache-neutral.
The four new requests cost $0.002313 observed; the campaign did not pay for the
prefix again. This is a useful cheap-model repair result, but its extra feedback,
review interventions and checks prevent a fresh head-to-head savings claim.
There is no fresh end-to-end timing for this reconstructed path.

## Implication

A cheap candidate that is nearly correct can be worth retaining and repairing.
The verifier must cover the whole contract: compilation and happy-path success
missed ownership and diagnostic defects here. Scoped feedback also needs enough
source context: fixing a parser alone left callers discarding its result.

The next prospective comparison should freeze the strengthened verification and
bounded correction policy before choosing another task, and include a direct
Luna baseline. A heterogeneous cascade should earn its extra call against the
cheapest adequate single model, not only against Sol. These results do not
justify changing default routing.

Canonical autoreview could not produce a report because of the environment's
existing generated Codex configuration error. Separate bounded source review
found the defects above and accepted the final candidate. This is not presented
as a successful canonical autoreview run.

Provider setup preceded this task. Two Groq protocol probes cost $0.000085
combined; the second qualified exact full-line anchored edits. A Fireworks
probe returned HTTP 404, leaving a $0.001108 reservation unresolved; it was
excluded from this pool and was not retried. Those setup amounts are separate
from the task costs above. Compatibility fixes for [priced tier metadata](https://github.com/openclaw/clawrouter/pull/1933)
and [usage timing fields](https://github.com/openclaw/clawrouter/pull/1934) landed
before the measured comparison.
