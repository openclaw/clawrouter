# Does choosing the better-cited answer help people?

The ALCE authors published human usefulness and citation-support ratings for four workflows on the same 100 ASQA and 100 ELI5 questions. Their archive includes direct GPT-3.5, Vicuna-13B, GPT-3.5 reranking four samples, and an interactive GPT-3.5 retrieval workflow. This tests whether different ways of using one model can explain an apparent multi-model gain. The outputs and judgments are historical. [ALCE paper](https://aclanthology.org/2023.emnlp-main.398/) · [Human evaluation protocol and records](https://github.com/princeton-nlp/ALCE/tree/246c476a4edfc564266b7346b6e29ef4861ae937/human_eval)

For each available answer use the archive's automatic prediction of the fraction of sentences fully supported by their citations. Choose the highest fraction, preferring the first workflow on a tie. Order the pool as direct, Vicuna, four-sample rerank, interactive. The two fixed smaller pools are direct plus Vicuna and direct plus rerank. The selector receives only the automatic fractions for its candidates. Human scores come into play after selection. This selects a complete answer and its citations.

Average the human-labeled fraction of supported sentences per answer with one vote per question. Assign zero coverage to zero annotated sentences. Compare the corresponding 1–5 human utility ratings only where all four workflows' utility and citation records match on the question and answer after stripping numeric citation markers and normalizing whitespace. This leaves 98 ASQA and 95 ELI5 questions for utility. Verify both file checksums and join by actual question text across arms.

| Candidate workflows | ASQA support | ELI5 support | ASQA utility | ELI5 utility |
| --- | ---: | ---: | ---: | ---: |
| Direct GPT | 74.69% | 50.82% | 3.77 | 3.45 |
| Vicuna | 51.60% | 13.41% | 3.89 | 3.58 |
| Four-sample GPT rerank | 79.35% | 59.74% | 3.69 | 3.51 |
| Interactive GPT retrieval | 66.48% | 50.95% | 3.87 | 3.77 |
| Choose between direct GPT and Vicuna | 76.09% | 52.05% | 3.91 | 3.52 |
| Choose between direct and reranked GPT | 80.16% | 58.50% | 3.84 | 3.46 |
| Choose among all four | 80.82% | 63.67% | 3.95 | 3.61 |
| Choose among the three GPT workflows (post-hoc) | 83.32% | 63.33% | 3.90 | 3.59 |

The primary two-family selector fell below four-sample GPT on human citation support on both datasets. Across all four workflows, automatic selection beat that fixed baseline by 1.48 and 3.93 percentage points. On ELI5 the same selector lost 0.16 utility points to fixed interactive retrieval. The reranked arm alone uses four samples, and the interactive arm has its own retrieval calls; the released human tables do not establish token or dollar parity. A selector would need to obtain and score every candidate it considers.

After observing the four-workflow result, remove Vicuna and retain the original tie order to measure how much the extra family contributed. Adding it back cost 2.50 support points on ASQA (two wins, six losses) and gained 0.33 on ELI5 (one win, zero losses). On ASQA, eleven of the thirteen switches to Vicuna were automatic-score ties. These ties cost 3.00 support points under the frozen order; the two strict wins added 0.50. On ELI5 the 0.33-point gain came from a strict win. This comparison is descriptive. It offers no qualification of current ClawRouter models, retrieval or serving latency. [Paired scores, selection counts and hindsight bounds](results.json)

## Reproduce

Save the two original JSON files from the pinned [author directory](https://github.com/princeton-nlp/ALCE/tree/246c476a4edfc564266b7346b6e29ef4861ae937/human_eval) into one local directory. Run `python3 replay.py CACHE_DIRECTORY` and `python3 -m unittest discover` from this fixture. The replay uses only the Python standard library. The human ratings and candidate outputs are the ALCE authors' work.
