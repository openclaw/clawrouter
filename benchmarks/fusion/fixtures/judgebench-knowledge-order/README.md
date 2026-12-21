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

## Keep the original strength of a preference

Arena-Hard asks the judge to distinguish a slight preference from a strong one. Its published binary decision collapses both. We recovered the original bracketed marker with the publisher's parser, checking it against every binary decision. The caller helper accepts an explicit strength in a one-field JSON response. The replay translates the archived marker into that contract. [Producer implementation](https://github.com/ScalerLab/JudgeBench/blob/e2c52c284e735e139b3daa61c206ee208f36c461/utils/judges.py#L38-L74)

Keep a strong Claude preference immediately. On a slight preference or tie, consult a second reviewer with the candidates exchanged. A strong second preference can replace a slight first preference; a tie in the first read can be resolved by any decisive second preference. Otherwise keep the first. Compare with Claude rereading in the same second slot. Both methods see the same cases on the same call schedule. Reversed means that the primary starts with the archive's original candidate B in the first position.

| Primary presentation and second reviewer | Initial (110) | Further subjects (44) | Judgments consulted |
| --- | ---: | ---: | ---: |
| Reversed, Claude alone | 70 | 31 | 154 |
| Reversed, Claude rereads | 70 | 32 | 239 |
| Reversed, GPT-4o peer | 73 | 33 | 239 |
| Reversed, Llama 3.1 70B peer | 71 | 34 | 239 |
| Original, Claude alone | 61 | 26 | 154 |
| Original, Claude rereads | 64 | 27 | 236 |
| Original, GPT-4o peer | 64 | 29 | 236 |
| Original, Llama 3.1 70B peer | 62 | 28 | 236 |

In reversed order the GPT peer rescued 13 and lost nine relative to Claude rereading; the 70B peer rescued ten and lost seven. The same 85 cases triggered a second judgment for each choice of peer. The 70B reviewer alone scored 85/154 in original and 81/154 in reversed order. As a peer it added three correct decisions over the same-call control. In original order it finished one below that control. Choosing initial order uniformly gives the GPT peer an expected 99.5/154, the 70B peer 97.5/154 and Claude rereading 96.5/154 (averages of two observed presentations).

The strength rule and the primary orientation were fixed after the binary study, before inspecting the ordinal outcomes. Both sets of tasks had already been examined. The Llama reviewer was specified before inspecting either of its result files. This checks transfer to a previously unused peer on the same tasks. It does not supply an independent task holdout, a current-model comparison or an inference-cost estimate. The archive may use multiple generations to obtain one judgment.

To reproduce, add the two pinned objects in `llama-manifest.json` to the six above and run the same helper-backed replay:

```sh
node replay.mjs /path/to/JudgeBench initial strength
node replay.mjs /path/to/JudgeBench confirmation strength
```

## Prospectively assigned presentations on 44 unseen pairs

The strength rule was fixed before reading the health and physics judgments. We used all 11 pairs for each subject and response author. All 39 distinct normalized questions are absent from the 133 previously scored questions. These are new tasks from the same public release. A fixed, outcome-blind assignment showed the original first candidate on 20 rows and the second candidate on 24. Each comparison used the same assignment.

| Policy | Health / 22 | Physics / 22 | Total / 44 | Judgments | Wins / losses vs Claude reread |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single Claude | 14 | 17 | 31 | 44 | 1 / 0 |
| Single GPT-4o | 17 | 16 | 33 | 44 | 6 / 3 |
| Single Llama 3.1 70B | 16 | 16 | 32 | 44 | 6 / 4 |
| Claude reread | 13 | 17 | 30 | 63 | 0 / 0 |
| Claude with GPT-4o | 14 | 17 | 31 | 63 | 2 / 1 |
| Claude with Llama 3.1 70B | 16 | 17 | 33 | 63 | 3 / 0 |

The 70B peer recovered two cases over Claude alone and three over its matched reread. Single GPT-4o matched the 70B panel under the assigned schedule. Looking across fixed presentations after scoring, reversed GPT-4o was the best one-call option at 35/44. One primary judgment explicitly abstained. Every consulted response was available. All three two-slot arms triggered a second judgment on the same 19 rows. There are no observed token or billing records.

A paired 10,000-draw question-cluster bootstrap put the 95% interval for improvement over Claude rereading at 0 to +15.0 percentage points for Llama and −6.7 to +13.3 for GPT. This is a small transfer set. Run `node seeded-holdout.mjs /path/to/JudgeBench` for per-arm coverage, paired wins and losses, single-model controls in both orders and the frozen assignment digest. The script verifies the schedule and question separation before opening the judge files; the seed and stratification are fixed in source.
