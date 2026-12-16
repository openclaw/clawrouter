# Verify the commented-value contract before repairing TOML

The earlier TOML study exposed a nested table header with indentation before the comment marker instead of inside the comment. It also exposed a public false acceptance: one model draft passed the single visible multiline-string example but failed full grading. A repair policy that escalates only after public failure would return that draft immediately. More model calls cannot fix a verifier that has already accepted the wrong answer.

The [public Go contract fixture](../test/fixtures/fusion/commented-toml-contract.go.txt) adds observable properties from the original task brief and the encoder API:

- Every physical line of a commented value starts with `#` at column zero.
- Removing the comment prefix reproduces the corresponding uncommented rendering, including indentation and value content.
- Parsing the commented result leaves no active value; a nested table may remain empty.
- Multiline strings, strings with a trailing newline, tagged multiline arrays and option-controlled arrays obey those properties.
- Un-commented forms still round-trip to their original typed values.

A preliminary version checked comment markers without comparing the rendering. It still accepted the retained bad draft. A second version compared projections but still covered only scalar and array fields inside ordinary tables. It also accepted that draft. The exposed failure involved an entirely commented nested table, so the final matrix includes that case explicitly. Both failed qualifications are retained.

The matrix combines six scalar, array and commented-table cases, root and nested placement, table indentation on/off, array multiline mode on/off, and three indentation strings. That gives 144 commented cases plus six un-commented roundtrips. The fixture uses the existing exported encoder API and standard Go packages. It adds no dependencies or API changes.

The fixture belongs in the visible verification suite and in the prompt's public test context before generation. Run it alongside the original tests and preserve the existing fixture files and declared skip allowance. Hidden tests remain separate and must not trigger repair or enter a model prompt. This is an exposed development case; the commented-table regression uses behavior learned from an earlier full-grading failure. Adding public coverage does not make this task held out again. Future full grading on this task measures regression coverage, not independent generalization.

For an existing checkout of the pinned TOML source, copy the fixture into the package as `fusion_commented_contract_test.go` and include `TestFusionCommentedValueContract` in the public test selection. The [qualification results](fusion-commented-toml-contract.json) bind the source revision, fixture hash and native receipts. They also distinguish the original verifier's result from the expanded verifier's result on the retained draft.

Qualification checks the known reference and original implementations against both visible and full suites, then checks the two retained model drafts against the expanded visible suite. It requires the reference to pass and the original and both bad drafts to fail. The previously accepted draft must fail this new contract specifically. No model is called or charged again.

This improves verifier coverage on one known failure class. It does not prove complete TOML correctness, future repair success, or production readiness. Private receipt hashes identify the execution evidence; they do not make the raw receipts publicly verifiable.

## Observed qualification

| Source | Previous public gate | Expanded public gate |
| --- | --- | --- |
| Known reference | Pass | Pass: all 150 contract cases |
| Original implementation | Fail | Fail |
| Retained Luna draft | Pass | Fail: commented nested-table cases |
| Retained Sol draft | Fail | Fail |

The reference also passed the unchanged full suite plus the new contract. The original implementation failed both expanded suites. This is a measured correction to one known false acceptance, not a claim that all bad programs are rejected.

The work used 22 local native checks: four for current-harness requalification and six each for the two unsuccessful contract versions and the final version. It made zero new model calls. Deterministic replay rechecked the final six receipts and confirmed the original source suites and skip allowance were preserved. The two unsuccessful qualification records remain part of the published summary.

The [subsequent live cascade study](fusion-toml-cascade.md) used this contract in the prompt and public gate before full grading; it records actual repair coverage and the resulting quality, cost and latency tradeoff.
