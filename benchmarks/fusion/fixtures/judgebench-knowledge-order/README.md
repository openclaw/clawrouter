# Does a second model resolve presentation-order disagreements?

We asked whether an archived GPT-4o judgment could resolve cases where Claude 3.5 Sonnet changed its choice when the two answers traded places. The panel scored 68/110 on the initial knowledge pairs and 30/44 on two further subjects. A single Claude judgment on the reversed presentation scored 70/110 and 31/44 respectively. Order alone changes the deployment conclusion.

| Selector | Initial (110) | Confirmation (44) | Judgments, initial / confirmation |
| --- | ---: | ---: | ---: |
| Always choose original A | 60 | 26 | 0 / 0 |
| GPT-4o, original | 61 | 28 | 110 / 44 |
| Claude, original | 61 | 26 | 110 / 44 |
| GPT-4o, reversed | 57 | 29 | 110 / 44 |
| Claude, reversed | 70 | 31 | 110 / 44 |
| GPT-4o both orders, published scoring | 49 | 26 | 220 / 88 |
| Claude both orders, published scoring | 50 | 24 | 220 / 88 |
| GPT-4o both orders, prefer original on conflict | 63 | 29 | 220 / 88 |
| Claude both orders, prefer original on conflict | 62 | 26 | 220 / 88 |
| GPT-4o original plus Claude reversed, published scoring | 49 | 24 | 220 / 88 |
| GPT-4o first, Claude settles conflicts | 62 | 30 | 245 / 95 |
| Claude first, GPT-4o settles conflicts | 68 | 30 | 254 / 98 |
| Claude first, start in reversed order | 68 | 31 | 254 / 98 |

With Claude first in original order, the panel rescued 13 and lost six against original Claude on the initial pairs. Against reversed Claude it rescued eight and lost ten. On confirmation it rescued four and lost zero against original Claude, or rescued three and lost four against reversed Claude. Choosing either initial orientation with equal probability gives mean scores of 68 vs 65.5 on the initial pairs and 30.5 vs 28.5 on confirmation for the panel and a single Claude read. These are paired orientation averages, not new trials. Consulting GPT-4o costs an extra archived judgment on 34/110 and 10/44 pairs after both primary reads.

## Cohorts and controls

The frozen initial set contains all business, economics, history, philosophy and psychology pairs in both response-author archives. Each author contributes 55 pairs; 14 questions overlap, leaving 96 questions. Both model-role orders were specified. The GPT-first rule was primary; Claude-first was its sensitivity check. After finding the reversed single-Claude baseline on the initial set, we froze a confirmation on law and other, preserving the roles, rules and baselines. Each author contributes 22 confirmation pairs, spanning 37 distinct questions. Results are descriptive, and the effects differ by response author.

The archive contains ordered judgments from the Arena-Hard prompts for GPT-4o (May 2024) and Claude 3.5 Sonnet (June 2024). Each judge saw the same two answers twice with positions exchanged. The publisher credits a pair when decisive votes favor the gold answer, including a single decisive vote and a tie. Opposite decisive votes cancel. The primary-preserving control instead retains the first decisive vote on a conflict.

The panel maps each saved pick back to the original candidate identity. If the two primary reads conflict or both abstain, it consults the peer in the initial order. An explicit peer tie retains the first primary vote, if present. The replay passes opaque choices and the saved decisions through the actual caller helper; it uses no model endpoint. A null judge record and an explicit tie have different meanings: only explicit ties can model an insufficient decision. All judgments in these cohorts are present. The archive supplies neither identical-prompt reruns nor live tool-action outcomes. Different prompts, checkpoints and tasks need their own qualification.

## Reproduce

Use the six objects in the manifest from the [pinned JudgeBench archive](https://github.com/ScalerLab/JudgeBench/tree/e2c52c284e735e139b3daa61c206ee208f36c461) with their original directory layout. From this directory run:

```sh
node replay.mjs /path/to/JudgeBench initial
node replay.mjs /path/to/JudgeBench confirmation
```

The replay verifies Git blob IDs, byte sizes, case identity, candidate texts and both recorded presentations. Its JSON reports results by response author, including abstentions, costs in judgments consulted and paired wins and losses against single-model controls. [Publisher scoring](https://github.com/ScalerLab/JudgeBench/blob/e2c52c284e735e139b3daa61c206ee208f36c461/utils/metrics.py)
