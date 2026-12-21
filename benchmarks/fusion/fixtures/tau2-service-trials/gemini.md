# Gemini 3 Pro retail replication

The frozen evidence tie-break selected a successful Gemini 3 Pro trajectory in **323/376 decisions (85.90%)** on complete tasks. Agreement alone scored **316/376 (84.04%)**. Thirteen decisions improved and six regressed. The paired task-bootstrap interval for the 1.86-point difference was **−0.27 to +3.99 points**. A single Gemini attempt scored 300/376 (79.79%). At least one of the three attempts succeeded in 347/376 (92.29%).

Agreement consulted 859 dialogues and used 46,042,171 recorded agent tokens. The score-based tie-break consulted 892 and used 47,627,390 tokens, a 3.44% increase. These include every consulted agent's input and output across its whole sandbox trajectory. Actual paid spend in the replay was zero.

## Qualification and missing outcomes

Sierra's March 2 release uses `vertex_ai/gemini-3-pro-preview` at high reasoning effort. Its 114 retail task definitions and GPT-5.2 low customer simulator match the previous frontier cohort. Its evaluator revision is `ef9454a8dae83fbcedea47f2eb9955f95c2bcf5b` and its seed is 123. The previous GPT cohort used `7324fb57cb6819e77937c79964db916f5b068e31` and seed 300. Compare policies within Gemini. The [bulk archive](https://sierra-tau-bench-public.s3.us-west-2.amazonaws.com/submissions/gemini-3-pro_sierra_2026-03-02/trajectories/geminipro-retail.json) contains 57,330,073 bytes with SHA-256 `247c19252d5001bf8fba573e73dd7b46fc38da1afcc937008cd04ec41a658b7c`.

Of 456 trials, 20 finished with an infrastructure error and lack native grades. The primary result includes all 94 tasks with four graded trials and their four cyclic rotations. Another 20 tasks contribute one usable rotation each. Both selectors scored 17/20 there. The remaining 60 rotations include an ungraded trial. Allowing any paired reward difference in [−1, +1] on those rotations bounds the full 456-decision effect at −11.62 to +14.69 points. No missing trial was assigned a reward.

The selection rule and eight features were fixed in the [older-to-frontier transfer experiment](process.md). We froze the Gemini cohort before reading its grades. Each task uses the fit learned on other task folds of the old paper release. This is transfer to a previously unused model family on familiar tasks. The replay invokes the actual JavaScript caller with outcome-blind projection callbacks, checks the source and original transcript digest against the exhaustive reference, and accounts for each invoked callback. Running independent speculative trajectories against the same live customer account would change the task.

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/gemini_transfer.py /path/to/archives
```

Place the Gemini archive beside the pinned old-release retail archives and GPT-5.2 high retail reference. The replay uses Python's standard library and Node.js.
