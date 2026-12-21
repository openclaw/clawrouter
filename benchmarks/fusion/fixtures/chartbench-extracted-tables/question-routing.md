# Can the question identify a better chart reader?

A question-only route chose between GPT-4o and Qwen2.5-VL-72B-Instruct and answered **1,352 of 1,680** binary ChartBench questions correctly. It made one model call per question. Fixed Qwen scored 1,340. Allowing the route to choose the table-assisted panel also scored 1,340 and increased model calls. The 12-answer gain for routing between single models had a paired 95% image-bootstrap interval of −0.60 to +1.96 percentage points. It disappeared with the archive's last GPT occurrence.

| Held-family evaluation | Questions | Fixed Qwen | Choose a single model | Allow image-only tiebreak panel | Allow table-assisted tiebreak panel |
| --- | ---: | ---: | ---: | ---: | ---: |
| First GPT occurrence | 1,680 | 1,340 | **1,352** | 1,342 | 1,340 |
| Also exclude identical normalized calibration questions | 1,680 | 1,340 | **1,356** | 1,350 | 1,354 |
| Last GPT occurrence | 1,680 | 1,340 | 1,340 | 1,339 | **1,342** |
| Drop repeated GPT IDs before calibration and testing | 1,152 | **935** | 927 | 920 | 925 |

The first single route selected Qwen 961 times and GPT 719 times. It rescued 76 Qwen misses and introduced 64 errors. Allowing the assisted panel retained both polarities on 555/840 records versus 564 for single routing. It picked the panel 722 times; 161 disagreements required the smaller vision reader, reusing tables from 101 images. Overall this route would spend 1,053 GPT calls, 1,349 Qwen calls, 161 LLaVA answers and 101 table extractions. Shuffling which arm got each question within a held family preserved the number of arm selections and averaged 1,332.81 correct across 200 permutations (central order statistics 1,318–1,348). Individual tiebreak calls can change under permutation.

## How the choice is made

We specified the routing experiment after inspecting the fixed model and panel results by task. This is a cross-fitted exploration of nine held-out chart families on synthetic questions. Separate folds exclude every image of the held family from model selection. The selector sees question wording only. Neither the task label, chart type, other polarity, candidate answers nor target enters the routing features. The chart family defines the holdout.

Lowercase Unicode word tokens and adjacent word pairs represent each question, with numeric literals masked. Each calibration image contributes the outcomes for its most similar questions, averaging tied questions within the image. We take the 20 closest positive-Jaccard images and split the last place proportionally across tied images. Ten pseudo-images at the overall training accuracy of each arm shrink the neighborhood estimates. Ties prefer Qwen, then GPT, then the panel. The neutral question control removes each calibration question if its normalized word sequence occurs in the held family. All routes are rescored on the same eligible records within each condition. This experiment does not validate a deployment policy on naturally phrased chart questions.

Reproduce with the same five already cached files as the [fixed-candidate benchmark](README.md). The script uses Python's standard library and makes no model calls.

```sh
python3 -B routing.py /path/to/chartbench-cache
python3 -B -m unittest test_routing
```
