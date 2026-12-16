# Diagnostic-gated budget repair

The [repair-effort experiment](fusion-repair-effort.md) preserved all three formatting repairs at cheap/medium effort but lost one at cheap/low. The earlier [shared-prefix comparison](fusion-cheap-rescue.md) also showed that trying cheap repair on a recursive-reference failure wasted time. This prospective policy uses public diagnostics to choose where cheap repair is worth trying.

## Fixed policy

Two fresh blocks cover the same exposed Kong, repr and TOML tasks. Each case gets one strong/medium draft and public verification. A passing draft ends the candidate route. After a failure, the candidate tries cheap/medium repair only if the public diagnostic has exactly one failed test and one expected/actual output pair whose nonwhitespace bytes agree. Otherwise, it uses strong/low review immediately. Failed cheap repair falls back to strong/low review of the original prefix.

This textual hint is not proof that the error is semantically harmless: whitespace inside a literal may matter. It only selects a model to attempt repair. Every candidate still requires public verification, and all selected artifacts undergo full grading. Missing artifacts, compiler failures, unfamiliar output and ambiguous diagnostics take the strong path.

A strong/low review of the original prefix is obtained for every case as a shared control. The conditional control stops on passing prefixes; the unconditional control always includes review. Strong review never receives the cheap model's output. Costs and route time exclude unused comparison calls after a route has ended, while physical experiment spending retains every call. Failed reviews cannot replace public-passing prefixes.

All thirty selected outcomes are fixed before full grading. The maximum is eighteen model calls, fifty-one native checks and a $5 stage reservation cap. Three reference warmups serve the two blocks; exact-artifact full-suite reuse is recorded. The model pool, original source, task context and verifiers remain pinned.

## New budget profile

The candidate must pass all six case/block full suites, lose no quality to conditional strong/low, exercise at least one genuine cheap artifact repair, save at least 5% charged and 10% normalized aggregate route cost, and add no more than 10% aggregate route time. Every case, block and rejected attempt remains visible.

The 10% latency allowance is a declared budget tradeoff for this new experiment, not a retrospective revision of the earlier zero-slowdown gates. Two blocks on three exposed tasks can establish a development lead; they cannot establish an unseen-task result or a production default. Published diagnostic excerpts support inspection of the routing choices, but hashes and consistency tests do not independently authenticate private execution.

## Caller-side API

`runDiagnosticRepairWorkflow` is opt-in. It makes at most three model calls and uses the caller's public verifier. A failed cheap attempt cannot replace the original strong draft as fallback input. Provider errors stop execution; they do not authorize a retry.

```js
import {
  runDiagnosticRepairWorkflow,
  isWhitespaceOutputFailure,
} from '../scripts/fusion-diagnostic-workflow.mjs';

const result = await runDiagnosticRepairWorkflow({
  models: { strong: strongModel, cheap: cheapModel },
  shouldTryCheap: ({ verification }) =>
    isWhitespaceOutputFailure(verification),
  invoke: ({ role, ...request }) => invokeModel({
    ...request,
    effort: role === 'strong-repair' ? 'low' : 'medium',
  }),
  verify: verifyArtifact,
});
```

The application supplies `invokeModel` and `verifyArtifact`, validates/adopts generated edits, and reserves budget before each invocation. The helper itself has no provider adapter, network client or gateway hook. The optional whitespace hint recognizes the expected/actual diagnostic format used in this study; callers can supply their own predicate. It never grants acceptance. This addition does not enable a production routing policy or execute repository tests inside the gateway.

## Result

The budget-profile gate passed in both predeclared blocks. The candidate and both strong controls passed all six full suites. Kong and repr stopped at their passing strong prefixes in both blocks. Both TOML prefixes failed public verification, selected cheap repair and then passed their complete suites. No cheap attempt was spent on an ineligible failure.

| Policy | Full passes | Attributed charged estimate | Normalized estimate | Attributed route time |
| --- | ---: | ---: | ---: | ---: |
| Strong prefix alone | 4/6 | $0.110576 | $0.313844 | 247.1 s |
| Diagnostic budget route | 6/6 | $0.112819 | $0.319096 | 285.7 s |
| Conditional strong/low review | 6/6 | $0.207714 | $0.393264 | 279.0 s |
| Unconditional strong/low review | 6/6 | $0.454002 | $0.600558 | 382.9 s |

Against the equal-quality conditional control, the candidate saved 45.7% on the charged estimate and 18.9% on the normalized estimate, with 2.4% more aggregate route time. The larger charged saving reflects the observed cache mix; it should not be assumed for future billing.

| Block | Full passes | Charged saving | Normalized saving | Added aggregate time |
| --- | ---: | ---: | ---: | ---: |
| 1 | 3/3 | 44.3% | 18.5% | 1.2% |
| 2 | 3/3 | 47.1% | 19.2% | 3.8% |

The two TOML cases had 4.0% and 10.4% higher individual route time; the 10% gate applies to the aggregate, not each case. Those cases supplied the two genuine cheap repairs. This is a repeated development-panel gain concentrated in one failure class, not evidence of broad model superiority.

Physical experiment spending was $0.456245 for fourteen calls, including comparison-only reviews. Thirty native checks covered references, public checks and full grading with explicit exact-artifact reuse. All receipts and decisions replayed without new execution, and every admitted patch reapplied byte-identically. The [complete result](../test/fixtures/fusion/diagnostic-budget-results.json) includes diagnostic excerpts, all thirty selected outcomes and full cost attribution.

The caller-side implementation reproduces all six measured candidate selections and costs while omitting comparison-only calls. It remains opt-in: production defaults are unchanged, and further unseen-task qualification is still needed. Remaining campaign budget is $47.038626.
