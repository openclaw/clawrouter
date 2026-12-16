# Fixed-case critic confirmation

This compares fresh direct Sol-medium repair with Sol-medium critique followed
by Luna-medium repair on three predetermined failed patches. They are three
failed attempts at the same Levenshtein task, with a preserved passing Shellwords
sibling, not three independent tasks. All source and compiler receipts predate
this experiment. These exposed cases cannot establish generalization.

Each prior response is normalized to a whole-file edit in original coordinates
and checked to reproduce the saved failed source exactly before inference.
The raw original model replies were not retained. Both arms receive identical
normalized source and compiler evidence; both use a four-edit output cap.
The critic returns findings, not code or a verification verdict.

Case order is fixed; arm order alternates. All six selections are completed
before full grading. The frozen limit was 3,411,132 microUSD, nine model calls
and 26 native checks. Requests are capped at 64 KiB; critic output at 1,024 tokens
and repair output at 4,096. The cached image and at most two fresh restricted
compiler containers are reused. There are no extra trials or retries.

The component criterion requires all three critic-guided artifacts to pass
full grading, with no loss of a case passed by direct repair. Extra solved
cases and the ordinary strict cost/latency gate are reported separately.

| Case | Arm | Full outcome | Calls | Cost (microUSD) | Cache-neutral | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Sol critique + Luna | No full-pass selection | 2 | 10,807 | 9,551 | 16,708.824 |
| 1 | Direct Sol | No full-pass selection | 1 | 6,817 | 9,800 | 9,733.218 |
| 2 | Sol critique + Luna | No full-pass selection | 2 | 11,028 | 9,746 | 16,952.742 |
| 2 | Direct Sol | No full-pass selection | 1 | 6,772 | 9,730 | 8,502.602 |
| 3 | Sol critique + Luna | 32/32 | 2 | 3,794 | 9,217 | 18,030.685 |
| 3 | Direct Sol | No full-pass selection | 1 | 2,630 | 8,204 | 6,110.291 |

Component criterion: **failed**. Critic-guided full passes 1/3; direct repair 0/3. Extra solved cases: 1; regressions: 0. Ordinary strict cost/latency gate: **failed**.

The full component criterion failed. The critic-guided route rescued one case,
but failed the other two; direct Sol failed all three. In the first case, the
critic identified the extra brace and remaining narrow-integer uses. The actor
removed that brace and widened the types but left an extra brace at the end of
the function. This motivates a candidate-relative repair contract; it does not
establish that coordinate mismatch alone caused the failure.

The run used 9 calls and 16 native checks. New estimated spend: 41,848 microUSD; cumulative spent/reserved 355,902,742; remaining $44.097258. All calls settled and workspaces closed before audit. These are client estimates, not invoices.

[The audit](../benchmarks/fusion/critic-confirmation.json) binds costs, calls and
selected artifacts. [Context and criteria](../benchmarks/fusion/critic-confirmation-context.json)
retain source artifact digests and the fixed decision rule. Raw prompts, code
and reviewer findings remain private. Route time includes generation and public
verification; subsequent full grading is separate.

This is component-level evidence using two models from one provider. It does
not reproduce a cross-family critic or qualify a production routing policy.
No default or deployment changes follow from this report.
