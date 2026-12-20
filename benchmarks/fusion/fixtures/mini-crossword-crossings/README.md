# Fusion by crossword crossings

This offline experiment asks whether two language models can contribute different
words to a single answer. Each puzzle is a five-by-five English crossword. The
decoder sees only proposed words and the 25 positions at which entries must
agree. All reference letters stay outside the decoder. This is a caller-side
workload with a known constraint, not a change to the gateway.

## Replay

Use Python 3 and the three files from the pinned [Tree of Thoughts release](https://github.com/princeton-nlp/tree-of-thought-llm/tree/8050e67d0e3a0fddc424d7fa5801538722a4c4cc).
Pass local paths. The replay checks their Git blob IDs, every model request
fingerprint, the frozen 60-puzzle roster and all 200 original GPT-4 grades.

```sh
python3 -m unittest -v test_crossings
python3 replay.py \
  --puzzles /path/to/mini0505.json \
  --historic /path/to/mini0505_0_100_5.json \
  --samples /path/to/gpt-4_0.7_naive_standard_sample_10_start0_end20.json
```

The [full corpus](https://github.com/princeton-nlp/tree-of-thought-llm/blob/8050e67d0e3a0fddc424d7fa5801538722a4c4cc/src/tot/data/crosswords/mini0505.json),
[historical roster](https://github.com/princeton-nlp/tree-of-thought-llm/blob/8050e67d0e3a0fddc424d7fa5801538722a4c4cc/src/tot/data/crosswords/mini0505_0_100_5.json)
and [standard GPT-4 outputs](https://github.com/princeton-nlp/tree-of-thought-llm/blob/8050e67d0e3a0fddc424d7fa5801538722a4c4cc/logs/crosswords/gpt-4_0.7_naive_standard_sample_10_start0_end20.json)
belong to the original study. The checked-in JSONL contains normalized local
model outputs with stop reasons, token counts and request hashes. It omits source
clues and raw completions. The historical predictions are archival samples
from an earlier GPT-4 and were never billed to this run.

## Design

Two local Ollama tags supplied 600 logical predictions. Qwen3-Coder-Next has
79.7B total parameters and Qwen3-Coder has 30.5B. Both use sparse activation.
Exact tags and weight digests are in `replay.py`. Both use temperature 0, seed
41, JSON output and a 240-token cap. Each model takes one direct shot using
all ten clues. In each of two additional prompt styles (A and B), the model
supplies three ranked words per clue in separate Across and Down calls.
Malformed, missing and truncated guesses remain in every denominator.

The historical panel contains all 20 published test puzzles. The prespecified
clue-content filter excluded zero-based source indices 38, 46, 77 and 98.
That left 132 distinct eligible nonhistorical puzzles. Sort them by SHA-256
of the UTF-8 string `crossword-crossings-v1/` followed by the ten original
clues joined with newline characters. The first 40 form two consecutive
groups of 20. Prompts, splits, decoder and primary mix were
frozen before generation. These public puzzles can occur in training corpora.

Each ballot awards three, two or one point by candidate rank. Per entry, the
decoder chooses from the union of at most six suggested words. It maximizes
matching crossing letters, then rank support, then lexicographic order. A
disputed cell goes to the word with more matching crossings, then higher
support. Across wins a tie. The resulting word can differ from every submitted
candidate. `covered_entries` counts slots whose correct answer was proposed,
so it measures candidate coverage rather than a bound on word reconstruction.

The primary mixture uses the larger model on prompt A and the peer on prompt B.
The matched four-call controls use one model for both prompts. Reverse mixing,
one-model A-only two-call runs and direct answers are secondary comparisons.
On the historical panel, the hybrid combines large-model A with the first two
archived GPT-4 completions. The GPT-4-only pool uses its first four. Historical
completion counts do not imply equal token budgets, pricing or latency.

## Results

Each panel has 200 scored words across 20 puzzles. The table counts exact
words in the final returned grid. None of the arms solved a whole puzzle.

| Workflow | Local calls + archived completions per puzzle | Discovery | Confirmation | Historical |
| --- | ---: | ---: | ---: | ---: |
| 79.7B direct | 1 + 0 | 15 | 23 | 17 |
| 30.5B direct | 1 + 0 | 17 | 15 | 11 |
| 79.7B prompt A | 2 + 0 | 46 | 40 | 36 |
| 30.5B prompt A | 2 + 0 | 44 | 36 | 30 |
| 79.7B both prompts | 4 + 0 | 59 | 59 | 52 |
| 30.5B both prompts | 4 + 0 | 45 | 41 | 38 |
| 79.7B A + 30.5B B (primary) | 4 + 0 | 53 | 51 | 49 |
| 30.5B A + 79.7B B (secondary) | 4 + 0 | 67 | 64 | 53 |
| Archived GPT-4 first | 0 + 1 | — | — | 29 |
| Archived GPT-4 first four | 0 + 4 | — | — | 33 |
| 79.7B A + first two GPT-4 | 2 + 2 | — | — | 30 |

On confirmation, the primary mixture recovered 51 words against 59 for the
larger model's four calls. It improved four puzzle word scores and worsened
nine relative to that control. Reverse assignment recovered 64, with 335/500
letters against 315/500 for the larger model. The reverse mix used 15,886
local tokens against 15,065. The same call count did not give identical token
or hardware cost. This secondary comparison motivates prospective replication.

Across 600 unique local requests, 599 completed normally and one reached the
token cap. The replay returns per-panel input/output tokens, historical sample
counts, candidate coverage, paired outcomes and the digest of predicted boards.
Combining earlier GPT-4 samples with local proposals also fell below the
large-model four-call control on the historical panel.
