# Honor custom zero-method decisions

The [explicit-feedback diagnostic](fusion-repr-feedback.md) found two repairs that fixed typed-nil handling but omitted a zero-valued struct whose custom `IsZero()` returned false. The method result must override the reflection-based zero decision when the method is applicable. Empty-value omission is a separate option.

The [contract](../test/fixtures/fusion/repr-zero-method.go.txt) checks six cases: true and false decisions on value methods, pointer methods and statically typed zeroer interfaces. It explicitly disables `OmitEmpty` to isolate `OmitZero`, then checks that disabling both omission options retains each field. A panic becomes an ordinary test failure.

Install the fixture in package `repr` as `fusion_zero_method_contract_test.go`, alongside the existing typed-nil fixture. Include the two helper types and their methods in model-visible context. Public and full verification must both include the contract. No gateway route runs these tests automatically. Existing source, context and tests remain unchanged; the expanded suites have 34 public and 36 full top-level tests.

## Qualification

Nine native checks retain both passing controls:

| Input | Public | Full |
| --- | --- | --- |
| Reference | Pass | Pass |
| Original | Fail | Not rerun |
| Cheap self-repair | Fail | Not rerun |
| Cross-review repair | Fail | Not rerun |
| Strong self-review | Pass | Pass |
| Fresh strong | Pass | Pass |

Both failed repairs are rejected by the new `value-false-zero` case. The existing typed-nil tests and two hidden tests remain unchanged. No model calls or charges were incurred.

An earlier ten-case probe also tested `any` dispatch and custom nil receivers. That broader proposal failed its preservation gate: both previously passing strong controls failed those additional cases. Its nine outcomes remain in the [qualification record](../test/fixtures/fusion/repr-zero-method-qualification.json), explicitly unqualified. This six-case contract is a separate protocol limited to the observed precedence regression; it does not claim to qualify the broader probe.

Receipt replay verifies the nine qualified checks and nine rejected-probe checks without new execution. The public record contains identities and consistency checks, not independently authenticated native execution. This is an exposed development contract, not a fresh holdout or a new model-performance gain.

The [two-contract comparison](fusion-repr-complete-feedback.md) reports new review attempts with both qualified contracts.
