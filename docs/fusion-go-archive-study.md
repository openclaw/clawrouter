# Archive repair: public passes hid missing requirements

The strong-only policy completed this archive repair in all three draws.
Cheap-only and the cascade each completed one of three. Four cheap-generated
drafts passed every public test but failed the withheld identity-repair test.
The cascade stopped on those public passes, so it never asked its strong
worker to correct them. This comparison does not support a Fusion gain.

## Task and qualification

The [original change](https://github.com/openclaw/clawdex/commit/e689659e161ef32c966b364fe0811e376d5302a9)
preserves unknown Markdown metadata, repairs missing identity fields, and
retains every original backup when repairs share a timestamp. The model
task included the author's change description and allowed edits to
`internal/markdown/markdown.go` and `internal/model/types.go`.

Qualification retained all 11 existing Markdown test functions unchanged.
The two new metadata/backup functions were public; the new identity-repair
function was withheld. Public prompts included both the new public test
source and the complete existing test file. The withheld function was absent.

The unchanged parent passed the 11 existing tests. It failed each new
partition; the original reference passed all partitions. Public runs had 15
observations, the withheld run had one, and full runs had 16. Qualification
and evaluation checked complete identities and rejected skips.

This was the first recorded inference on the task and its parent. It remains
one historical task with three repeated draws, not three independent tasks.
The experiment reused a checksum-qualified offline runtime and dependencies.

## Comparison

Each policy had a three-call ceiling and stopped at its first public pass:

- Cheap-only: up to three `openai/gpt-6-luna` calls.
- Strong-only: up to three `openai/gpt-6.1-terra` calls.
- Cascade: two cheap slots, followed by one strong slot if neither passed.

The policy order rotated across the three draws. Every arm used the same
source, tests, output limits, compiler-feedback policy and
[compact failed-test feedback](fusion-go-failure-feedback.md). This tests the
resulting policies on a new task; it does not isolate the feedback change.
All full grading occurred after inference finished.

| Policy | Full passes | Calls | Inference cost | Workflow time |
| --- | ---: | ---: | ---: | ---: |
| Cheap-only | 1/3 | 6 | $0.010401 | 115.972 s |
| Strong-only | 3/3 | 3 | $0.039728 | 39.134 s |
| Cascade | 1/3 | 7 | $0.023910 | 113.236 s |

All 16 calls cost **$0.074039**. The cascade's lower aggregate cost came with
two lost full-task successes and substantially longer workflow time. Its
first draw used both cheap slots and the strong fallback, costing $0.017291
versus $0.013396 for strong-only. Neither the per-draw nor aggregate gain
gate passed.

The other two cascade draws stopped on cheap public passes. Both failed
`TestValidYAMLWithMissingIdentityNeedsRepair`, as did two cheap-only draws.
All four failures retained the existing-test and public-test passes. The
strong-only drafts and the first cheap/cascade drafts passed the full suite.
Four earlier attempts failed compilation; their calls and charges remain
included in the results.

The [complete data](fusion-go-archive-study.json) contains every attempt,
rejection, charge, policy outcome, timing and provenance hash. The audit
reconstructed requests, checked frozen sources and unique completed responses,
reconciled stage journals and reservations, recomputed usage costs with integer
arithmetic, and checked all comparison gates. The native `autoresearch-swarm`
ledger independently reconciled the 16 actual reservations and settlements.
The existing Fusion harness owned execution.

## Decision

Keep the production and generalization gates closed. A public pass is an
insufficient acceptance rule for these multi-requirement repairs. Further
work must improve detection of omitted requirements and preserve existing
successes on different tasks. Repeating this exposed task with the same
policy would not validate that improvement.
