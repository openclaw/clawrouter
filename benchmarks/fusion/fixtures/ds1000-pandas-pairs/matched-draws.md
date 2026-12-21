# Is a second model better than a second draw?

The earlier [frontier comparison](https://github.com/openclaw/clawrouter/pull/2405) improved on fixed GPT-4o but the cited release supplies one draw per checkpoint. This preregistration uses large local models to compare different and repeated writers on the same tasks at the same number of calls. It measures the local pair. The exact repeat comparison for the historical OpenAI checkpoints remains open.

## Frozen panels and inference

Keep all Pandas tasks with two or more indexed upstream cases and no shared source-form predicate. Order the 178 eligible tasks by SHA-256 of the UTF-8 string `ds1000-equal-draw-v1/{problem_id}`. Keep the first representative of each of 64 distinct upstream original problem IDs. Report the first 24 and remaining 40 origins separately. The tasks belong to a previously studied benchmark. These model responses and the split are prospective.

Collect two independent samples from each of the two already-installed, digest-checked Q4_K_M checkpoints: Llama 3.3 70B Instruct and Qwen3-Coder-Next (80B total). All four calls use the identical upstream problem verbatim and one common system instruction. First draw seed 37, second draw seed 113. Temperature 0.35, context 8,192, maximum 512 generated tokens, thinking disabled. An alternative sees neither the anchor's answer nor its results. Collect all cells regardless of anchor success so each direct model, actual pool ceiling and either routing direction are independently measurable. The journal reserves each immutable request before dispatch and seals each panel separately.

## Registered scoring and policy

Use the pinned official answer postprocessor, calibrated Python environment, complete upstream grader, exposed case 1 and separately executed held cases. Treat capped, undeliverable or empty postprocessed responses as unavailable and fail their cases. Check the upstream reference and full-versus-isolated parity. Select on case 1 only. For each first-draw anchor, replay the shipped cascade twice. On a public failure consult either its own second draw or the other family's second draw, accept only a passing alternate, and otherwise keep the anchor. For each direction the two policies trigger on the same tasks and spend equal numbers of model calls. Charge the actual prompt tokens, output tokens and recorded request durations of dispatched draws. Family-grouped acquisition times do not estimate routed wall-clock latency or billed dollars.

Report each direct draw, task-level paired wins and losses, full and held solves, false public passes, actual switches and the hindsight ceiling of each recorded pair. The primary comparison starts from Qwen and tests peer versus same-Qwen retry. The reversed Llama comparison is secondary. A gain over direct alone does not establish a mixed-family advantage. On a separate transfer panel, evaluate the same directions and settings without tuning them from the first 24 outcomes.

## Initial 24 origins

| Policy | All held tasks pass | Calls | Prompt tokens | Output tokens | Sum of recorded call seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen first | 15 | 24 | 12,819 | 2,569 | 47.3 |
| Qwen second | 12 | 24 | 12,819 | 2,840 | 37.5 |
| Qwen then Qwen | 15 | 30 | 15,610 | 3,228 | 56.2 |
| Qwen then Llama | 16 | 30 | 15,211 | 3,204 | 226.5 |
| Llama first | 9 | 24 | 11,664 | 2,549 | 597.4 |
| Llama second | 9 | 24 | 11,664 | 2,577 | 648.0 |
| Llama then Llama | 9 | 33 | 16,378 | 3,591 | 850.3 |
| Llama then Qwen | 12 | 33 | 16,721 | 4,111 | 617.3 |

All eight initial full-suite task counts matched their held-task counts. Relative to a Qwen retry, switching to Llama improved one task (233) and regressed none. This also exceeded the highest direct draw by one task. Two alternate Llama answers were accepted, but only one improved held success. The reverse comparison improved three tasks (4, 116, 237), with zero losses against a Llama retry. It remained below Qwen direct. The call-time sum for Qwen-to-Llama was four times that of Qwen-to-Qwen on this machine; these timings come from family-grouped acquisition.

## Replay

The per-problem grade files contain native request identities, answer hashes, stop reasons, usage and full/public/held grades, without raw answer text. With the sealed private journal, the grader reads and verifies its checksum before using responses or usage. Replaying published grades requires Node and Python only. Re-executing generated code needs the original journal and the pinned environment in [the base fixture](README.md).

```sh
python3 -B matched_report.py summarize matched-initial.json
python3 -B matched_report.py grade "$cache" initial | cmp - matched-initial.json
python3 -B -m unittest test_matched_draws test_pandas
```
