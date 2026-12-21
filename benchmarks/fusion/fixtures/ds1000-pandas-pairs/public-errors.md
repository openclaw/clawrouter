# Can the first public failure avoid an expensive retry?

The checked Qwen3-Coder-Next → Llama 3.3 70B route dispatched 20 retries on 40 transfer origins and rescued two. The prior study has already published its full grades. This is a new observable on those same frozen draws, not a new blind test of their correctness.

Register the policy before extracting failure categories. Execute only case 1 of the Qwen first draw. Record one of pass, assertion, syntax, other exception, timeout or unavailable. A missing environment module is a grader error. Omit exception messages, candidate code and held results from the observation. Require the boolean pass to agree with the published run for every origin and bind the observation to its sealed request.

Fit on the initial 24 origins only. Within each failing category sum the change in held-task correctness from applying the existing checked Llama retry versus keeping Qwen. Dispatch for categories with strictly positive net benefit. Ties, unseen categories and passing anchors keep Qwen. Freeze the resulting categories before extracting transfer observations. Applying the gate requires only the observed category; the exposed alternate case controls acceptance using the shipped public-check selector.

On the original and independent-origin transfer panels report direct Qwen, dispatch on all failures, the fitted gate, Qwen repeats with that same gate, and uniformly thinning all failing-anchor dispatches to exactly the fitted number in expectation. Include held/full solves, switches, rescued/spoiled origins, calls, tokens and summed recorded request seconds. Also compare uniform thinning at the same summed retry time in expectation. All costs use recorded draw receipts and exclude diagnostic runner overhead. Distinguish evidence for selecting recoverable failures from savings achieved simply by calling less often. Change the live caller only if a reusable gate beats uniform dispatch at comparable spend and the evidence supports that deployment.

## What transferred

The calibration gate froze at `aafc1b5` before collecting transfer categories. It selected syntax errors. On 24 calibration origins, the sole syntax error was the sole rescue, giving 16 held solves in 25 total calls and 52.8 summed call-seconds. Calling on all six failures reached the same 16 in 30 calls and 226.5 seconds. Uniform thinning to 25 calls yields 15.17 expected solves. One observed rescue supplied the entire calibration signal.

On 40 transfer origins there were 20 public passes, 15 assertions, two other exceptions and three unavailable answers. There were **zero syntax errors**. Both the fitted policy and uniform dispatch at the same zero-retry budget returned 18/40 in 40 calls and 113.8 summed seconds. Calling Llama on every failure reached 20/40 in 60 calls and 569.7 seconds. Both additional solutions (85 and 198) came from assertion failures. A syntax-only gate would discard both. Keep the existing caller behavior. Distinguish the observed assertion outcome from its underlying cause; many different incorrect programs can produce the same failed assertion.

## Replay

The fit and score commands consume only the checked-in observations and native grades. To repeat observation collection, point `cache` at the pinned evaluation environment and the original sealed journals. Only one exposed case of the reference and the Qwen first draw is executed. No inference or paid provider request is needed.

```sh
python3 -B public_errors.py observe "$cache" initial | cmp - public-errors-initial.json
python3 -B public_errors.py observe "$cache" transfer | cmp - public-errors-transfer.json
python3 -B public_errors.py fit | cmp - public-errors-fit.json
python3 -B public_errors.py score | cmp - public-errors-results.json
python3 -B -m unittest test_public_errors test_matched_draws test_pandas
```
