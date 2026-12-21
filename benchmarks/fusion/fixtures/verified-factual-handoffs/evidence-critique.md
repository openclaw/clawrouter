# Can a quoted critique repair a large reader's answer?

Select 24 previously unused ambiguous names from ShadowLink, with two real passages per name. Each full pool contains 13–80 candidates. Exclude every name, normalized passage and candidate title shared with the previous small-pool cohort or the three earlier 96-passage panels. Keep the source-pinned ordering. Llama 3.3 70B reads the top eight titles first. Agreement with the retrieval winner ends the request. Otherwise compare the following on the identical passage and draft.

| Strategy | Work after a disagreement |
| --- | --- |
| Direct wider read | Llama reads twelve titles, preserving the first eight labels. |
| Draft-only revision | The same final writer receives the same draft, menu and instructions with an empty review. |
| Same-family critique | Llama reviews the draft against all twelve titles. Llama then reads the passage, review and full menu and chooses a final answer. |
| Cross-family critique | Qwen3-Coder-Next reviews exactly the same draft and menu. The same Llama writer chooses a final answer. |

A review must give a candidate label, a verbatim passage quote and a short reason. If parsing fails, the quote is absent, or generation truncates, the policy uses the direct wider read. A matched quote proves only that the characters were present. The writer can reject the suggested candidate and choose any of the twelve. No model receives gold IDs or grading feedback. Direct, wider and critique requests share native receipts where the serialized request is identical. Each simulated serving route pays for all requests it actually consumes.

Llama is a dense 70B model. Qwen3-Coder-Next has about 80B total parameters and activates about 3B per token. The critic comparison changes checkpoint, architecture and active capacity together. Both are the pinned local quantizations. [Qwen model card](https://huggingface.co/Qwen/Qwen3-Coder-Next)

The prespecified primary comparison is the cross-family policy against the same-family policy on all 48 passages. Both comparisons with unassisted wider reading are also reported. Tests count a correct answer outside the anchor and critic proposals only after a valid review. The report separately counts such corrections that the unaided wider reading also missed.

```sh
python3 -B evidence_critique.py acquire "$DATA_DIR" "$DATA_DIR/evidence-critique-v1.jsonl"
python3 -B evidence_critique.py replay "$DATA_DIR" "$DATA_DIR/evidence-critique-v1.jsonl" --expect-sha256 "$JOURNAL_DIGEST"
```

[Aggregate outcomes, costs and exact paired contrasts](evidence-critique-results.json) · [GitHub's critique and revision design](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/)

## Results

| All 48 passages | Correct | Serving calls | Tokens |
| --- | ---: | ---: | ---: |
| Original eight-title reader | 37 | 48 | 10,825 |
| Direct wider reading on disagreement | 38 | 68 | 16,087 |
| Draft-only revision | 38 | 68 | 16,687 |
| Same-family critique and revision | 38 | 88 | 24,043 |
| Cross-family critique and revision | 38 | 88 | 24,250 |

Twenty passages triggered the wider reading. It rescued one answer with zero regressions. The other three strategies got exactly the same passages right and wrong as the direct wider reader. Among valid reviews, the writer corrected zero cases where both its initial proposal and the critic's suggestion were wrong (six opportunities with Llama, one with Qwen).

Llama supplied 18 usable reviews out of 20. One failed field length and one quote was absent from the passage. Qwen supplied four usable reviews. The first failed check was an absent quote on seven, an unknown choice label on six, truncated generation on two, and field length on one. An exploratory inspection found that all six unknown choice labels were exact displayed titles. Those six still count as rejected in this evaluation. These results distinguish the measured review policy from a hypothetical one with different validation or output budgets.

The fresh panel used 150 distinct local requests and 43,881 tokens. Sealed journal SHA-256 `8ca9c0fe25ac7482ad178d5dd9a1fcdaa960c4a09ffcf44b6d11bca453b7146c`.
