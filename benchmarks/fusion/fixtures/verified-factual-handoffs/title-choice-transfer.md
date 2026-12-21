# Resolve a returned candidate title

On the first two 96-passage ShadowLink panels, the neutral Qwen prompt produced 18 otherwise valid JSON objects containing an exact title instead of a display label. The strict label decoder deferred on all 18. An exact match to a unique displayed title recovered 17 correct links and produced one wrong link. Those cases suggested the decoder.

Freeze the decoder before submitting a new neutral Qwen reading on each of 96 different passages. Reuse the original eight-candidate Qwen and Llama readings from the [width panel](retrieval-width.md). The new Qwen calls use the measured caller strategy `qwen_neutral`. The CLI flag `--accept-exact-title` changes only how the answer is interpreted. A valid label takes priority over a matching title. Other choices must match exactly one displayed title. For a secondary control, repeat the same requests with native JSON schema constraining the choice string to the eight allowed labels. A serving strategy consumes one Qwen reading. The experiment also collects the alternative decoding for comparison.

On both the discovery and confirmation panels, count correct links and invalid answers under strict and title decoding. Newly delivered wrong answers are explicit. Reuse the original Llama reading to evaluate a Qwen-first handoff or three-voter quorum with the retrieval winner. If Qwen agrees with retrieval, either route can immediately return that candidate. Otherwise the handoff takes Llama's choice and the quorum requires any two of the three to agree. Count only the reads the route would use. These panels measure local inference on public entity-linking data.

Run these commands from the fixture directory with the pinned source and baseline journals.

```sh
python3 -B title_choice_transfer.py acquire "$DATA_DIR" "$DATA_DIR/title-choice-confirmation-v1.jsonl"
python3 -B title_choice_transfer.py replay "$DATA_DIR" "$DATA_DIR/title-choice-confirmation-v1.jsonl" --expect-sha256 "$JOURNAL_DIGEST"
```

[Aggregate results](title-choice-transfer-results.json) · [Resolver usage](resolve-entity.md) · [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)

## Independent confirmation

| One Qwen reading, 96 passages | Correct | Wrong | Invalid | Tokens |
| --- | ---: | ---: | ---: | ---: |
| Neutral JSON, labels only | 60 | 28 | 8 | 21,237 |
| Same JSON, allow exact titles | 65 | 31 | 0 | 21,237 |
| Same instruction, native label enum | 66 | 30 | 0 | 21,219 |

The title decoder accepted eight additional choices, five correct and three wrong. The native schema recovered six correct answers over strict generic JSON with zero correct answers lost (two-sided name sign p = .0625). Compared with title decoding, it corrected one further answer with zero regressions. The established original-prompt Qwen scored 65, and the original direct Llama scored 74. The new readings support better handling of the output contract on this panel. They leave direct Llama ahead on full-coverage accuracy.

| Qwen-first quorum | Correct | Wrong | Deferred | Llama calls | All calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Generic JSON, labels only | 65 | 16 | 15 | 56 | 152 |
| Generic JSON, allow exact titles | 67 | 18 | 11 | 52 | 148 |
| Native label enum | 67 | 18 | 11 | 51 | 147 |

The native-schema quorum is a secondary replay using the same answers. Its extra coverage brought two more correct links and two more wrong links relative to strict generic JSON. For the mandatory-answer handoff, both alternatives scored 73 versus 74 with strict generic JSON. A lower escalation count can trade off against precision or correctness depending on the caller's policy.

The new acquisition comprised 192 local requests and 42,456 tokens. The sealed confirmation digest is `6d38a2f4074670f0b2008f9068511ecbc98e4b1c0c5e176aa83882f678c95c3d`. Running both Qwen-first strategies through the packet CLI reproduced every choice, stop path and charged token count under the three modes (576 independent CLI replays). The [aggregate report](title-choice-transfer-results.json) includes both discovery and confirmation, native model usage, paired changes and every deferral.

[Replication on 48 further passages](quorum-replication.md) reuses the established Llama anchors and tests all three Qwen-first modes on another set of names.
