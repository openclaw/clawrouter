# Can a cheaper second model call fix a failed Pandas result?

On the existing 24 and 40 distinct DS-1000 origins, Qwen3-Coder-Next passes case 1 on 18 and 20 first draws. Dispatch one additional Qwen call on each of the remaining 6 and 20. Measure what the second call needs to see. This is prospective generation on tasks whose earlier outcomes are known. The three new prompt treatments are fixed for both panels before generation or grading.

- **Draft-only** supplies the original problem, previous deliverable (when available), and the information that the public case failed.
- **Public example** supplies the original problem, the input and expected output of case 1, without the draft or its actual output.
- **Repair** supplies the original problem, previous deliverable, public input, expected output and observed result or failure type. No held cases, grader source, reference implementation or other model's answers enter the requests.

Use the same installed Q4 Qwen checkpoint, seed 113, temperature 0.35, 8,192 context and 512 generated tokens as the earlier independent retry. Use the earlier independent Qwen second draw and checked Llama fallback as real controls. All policies spend one model call per passing anchor and two per failing anchor. Compare complete delivered code using the same public case for acceptance and native full/held cases for scoring. Count capped and missing responses as unavailable. Report each arm's rescues, regressions, selected outputs, tokens and summed request durations on each panel, including any non-replication. No transfer-driven prompt tuning.

Render diagnostic data inside the pinned, networkless native environment. Read case 1 alone, with the original seed and the grader's actual generation/execution convention. Bound input and expected output text to 800 characters each and the prior observed output to 800. Show a type or stage when no observed result is available. Store only response hashes, request identities, usage and grades in the public repository. Verify reproducibility of public feedback before dispatch. Do not access an unsealed capture as a score.

### Two-stage escalation, registered before grading the new calls

After a Qwen anchor fails, try the full observed-result repair. If it still fails the public case or is unavailable, use the stored independent Llama draw as a last attempt. Accept only a public pass at either stage, otherwise retain the anchor. Compare with substituting the blind same-Qwen draw in exactly the same third-call positions. Also compare with the earlier two-call route that goes straight to Llama. Report all three alternatives, the extra cheap calls and the avoided Llama calls. No third call is free in this replay.
