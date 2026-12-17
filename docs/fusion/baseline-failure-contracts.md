# Baseline failure contracts

`createGoBaselineFailureContract(baseline)` freezes a complete Go run whose
ordinary assertions fail. It records the full-run hash, test identities and
diagnostic hashes. A failed parent test may have no own diagnostic when a
failed descendant supplies one. Silent leaf failures, unexplained package
failures, panics, build failures, interruptions and timeout exits are rejected.

`assessGoBaselinePreservation({baseline, candidate, contract})` checks that the
same failures and diagnostics remain, every original pass still passes, skips
stay unchanged, and package results and failure diagnostics agree. Additional
passing tests in existing packages are allowed. A different baseline or altered
contract is rejected.

Only outer runner lines matching the test identity and terminal package timing
are removed from fingerprints. Assertion values, dates, durations printed by
tests and other diagnostic text remain significant. Raw diagnostic text is not
included in the contract.

This opt-in utility returns `baselinePreserved` and always reports
`strictQualified: false`. It grants no benchmark acceptance and changes no
existing qualifier. Callers still need source/runtime binding and a separate
target-test gate; matching an existing failure is not a passing test or proof
that a failing assertion covers all behavior. A future study using this utility
must report its baseline failures and evaluation scope explicitly.
