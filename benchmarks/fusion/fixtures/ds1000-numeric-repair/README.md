# Does public-feedback repair transfer to numerical Python?

Freeze this study before collecting any anchor or retry. Use DS-1000 NumPy and SciPy tasks from the same pinned source and offline Python environment as the [Pandas repair study](../ds1000-pandas-pairs/checked-repair.md). Select every task family with at least two separately indexed test cases and no shared source-form predicate. Within each library and original problem ID, take the representative with the lowest SHA-256 of the UTF-8 string `array-repair-v1/{problem_id}`. Keep each representative whose upstream reference passes its full suite and every isolated case on the installed runtime. Report the status of every representative, including unavailable dependencies. Do not replace excluded representatives. Freeze the inventory before inference.

Collect one actual Qwen3-Coder-Next Q4 anchor on each qualified origin, using the original problem, seed 37, temperature 0.35, an 8,192-token context and at most 512 output tokens. If and only if its first public case fails, acquire four independent attempts with seed 113: blind Qwen, blind Llama 3.3 70B Q4, Qwen with public feedback, and Llama with the identical public-feedback prompt. The repair input is the original problem, delivered anchor when present, and the first input with its expected/observed results or exception type. Use the frozen Pandas prompt renderer without tuning it on NumPy or SciPy. One common system instruction names the numerical task and installed libraries. No model receives source from the grader, held cases or an earlier retry. Capped generations remain in the denominator.

The primary comparison is checked Qwen repair versus checked blind Qwen on each library. Secondary comparisons measure the additional value of switching to Llama given exactly the same feedback, Llama repair versus its blind control, and a third Llama call only after Qwen repair still fails. In the third slot compare a blind Llama attempt with blind Qwen at matched call counts, and a Llama repair of the original with the same public evidence. Charge every requested draw, including rejected or incomplete ones. Report direct and selected held/full solves, paired task-level wins/losses, public passes hiding held failures, model calls, tokens and summed observed request time. Separate each library and preserve null or negative results. A passing original must make zero retry calls.

The two numerical cohorts are from one benchmark and use a single sample per treatment per origin. Budget the local model calls through an immutable request journal, bind each scored outcome to its request and original sealed study, and reproduce the native inventories before publication. Use the shipped checked-text caller to qualify its repair-only and repair-then-independent modes against the same outcomes.

The pre-inference reference inventory qualified 54 of 57 NumPy origins and all 26 SciPy origins. The NumPy reference programs for tasks 378, 380 and 487 require modules absent from this environment. All 80 qualified references passed every indexed test and the full suite. Neither cohort includes a Pandas task.

## Reproduction

The committed grades are sufficient to reproduce the policy comparisons with Node. From this directory run the following commands.

```sh
node score.mjs | cmp - results.json
node --test ../../../../test/fusion-numeric-repair.test.mjs
```

To reproduce native grades and the six checked-text CLI configurations, point `cache` at the existing [pinned DS-1000 environment](../ds1000-pandas-pairs/) containing the dataset, grader packages, and the two sealed numerical journals. These commands replay the recorded responses.

```sh
python3 -B numeric_study.py inventory "$cache" | cmp - reference-inventory.json
python3 -B numeric_study.py public "$cache" | cmp - public-observations.json
python3 -B grade_numeric.py "$cache" | cmp - grades.json
python3 -B cli_material.py "$cache" | cmp - cli-qualification.json
```

For fresh acquisition, `numeric_study.py anchors "$cache" --acquire` and `numeric_study.py attempts "$cache" --acquire` use the installed, pinned local models. The second stage requires the exact frozen anchor seal and public observations for this study. Local journals carry the full generations. The committed files contain grades, digests, usage and timing. The CLI replay feeds the actual prompt and recorded response through a local gateway stand-in, checks the dispatched message sequence, and compares the selected answer bytes. Numeric case results are supplied by the native grader.

The Qwen checkpoint is an 80B-parameter mixture of experts with 3B parameters active per token. The Llama checkpoint has 70B parameters. Both local runs use Q4_K_M weights. The request journals verify the installed model digests. [Qwen model card](https://huggingface.co/Qwen/Qwen3-Coder-Next) · [Llama model card](https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct) · [Pinned upstream DS-1000 source](https://github.com/xlang-ai/DS-1000/tree/cddd24520f374c6cdf3497adf058467394f3cf0b)
