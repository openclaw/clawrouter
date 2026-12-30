# Migrating JSON queries from JMESPath to jq

Freeze this protocol before collecting model answers. Use the official JMESPath compliance fixtures at `53abcc37901891cf4308fcd910eab287416c4609`. Select filters, functions, indices, multiselect, pipe, slice, wildcard and boolean expressions. The task is to replace an existing JMESPath query with one jq 1.8.2 filter producing exactly one equivalent JSON value. Object field order is immaterial. The target is the pinned reference engine on the same serialized document, including object projections whose order other engines may vary. Array order, JSON types, absence of output, multiple outputs, errors and explicit null are distinguishable.

For each distinct expression, take its first upstream example with an expected result. Check it against jmespath.py 1.1.0. Make a public panel consisting of that example and three deterministic variations of its document. Reserve other variations and up to four different upstream documents from the same file for evaluation. Within each expression, deduplicate entire inputs across both groups and exclude reference errors. Require four public inputs, at least four held inputs and at least two distinct expected values across the task. Take up to six eligible distinct expressions per file in SHA-256 order of `query-migration-v1/{expression}`, without repeating an identical parsed query across files. Alternate the rank within each file to create two fixed reporting splits.

Use already installed Qwen3-Coder-Next 80B Q4, Llama 3.3 70B Q4 and Gemma 4 E2B Q4. Give all writers the source expression and its original public example. Draw each direct answer once, with seed 37 for Qwen and 113 for the independent peers. Use temperature 0.35, 4,096 context tokens and up to 256 output tokens. Verify all submitted filters with an isolated native jq process. A Qwen anchor failing any public check qualifies for a fresh blind Qwen repeat and three feedback repairs, one per family, all at seed 113. Give every repairer identical messages containing the original draft, the first failing public input, the expected value from the source query and the observed result or error. Each request sees only the public examples designated for its expression. Some input documents are public for a different expression.

Use the shipped public-check cascade to compare stopping on the first example against using all four exposed checks. Compare checked blind and feedback fallbacks with the same-model control at matched dispatch. Charge every requested leg, including capped, unavailable and rejected answers. Report standalone baselines, held and full solves, false public passes, paired gains/losses, number of calls, tokens and summed model-call time excluding jq verification. Actual provider API spend is zero. This is a functional migration benchmark with one draw per treatment, measured on historical source expressions. It does not estimate hosted prices.

## Outcomes

A solve requires all four public cases and every held case for that expression. Each reporting split contains 21 distinct queries. The seven populated categories contributed six each; no boolean expression met the preregistered coverage rule. Across the 42 queries there are 332 held cases. Fifty-one held cases across 31 queries share an input with the public panel of a different expression. Forty-one cross the reporting split. The holdout is per query.

| Four-example policy | A full | B full | All held | All full | Calls | Summed model-call seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen alone | 1 | 0 | 1 | 1 | 42 | 51.4 |
| Llama alone | 2 | 1 | 3 | 3 | 42 | 108.7 |
| Gemma alone | 1 | 1 | 2 | 2 | 42 | 7.3 |
| Qwen → blind Qwen | 1 | 0 | 1 | 1 | 80 | 82.3 |
| Qwen → blind Llama | 2 | 1 | 3 | 3 | 80 | 153.0 |
| Qwen → blind Gemma | 2 | 1 | 3 | 3 | 80 | 58.4 |
| Qwen → Qwen with feedback | 1 | 1 | 3 | 2 | 80 | 111.4 |
| Qwen → Llama with feedback | 2 | 1 | 3 | 3 | 80 | 311.7 |
| Qwen → Gemma with feedback | 1 | 0 | 1 | 1 | 80 | 62.9 |

Testing the original example alone left 14 held failures among 15 passing anchors. Four examples left three among four. All 11 newly exposed failures also failed a held case. The additional dispatches recovered one full solve with Qwen feedback and zero with Llama feedback. At 80 calls the Qwen and Llama feedback routes respectively solved two and three full suites, sharing one solve. Llama alone already solved three in 42 calls. Gemma as a blind alternate also brought the Qwen route to three. All 278 actual generations were sealed. Model-call seconds include model loading during grouped sampling and exclude jq verification.

