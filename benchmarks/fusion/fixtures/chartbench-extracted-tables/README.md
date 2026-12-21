# Does extracting a table improve chart answers?

Adding a DePlot table to the same image improved the LLaVA v1.6 Vicuna 13B reader from **890 to 983 correct answers out of 1,680**. The 93-answer gain comprises 204 rescues and 111 regressions (+5.54 percentage points, paired 95% image-bootstrap interval +3.57 to +7.50). Both opposing questions for a record were correct on 220 of 840 records, up from 114. The intervention helped a smaller reader. The archive supplies GPT-4o and Qwen2.5-VL-72B only in the image-only condition.

| Model or panel | Questions correct / 1,680 | Both polarities correct / 840 |
| --- | ---: | ---: |
| LLaVA, image | 890 | 114 |
| LLaVA, image and extracted table | 983 | 220 |
| GPT-4o, image | 1,310 | 534 |
| Qwen2.5-VL-72B-Instruct, image | **1,340** | 543 |
| GPT + Qwen, LLaVA breaks disagreements | 1,322 | 546 |
| GPT + Qwen, table-assisted LLaVA breaks disagreements | 1,336 | **551** |

The two larger models required a tiebreak on 354 individual questions from 156 images. Using the table for the tiebreak changed 62 panel decisions, recovering 38 answers and losing 24. Against fixed Qwen the assisted panel lost four individual answers (interval −1.85 to +1.31 points) and gained eight fully correct pairs (−1.67 to +3.69 points). Each decision sees only its own question. Opposing questions are used together only for scoring.

The same vote can start with Qwen and table-assisted LLaVA, then ask GPT only when their explicit answers differ or either is missing. This order would request 819 GPT answers instead of 1,680, while asking LLaVA on all 1,680 questions. The table was identical across all questions about each image, so this order could reuse 210 image extractions; starting with the two larger models would require 156. These are reconstructed request counts. There are no comparable bills or timings.

## Where the comparison holds

The 1,050 organizer records cover 210 distinct synthetic chart images. Per image there are four paired binary tasks and one open question. We join by ID, verify the image, task fields, labels and exact original question in every released prompt, and require the assisted prompt to contain the extraction prefix. The original image goes to both LLaVA variants. They sample with temperature 0.2. The archive supplies no independent repeat control for LLaVA, shuffled table, or table-only arm. [Official mini tasks](https://github.com/DataArcTech/ChartBench/blob/548980b09984412b00971968169b7ff148947f09/test_mini.jsonl) · [Direct runner](https://github.com/DataArcTech/ChartBench/blob/548980b09984412b00971968169b7ff148947f09/Repos/OneChart/OneChart_code/llava16_chartbench.py) · [Assisted runner](https://github.com/DataArcTech/ChartBench/blob/548980b09984412b00971968169b7ff148947f09/Repos/OneChart/OneChart_code/deplot_chartbench.py)

The GPT file repeats 330 record IDs. The primary replay takes the first release occurrence. Using the last moves GPT from 1,310 to 1,304 and the assisted panel from 1,336 to 1,335. Dropping every repeated ID leaves 1,152 questions: GPT scores 911, Qwen 935 and the assisted panel 941. The two GPT occurrences differ in explicit polarity on 76 binary questions; their generation provenance is unknown. The strict parser requires a leading “yes” or “no”; missing counts as incorrect. The authors' alternative treats any answer containing “yes” as yes and all others as no. This gives Qwen three additional correct answers and leaves both LLaVA totals unchanged. Intervals resample whole images with replacement 2,000 times. [Published outputs](https://github.com/DataArcTech/ChartBench/tree/548980b09984412b00971968169b7ff148947f09/Result/raw) · [Official metrics](https://github.com/DataArcTech/ChartBench/blob/548980b09984412b00971968169b7ff148947f09/Stat/stat_all_metric.py)

Of the 210 open questions, 199 have a simple numeric gold answer. Requiring a stand-alone numeric prediction within 5% of the target gives LLaVA 19 correct, LLaVA with a table 64, Qwen 112 and GPT 55. GPT produced just 106 eligible literal responses; it frequently supplies units or introductory prose. This diagnostic measures output format as well as accuracy. It is distinct from the authors' model-assisted open-answer metric.

[Route by question wording](question-routing.md) measures single-model and optional-panel choices on held-out chart families. [Route after the frontier answers](answer-routing.md) measures whether their response pair identifies a worthwhile tiebreak.

## Reproduce

Use Python 3.10+ and a cache directory. The first command downloads five pinned JSONL files totaling under 3.5 MB and verifies their Git blob IDs. Omit `--fetch` for an offline replay. No model, image or scoring service is needed.

```sh
python3 -B replay.py /path/to/chartbench-cache --fetch
python3 -B -m unittest test_replay
```
