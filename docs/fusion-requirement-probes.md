# Independent requirement probes: a conditional verifier lead

Two of three boundary-focused test generators produced useful verifiers for
the [archive repair study](fusion-go-archive-study.md), after a deterministic
unused-import correction recovered one initially uncompilable output. Each
useful verifier rejected all four faulty solutions and accepted all five
correct solutions in the saved panel. The third accepted every solution.

This is development evidence on one already exposed task. It does not prove
that a generator will reliably produce useful tests, or that Fusion improves
end-to-end quality, cost, or latency on new tasks.

## Method

The [original task](https://github.com/openclaw/clawdex/commit/e689659e161ef32c966b364fe0811e376d5302a9)
asks for metadata preservation, persistence of missing identities, and retention
of repair backups. Nine saved solutions had passed the public tests. Full
grading had already classified five as correct and four as faulty.

Each generator received the author brief, original production source and
public tests. It did not receive candidate code, reference code, hidden tests
or grading outcomes. Three separate `openai/gpt-6-luna` calls generated tests
for each prompt variant. Every output was retained. Native replay used the
same pinned offline runtime and dependencies as the archive study.

The researcher knew the earlier outcomes. The second prompt was developed
after inspecting the first variant's failure, so this is not a prospective
ablation. Its added instruction asks for absent, malformed, valid-but-incomplete
and complete input states, isolated requirements, serialized persistence
checks and preservation controls.

## Results

| Variant | Draw | Correct accepted | Faulty rejected | Outcome |
| --- | --- | ---: | ---: | --- |
| Original prompt | 1 | 5/5 | 0/4 | Missed the defect |
| Original prompt | 2 | — | — | Declared test names did not match the source |
| Original prompt | 3 | 5/5 | 0/4 | Missed the defect |
| Boundary prompt | 1 | 5/5 | 0/4 | Still used malformed input |
| Boundary prompt | 2 | — | — | Unused `time` import; nine compilation failures |
| Boundary prompt | 3 | 5/5 | 4/4 | Useful verifier |
| Boundary draw 2, import corrected | 2 | 5/5 | 4/4 | Useful verifier; nine new executions |

The original prompt tested wholly missing frontmatter. That condition already
triggered repair, leaving the valid-but-incomplete case uncovered. Boundary
draw 1 repeated this confounding pattern with malformed YAML. The useful tests
exercise otherwise valid metadata with a missing identity and check persistence.

The compiler correction removes only the exact unused import identified by
the compiler. It does not change assertions or production code. Eligibility
uses compilation diagnostics, not correctness labels. Every corrected candidate
was compiled and executed again. The original failures remain in the data.

There were 54 compilation/execution attempts: 45 complete native test runs and
nine compilation failures. The corrected comparison reuses 18 earlier valid
outcomes and adds nine executions; those reused outcomes are not new trials.
Complete test identities, no-skip checks and source hashes were verified.

## Cost and limits

The first three calls cost **$0.003986**. The boundary variant's three calls
cost **$0.004737**. Total new inference cost was **$0.008723**. Import correction
and replay made no model calls. All six charges, usage counts, generated source,
correction hashes and candidate outcomes appear in
[the machine-readable results](fusion-requirement-probes.json).

The initial evaluator incorrectly used a multiple-choice-only answer field.
The complete provider responses were preserved in the audited journal. A
reviewed extraction fix replayed those same responses; no model calls were
repeated. The original invalid extraction result was retained privately.

The native Autoresearch Swarm ledger reconciled all six charges, duplicate
settlement handling and overspend rejection. Its local receipt validator
checked complete candidate panels and rejected incomplete panels. These were
self-reported exploratory receipts, not authenticated worker transport or
scientific promotion. The existing Fusion harness remained the execution owner.

The next useful experiment must freeze the boundary generator, compiler
correction and acceptance rule before testing unseen tasks. It must preserve
strong-model successes and count generator failures, fallback calls, execution
time and total cost. These results do not justify a production routing change.
