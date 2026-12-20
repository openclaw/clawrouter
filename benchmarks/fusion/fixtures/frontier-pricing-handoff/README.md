# Choosing between two actual frontier pricing repairs

An archived GPT-6 Luna draft and GPT-6.1 Sol draft both passed the supplied Google image pricing example. Luna still estimated a token reservation for an explicitly opaque image request. A hand-written check for the public reservation contract failed on Luna and passed on Sol. Given that comparison, a local Qwen3-Coder-Next installed the Sol draft in both candidate orders. It passed all 80 registered visible and hidden tests. The drafts are independent one-turn model submissions, and both differ from the upstream fix.

| Decision on the same two drafts | Luna first | Sol first | Output tokens for both decisions |
| --- | --- | --- | ---: |
| Original caller example | Read; base left in workspace | Inspect candidates; base left in workspace | 439 |
| Contract check, verdicts alone | Read; base left in workspace | Read; base left in workspace | 280 |
| Contract check, verdicts plus install action | Install Sol; 80/80 | Install Sol; 80/80 | 229 |

The original example checks admission and the actual invoice for one nonzero rate card. The hand-written check also calls the reservation estimator, uses zero and nonzero text rates, and exercises both billable flags. It failed on the original source and passed on the pinned upstream fix before application to the two drafts. Sol alone already passed 80/80. Luna alone passed 79/80. The archived Luna request cost $0.003059 and the Sol request cost $0.063944. All new model calls ran locally.

## How often the original check separated drafts

We reopened both initial model submissions on **every task** in the existing three-task qualification cohort. Qwen supplied no labels for this audit. The runner executed each task's unchanged reproducer in the two original snapshots and independently ran each candidate's registered visible and hidden suite.

| Task | Public result, Luna / Sol | Independent suite, Luna / Sol |
| --- | --- | --- |
| Google image pricing | Pass / pass | 79/80 / 80/80 |
| Voyage native usage | Assertion failure / inconclusive | 39/45 / incomplete collection (15 of 45 ran, two failures) |
| Responses literal upstream path | Pass / pass | 27/28 / 28/28 |

The original checks yielded zero decisive comparisons. We also generated six additional checks with Qwen, two per task, using only the public issue, original source and existing reproducer. Two hit their output cap. One pricing script failed the reference. Two Voyage scripts produced inconclusive reference runs. We left one completed route-rejection script unexecuted. None of the three completed scripts we executed qualified. The pricing control that separated the drafts was authored from the issue's explicit requirements.

## What the next-action experiment measured

The issue was selected after observing the public split and the archived suite grades. The selector saw neither model names nor grades. Both arms used the same frontier source files and this instruction appended to the original task: “For this two-turn candidate handoff compare the supplied caller reproducer on both original candidates on turn one, then install a passing candidate on turn two.” A scripted first action ran the supplied check. Qwen generated the next action from the actual tool result. A decisive observation included the provisional installation action. We reversed the order of candidates and arms. The 79.7B-total-parameter Q4 model used temperature zero, seed 17 and a 900-token output cap.

A matched ablation reused both strengthened-check requests byte for byte except for removing the installation hint from the final tool observation. Qwen read again in both orders. Replaying those actions returned the exact base, which failed its independently rerun suite. Of the three tested interfaces, only the stronger check with the installation hint delivered Sol in both orders. The original check passed on both drafts, so this experiment did not test it with guidance favoring one of them. This is a demonstrated rescue on a selected issue. The three-task audit measures how rarely the original evidence supplied that opportunity. The [native comparison experiment](https://github.com/openclaw/clawrouter/pull/2205) separately isolates the installation hint on two controlled candidate pairs.

## Replay

Run `node benchmarks/fusion/fixtures/frontier-pricing-handoff/replay.mjs` from a repository checkout containing the pinned task base. It reconstructs the exact two model submissions and verifies the selected source in each of six decisions. To execute the native evidence as well, pass the path to a local qualification JSON for the [bounded repair workloads](../../bounded-repair-workloads.json) with its qualified Docker image available. Replay checks the base and reference controls, runs the original and expanded checks on both candidates, and verifies both 80-test grades. It makes no model requests. [Source edits and decision records](study.json) · [Independent pricing check](pricing-check.mjs.txt)
