# Candidate-state repair comparison

This compares fresh direct Sol-medium repair with Sol-medium critique followed
by Luna-medium repair on three predetermined failed patches. They are three
failed attempts at the same Levenshtein task, with a preserved passing Shellwords
sibling, not three independent tasks. All source and compiler receipts predate
this experiment. These exposed cases cannot establish generalization.

Each saved patch is reconstructed against its original only to verify provenance.
Both repair arms then receive the exact rejected candidate as their source base,
and all repair coordinates refer to that candidate. No previous-response edit
batch is sent. The critic is explicitly restricted to the assigned file. These
two prompt changes are tested together, so their effects are not isolated.
Both arms retain the same compiler evidence and four-edit output cap. The
critic returns findings, not code or a verification verdict.

Case order is fixed; arm order alternates. All six selections are completed
before full grading. The frozen limit was 3,139,452 microUSD, nine model calls
and 26 native checks. Requests are capped at 64 KiB; critic output at 1,024 tokens
and repair output at 4,096. The cached image and at most two fresh restricted
compiler containers are reused. There are no extra trials or retries.

The component criterion requires all three critic-guided artifacts to pass
full grading, with no loss of a case passed by direct repair. Extra solved
cases and the ordinary strict cost/latency gate are reported separately.

| Case | Arm | Full outcome | Calls | Cost (microUSD) | Cache-neutral | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Sol critique + Luna | 32/32 | 2 | 9,550 | 8,093 | 12,432.146 |
| 1 | Direct Sol | 32/32 | 1 | 9,161 | 8,200 | 12,822.324 |
| 2 | Sol critique + Luna | 32/32 | 2 | 9,207 | 7,729 | 9,340.063 |
| 2 | Direct Sol | 32/32 | 1 | 5,836 | 4,852 | 4,203.199 |
| 3 | Sol critique + Luna | 32/32 | 2 | 9,060 | 7,606 | 12,486.417 |
| 3 | Direct Sol | 32/32 | 1 | 6,849 | 5,888 | 8,186.543 |

Component criterion: **passed**. Critic-guided full passes 3/3; direct repair 3/3. Extra solved cases: 0; regressions: 0. Ordinary strict cost/latency gate: **failed**.

Both arms passed all three full suites. The critic added no solved case over
direct candidate-state repair, while increasing actual cost and aggregate
latency. This favors testing the simpler candidate-state repair contract in the
scoped API. It does not establish a causal coordinate effect: the critic's scope
instruction changed too, and these cases were already exposed.

The run used 9 calls and 26 native checks. New estimated spend: 49,663 microUSD; cumulative spent/reserved 355,952,405; remaining $44.047595. All calls settled and workspaces closed before audit. These are client estimates, not invoices.

[The audit](../benchmarks/fusion/candidate-state-repair.json) binds costs, calls and
selected artifacts. [Context and criteria](../benchmarks/fusion/candidate-state-repair-context.json)
retain source artifact digests and the fixed decision rule. Raw prompts, code
and reviewer findings remain private. Route time includes generation and public
verification; subsequent full grading is separate.

This is component-level evidence using two models from one provider. It does
not reproduce a cross-family critic or qualify a production routing policy.
No default or deployment changes follow from this report.
