# A second held panel for Qwen-first linking

Reuse the 48 sealed Llama eight-title answers from the [critique study](evidence-critique.md). On every passage, acquire one neutral Qwen answer under generic JSON and one under a native schema limiting the answer to the displayed labels. These top-eight Qwen requests were absent from earlier journals. The passages share no names, normalized text or candidate entities with either the 192 discovery passages or the [first 96 confirmation passages](title-choice-transfer.md). The Llama outcomes on the 48 were known before freezing this replication.

Use the shipped Qwen-first packet quorum under each mode. Qwen and retrieval agreement ends the request. Otherwise Llama supplies the third vote. If none of the three candidates receives two votes, defer. Score decisions on all passages, count how many previous answers changed, and record the calls and tokens required by each serving route. An additional forced handoff uses Qwen on retrieval agreement and the Llama choice otherwise. Report the two forward panels separately and pool their counts, excluding discovery.

```sh
python3 -B quorum_replication.py acquire "$DATA_DIR" "$DATA_DIR/quorum-replication-v1.jsonl"
python3 -B quorum_replication.py replay "$DATA_DIR" "$DATA_DIR/quorum-replication-v1.jsonl" --expect-sha256 "$JOURNAL_DIGEST"
```

[Results and paired changes](quorum-replication-results.json) · [Packet resolver usage](resolve-entity.md)

## Results

| Quorum on the new 48 passages | Correct | Wrong | Deferred | Llama calls |
| --- | ---: | ---: | ---: | ---: |
| Strict generic JSON | 36 | 7 | 5 | 24 |
| Exact displayed titles | 37 | 7 | 4 | 22 |
| Native label schema | 37 | 7 | 4 | 22 |

Both alternatives added one correct link, changed zero previously delivered links and saved two Llama reads. On these 48, direct Llama gave 37 correct and 11 wrong. Each handoff variant also gave 37 correct. A conditional wider Llama read from the critique study gave 38. Direct Qwen gave 30 correct, 14 wrong and four invalid under strict generic JSON, versus 33/14/1 when accepting exact titles and 33/15/0 under native schema.

| Across both confirmation panels, 144 passages | Correct | Wrong | Deferred | Qwen calls | Llama calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct Llama | 111 | 33 | 0 | 0 | 144 |
| Handoff, strict JSON | 111 | 33 | 0 | 144 | 80 |
| Handoff, native schema | 110 | 34 | 0 | 144 | 73 |
| Quorum, strict JSON | 101 | 23 | 20 | 144 | 80 |
| Quorum, exact titles | 104 | 25 | 15 | 144 | 74 |
| Quorum, native schema | 104 | 25 | 15 | 144 | 73 |

The default handoff matched the direct Llama score on each panel. Across the two it corrected three of Llama's errors and introduced three different errors. The 144 ordinary packet CLI handoff replays reproduced all answers and usage. Direct Llama consumed 31,730 tokens. The handoff consumed 17,531 Llama tokens plus 32,213 Qwen tokens. This exchanges dense-model work for additional sparse-model reads. Provider billing and production latency are unmeasured.

The new panel used 96 local Qwen requests, 21,942 tokens and sealed digest `418ca8b55edd9d058efd4fc32c1c46b5e48085bcd7cb52a9251a7544e27f9506`. It reused the existing 48 Llama anchors.
