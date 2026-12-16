# Glob repair with complete-requirements controls

The latest [low-cost repair](fusion-glob-final-repair.md) passes the expanded grammar check after one targeted Luna call. The original control outcomes below remain unchanged.

A later [expanded grammar smoke test](fusion-glob-broad-smoke.md) found six remaining wrong answers in both surviving repairs. They pass the finite checks below but do not qualify under that broader gate.

The earlier [Unicode repair sequence](fusion-glob-unicode-repair.md) produced a working patch, but its final worker received extra counterexamples. That result did not establish whether mixing models helped beyond giving a direct model the complete requirements. This control panel supplies those requirements from the start.

## Fixed comparison

All five outputs edit the same three files from the same original [Glob revision](https://github.com/gobwas/glob/tree/5ccd90ef52e1e632236f7326478d4faa74f99438). Each receives the four public Unicode examples, seven constructor cases, shared-matcher concurrency requirements, and a long-rejection performance requirement.

| Output | Model | Draft supplied |
| --- | --- | --- |
| Direct Luna | GPT-6 Luna | None |
| Direct Sol | GPT-6.1 Sol | None |
| Luna self-review | GPT-6 Luna | Direct Luna |
| Cross-model review | GPT-6.1 Sol | Direct Luna |
| Sol self-review | GPT-6.1 Sol | Direct Sol |

Luna self-review and cross-model review receive identical draft source and review instructions. Every review returns a complete edit batch against the original files. No native grading occurs until all five model outputs are saved. No output is regenerated after seeing a failing test. This is a comparison of two models from one provider, not a cross-vendor experiment.

The complete acceptance gate requires independent production-library compilation, the unchanged tests in the three affected packages, the public Unicode and constructor checks, 95,506 independent regex comparisons with zero mismatches, and eight workers making 1,000 calls each to a shared matcher. The concurrency check is functional; it does not use the race detector.

The long-rejection check runs three calls for each size, including a 2,048-character literal sequence. Both the public and full measurements must be present, and at least one must total at most 1 ms at size 2,048. This coarse guard rejects the earlier quadratic regression while allowing a noisy measurement. It is not a general latency benchmark. Fixtures and their interpretation are documented in the earlier repair report.

## Results and the additional review finding

The mixed repair and the import-corrected cheap review survive the recorded checks. Both Sol-only outputs pass the frozen gate but introduce a separate built-in constructor regression found during independent source review. The native follow-up reproduces that regression. Passing the initial gate was insufficient.

| Output | Frozen gate | Follow-up disposition | Generation estimate | Cache-normalized estimate |
| --- | --- | --- | ---: | ---: |
| [Direct Luna](fusion-glob-control-cheap.patch) | Fail: quadratic rejection | Rejected | $0.005071 | $0.004538 |
| [Direct Sol](fusion-glob-control-strong.patch) | Pass | Rejected: `AnyOf` regression | $0.083774 | $0.073130 |
| [Luna self-review](fusion-glob-control-cheap-self.patch) | Fail: missing import | Rejected as generated | $0.008219 | $0.009539 |
| [Cross-model review](fusion-glob-control-cross.patch) | Pass | Passes added diagnostic | $0.036169 | $0.074814 |
| [Sol self-review](fusion-glob-control-strong-self.patch) | Pass | Rejected: `AnyOf` regression | $0.114649 | $0.143234 |
| [Import-corrected Luna review](fusion-glob-control-recovered.patch) | Pass on rerun | Passes added diagnostic | $0.008219 | $0.009539 |

Each review row includes its draft call. Estimates use recorded token usage and published tariffs, not verified provider invoices. Normalization charges all input tokens at the uncached input rate; it is an arithmetic control, not an independently executed cold-cache experiment. Per-call generation latency is in the [panel manifest](fusion-glob-control-results.json). This panel does not establish an end-to-end latency advantage.

The three initial gate-passing outputs have zero mismatches over 95,506 comparisons, pass all seven constructor cases, preserve the affected-package tests, and pass shared-matcher concurrency. Direct Luna also passes those correctness tests, but its longest rejection measurement totals 12,737,291 ns in the public run and 11,296,815 ns in the full run, exceeding the 1 ms guard in both. Luna self-review fails production compilation because `match/row.go` references `utf8` without importing `unicode/utf8`; no native tests are credited to that original output.

### Built-in composition regression

Source review found that both Sol-only outputs add an exact rune-count rejection using `BTree.LengthRunes`. But the original `AnyOf.Len()` misreports a fixed length when a variable-length alternative precedes a fixed-length one. The new exact check turns that inherited metadata defect into a new matching failure:

```go
NewBTree(NewAnyOf(NewSuper(), NewText("a")), nil, nil).Match("bb")
```

`Super` accepts the input, so this expression should return true. A separate native diagnostic checks ASCII and Unicode inputs with both alternative orders. The [fixture](fusion-glob-anyof_test.go.txt) records actual booleans; its Go test passing alone does not mean every candidate is correct.

| Variant | Variable-length alternative first: ASCII / Unicode | Variable-length alternative last: ASCII / Unicode |
| --- | --- | --- |
| Original | true / true | true / true |
| Direct Luna | true / true | true / true |
| Direct Sol | **false / false** | true / true |
| Cross-model review | true / true | true / true |
| Sol self-review | **false / false** | true / true |
| Import-corrected Luna review | true / true | true / true |

The Sol patches remain available as rejected artifacts. Their original frozen results are preserved in the panel manifest; the [follow-up manifest](fusion-glob-control-followup.json) records the later finding and outcomes separately.

### Zero-call compiler recovery

For a separate post-hoc follow-up, add only `"unicode/utf8"` to the failed Luna self-review's import block. Every other source byte remains unchanged. This is a deterministic correction tied to the exact saved compiler diagnostic, not another model generation or a silently repaired panel result.

The corrected artifact passes the complete frozen gate on rerun: zero mismatches in 95,506 comparisons, seven constructor checks, unchanged affected-package tests, functional shared-matcher concurrency, and the rejection guard. It also passes all four added `AnyOf` cases. Its full longest rejection probe totals 82,247 ns for three calls, below 1 ms. The original failure stays recorded.

The two-Luna lineage plus this compiler correction has a cache-normalized generation estimate of **$0.009539**, versus **$0.074814** for the mixed lineage: about **87.2% less** on this development task. That is a useful cheap-workflow result. It does not establish a population success rate, a general model-fusion advantage, or the safety of arbitrary automatic import fixes.

## Cost interpretation

The cross-model lineage costs $0.036169 under this panel's observed cache conditions, versus $0.083774 for direct Sol. Before the added correctness finding, that could look like a large economic gain. Under normalization the mixed lineage instead costs $0.074814 versus $0.073130, about 2.3% more. Later Sol calls benefit from context already processed by earlier calls. Both correctness and cache state matter; the cheaper isolated review call is not the full workflow cost.

Across all five physical generation calls, the panel costs an estimated **$0.153966**, including rejected outputs and controls. The import correction and constructor diagnostic add zero model calls. Native execution and independent review usage are excluded from those generation estimates. The three stages use 26 native runs and six independent production-library builds, reusing the existing pinned execution image.

## Practical outcome and limits

The mixed revision avoids a real regression introduced by the direct strong model, but the cheaper same-model workflow also succeeds after one narrowly defined compiler correction. This supports spending effort on verifiers and small repair steps before paying for stronger orchestration. It does not justify making mixed-model review unconditional.

This is a post-hoc development study on already exposed source, with one output per configuration. The additional constructor cases came from source review after the panel; the import correction is also post-hoc. Neither is a prospective held-out trial. No provider default, router, or deployment changed. Covered grammar, finite inputs and selected constructors do not establish correctness for all Glob behavior, invalid UTF-8, custom matchers, race freedom or every performance workload.

## Reproduce

Every linked patch applies directly to the same pinned original revision and preserves its [license](fusion-glob-LICENSE.txt). Use the fixtures and reconstruction steps in the [Unicode repair report](fusion-glob-unicode-repair.md#reproduce). For the complete frozen gate, also enforce the rejection criterion described above. The full oracle records mismatches rather than failing solely because a mismatch exists; explicitly require zero mismatches and matching actual/expected hashes. Do not install the public and full oracle fixtures together.

For the added constructor diagnostic, create six rewritten production trees named `original`, `cheap`, `strong`, `cross`, `strongself` and `recovered`, applying the corresponding patches to fresh copies of the pinned source before rewriting imports. Use the same `fusioncompare` module and [import rewriter](fusion-glob-import-rewrite.go.txt), install the added fixture, then run `CGO_ENABLED=0 go test -count=1 -v -run TestFusionGlobAnyOf .`. Require every recorded outcome to be true for semantic acceptance; inspect the recorded false values even when the diagnostic process succeeds.

The manifests record source and patch hashes, outcomes, token usage, costs, lineage, and private protocol/result/audit hashes. Builds target Linux arm64 using Go 1.27.3 cross-compiled from macOS arm64; host and target are recorded separately. Original model outputs remain unchanged, and raw model/native receipts remain private.

## Why keep the controls simple

[GitHub’s December 7 engineering account](https://blog.github.com/ai-and-ml/copilot-fusion-1-among-coding-agents-at-one-third-the-cost/) describes single-model, cascade and critique patterns, keeping a stable root model to preserve prompt caches. Its reported workflow gains concern long, verifiable tasks; it also reports that no workflow beat its best single model on conversational tasks. Those are GitHub’s results, not validation of this panel.

A separate [controlled Python-refactoring study](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.37) found static coordination more reliable and cheaper than dynamic alternatives under its evaluated configurations. Its syntax and similarity measures do not establish semantic correctness. These findings support testing a small fixed workflow against direct and same-model controls before adding a learned planner.
