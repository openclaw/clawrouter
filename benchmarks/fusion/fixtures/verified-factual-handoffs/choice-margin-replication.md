# Route a fixed budget without fitting a policy

The local batch resolver can prioritize invalid Qwen choices, then valid choices without an aligned score, then the smallest observed margin between candidate labels. The quota applies to one supplied batch. The experiment uses batches of 24 with six dense slots each. The fitted policy remains available through the same CLI.

```sh
python3 -B resolve_margin_batch.py acquire packets.json margin.jsonl --quota 6 --margin-only
```

## Quality after calibration

The original 96 development passages supplied the fitted policy. The three panels below use distinct ambiguous names and exclude development. The first 96 passages were previously unused. The two 48-passage panels had previously been studied for other entity strategies. Before collecting their Qwen scores, we fixed six dense slots in each consecutive batch of 24 and kept the original retrieval and reader prompts. Qwen returned the same choice with and without token scores on all 96 repeated passages.

| Panel | Qwen | Depth / six | Fitted / six | Margin / six | Original handoff | Direct adaptive Llama |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fresh transfer (96) | 63 | 71 | 72 | 73 | 73 | 76 |
| Earlier critique (48) | 30 | 34 | 38 | 38 | 37 | 38 |
| Earlier serving (48) | 30 | 37 | 37 | 36 | 37 | 41 |
| All post-fit (192) | 123 | 142 | 147 | 147 | 147 | 155 |

Across all 192 passages, margin-only corrected 7 retrieval-depth errors and spoiled 2 correct links at the same dense budget (paired sign test over names p=0.289). It tied fitted gain in total correct, with different decisions on individual passages. The serving panel favored retrieval depth by one answer.

The margin-only and original handoff each produced 147 correct links. Reducing dense reads from 92 to 48 corrected 3 prior misses and introduced 3 misses. Both policies used 192 Qwen reads. A direct adaptive-width Llama read was correct on 155 passages and needed 192 total calls. Margin-only required 240 total calls.

Pre-reserving slots for lexical widening scored 141/192. Its lower sparse-read count came at a quality cost relative to the fitted and margin-only routes. The existing CLI continues to offer the direct lexical-width reader.

## Which direct misses can another reader fix?

After the quality run, we classified all 37 misses of direct adaptive-width Llama using the archived answers and the label map from the actual prompt. A narrow Qwen or Llama read supplied the correct entity for seven misses. For 15 others, the correct entity appeared on the direct menu and every reader missed it. For the remaining 15, the direct menu omitted the correct entity and neither narrow reader returned it. Even an oracle choosing among these three observed answers would recover only the first group. The other two groups motivate separate tests of better disambiguating evidence and candidate generation.

SelectED studies uncertainty-triggered entity refinement on ZELDA. AELC also changes how candidate entities are retrieved. The three-way diagnostic is retrospective and uses gold labels. [SelectED](https://aclanthology.org/2026.uncertainlp-main.9/) · [AELC](https://aclanthology.org/2025.findings-emnlp.231/)

### Which wrong entities did the direct reader choose?

The 192 post-fit passages include 96 Top and 96 Shadow mentions. For each direct Llama miss, reconstruct the actual 8- or 12-entity request and decode its sealed answer. For a valid wrong choice with the correct entity on the menu, compare its archived popularity score with the correct entity's score. The uniform reference chooses among the *wrong* entities on each of those same menus. Sum their individual probabilities of outranking the correct entity.

| Passages | Direct misses | Gold absent | Valid on-menu misses | Higher popularity | Same | Lower | Uniform expected higher |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Top (96) | 8 | 3 | 5 | 3 | 0 | 2 | 1.38 |
| Shadow (96) | 29 | 12 | 17 | 13 | 0 | 4 | 7.57 |
| All (192) | 37 | 15 | 22 | 16 | 0 | 6 | 8.95 |

This distinguishes missing candidates from a reader choosing an entity with a higher archived in-link score despite seeing the correct candidate. The archive uses capped, log-scaled DBpedia in-link counts as its popularity score. Semantic fit can correlate with that score. The table establishes an association within errors. A practical next test would give one reader more context about candidate roles, preserving a second reader's name-based evidence. A recent study examines the distinct contributions of prior knowledge and context in pointwise entity rerankers. [How Does Context Reach the Decision?](https://arxiv.org/abs/2612.18440)

Run `python3 -B reader_popularity.py /path/to/source-cache` with the same sealed inputs as the replication. It makes zero model calls. [Per-panel counts and exact uniform expectations](reader-popularity-results.json)

## What the token counts buy

| Across 192 passages | Qwen input / output | Llama input / output | All tokens |
| --- | ---: | ---: | ---: |
| Margin / six | 41,325 / 1,570 | 9,938 / 336 | 53,169 |
| Original handoff | 41,325 / 1,570 | 19,623 / 644 | 63,162 |
| Direct adaptive Llama | 0 / 0 | 42,482 / 1,344 | 43,826 |

Under one flat per-token rate per model, the margin route costs less than direct Llama if a Llama token costs more than 1.278 times a Qwen token. For separate input and output prices, multiply the four columns by their applicable rates. These are workload break-even calculations. The measurements used already installed local models and incurred no API charges.

## Measured six-slot completion

After fixing the quality comparison, we timed the raw-margin caller and direct adaptive-width Llama on the two earlier panels. Each of the four 24-passage batches ran both CLIs with new private journals. The study used an Apple M5 Max with 128 GiB memory and no warm-up. Position was balanced across blocks. This measures completion of a whole batch.

| Batch | Order | Margin (s) | Direct (s) | Margin correct | Direct correct |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | direct, margin | 40.95 | 70.25 | 19 | 19 |
| 2 | margin, direct | 41.39 | 62.33 | 19 | 19 |
| 3 | margin, direct | 45.53 | 67.89 | 18 | 20 |
| 4 | direct, margin | 49.71 | 77.52 | 18 | 21 |

Aggregate time was 177.59 seconds for margin-only and 278.00 seconds for direct Llama. Margin-only finished first in all four blocks and scored 74/96. Direct Llama scored 79/96. Both runs reproduced all 96 archived answers. Host load and checkpoint residency affect these single-host batch timings.

## Reproduce

The replication requires the previously sealed calibration, fresh transfer, critique, quorum, serving and lexical-width sources plus the two pinned local model files for new acquisition. The private quality journal contains only the 96 supplementary annotated Qwen readings. Start a fresh campaign directory for independent timings.

```sh
python3 -B margin_replication.py replay /path/to/source-cache /path/to/choice-margin-replication-v1.jsonl --expect-sha256 f8086f4483a709efd9c4a261a260a95ade3f1f7af1c22b2d796b738bbaecbae6
python3 -B margin_trials.py replay /path/to/source-cache /path/to/choice-margin-tight-trials-v1 --tight-margin-only --expect-sha256 5d53b850ba7b4629fec473e38a9b06d41283cfca7eb40917954aa75be2349f28
```

[Packet shapes and CLI options](resolve-entity.md) · [Quality, token counts and paired comparisons](choice-margin-replication-results.json) · [Timed observations](choice-margin-tight-trials-results.json)
