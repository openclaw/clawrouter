# Can a second frontier model repair the wrong cells?

GPT-5, Claude Sonnet 4, and Qwen3-235B-A22B have request records for the same 400 ARC-AGI-1 evaluation puzzles in LLMRouterBench. All 1,200 recorded prompts contained the official demonstration grids and the correct test inputs in order. The 419 test outputs matched the official keys across models. This is a separate archive and benchmark edition from the [ARC-AGI-2 study](README.md). [LLMRouterBench evaluations](https://huggingface.co/datasets/NPULH/LLMRouterBench/tree/b95870f9e60c589e82f7972c91ffa8de9ca89f85) · [Official tasks](https://github.com/fchollet/ARC-AGI/tree/399030444e0ab0cc8b4e199870fb20b863846f34/data/evaluation)

If all demonstrations preserve shape, inspect each input color present in at least two examples. Keep a color rule only if **every** occurrence in the demonstrations maps to the same output color at the same coordinate. A witness is requested when a valid, same-shaped lead answer violates a rule. In a cell repair, change only cells where the independent witness also predicts the prescribed color. The witness saw the puzzle, with no access to the lead answer. Count one call per puzzle, including puzzles with multiple test boards.

| Lead → witness | Puzzles reviewed | Lead exact boards | Rules alone | Use valid whole witness on flagged boards | Peer-confirmed cell repair | New grids / exact |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5 → Claude Sonnet 4 | 21 | 224 | 220 | 221 | 224 | 13 / 0 |
| GPT-5 → Qwen 235B | 21 | 224 | 220 | 222 | 222 | 8 / 0 |
| Qwen 235B → GPT-5 | 24 | 112 | 112 | **120** | 112 | 19 / 0 |

**The detector found errors that the permitted edits could never fix.** Seventeen of 21 flagged GPT boards were wrong. All 24 flagged Qwen boards were wrong. Even a perfect chooser, allowed to apply any subset of the proposed cell edits, could recover **zero** of those wrong boards. Each needed a different color, dimension, or another edit outside the proposed cells. The upper bound uses the key only for diagnosis after decisions are frozen. Four correct GPT boards violated an inferred rule. Demonstrations can support an accidental generalization.

On the Qwen-led route, replacing a whole flagged answer with GPT recovered eight boards and lost none. Puzzle-balanced accuracy went from 25.50% to 27.375% over 400 puzzles. The 424 archived calls had 2,816,421 reported tokens and $4.465 source-recorded cost, compared with Qwen alone at $0.863 and GPT alone at 52.125% and $52.597. These are historical source prices. The switch adds quality to the cheaper model and still trails the stronger fixed baseline. The experiment generated no new provider charges. [Costs, exact-board results and task-level comparisons](cell-results.json)

For a richer repair space, procedural refinement work on ARC makes the transformation executable and checks intermediate claims against examples. Its published pass-at-two figures concern a different solver and evaluation protocol. The zero ceiling above gives a concrete reason to test whole transformations. [Procedural Refinement for ARC-AGI-2](https://arxiv.org/abs/2603.20334)

## Reproduce

Place the pinned LLMRouterBench file `bench-release.tar.gz` and the pinned official GitHub source tarball named `arc-agi-399030444e0a.tar.gz` in a directory. The script checks both source SHA-256 digests, exact model and task coverage, the native prompts and references. Invalid or missing predictions count against the model. If a prediction's board count differs from the request, all its boards are counted as invalid. The oracle may select a different whole answer per board and cannot be run at serving time.

```sh
python3 cell_repair.py "$CACHE"
python3 -m unittest discover -p 'test_cell_repair.py'
```

[Source failure analysis](source-failures.md) separates formatting failures from collector errors and measures both directions of a validity-triggered handoff.