### Does Markdown extraction explain the low score?

After looking at responses, we registered a secondary replay of complete single-line code spans. We stripped exactly one enclosing pair of backticks and selected that interpretation only when it gained a public pass and preserved every prior pass. Twenty Qwen, eight Llama and five Gemma direct answers had that shape. Fourteen, four and one respectively gained a public pass. Qwen direct rose from one full solve to two. Llama stayed at three and Gemma at two. The corrected blind routes needed 75 calls. Qwen → Qwen solved two, Qwen → Llama and Qwen → Gemma solved three. The backticks cost five extra calls in the original pipeline. They explain little of the held shortfall. For instance, a slice projection retained three nulls where the source returned an empty array, and a missing object field produced an execution error where the source returned null. The correction used the same answers and did not replay feedback to a modified draft.

## Use a checked translation

The [reusable compiler comparison](reusable-compiler.md) and [counterexample repair](compiler-edit.md) supply a local caller for an existing JMESPath query. Provide a JSON array containing representative input documents in `examples.json`. The caller runs the frozen compilers in the pinned offline Python container and executes their filters with jq 1.8.2. It prints a filter only if its output matches the source query on every supplied document. A failed check returns a nonzero exit status when every candidate fails. Success covers the supplied examples. Running the caller requires jmespath.py 1.1.0, the pinned arm64 Python image and the cached jq binary from the native benchmark. The default uses no model weights or API credentials. Add `--stress` to check deterministic variations of the first example. Add `--local-fallback` to call the pinned Qwen3-Coder-Next on the local Ollama endpoint once if every compiled filter fails. That model receives the query, its syntax tree and only the first public example. The caller verifies its answer on the full check set.

```sh
printf '%s\n' '[{"images":[{"ok":true,"name":"front"}]},{"images":[]},{},{"images":[{"ok":true}]}]' > examples.json
python3 -B migrate.py "$cache" 'images[?ok].name' --examples examples.json > images.jq
jq -f images.jq other-input.json
```

Use `--lookup-first` to try a deterministic jq filter for a field or a dotted field chain before invoking the bundled compilers. It checks every supplied document, preserves false values, and returns null when an intermediate value is missing or has the wrong type. Combine it with `--stress` to check generated variations and `--local-fallback` to call the local writer if all candidates fail.

Use `--projection-first` for one-level array projections between field paths, such as `items[].health.status`. Both lookup flags can be used together.

The [larger SDK migration experiment](sdk-transfer.md) compares the checked caller, field lookup and a matched direct writer across service-disjoint cohorts. The [projection experiment](sdk-projection-templates.md) compares direct and repaired large-model templates with the checked lookup.

## Reproduce

The public grades contain the request and answer digests, stop reason, usage and per-case verdicts. They omit completion text. Node can replay routing entirely from these observations. Native regrading uses jmespath.py 1.1.0, the arm64 jq 1.8.2 release and the pinned arm64 Python container in `grade.py`. The local model journals are required for native replay. A new collection is a new experiment; even the same model and seed may yield different bytes.

```sh
node score.mjs | cmp - results.json
node format-sensitivity.mjs | cmp - span-results.json
python3 -B inputs.py "$cache"                   # verify each cached artifact
python3 -B draws.py "$cache"                    # replay 126 direct receipts
python3 -B grade.py public "$cache" | cmp - public-observations.json
python3 -B grade.py retries "$cache"            # replay the sealed continuations
python3 -B grade.py grade "$cache" | cmp - grades.json
python3 -B format_sensitivity.py "$cache" | cmp - span-observations.json
```

For a new collection, use a separate cache and a writable checkout. Redirect the new public observations into that checkout’s fixture directory before starting retries. The `--fetch` flag on `inputs.py` fetches only missing pinned sources. The `--acquire` flag on `draws.py` and `grade.py retries` enables calls to the pinned local weights. Freeze that run’s public-observations file before collecting retries. The grader checks the frozen public feedback against the replayed Qwen answer on every run. Native evaluation uses the reference source query for each expected value. The model sees only its designated public data for that expression.
