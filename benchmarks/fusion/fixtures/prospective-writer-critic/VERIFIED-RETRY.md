# Use public runtime checks to decide who takes a second attempt

The [four-family frontier study](https://github.com/openclaw/clawrouter/pull/2391) finds that repeating the same strong model can supply more passing candidates than switching families. Its selector accuracies are hypothetical. This follow-up runs an executable selector in replay on the three pinned JavaScript tasks. Freeze the method before inspecting whole-file grades or drawing stochastic second attempts.

Use the two existing direct whole-file drafts at temperature 0 and seed 37. Start with the original module. Consider the first draft, then a second independent whole-file draft only if the currently retained file still fails any of the three public examples. A candidate can replace the current file only when executable and passing a strict superset of its previously passing public examples. This keeps the current file on ties and preserves the parent when both drafts regress. All decision signals come from the three public checks. Report rejected and incomplete attempts along with early-exit decisions. Grade final artifacts on all four registered groups.

The second draw uses the identical direct prompt and 2,048-token cap for either family. Set temperature 0.35 and seed 113 for both to give same-family retries a chance to differ. Acquire one second draw for each repository and family, six new local calls. Share the same second response whenever the ordered policies would make the same request. Logical costs count only calls actually made by that policy. Compare both fixed first-family choices, continuing with the same family or switching, alongside both one-call guarded controls. Also record exhaustive candidate coverage for each ordered pair regardless of whether the public gate would have stopped. A cross-family advantage must beat the same-first-family retry on at least two repositories without losing a solve and beat the stronger repeat in total. Single-task or partial gains remain descriptive. No hidden grades enter selection.

The Llama-first round-to control did not deliver a response under its original 180-second read deadline. Preserve that attempted request, mark its public result unavailable and leave its token count unknown. The real gate may then use the preregistered second call. Every stochastic second draw uses a 600-second transport limit. Cross-family and same-family policies with the same first model share its availability and share the same second-call limit. Report the timed-out case explicitly alongside returned quality.


The acquisition matrix runs both second draws for every task to measure candidate coverage and both retry controls. A replay early exit reduces that policy's logical call count. Six physical second calls are still made for the experiment. These data do not measure live early-exit savings or end-to-end deployment latency.
## Results

| Policy | Complete / 3 | At least one candidate solves / 3 | Logical calls in replay | Transfer / 174 | Upstream / 36 | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| llama → llama | 1 | 1 | 5 | 150 | 32 | unknown | unknown |
| llama → qwen | 1 | 1 | 5 | 150 | 32 | unknown | unknown |
| Only llama | 1 | 1 | 3 | 150 | 32 | unknown | unknown |
| Only qwen | 0 | 0 | 3 | 132 | 30 | 2,226 | 3,048 |
| qwen → llama | 0 | 0 | 6 | 132 | 30 | 4,379 | 4,907 |
| qwen → qwen | 0 | 0 | 6 | 148 | 31 | 4,452 | 5,292 |

| Task | Llama → Llama | Llama → Qwen | Qwen → Qwen | Qwen → Llama |
| --- | --- | --- | --- | --- |
| indent-string | parent | parent | parent | parent |
| parse-ms | first-llama (complete) | first-llama (complete) | second-qwen | parent |
| round-to | parent | parent | parent | parent |

Llama with the public guard solves parse-ms in one call and returns the parent on the other two issues. It passes 32/36 upstream and 150/174 transfer checks, versus 18/36 and 84/174 for the same direct drafts returned unconditionally. Thirteen of the fourteen additional upstream passes come from retaining the round-to parent after the missing direct response. The other additional upstream pass comes from retaining the indent-string parent on a public tie. The unchanged modules alone pass 30/36 upstream and 132/174 transfer checks.

The cross-family retries add no complete repairs over the same-first-family controls. In the Qwen-first routes, a second Qwen draft improves partial coverage on parse-ms without completing it. None of the three stochastic Llama drafts solves a complete task in this draw, so replacing the direct Llama success with an arbitrary Llama sample would be unsound. An early exit in a replay is a policy accounting result. The experiment physically acquired all six stochastic drafts.

Reconstruct [the candidate scores and decisions](verified-retry-scores.json) with the published [second draws](second-draws.json), the primary whole-file report, and the nine checked source files.

```sh
python3 -B verified_retry.py verify "$cache" | diff - verified-retry-scores.json
python3 -B verified_retry.py replay "$cache" | diff - second-draws.json
python3 -B -m unittest -q test_verified_retry
```
