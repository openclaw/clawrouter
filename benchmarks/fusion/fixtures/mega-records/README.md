# Combining independently readable fields on screenshots

On 100 reserved screenshots across ten tasks, combining fields from GPT-4o, Gemini 1.5 Pro and Claude 3.5 Sonnet scored **80.41%**, against **80.22%** for GPT-4o. The 72B–76B open-weight panel scored **79.91%**, against **80.00%** for Qwen2-VL. Both panels beat selecting the single response with the most agreement from its peers. Neither establishes a reliable advantage over a strong single reader at three times the response count.

| Panel | Fixed readers in roster order | Whole-response consensus | Field consensus | Perfect-field selection ceiling |
| --- | --- | ---: | ---: | ---: |
| API | GPT 80.22%, Gemini 61.00%, Claude 75.00% | 79.92% | 80.41% | 87.70% |
| Open | Qwen 80.00%, InternVL 68.91%, LLaVA 20.88% | 76.87% | 79.91% | 84.81% |

There were 1,020 target fields, including 976 populated ones. Mean score gives each screenshot equal weight. On populated fields alone, field fusion vs the strongest singleton scored 83.61% vs 83.20% (API), and 84.32% vs 84.43% (open). For perfect whole records the counts were 15 vs 14 (GPT) and 25 vs 27 (Qwen). Claude alone produced 20 perfect records. The primary metric and whole-record correctness reward different behavior.

API fusion won/tied/lost against GPT on 9/84/7 screenshots. Open fusion went 4/84/12 against Qwen. Removing one task at a time and recomputing the strongest single reader put both differences on either side of zero. Fused records differed from every individual reader's normalized record 12 and 11 times. The advantage over the whole-response agreement selector was 0.49 and 3.04 percentage points. One released sample per checkpoint precludes a matched three-call same-model control, token/cost estimates and claims about live accuracy.

## Run on the published model outputs

Use the six files from the [pinned MEGA-Bench release](https://github.com/TIGER-AI-Lab/MEGA-Bench/tree/90189587ec38576002bb3202c56975523b9df25c/megabench/results/paper_results_converted), preserving model directory names under CACHE. The [numeric input loader](../mega-chart-transfer/numeric_inputs.py) supports fetching missing files. The replay verifies each blob, joins identical questions and images, and emits aggregate metrics only.

```sh
python3 -B benchmarks/fusion/fixtures/mega-records/evaluate.py CACHE
python3 -B -m unittest discover -s benchmarks/fusion/fixtures/mega-records
```

The sample includes all nine Core task names ending in `info_parsing` plus hotel booking confirmation parsing. Each contributes four calibration and ten subsequent held screenshots. No calibration image path appeared in the held set. The 100 distinct held image paths could still include visually similar scenes. Preference for ties comes from a single reader order fitted on calibration across all tasks. No task score, image path or target enters the combiner.

The parser accepts final JSON or Python dictionary answers, abstains on malformed records, and ignores non-scalar fields. Case-folded NFC text, collapsed whitespace and string representations of finite numbers are compared exactly. Punctuation and units matter. This application metric differs from MEGA-Bench's task-specific native grading. Empty strings vote and can match an explicitly blank target. Missing fields never vote or receive credit. Five held Claude records and three held Qwen records yielded no usable fields. The result includes the effects of answer formatting.

## Use the combiner on your records

Pass the schema and candidate objects in descending tie preference. The result retains original field values and gives a zero-based source index for each selected field. If every reader abstains on a field, the output omits it. Apply this to fields that can be chosen independently. Applications that require a consistent tuple need a separate whole-record check.

```sh
echo '{"fields":["title","year"],"records":[{"title":"Arrival","year":2015},{"title":"Arrival","year":2016},{"year":2016}]}' |
  python3 -B benchmarks/fusion/fixtures/mega-records/consensus.py
```

The [mixed-panel transfer](transfer.md) applies the strongest development readers to nine additional tasks and separates value corrections from missing-field recovery.

For a preferred incumbent, the optional `read_record(..., policy="corroborated")` replaces its record only when both other readers agree on every requested field. Missing fields cannot corroborate a change. The [matched service-trial study](../tau2-service-trials/README.md) applies this rule to complete proposed action sequences.
