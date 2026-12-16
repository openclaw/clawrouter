# Cheap-first repair on a fresh Strcase task

This experiment transfers the cheap-first approach from the [Glob repair](fusion-glob-final-repair.md) to a different cached library: [Strcase v0.2.0](https://github.com/ettle/strcase/tree/38713c761e5266d3f216d955c109504e01feb8d9). Its `NewSplitFn` checks some character fast paths before checking custom delimiters. Consequently, a configured letter such as `x` can remain in the output instead of splitting the word.

The original source passes its nine top-level tests, with 108 recorded test results. It fails all four new public contract cases and 31 of 81 disjoint hidden cases. Public cases cover lowercase and uppercase ASCII delimiters both as direct callback results and through `Caser.ToSnake`. Hidden cases add Unicode delimiters, neighboring character classes, split options, and leading/trailing delimiter behavior. The fixtures are [public](fusion-strcase-public_test.go.txt) and [hidden](fusion-strcase-hidden_test.go.txt).

## Prospective decision rule

The frozen plan permits an independent Luna draft and a Sol draft from the same original source, public examples and requirements. Only `split.go` is editable. If the Luna draft fails public checks, a Luna repair and a Sol repair receive identical copies of that draft and its public feedback. If Luna passes, both repair calls are skipped. Hidden tests are evaluated after all generation and public-check decisions.

This is one source-qualified task, not an estimate of average success rate. The source passed a recorded-input exclusion scan before generation; that does not prove absence from model pretraining. The plan tests whether a verified cheap draft can avoid additional orchestration on this task, rather than requiring multiple models to contribute to every answer.

## Results

| Artifact | Original test results | Public cases | Hidden cases | Generation estimate | Cache-normalized estimate |
| --- | --- | --- | --- | ---: | ---: |
| Original library | 108 pass | 4 fail | 31 fail, 50 pass | — | — |
| Luna draft | 108 pass | 4 pass | 81 pass | $0.001515 | $0.001279 |
| Sol draft | 108 pass | 4 pass | 81 pass | $0.026844 | $0.022114 |

Both drafts fix the delimiter-ordering defect and preserve all original tests. Luna passed its public gate, so both repair calls were skipped. The hidden results subsequently confirm the two saved artifacts against this task's additional cases. No hidden result was fed back into generation or selection.

Luna's normalized generation estimate is about **94% lower** than Sol's for the same recorded correctness result on this task. This is a useful cheap-first transfer result, not evidence that a multi-model repair improves quality: neither repair arm ran. The combined experiment spent an estimated **$0.028359** across both physical calls, including the independent Sol control.

The [Luna patch](fusion-strcase-cheap.patch) and [Sol patch](fusion-strcase-strong.patch) reorder the same checks. Number-format preservation stays first, custom delimiters and whitespace are checked next, and the letter fast paths follow. This preserves decimal-format handling while allowing configured letter delimiters to take effect. Both patches apply directly to the pinned original; preserve its [license](fusion-strcase-LICENSE.txt).

## Cost and verification limits

Generation estimates use recorded token usage and pinned tariffs, not verified provider invoices. Cache normalization charges all input tokens at the uncached rate. Native compute, evidence scans and independent review usage are excluded. The [manifest](fusion-strcase-results.json) records usage, costs, source hashes, skipped calls, proof hashes and native outcomes. This experiment does not establish an end-to-end latency or runtime-performance advantage.

Six native runs checked public, original and hidden suites for the two candidates, alongside two independent production-library builds. Before model generation, three other native runs established the original passing suite and failing public/hidden contracts. Source acquisition used the existing module archive and two small GitHub metadata responses; no new archive, image or machine was acquired. The separately versioned upstream benchmark module is outside the parent module archive; all root-module tests were retained.

A complete recorded-input scan preceded native qualification, another preceded paid generation, and audits replayed the saved source-bound evidence. This establishes the stated boundary against recorded campaign inputs. It is not a pretraining-contamination guarantee, a representative task sample, or permission to make this policy a production default.

## Reproduce

Use [Strcase commit `38713c761e5266d3f216d955c109504e01feb8d9`](https://github.com/ettle/strcase/tree/38713c761e5266d3f216d955c109504e01feb8d9), apply either patch, and run the root module's original tests with Go 1.27.3. The recorded host was macOS arm64, with Linux arm64 test binaries executed in the pinned cached image.

Add the public and hidden fixtures as `delimiter_public_test.go` and `delimiter_hidden_test.go` at the module root, then run:

```sh
CGO_ENABLED=0 go test -count=1 -v ./...
```

Each contract fixture logs a `FUSION_STRCASE_CONTRACT` row and fails if any case disagrees. Require 4 public cases and 81 hidden cases, zero mismatches, and equal actual/expected hashes. The original source should reproduce the failures shown above; patched source should pass. The manifest includes fixture hashes and execution pins. Raw model/native receipts remain private.

This result covers custom letter delimiters, the selected split-option combinations and the unchanged root tests. It does not certify all possible delimiters, custom split functions, performance workloads or concurrent mutation of caller-owned configuration. No router default or production deployment changed.
