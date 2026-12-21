# Can an executed method trace improve a second repair attempt?

The [D3 counterexample study](https://github.com/openclaw/clawrouter/pull/2401) found six revisions that saw the expected and actual values but repeated the original failures. This prospective transfer uses two different historical CPython bugs, [a trailing space before long words](https://github.com/python/cpython/commit/b1bc743d3668847be3aca2ece1117082bbdd3753) and [matching-block types after a cache hit](https://github.com/python/cpython/commit/fabefc3c5b9e174e4eef2cb351a6ed8c81d721b0). Both are Python standard-library methods with public historical source, so training exposure is possible. The target method is identified for every writer. The experiment tests variation within a known repair site.

## Registered comparison

Use only the two existing pinned local Q4_K_M models, Llama 3.3 70B and Qwen3-Coder-Next (80B total). For each issue give both families the original method, caller, brief, and the same two public inputs with expected and observed outputs. Acquire a deterministic first draft at temperature 0 and seed 37. Acquire two independent second drafts at temperature 0.35 and seed 113. One reuses the exact first prompt. The other adds the actual line events and changing local values from the **original**, run on the failing public example only. Both get 8,192 context and 1,536 output tokens. All twelve calls are registered before model execution. A capped, malformed or missing implementation is unavailable. No model downloads or paid inference.

Capture the first 14 and last six events of the method, with bounded previews of scalars and collections. Line numbers are relative to its definition. The trace includes accessible object attributes directly named in the target method. Assert that the traced public return or exception equals the uninstrumented result. Neither upstream test bodies, transfer inputs, corrected source nor held-out grades enter the writer requests. This design measures a trace plus its prompt-token cost. It does not match the extra tokens with irrelevant padding.

Insert each returned definition into the pinned **parent** module. Execute the original upstream unittest bodies from textwrap's WrapTestCase and LongWordTestCase and difflib's TestWithAscii, TestAutojunk and TestSFbugs inside the existing digest-pinned, network-isolated Python container. Keep module state isolated between cases. Grade against the corrected module on 216 new wrapping cases and 40 new matching cases, with lists, duplicates, empties, indexing, autojunk-sized sequences and cache invalidation. Transfer inputs differ from the two public cases. A complete repair must pass both public inputs, every upstream group and every transfer input. Preserve the unchanged and upstream-fixed control grades.

Replay the shipped public-check cascade beginning with the parent. A strict increase in passing public IDs without losing any previous pass can replace the incumbent. Stop on full public success. Run all combinations of first family, second family and second view, plus both ungated and guarded first writers. Report second-draw trace vs plain quality before selection, candidate-pair coverage, actual delivered solves and logical costs for every policy. Distinguish a mixed rescue relative to its matched same-family retry from superiority to both same-family retries and the best direct model. Two tasks from one project limit generalization.

The [trace-based repair study](https://aclanthology.org/2025.knowledgenlp-1.17/) evaluates providing execution traces to code repair models. Our comparison holds the method, model identity, seed, temperature and generation allowance fixed across the two second draws. The compact trace is executable evidence of which lines actually ran.

## Source controls

The pinned fixed implementations pass all 40 selected upstream groups. The original wrap method fails two groups and passes 183/216 transfer inputs. The original matching method fails the cache regression group and passes 10/40 transfer inputs. The grading suite uses the exact upstream method bodies in the selected test classes with the module under test bound to the historical source.


### Secondary comparison registered before grading

Replay the same responses with one additional public contract per issue. On "tea  abcdefghijklmnop" at width five, check whitespace retention, unbroken long words and trimming across the corresponding textwrap options. For difflib compare cold and warm named match fields before and after changing the first sequence, then check indicated slices and the terminal sentinel. See `contract_checks.py` for the exact fixed inputs and assertions. Compare available repairs and selected repairs under two versus three named checks. This secondary selector intervention starts after acquisition began and before inspecting the submissions or grades. Report its results separately from the registered trace comparison.

## Results on the two methods

The public gate selected a complete repair exactly when one of the dispatched drafts passed both examples. The extra contract rejected both original bugs and accepted both upstream fixes. It changed zero of 20 task/policy decisions.

| Writer sequence | Complete repairs | Calls | Input + output tokens | Recorded model seconds |
| --- | ---: | ---: | ---: | ---: |
| Direct Llama | 1/2 | 2 | 2,247 | 83.0 |
| Direct Qwen | 0/2 | 2 | 2,443 | 8.8 |
| Llama → plain Llama | 2/2 | 3 | 2,989 | 113.7 |
| Llama → plain Qwen | 1/2 | 3 | 3,278 | 88.4 |
| Qwen → plain Qwen | 0/2 | 4 | 4,970 | 18.6 |
| Qwen → trace Qwen | 1/2 | 4 | 5,676 | 27.0 |
| Qwen → plain Llama | 1/2 | 4 | 4,676 | 93.7 |
| Qwen → trace Llama | 1/2 | 4 | 5,455 | 108.7 |

On the difflib second draw, the plain Qwen response passed 7/8 upstream groups and 10/40 transfer cases. Adding the actual cache trace raised those to 8/8 and 40/40. Llama also solved difflib with the trace and missed it on the plain second draw. Its first draft already solved the issue. On textwrap the direction reversed for Llama. Its plain resample reached 32/32 upstream and 216/216 transfer, while the trace draw reached 30/32 and 183/216. Qwen missed textwrap in every view. Both mixed Qwen-first sequences gained one repair over plain Qwen repeats. The matched plain and trace mixed sequences solved different issues. The best same-family policy delivered both repairs.

All twelve recorded responses terminated normally and yielded usable definitions. Acquisition consumed 11,964 prompt and 3,731 output tokens. Elapsed times sum provider-reported local request durations across the calls a policy would dispatch. Model loading, batching order, and native tokenization affect those figures. See `scores.json` for all ten policies, including Llama-first trace alternatives, task-level edits, missed group names, failed transfer indices and paired-check transitions. Each family/view uses a single seed per task. This sample cannot establish an average trace benefit or justify default escalation.

## Reproduce

From this directory, use an existing copy of the digest-pinned Python image used by the adjacent QuixBugs fixture, plus Python 3.10+ and Node.js. The panel fetches its eight small upstream files once and verifies their hashes. The grading command uses the published responses. Journal replay additionally requires the original local acquisition journal.

```sh
python3 -B panel.py "$cache" --fetch | diff - qualification.json
python3 -B grade_repairs.py "$cache" | diff - scores.json
python3 -B -m unittest -q test_library.py
python3 -B writers.py replay "$cache" | diff - responses.json
```
