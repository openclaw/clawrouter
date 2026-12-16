# Repair with explicit regression feedback

The [challenger review smoke](fusion-challenger-review.md) showed a repr verifier gap: three strong-model outputs passed public checks but lost typed-nil interface fields. The [qualified contract](fusion-repr-typed-nil.md) makes that behavior visible. This diagnostic asks whether the resulting feedback lets a cheap model repair the saved draft, with strong review and a fresh strong answer as controls.

## Fixed comparison

Four new calls run in a fixed order:

1. Luna reviews the saved Luna draft.
2. Sol reviews the same saved Luna draft.
3. Sol reviews the saved Sol draft.
4. Sol independently answers the expanded original task.

The two saved drafts are byte-identical to the earlier smoke. Each reviewer receives the draft, the unchanged original source context and the actual expanded public-verifier feedback. The fresh control receives the same original context and public contract. All use medium reasoning effort, the same output cap and import-anchor admission. No retries are allowed. Every selection is saved before any new full grading.

Review-policy costs include their historical draft cost. New physical spending counts only the four new calls; shared drafts are not charged to the campaign again. Normalized cost removes cache-price effects. Timing fields report the new model call and new public verification separately. They exclude historical draft generation, reused verifier execution and full grading, so this diagnostic makes no end-to-end latency comparison.

## Predeclared continuation target

A cheap-repair lead requires full passes from cheap self-review, strong self-review and direct strong, with cheap self-review's total attributed charged and normalized cost each at most half the direct strong cost. Cross-review improvement over cheap self-review is reported separately. A lead only motivates replication: this is one exposed development source with reused drafts, not a fresh holdout or a production qualification.

Original responses and native receipts remain private. Public patches, identities and consistency checks do not independently authenticate execution.


## Result

The continuation target failed. All four new outputs passed the expanded public verifier, but full grading rejected cheap self-review and cross-review. Strong self-review and fresh direct strong passed both suites.

| Policy | Full outcome | Attributed charged estimate | Attributed normalized estimate | New model time |
| --- | --- | ---: | ---: | ---: |
| Cheap self-review | Fail | $0.006162 | $0.005647 | 34.8 s |
| Cross-review | Fail | $0.046531 | $0.040756 | 31.1 s |
| Strong self-review | Pass | $0.087678 | $0.077260 | 26.5 s |
| Fresh direct strong | Pass | $0.043414 | $0.038400 | 40.5 s |

Both repairs of the cheap draft fixed typed-nil preservation but incorrectly omitted a zero-valued field whose custom `IsZero()` method returns false. The new contract caught the original typed-nil defect, but did not cover this separate custom-zero precedence rule. The shared cheap draft remained a source of correlated failure even when a stronger model reviewed it. A public pass still was not sufficient evidence to accept these repairs.

New physical spending was $0.136296 across four calls, with eight native checks and no repeated generation. The campaign balance became $48.656027. The [result fixture](../test/fixtures/fusion/repr-feedback-results.json) preserves all attempts and binds both reused prefixes, the expanded verifier and the new receipt identities. Four patches were reapplied byte-identically; replay verified the four generation receipts, eight native receipts and two reused public verdicts without new execution.

This result does not show that changing the verifier caused or prevented a failure: prompts and new stochastic model outputs differ from the earlier smoke. It establishes a new failure of the fixed policies under the expanded contract. The next verifier change should cover custom-zero precedence systematically, retain passing strong controls, and remain a separately qualified development contract. No further paid repeat is justified before that gap is addressed.

The [zero-method precedence qualification](fusion-repr-zero-method.md) addresses the observed omission regression in a separate public contract.
