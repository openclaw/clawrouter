# Preserve typed-nil interface fields

The [cross-model review smoke](fusion-challenger-review.md) found three repr outputs that passed public verification but failed full grading. The independent strong draft, cross-review and strong self-review all omitted a non-nil interface containing a nil `*time.Time`. Such an interface is distinct from a nil interface or nil pointer field. A passing public verdict hid the regression from every reviewer.

The [public contract](../test/fixtures/fusion/repr-typed-nil.go.txt) checks seven cases: typed nil in an `IsZero` interface, typed nil in `any`, nil interfaces of both types, a nil pointer, a zero time and a nonzero time. It verifies field presence with zero omission enabled and disabled, and requires the typed nil representation to retain its type. Panics become ordinary test failures, allowing the remaining cases and suite to finish.

The fixture belongs in package `repr` at `fusion_typed_nil_contract_test.go`. Callers must add it to public and full verification and include it in model-visible public context. No gateway route runs these repository tests automatically. Existing source, original tests, hidden tests and original context remain unchanged. The expanded suites contain 33 public and 35 full top-level tests.

## Qualification

| Saved input | Expanded public | Expanded full |
| --- | --- | --- |
| Upstream reference | Pass | Pass |
| Original source | Fail | Not rerun |
| Cheap draft | Fail | Not rerun |
| Strong draft | Fail | Not rerun |
| Cross-review | Fail | Not rerun |
| Cheap self-review | Fail | Not rerun |
| Strong self-review | Fail | Not rerun |

All three earlier false acceptances now fail both typed-nil preservation cases. Eight native checks completed, with no model calls or charges. An earlier qualification attempt exposed an uncaught panic in the original source; that attempt was rejected. The final fixture catches that panic as an assertion failure and was requalified under a new protocol.

The [qualification record](../test/fixtures/fusion/repr-typed-nil-qualification.json) binds the fixture and prior result. Receipt replay verifies source/context preservation, all eight native receipts and model-visible inclusion without new execution. Public hashes and consistency checks identify the private receipts; they are not independent proof of native execution.

This is an exposed development regression and a verifier improvement, not a fresh holdout or a model-performance gain. The original smoke remains failed. A subsequent model experiment must declare the expanded contract and rerun matched controls.

The [explicit-feedback diagnostic](fusion-repr-feedback.md) reports the subsequent four-call comparison and the remaining custom-zero precedence gap.
