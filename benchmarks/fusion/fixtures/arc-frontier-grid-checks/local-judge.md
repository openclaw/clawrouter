# Can an 80B judge identify the better frontier grid?

A local Qwen3-Coder-Next judge recovered two Gemini 3 Deep Think errors and lost one correct answer on 16 ARC-AGI-2 disagreements. Starting with GPT-5.4 high on the same boards, the judge delivered eight correct answers, tying GPT alone. Ten of the 16 decisions changed when the alternatives exchanged positions. The observed result gives no reason to enable this policy over GPT on this panel.

## Three disjoint panels

Each row below represents one test board per puzzle on which the two named workers returned different valid grids. The judge received every training pair, the test input and the two candidate grids. It saw neither the worker names nor the reference answer. Each board was presented twice with the candidate order reversed. The chooser switched from the incumbent only when both presentations selected the peer. Each worker's first guess came from the pinned public archive. [ARC Prize submissions](https://huggingface.co/datasets/arcprize/arc_agi_v2_public_eval/tree/026789c1c12a4c34580a32e84dcaf5630d7e8f31) · [Puzzle boards](https://github.com/arcprize/ARC-AGI-2/tree/f3283f727488ad98fe575ea6a5ac981e4a188e49/data/evaluation)

| Ballot | Incumbent / peer | Boards | Incumbent | Peer | Either correct | Delivered |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Short evidence and a choice | GPT-5.4 Pro xhigh / Gemini 3.1 Pro preview | 24 | 14 | 5 | 19 | 14 |
| Choice with an abstain option | Gemini 3.1 Pro preview / Claude Opus 4.8 high | 15 | 10 | 3 | 13 | 10 |
| Two integer choices | Gemini 3 Deep Think preview / GPT-5.4 high | 16 | 2 | 8 | 10 | 3 |

The first ballot hit its 192-token output limit on all 48 calls. Those partial responses counted as abstentions. On the second panel, all 30 calls completed with an explicit abstention. The judge also abstained on six presentations of three easy puzzles with known answers. Their transformations replaced one color, reflected each row or duplicated each row horizontally.

For the third panel, the model had to choose 1 or 2. The caller could still abstain when the two presentations disagreed. Before the frontier assessment, the judge had to pick correctly on at least five of the six control presentations, cover both positions and pick correctly both ways on at least two puzzles. It met those thresholds exactly. On frontier boards it consistently selected Gemini twice and GPT four times. Nine times it picked the first position both ways, and once it picked the second both ways. The four switches from Gemini produced two rescues and one harm (two-sided exact paired sign test, p = 1). A further 26 eligible disagreements were reserved for replication if the policy beat both fixed workers. It missed that condition. These small panels used different workers and puzzle sets, so their scores cannot isolate the effect of changing ballot format.

## Reproduce

Run the scorer from this fixture directory. The optional second command checks both archived answers and their exact grades for every frontier row. Use the same source layout as the [original replay](README.md).

```sh
python3 local_judge.py
python3 local_judge.py --source /path/to/pinned-arc-files
python3 -m unittest discover -p 'test_*.py'
```

The CSV includes the incumbent's position in the first presentation. In both vote columns, 1 and 2 always mean the positions **as presented**. The second presentation reverses those positions. The six control rows use the known correct grid as the incumbent and the unchanged input as the foil. Input and output token counts sum both presentations. [Ballots and outcomes](local-judge.csv) · [Exact system prompts and response schemas](local-judge-prompts.json)

Inference used the cached Ollama `qwen3-coder-next:q4_K_M` manifest `ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074`, temperature zero, seed 173 and an 8,192-token context. Each grid row was encoded as contiguous color digits. Training input/output pairs came first, then the test input, then the two labeled candidates. Inputs were capped at 16,000 UTF-8 bytes. The two compact formats allowed 32 output tokens. There were 110 scored frontier ballots, 12 scored control ballots and one additional unscored local transport check. Frontier generation was historical. The judge ran locally. The model name reports total parameters for this mixture-of-experts architecture. [Model card](https://huggingface.co/Qwen/Qwen3-Coder-Next)

For each puzzle choose the lowest-index disagreement that fits the input limit. Panel one took the first 24 of 27 eligible puzzles from the original common roster, sorted by the SHA-256 of `frontier-judge-v1:` plus task ID. Panel two excluded those 24 IDs and used all 15 eligible disagreements for its pair. Panel three excluded both preceding panels and took the first 16 of 42 eligible puzzles, sorted by SHA-256 of `heldout-two-choice:` plus task ID. The CSV binds the actual board and order used. The judge comparisons were frozen before scoring each panel. The public benchmark had previously been studied in aggregate.
