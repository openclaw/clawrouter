# Repair with both qualified regression contracts

The previous [feedback diagnostic](fusion-repr-feedback.md) fixed typed-nil handling in two repairs but missed custom-zero precedence. This experiment includes both the [typed-nil contract](fusion-repr-typed-nil.md) and [zero-method contract](fusion-repr-zero-method.md) in the public verifier and model-visible context.

The comparison reuses the same two saved repr drafts. Both are verified against the current expanded public suite before any model call. Their actual failure feedback is saved and supplied to the reviewers. The input guard also checks that both contract functions and the zero-method helper types and methods are present in the model-visible excerpts.

Four new calls run in a fixed order: Luna self-review, Sol review of the same Luna draft, Sol self-review of the saved Sol draft, and a fresh independent Sol answer. Each gets the same original source context and expanded public tests. There are no retries, and all four selections are saved before full grading.

Review costs include their historical draft; physical spending counts only the four new calls. Cache-normalized costs are separate. Timing fields cover the new model call and its public verification, excluding historical draft generation and full grading. They are not end-to-end latency comparisons.

The continuation target is unchanged: cheap self-review, strong self-review and direct strong must all pass full grading, with cheap self-review's attributed charged and normalized costs each at most half direct strong. A cross-review pass when cheap self-review fails is reported separately. This is a single exposed development source, not a fresh holdout, a causal comparison with earlier draws, or production qualification.

Public fixtures retain generated patches and receipt identities. Their consistency checks do not independently authenticate private provider or native execution.


## Result

Cross-review passed both suites, as did strong self-review. Cheap self-review produced a syntax error. The fresh strong answer compiled but failed the existing shared-reference test by dropping the `&` marker. Neither failure was silently retried.

| Policy | Full outcome | Attributed charged estimate | Attributed normalized estimate | New model time |
| --- | --- | ---: | ---: | ---: |
| Cheap self-review | Fail | $0.005791 | $0.005261 | 25.5 s |
| Cross-review | Pass | $0.048019 | $0.041938 | 31.3 s |
| Strong self-review | Pass | $0.086003 | $0.075324 | 27.1 s |
| Fresh direct strong | Fail | $0.041439 | $0.036164 | 43.0 s |

This is a local cross-review improvement over both cheap self-review and the fresh strong answer. It used 44.2% less attributed charged cost and 44.3% less normalized cost than the passing strong self-review control. It cost more than the failing direct-strong answer. One exposed case does not estimate a population success rate, and the shorter new-call time does not establish a fresh end-to-end latency advantage.

The primary cheap-repair continuation target failed because cheap self-review and direct strong did not pass. The separately reported cross-review improvement is positive. It motivates a newly frozen comparison on the whole fixed challenger panel, including the sources that did not improve earlier; it does not qualify a default routing change.

The run used four new model calls and ten native checks, including fresh public checks of both saved prefixes. Physical estimated model spending was $0.133763, leaving $48.522264 in the campaign. The [result fixture](../test/fixtures/fusion/repr-complete-feedback-results.json) retains all four attempts, current prefix verdicts, selected outcomes, costs, timing fields and patches. All four patches reapplied byte-identically. Private replay verified all four generation receipts, ten native receipts and the controller decisions without new execution.

The [fresh whole-panel follow-up](fusion-challenger-complete.md) did not reproduce this local cross-review gain.
