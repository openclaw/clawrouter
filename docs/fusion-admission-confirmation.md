# Fresh confirmation with rejected-edit recovery

Mentor fusion passed 8/9 fresh trials, independent strong generation passed
6/9, and tiny generation passed 2/9. Fusion preserved every strong success
and rescued six tiny failures. It still failed the frozen acceptance gate:
one final answer was incorrect, and cost and workflow time exceeded the limits.

The [recorded data](fusion-admission-confirmation.json) contains all 27 selected
outcomes and all 42 unique call charges. This is a new run on three previously
exposed tasks, not a rescore of the [earlier comparison](fusion-fresh-transfer-study.md)
or its one-call, post-hoc recovery.

| Task and policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Gitcrawl quota: tiny | 0/3 | $0.001516 | $0.006093 | 32.698 s |
| Gitcrawl quota: strong | 0/3 | $0.010648 | $0.058957 | 36.988 s |
| Gitcrawl quota: mentor | 2/3 | $0.046905 | $0.077141 | 111.290 s |
| Markdown: tiny | 1/3 | $0.007014 | $0.008919 | 53.619 s |
| Markdown: strong | 3/3 | $0.011843 | $0.040478 | 39.923 s |
| Markdown: mentor | 3/3 | $0.061447 | $0.054260 | 109.898 s |
| vCard: tiny | 1/3 | $0.001196 | $0.002004 | 22.427 s |
| vCard: strong | 3/3 | $0.005354 | $0.013886 | 25.175 s |
| vCard: mentor | 3/3 | $0.022634 | $0.020547 | 64.790 s |
| **All tasks: tiny** | **2/9** | **$0.009726** | **$0.017016** | **108.745 s** |
| **All tasks: strong** | **6/9** | **$0.027845** | **$0.113321** | **102.086 s** |
| **All tasks: mentor** | **8/9** | **$0.130986** | **$0.151948** | **285.978 s** |

## Frozen policy and scope

The task roster, sources, public/full test partitions, models, and acceptance
thresholds were retained from the earlier three-task comparison. These tasks
were selected because earlier mentor studies had shown rescues. They are
deliberately exposed, not a representative or unseen sample. Three repetitions
do not turn three tasks into nine independent tasks.

Both baselines generated fresh candidates from the original source and could
make one repair after public-check failure. The mentor used the complete fresh
tiny attempt chain, a strong diagnosis, a tiny revision, and at most one public
repair. The new rule permitted one additional tiny call only when the entire
edit batch was rejected with a concrete edit-validation error. It supplied the
rejected batch, diagnostics, and previous input artifact; it did not restore an
earlier answer or weaken validation. Null and failed results remained selected.

All outputs were generated after the protocol was frozen. No cached candidate,
review, or full-test result entered generation. All 27 selections preceded full
grading. The models were `openai/gpt-6-luna` and `openai/gpt-6.1-terra`, both at
low reasoning effort, through one provider. This does not test provider diversity.

## Recovery worked once; verification still missed a failure

The third quota trial produced an ambiguous source anchor in its final repair.
The complete batch was rejected. The extra tiny call cost $0.002893 and produced
an artifact that passed the public and full suites. This is one exercised
recovery, not an estimate of recovery reliability.

The first quota trial passed its public checks but failed the full check for
refreshing core quota after the repository read. It had a valid artifact, so
the rejected-edit rule did not apply. All nine final mentor artifacts passed
public checks; only eight passed the full suite. Public success therefore
remains insufficient for selecting a safe default policy.

Fusion gained two successes over the strong baseline with no losses in this
run. Its billed cost was 4.70 times strong, normalized cost was 1.34 times
strong, and summed workflow time was 2.80 times strong. Cache discounts explain
part of the difference between the cost ratios. The frozen gate required every
mentor trial to pass, preservation of strong successes, at least 10% savings
in both cost measures, and at most 20% extra workflow time. Only preservation
and improvement over tiny passed.

The 42 unique calls cost $0.158831. Each policy includes every attempt in its
chain. Shared tiny calls count in both tiny-only and mentor policy totals but
are billed once. Normalized cost removes cache discounts. Workflow time sums
generation and public verification, excluding warmup and final full grading.
These are observed sums, not latency guarantees.

## Implementation and accounting checks

The run used the pinned benchmark adapter with bounded recovery. An offline
replay through the [public mentor API](fusion-mentored-workflow.md) matched all
nine workflows' request bodies, model choices, selected artifacts, public
results, and total costs, including the recovery call. This replay made no
model or native-test calls; it checks implementation equivalence, not quality.

The pinned `autoresearch-swarm` BudgetLedger reconciled all 42 reservations and
settlements, rejected changed settlement replays and overspending, and ended
with zero reserved or uncertain charges. Its evaluation validator also accepted
27 complete native-result projections and rejected 135 corrupted variants
covering artifact, protocol, panel, missing-test, and incomplete-result identity.
Failed candidates remained valid completed evaluations. This was an offline,
self-reported schema projection, not authenticated worker execution, live Swarm
scheduling, seeded-model qualification, or scientific promotion.

The result supports keeping recovery opt-in and testing a cost-matched
strong-model review control next. More inference and model complementarity are
still confounded. No router default, deployment, or production qualification
changes follow from this study.
