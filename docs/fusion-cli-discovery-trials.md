# CLI discovery and repair trials

The cheap-first template repair passed the original suite and public feature
checks; the large-first control did not. The cheap repair failed canonical
grading and the control produced no gradable artifact. This is a public-behavior
advantage, not a canonical benchmark gain. Source discovery also succeeded on
all three preselected CLI tasks.

| Arm | Original + public contracts | Canonical | Repair calls | Repair cost (microUSD) | Cache-neutral repair cost | Repair time (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Cheap-first | Pass | Fail | 2 | 4,984 | 5,945 | 76,182 |
| Large-first repair | Fail | No artifact | 2 | 130,302 | 114,748 | 130,807 |

Both arms share the same small-model discovery. Add 1,621 microUSD and
12,440 ms to each workflow. This is one development pair, not an
independent generalization estimate. The predeclared cost criterion failed: it
required both public gates to pass and at least 50% savings in actual and cache-neutral repair cost.
Latency was reported, not used to redefine success.

## Fixed-cohort outcomes

The fixed 20-task intention-to-qualify cohort remains unchanged. Three CLI tasks
passed [fresh strict qualification](fusion-fixed-cohort-requalification.md).
Initial source discovery on CLI1766 exhausted 12 turns after six invalid
selectors, costing 1,175 microUSD. The
[line-bound fix](https://github.com/openclaw/clawrouter/pull/1879) exposes exact
file lengths before the model chooses ranges. The follow-up selected source for
CLI1766, CLI7185 and CLI495 in 7, 7 and 5 calls, costing 3,603 microUSD total.
This before/after sequence does not establish a causal effect.

Branch-selection and named-template public contracts passed reference/negative
qualification. The narrow-terminal reference still panicked at widths 1, 2, 3
and 5; that task stays unqualified under the frozen public gate. Its tests were
not narrowed after observing the result.

The branch-repair pair stopped on incomplete verifier coverage after three
settled calls costing 3,699 microUSD. The candidate had unused imports; Go omitted
two dependent packages with no baseline test identities. No control or canonical
result was produced. The subsequent
[verifier fix](https://github.com/openclaw/clawrouter/pull/1880) permits this only
as a compiler rejection eligible for fallback. Saved-output replay required no
new inference or native execution. Passing acceptance still requires all
original packages.

## Evidence and limits

The [audited report](../benchmarks/fusion/cli-discovery-trials.json) includes all
cohort IDs, failed stages, qualified public-gate dispositions, sealed artifact
hashes, actual/cache-neutral costs and all 24 native receipts. Every native
container and temporary workspace was removed and materialized sources stayed
unchanged. Original tests, independently authored public probes and canonical
tests were evaluated separately; both artifacts were sealed before canonical
grading.

New model cost across these stages was 143,763 microUSD. Campaign
usage/reservations are 356,275,225 microUSD, including the unchanged
211,598 microUSD unknown reservation; 43,724,775 microUSD remains.
These are pinned published-tariff client estimates, not invoice reconciliation.
The cheap canonical run failed shared-template and pull-request command build
checks and an issue-create template/body compatibility test. Its discovered
editable scope contained only issue creation. These failures remain scored;
future work needs broader source coordination and public-contract coverage.

No deployment or routing-default change follows.
