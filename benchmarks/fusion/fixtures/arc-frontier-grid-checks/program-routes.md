# Can a demonstration-checked transformation take over a frontier request?

On 400 ARC-AGI-1 puzzles, one complete transformation satisfied the examples and uniquely predicted all test outputs. It was correct. Returning it directly retained GPT-5's **224/419 exact boards** while saving one GPT-5 request and 2,440 of its 6,460,935 reported tokens. On 94 ARC-AGI-2 puzzles the same procedure found no qualifying transformation. It retained GPT-5.4 Pro xhigh's **112/126** and saved zero calls. The two samples share five task IDs but zero identical full puzzles.

| Policy | ARC-AGI-1 exact boards | Recorded requests | ARC-AGI-2 exact boards | Recorded board attempts |
| --- | ---: | ---: | ---: | ---: |
| Flagship alone | 224 | 400 | 112 | 126 |
| Peer alone | 112 | 400 | 96 | 126 |
| Unique program, else flagship | 224 | 399 | 112 | 126 |
| Unique program, peer breaks an ambiguity, else flagship | 224 | 399 | 112 | 126 |
| Peer must confirm any fitting program, else flagship | 224 | 401 | 112 | 126 |

GPT-5 and Qwen3-235B are the first panel; GPT-5.4 Pro xhigh and Claude Opus 4.8 high are the second. The first archive records one request covering all test boards on a puzzle, including collector errors. The second records a separately charged attempt per board. There were zero ambiguous predicted bundles in either sample. Requiring peer confirmation of the sole unique ARC-AGI-1 answer incurred a peer request and then a flagship request. These data test the limit of this particular hypothesis class. They do not measure how a learned program generator would perform. [Full outcomes and costs](program-results.json) · [Frontier source and upstream failure accounting](cell-repair.md)

## Which transformations qualify?

Use every demonstration pair. The candidates can crop a foreground bounding box with zero or the unique most frequent color as background, reflect or rotate the grid, then tile the grid or replicate each cell at fixed integer row and column factors of one to four. A candidate either preserves colors or learns one pointwise color substitution. A learned substitution must predict every training output color from the other demonstrations and cover all relevant test colors. The geometry itself is selected using all demonstrations. The held-out-color check is therefore a consistency check, not independent evidence that the transformation generalizes.

Return a program answer only if all complete surviving predictions agree on the entire test bundle. An uncertain or unavailable mapping contributes no prediction. Otherwise the frozen ambiguity route can request a peer and accept it only if its whole bundle matches a candidate. In every other case it calls the flagship. Dispatch receives visible training pairs and test inputs; keys are used after the decisions are constructed. [Procedural refinement research](https://arxiv.org/abs/2603.20334)

## Reproduce

Use the pinned [ARC-AGI-1 cache](cell-repair.md) and the original [ARC-AGI-2 submissions and tasks](README.md). The replay verifies both edition-one source files, rebuilds the published 756-row second-edition evidence file, and pins the exact demonstration, task and prediction grid content used by that second panel. Its reported GPT-5.4 Pro prices are zero placeholders, so the aggregate dollar figure for routes using it is unknown.

```sh
python3 program_routes.py "$ARC1" "$ARC2"
python3 -m unittest discover -p 'test_grid_programs.py'
```
