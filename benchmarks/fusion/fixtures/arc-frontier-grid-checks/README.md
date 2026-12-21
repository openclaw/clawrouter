# Can a visible check choose a better frontier answer?

An application delivering one answer needs a signal it can observe before delivery. ARC Prize releases the demonstrations, both guesses from each model, usage and independently gradeable output grids. This lets us compare calling another provider with spending the same extra attempt on the original model.

Use GPT-5.4 Pro xhigh as primary, Claude Opus 4.8 high as peer, and Gemini 3.1 Pro preview as a second peer. For a single answer, keep the first primary guess unless it fails a check and the alternate satisfies it. Reject malformed grids. Infer possible output dimensions from demonstrations that consistently preserve, transpose or fix the dimensions. Accept any supported dimension, and skip the dimension check when none applies. Enforce the input palette only when every demonstration preserved it. The selector sees the training pairs and the test input. The scorer checks the actual output separately.

## Results

Of 120 public ARC-AGI-2 evaluation puzzles, 94 have complete paired attempts from all three workers, totaling 126 test boards. GPT has no file for 13 puzzles, Gemini for 11, and Claude has five files with incomplete attempts. The omissions overlap and can bias this subset. Average exact-board accuracy within each puzzle, then weight puzzles equally, as ARC Prize does. The strict column counts puzzles where every board was solved. In the two-answer policies, a board passes when either submitted grid is exactly right.

| Answers allowed | Submitted policy | Score | All boards correct | Attempts | Reported total tokens |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | GPT | 89.72% | 82/94 | 126 | 4,972,712 |
| 1 | Claude | 77.48% | 69/94 | 126 | 5,997,117 |
| 1 | Gemini | 79.96% | 70/94 | 126 | 4,437,864 |
| 1 | GPT with checked Claude fallback | 89.72% | 82/94 | 128 | 4,994,512 |
| 1 | GPT with checked Gemini fallback | 89.72% | 82/94 | 128 | 5,009,760 |
| 1 | GPT with checked second GPT guess | 89.72% | 82/94 | 128 | 5,011,005 |
| 2 | GPT twice | 94.33% | 87/94 | 252 | 10,069,009 |
| 2 | Claude twice | 81.21% | 73/94 | 252 | 11,704,077 |
| 2 | Gemini twice | 88.83% | 81/94 | 252 | 8,925,985 |
| 2 | GPT plus Claude | 92.91% | 86/94 | 252 | 10,969,829 |
| 2 | GPT plus Gemini | 93.26% | 86/94 | 252 | 9,410,576 |

The one-answer check accepted all 14 wrong GPT grids and queried an alternate on two correct grids. None of the alternates cleared the check on those two. A weak check can spend more and leave every original error intact.

With two answers allowed, a second GPT guess recovered seven boards. Claude recovered four and Gemini recovered five. Against GPT twice, the GPT/Gemini pair improved four puzzles and regressed five, despite using about 6.5% fewer reported tokens. The GPT/Claude pair improved two and regressed four. These are recorded guesses from an independent second run. Neither peer received the primary's output or a critique. GPT's cost metadata is zero throughout this panel, so the dollar cost of any policy using it is unknown. Token totals use each provider's own accounting and do not measure latency or equivalent dollars.

A subsequent [blinded 79.7B judge study](local-judge.md) scored order-reversed votes on three disjoint sets of frontier disagreements.

## Reproduce

Run the replay with Python 3.10 or later. The CSV contains alignment keys, two boolean observations per attempt, and the organizer's token and cost fields. It excludes prompts, generated grids and reasoning traces.

```sh
python3 replay.py
python3 -m unittest discover -p 'test_*.py'
```

To rebuild, place the 120 public evaluation task JSONs under `source/tasks/` and the per-task JSONs for the three named model directories directly under `source/<model>/`. The directory identifiers are in `MODELS` in the script. Write to a separate path and compare bytes.

```sh
python3 replay.py --rebuild source --csv rebuilt.csv
cmp observations.csv rebuilt.csv
```

[Official attempt archive at the evaluated revision](https://huggingface.co/datasets/arcprize/arc_agi_v2_public_eval/tree/026789c1c12a4c34580a32e84dcaf5630d7e8f31) · [Evaluation tasks at the evaluated revision](https://github.com/arcprize/ARC-AGI-2/tree/f3283f727488ad98fe575ea6a5ac981e4a188e49/data/evaluation) · [Organizer's scorer](https://github.com/arcprize/arc-agi-benchmarking/blob/82d20e6859f5e1bf7ebca20870d74d6929d9714f/src/arc_agi_benchmarking/scoring/scoring.py)

[Demonstration-supported cell repairs](cell-repair.md) tests three frontier models on all 400 official ARC-AGI-1 evaluation puzzles and measures which wrong answers can be repaired within the proposed edit set.

[Color conservation and matched frontier retries](color-conservation.md) follows 107 puzzles with GPT and Claude submissions and separates invalid triggers from discarded correct alternatives.
