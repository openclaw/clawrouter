# Can a larger local model finish a frontier parser repair?

On the reported BibTeX bug, five of eight Qwen3-Coder-Next trajectories produced a patch that passed all three caller examples. Every one fixed all six released targets. Each also broke between three and eight of the 21 released preservation tests. Running the repository's existing splitter suite caught all five before delivery. An earlier GPT-6.3 Astra revision given a concrete counterexample passes all six targets, all 21 preservation tests and all 794 original splitter tests. [Issue](https://github.com/sciunto-org/python-bibtexparser/issues/515) · [Historical frontier repairs and reproducer](../README.md)

## Two turns from the same starting point

The original parser split a title at an embedded at-sign. The archived direct Astra draft repaired the title but still split a comment into bogus entries. Each trajectory began with one of these two sources. The local 79.7B-parameter Q4 model first proposed an edit or diagnosed the problem in prose, then proposed an edit. It received the complete working file, the issue and the actual block sequences on three public documents. An applied first edit changed the workspace and its caller feedback. The model never saw the grading suites. The two seeds were 17 and 41, with the condition order reversed. Both calls had a 1,200-token output ceiling, 16,384-token context and temperature 0.35. One second-turn edit hit its limit and was discarded.

Each released score below is **repair targets / 6, preservation / 21**. The primary policy returns the most recent proposal that passes all three caller examples, falling back to the incoming source. Output tokens and service time sum both turns and both seeds. The historical frontier draft cost $0.031044 to generate. The local calls incurred $0 in new provider charges.

| Starting source | First turn | Seed 17 | Seed 41 | Output tokens | Local service time |
| --- | --- | ---: | ---: | ---: | ---: |
| Original | Edit | 0, 21 | 6, 18 | 1,020 | 59.3 s |
| Original | Diagnose | 6, 18 | 6, 13 | 2,579 | 59.4 s |
| Direct Astra | Edit | 3, 21 | 6, 18 | 932 | 41.9 s |
| Direct Astra | Diagnose | 3, 21 | 6, 16 | 3,908 | 89.1 s |

The primary comparison produced zero full solves. Diagnosis first spent 6,487 output tokens versus 1,952 for editing first. Across the 16 calls Qwen generated 8,439 tokens in 249.8 local service seconds. A public pass sometimes came from deleting the parser's error recovery. One proposal compared a character to the two-character string backslash plus `n`; its conditional never recognized a newline.

## What the existing suite changed

A separate selection rule required every caller example and all 794 tests already passing in the pinned repository's `tests/splitter_tests`. The released tests are in a different, subsequently added file. We specified this secondary rule during generation, before reading any generated proposal's released grades. The five primary acceptances failed 54–83 original tests each. The stricter rule retained all eight incoming sources, avoiding all five damaging replacements. A second rule allowing partial delivery for a strict increase in passed caller cases while preserving every old test also retained all eight.

The only unit here is one historically studied issue. Seeds and tests are repeated measurements within it. The 27 additional protocol documents in the data use a separate exploratory oracle for ambiguous continuation lines. The upstream fix itself passes only 19 of these 27. Use the released tests for task success, and use the original suite to check what a system could have known before delivery.

## Does showing the old failure help?

After opening the primary grades, we ran an exploratory matched follow-up. We selected the caller-passing proposal descended from Astra with the fewest original-suite failures. It passed 740/794 original tests and 18/21 released preservation tests. Four independent local calls edited this exact source. The count arm saw that 54 tests failed. The details arm also saw native tracebacks from the first failing node in each of the two failing test modules. Both used the same seeds, source, three caller examples and output caps. No generation prompt contained released test output. The delivery rule required all three callers and all 794 old tests, with the original direct Astra draft as the fallback.

| Seed | Feedback | Old suite / 794 | Raw targets / 6 | Raw preservation / 21 | Delivery |
| --- | --- | ---: | ---: | ---: | --- |
| 17 | Count | 794 | 6 | 20 | New repair |
| 17 | Count and tracebacks | 758 | 6 | 19 | Astra draft |
| 41 | Count and tracebacks | 776 | 6 | 18 | Astra draft |
| 41 | Count | 740 | 6 | 18 | Astra draft; invalid edit |

The best new delivery went from the direct Astra draft's 3/6 targets and 21/21 preservation to 6/6 and 20/21. It also passed all 794 original tests. It still mishandled recovery at an indented new entry. Both detailed retries improved the original-suite count but fell short of the delivery threshold. The four calls used 2,864 output tokens and 64.4 service seconds. Neither the original suite nor the three public examples guaranteed a full fix. The earlier Astra revision remains the strongest complete repair measured here.

## Reproduce

Run `python3 -B replay.py` here to check the frozen selection decisions and print the two-turn results. With the original repository checked out at `c015d35b8d89055eaadf992801aa6436ec783463`, pass `--parent /path/to/bibtexparser/splitter.py` to reapply every valid model edit and verify its SHA-256. To extract one source, add `--write-source SHA256` and redirect stdout to a separate file. The historical Astra controls have patches in the [parent manifest](../run.json).

For a fresh execution, put the reconstructed source in a disposable checkout at that revision. First run the original `tests/splitter_tests` and the [document probe](../bib_probe.py). Next apply the pinned dataset row's test patch and run the exact nodes in [released.csv](../released.csv). The JSON records the Python and package versions, output limits, native request tokens and service time, individual proposals, selection outcomes and failing node IDs. The diagnostics use only original-suite failures. Compute input, output and time separately when comparing generation strategies. [Pinned dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)

## Research behind the comparison

GitHub's Fusion update describes multiple critics inspecting a real workspace. CoHarden shows why a reproducer that distinguishes a buggy original from the upstream fix may still accept a partial repair. SWE-Doctor tests whether runtime observations from multiple behavioral requirements improve patch generation. These motivate separate measurements for finding a candidate, detecting the damage it does, and using the observed failure to repair it. [GitHub workspace critique](https://github.blog/changelog/2026-10-14-hydrafusion-updates-and-new-max-option/) · [CoHarden](https://arxiv.org/abs/2607.19843) · [SWE-Doctor](https://arxiv.org/abs/2607.00990)
