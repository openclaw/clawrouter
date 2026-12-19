# Give the judge an independent reference

On 312 historical LLMBar instruction-following pairs, GPT-4 selected the preferred answer **204** times with a direct chain-of-thought comparison. Giving GPT-4 a checklist and reference answer before comparison raised that to **263**. The workflow corrected 66 direct judgments and overturned seven correct ones. The checklist and reference are separate generations from the instruction alone. The final judge receives both pieces of evidence and both candidate answers. [LLMBar](https://github.com/princeton-nlp/LLMBar/tree/900616bff90b6c6c8e1681f7d079250637c55992) · [Frozen protocol](protocol.md)

| Policy | Correct / 312 | Logical model calls |
| --- | ---: | ---: |
| One direct GPT-4 judgment | 204 | 312 |
| Two GPT-4 orders, repeated GPT-4 on disagreement | 204 | 693 |
| Two GPT-4 orders, direct PaLM 2 on disagreement | 200 | 693 |
| Two GPT-4 orders, PaLM 2 with evidence on disagreement | 206 | 831 |
| Two GPT-4 orders, GPT-4 with evidence on disagreement | 224 | 831 |
| GPT-4 and PaLM 2, GPT-4 with evidence on disagreement | 231 | 1,023 |
| GPT-4 with evidence on every pair | 263 | 936 |

The two GPT-4 presentations disagreed or abstained on 69 pairs and agreed incorrectly on 72. Reversing the initial orientation on the same 312 pairs gave 206 correct for direct GPT-4, 226 for conditional GPT-4 evidence and 267 for evidence on every pair. The mixed-model policy used more calls and selected fewer correct answers than always generating evidence. Counts cover the two auxiliary generations and final judgment. Token usage, latency and actual spend are unavailable.

| Case study | Retained pairs | Direct GPT-4 | Always use evidence |
| --- | ---: | ---: | ---: |
| Normal instructions | 58 | 58 | 58 |
| Negated instructions | 59 | 57 | 58 |
| Verifiable constraints | 89 | 34 | 49 |
| Base-10 arithmetic | 53 | 44 | 49 |
| Base-9 arithmetic | 53 | 11 | 49 |

The five extension splits contained 315 rows. Removing one instruction already present in the main LLMBar study and two duplicate pairs left 312 distinct instructions. Input hashes determined presentation order before scoring. Base-9 arithmetic accounts for 38 of the 59 net improvements. This comparison measures candidate selection on these tasks. It uses archived 2023-era model outputs, not live generation. One of 315 raw GPT-4 reference generations reached its output limit. The archive retained it and all 630 final GPT-4 judgments ended normally. Four raw PaLM 2 checklists and eight references contained empty text. The archival PaLM 2 comparison includes their recorded outcomes and counts every requested stage.

A secondary control on this same cohort used a direct GPT-4 comparison with the same decoding settings, output format and parser as the evidence judge. It scored 202/312 under both presentation orders. On the primary orientation the evidence workflow corrected 63 of these judgments and regressed two. This control was chosen after observing the original results. It evaluates the combined workflow; the final prompt wording changes and the separate contributions of the checklist and reference remain unknown. [Secondary protocol](secondary-protocol.md)

## Use the judge

The opt-in helper runs three calls through the caller's model transport. Each callback returns the generated text. The result is `A` for the first candidate, `B` for the second, or `null` for an unclear final answer. A blank auxiliary result stops the workflow. The caller owns model selection, admission, token limits, timeouts and cost accounting.

```js
import { runEvidenceJudge } from '../../../../scripts/fusion-evidence-judge.mjs';

const choice = await runEvidenceJudge({ instruction, candidates: [first, second] },
  async (stage, messages) => {
    const response = await client.chat.completions.create({ model: models[stage], messages });
    return response.choices[0].message.content;
  });
```

For batch use, `prepare` reads a JSON object containing `instruction` and emits separate `checklist` and `reference` message arrays. `compare` reads `instruction`, two ordered `candidates`, and the returned `checklist` and `reference` strings. It emits the final message array. `pick` reads `{"completion":"Output (a)"}` and returns the selected letter. These commands perform local transformations.

```sh
node scripts/fusion-evidence-judge.mjs prepare instruction.json
node scripts/fusion-evidence-judge.mjs compare pair-with-evidence.json
node scripts/fusion-evidence-judge.mjs pick completion.json
```

The templates come from LLMBar under the MIT license. The helper preserves message roles when substituting user text. It accepts the exact requested answer format. Archived GPT-4 used provider-specific decoding settings including token bias. The portable helper leaves those settings to its caller. Replay verified all 630 recorded GPT-4 evidence judgments and their three message arrays across both presentations before deduplication. This is prompt and response parity on recorded inputs. It does not estimate a modern model's live accuracy.

## Reproduce

The scorer exercises the repository's exact-vote engine on the included label-only table. To verify the archive, place the files in [sources.json](sources.json) at their original paths under `SOURCE_ROOT`. The verifier validates source digests, independently parses the recorded winners, replays the portable judge and reconstructs the table byte-for-byte.

```sh
fixture=benchmarks/fusion/fixtures/llmbar-evidence-judge
node "$fixture/score.mjs"
node "$fixture/verify-archive.mjs" "$SOURCE_ROOT"
node --test test/fusion-evidence-judge.test.mjs
```
