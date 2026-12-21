# A mixed panel on fresh visual tasks

Three readers selected from the earlier [record extraction experiment](README.md) beat all six individual readers on a distinct set of 130 questions. Choosing individual fields scored **73.29%**, choosing one reader’s record by peer agreement scored **73.63%**, and the strongest fixed reader, GPT-4o, scored **70.63%**. Both fusion policies used 348 archived responses. The strongest singleton used 130.

| Method | Mean field score per question | Responses requested |
| --- | ---: | ---: |
| Qwen2-VL 72B | 64.53% | 130 |
| GPT-4o 0513 | 70.63% | 130 |
| Claude 3.5 Sonnet 0620 | 68.69% | 130 |
| Gemini 1.5 Pro 002 | 64.53% | 130 |
| InternVL2 Llama3 76B | 46.03% | 130 |
| LLaVA OneVision 72B | 36.65% | 130 |
| Fill missing fields of the preferred reader | 65.21% | 134 |
| Per-field plurality | 73.29% | 348 |
| Whole-record agreement | 73.63% | 348 |

The model trio came from the ten earlier development tasks. Tie order (Qwen, GPT, Claude) came from their 40 calibration screenshots. The nine transfer tasks cover website ratings, game identification, weather counts and maps, landmark identification and comparison, newspaper layout, and shape counts by shape and by color. All six pinned checkpoints answered the same questions. No overlap with transfer evidence paths removed a calibration question. Scores use the same strict normalized scalar fields as the first experiment, across 516 target fields. Each question has equal weight.

## Where the gain came from

Compared with GPT, field fusion corrected 33 populated field values, recovered 3 missing values and spoiled 19 correct ones. Whole-record selection corrected 32 populated values, recovered 3 and spoiled 18. Restricting to the 126 questions where all three readers supplied every requested field leaves field/whole/GPT at 73.60%/74.04%/71.43%. Format recovery explains only part of the difference.

Field fusion beat/tied/lost to GPT on 23/92/15 questions. The mean lead remained positive when dropping any one task (+0.68 to +3.59 percentage points against the strongest remaining singleton). The 130 questions shared 155 distinct evidence image paths, forming 103 connected groups; the largest had 15 questions. The descriptive 95% paired bootstrap interval for the field gain over the observed best model was **−0.44 to +6.62 points**. It resamples image groups 5,000 times with a fixed seed. It conditions on the observed comparator and tasks, excludes shared worked examples from clustering, and cannot detect the same image under another path. Fourteen of 15 geographic questions produced a complete triple. Each matched at least one reader. All three readers abstained on the other question. Cross-field validity outside this sample still needs an application-specific check.

On 42 questions, both initial readers supplied the same normalized answer for every field. Whatever a third reader might say, it cannot change the plurality or displace the first reader as whole-record medoid. The replay checked both early exits against unconditional three-reader results. These counts measure avoided requests only. The archive supplies one generation per model, with no same-model three-attempt control or matched latency, tokens or spend. The three historical checkpoints and nine tasks limit transfer to current providers.

## Replay and reuse

```sh
python3 -B benchmarks/fusion/fixtures/mega-records/transfer.py CACHE
```

The `read_record(fields, readers, policy=...)` helper accepts three ordered, zero-argument callbacks returning parsed dictionaries. It calls readers as needed and returns the record, its zero-based source indices and the number of requests. Use `plurality` for independently usable fields, `whole` when combinations must come from one reader, and `fill` to keep earlier usable fields and request another record only when a field is absent. An explicit empty string is a value.
