# Spend the fourth call on a second draft

Two independent first drafts compete on execution and three public examples. Qwen critiques and revises the winner. The order is fixed before inspecting any feedback-panel or upstream results. Qwen wins exact ties. The selected path uses four logical model calls. The pre-registered [policy](draft_selection.py) reconstructs the identical native requests from the original panel. Every row includes all three tasks.

| Policy | Calls per repair | Public / 9 | Feedback / 174 | Transfer / 174 | Upstream / 36 | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two drafts, return the public winner | 2 | 4 | 66 | 66 | 20 | 5,740 | 2,307 |
| Fixed Qwen draft, Qwen critique and revision | 3 | 0 | 0 | 0 | 0 | 13,120 | 3,633 |
| Fixed Llama draft, Qwen critique and revision | 3 | 6 | 128 | 122 | 17 | 11,536 | 2,145 |
| Two drafts, Qwen critique and revision | 4 | 6 | 128 | 122 | 17 | 14,534 | 3,740 |
| Fixed Llama draft, Qwen critique, revision and final edit | 4 | 2 | 26 | 26 | 6 | 14,673 | 3,909 |
| Four Qwen calls | 4 | 0 | 0 | 0 | 0 | 16,083 | 5,225 |
| Four Llama calls | 4 | 2 | 16 | 16 | 7 | 13,380 | 2,689 |

Every policy solved zero complete repairs. All three Llama drafts executed. All three Qwen drafts failed to execute. The selector chose Llama every time, even for round-to where it passed zero public examples. Buying the second draft added 2,998 input and 1,595 output tokens over fixed Llama-to-Qwen with identical selected revisions and scores. The two-draft prefix preserved more upstream assertions but passed fewer transfer checks than its revised output. The unchanged parents pass 30/36 upstream assertions.

Task count is three, with one deterministic draw per model and task. The totals show where these particular policies spent compute. They do not estimate a population-wide effect.

## Reproduce

From this directory with checked source inputs:

```sh
python3 -B draft_selection.py "$cache" | diff - draft-selection-results.json
python3 -B -m unittest -q test_draft_selection
```
