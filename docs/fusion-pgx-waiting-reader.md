# Catch a waiting reader stuck after a timeout

The [six-source comparison](fusion-broad-paired.md) found two pgx patches that passed the public verifier but hung in full grading. They discarded a background timeout without allowing a waiting consumer to resume when no buffered data remained. This is a verifier coverage gap; additional model calls do not fix it.

The [waiting-reader contract](../test/fixtures/fusion/pgx-waiting-reader.go.txt) covers direct and wrapped deadline errors. A controlled reader holds its first read while the consumer starts waiting. A mutex observer signals the consumer's wait transition, then the test releases the timeout. The next read must return fresh data without the expired error. Each wait has a one-second bound, so a bad patch produces a failed test rather than a 30-second suite timeout. No scheduling sleep is used.

This is a white-box fixture for the pinned pgx `BGReader` implementation: it substitutes an observer that preserves the mutex's locking behavior before `Start` and observes `Unlock` during `Cond.Wait`. It depends on the existing `cond` field and belongs in package `bgreader` at `pgconn/internal/bgreader/fusion_waiting_contract_test.go`. It does not change production code.

In this qualification, the contract is added to public and full verification and included in the model-visible public test context. Callers must include the fixture in both verification sets; selecting a gateway model does not execute repository tests. Existing original tests, hidden cases, source files, fixtures and toolchain pins remain unchanged. It is an exposed development regression, not a new holdout or a fresh model success rate.

## Qualification result

All seven native checks produced complete receipts:

| Source | Public | Full |
| --- | --- | --- |
| Upstream reference | Pass | Pass |
| Original source | Fail | Not rerun |
| First previously accepted draft | Fail | Not rerun |
| Second previously accepted draft | Fail | Not rerun |
| Previously successful cheap repair | Pass | Pass |

All three rejected sources failed both direct and wrapped cases of the added contract. The six original tests still passed on every source. The public set now contains nine top-level tests and the full set eleven; both existing hidden cases remain unchanged. The two bad drafts now produce ordinary, complete failures instead of the earlier full-suite timeouts.

The [qualification record](../test/fixtures/fusion/pgx-waiting-reader-qualification.json) binds the fixture, previous study and receipt identities. Independent replay checked all seven native receipts, original-file preservation and the complete added prompt context without executing new tests. There were no new model calls or charges. Raw receipts remain private; these public identities and consistency checks do not independently authenticate execution.

This qualifies the verifier change against the known regression and retained controls. A fresh model comparison using the new public contract remains separate work; the earlier study's results are unchanged.

The subsequent [fresh integrated comparison](fusion-pgx-integrated.md) evaluates new model draws with this contract and import recovery enabled.
