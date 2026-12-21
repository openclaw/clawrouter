# Can a cheaper second model call fix a failed Pandas result?

On the existing 24 and 40 distinct DS-1000 origins, Qwen3-Coder-Next passes case 1 on 18 and 20 first draws. Dispatch one additional Qwen call on each of the remaining 6 and 20. Measure what the second call needs to see. This is prospective generation on tasks whose earlier outcomes are known. The three new prompt treatments are fixed for both panels before generation or grading.

- **Draft-only** supplies the original problem, previous deliverable (when available), and the information that the public case failed.
- **Public example** supplies the original problem, the input and expected output of case 1, without the draft or its actual output.
- **Repair** supplies the original problem, previous deliverable, public input, expected output and observed result or failure type. No held cases, grader source, reference implementation or other model's answers enter the requests.

Use the same installed Q4 Qwen checkpoint, seed 113, temperature 0.35, 8,192 context and 512 generated tokens as the earlier independent retry. Use the earlier independent Qwen second draw and checked Llama fallback as real controls. All policies spend one model call per passing anchor and two per failing anchor. Compare complete delivered code using the same public case for acceptance and native full/held cases for scoring. Count capped and missing responses as unavailable. Report each arm's rescues, regressions, selected outputs, tokens and summed request durations on each panel, including any non-replication. No transfer-driven prompt tuning.

Render diagnostic data inside the pinned, networkless native environment. Read case 1 alone, with the original seed and the grader's actual generation/execution convention. Bound input and expected output text to 800 characters each and the prior observed output to 800. Show a type or stage when no observed result is available. Store only response hashes, request identities, usage and grades in the public repository. Verify reproducibility of public feedback before dispatch. Do not access an unsealed capture as a score.

### Two-stage escalation, registered before grading the new calls

After a Qwen anchor fails, try the full observed-result repair. If it still fails the public case or is unavailable, use the stored independent Llama draw as a last attempt. Accept only a public pass at either stage, otherwise retain the anchor. Compare with substituting the blind same-Qwen draw in exactly the same third-call positions. Also compare with the earlier two-call route that goes straight to Llama. Report all three alternatives, the extra cheap calls and the avoided Llama calls. No third call is free in this replay.

## Native outcomes

| Policy after a failed Qwen anchor | Initial held / 24 | Transfer held / 40 | Transfer calls | Transfer prompt tokens | Transfer output tokens | Transfer summed seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Keep anchor | 15 | 18 | 40 | 25,227 | 5,264 | 113.8 |
| Independent Qwen | 15 | 18 | 60 | 39,435 | 8,137 | 185.5 |
| Independent Llama | 16 | 20 | 60 | 37,221 | 6,951 | 569.7 |
| Qwen with draft | 16 | 19 | 60 | 41,988 | 7,804 | 175.4 |
| Qwen with public example | 16 | 21 | 60 | 43,683 | 8,438 | 187.1 |
| Qwen with draft and public feedback | 17 | 23 | 60 | 47,201 | 8,825 | 206.9 |
| Repair, then independent Qwen | 17 | 23 | 73 | 54,761 | 11,243 | 269.2 |
| Repair, then independent Llama | 17 | 24 | 73 | 54,104 | 10,247 | 596.6 |

All full-suite totals matched the held-task totals. Full repair solved 17/24 and 23/40, compared with 15 and 18 for the independent Qwen retry. Seven distinct problems improved versus the anchor and none regressed. The six and twenty triggered requests used an actual second generation, even when it was discarded. The draft-only control reached 16 and 19. Showing a fresh writer only the public example reached 16 and 21. Rendered first-case values and a prior attempt consistently improved on a blind retry in this study. These are different prompt treatments with different token costs.

On transfer the full repair improved five tasks (32, 69, 156, 160, 257). Seven of twenty repairs passed the exposed case; five of the seven recovered held success. Escalating the remaining 13 failures to Llama recovered one more task (85). In a direct comparison with blind Llama on all 20 triggers, the repair-first cascade gained five solved tasks and lost one (198); both arms also solved 85. The selective third call raised transfer accuracy from 23 to 24 at 596.6 summed seconds, versus 206.9 for repair alone. Adding the third call on the initial panel produced no gain. The cheaper two-call repair is the first deployment candidate. A high-value workload can price the extra Llama calls separately.

The original tasks had known historical grades. All 78 new answers were generated after freezing the treatments; initial and transfer used identical prompts, settings and acceptance. The new receipts contain 69,929 prompt tokens and 12,050 output tokens. Three capped transfer generations remained in their denominators. Timing sums use recorded requests from separate acquisition batches, not concurrent production latency. No new paid API inference or model download was required. Public diagnostic values may expose workload data to the chosen repair model; the caller must explicitly choose what it sends.

## Replay

With the completed local journals and the pinned environment, the native grader regenerates each grade file. The checked-in grades suffice to replay all eight policies without models or Docker.

```sh
python3 -B checked_repair.py replay "$cache" initial
python3 -B checked_repair.py replay "$cache" transfer
python3 -B repair_report.py grade "$cache" initial | cmp - checked-repair-initial.json
python3 -B repair_report.py grade "$cache" transfer | cmp - checked-repair-transfer.json
python3 -B repair_report.py score | cmp - checked-repair-results.json
python3 -B -m unittest test_checked_repair test_public_errors test_matched_draws test_pandas
```

For fresh acquisition in a separately authorized environment, the `acquire` action uses the same model pins, checksums and no-duplicate journal machinery as the original matched-draw study. An existing seal switches collection to replay.
