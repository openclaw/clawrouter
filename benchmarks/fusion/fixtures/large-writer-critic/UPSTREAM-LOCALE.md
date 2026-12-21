# A repair that passed the differential checks still missed German locale

The original writer-and-critic study found one patch that passed every example for its repository. Qwen took over Llama's pretty-bytes draft and passed 3/3 public plus 47/47 held checks. The upstream project's own cases exposed an error that those 50 checks missed.

We replayed the 19 named cases from the upstream fix against every selected pretty-bytes patch. Only the AVA test import was replaced. The 237 equality and 15 throws assertion sites, including BigInt fixtures, run under Deno's Node compatibility layer. This exercises upstream test bodies with an assertion adapter. The original AVA runner and TypeScript declarations are outside the evaluation.

The unchanged parent passed 14/19. The reference passed 19/19. The takeover patch passed 18/19, including four cases the parent missed. Its remaining failure was under presentation options. For `prettyBytes(999500, {locale: 'de'})` it returned `1.000 kB`; upstream expects `1 MB`. Of the eight primary task/writer blocks, none of the putative full repairs therefore survived this additional check.

## Does showing that counterexample help?

Both models received the identical numbered partial patch and the count of examples it had passed. Each independently revised it once with and once without the exact German counterexample. The supplied example was the only difference within a model's two requests. All four used the same edit format, seed, context and output cap as the primary study.

Before these calls, we fixed 96 additional comparisons against the upstream reference. Four locale tags, decimal/binary units, positive/negative values, two unit scales and three boundary magnitudes give distinct inputs. None are in the primary tests or disclosed witness. The new inputs deliberately target the discovered bug class, so they measure local transfer. They are not a sample of general JavaScript repairs.

| Final revision on the identical partial patch | Initial checks / 50 | Upstream cases / 19 | New locale inputs / 96 |
| --- | ---: | ---: | ---: |
| No further edit | 50 | 18 | 80 |
| Qwen, counts only | 50 | 19 | 96 |
| Qwen, counts and counterexample | 50 | 18 | 80 |
| Llama, counts only | 21 | 1 | 16 |
| Llama, counts and counterexample | 50 | 18 | 80 |

Qwen's counts-only edit closed the remaining failure and gained 16/96 transfer inputs without losing a primary check. Adding the exact counterexample did not improve Qwen's result. For Llama the counterexample prevented the losses seen in its counts-only revision, while leaving the original failure. These are four raw outputs from a single preselected near-solution. They cannot establish that four calls, mixed families, or withholding a counterexample would win on fresh work.

The completed path consists of Llama drafting, Qwen critiquing and taking over, then Qwen editing again. The matched final-step comparison isolates who sees which evidence at that last step.

## Four logical calls on the same repository

After seeing the mixed success, we registered two retrospective controls. Each family drafted, critiqued, revised and edited again without switching models. All three paths use the same counts-only fourth-step template, actual counts for the current file and a 768-token output cap on edits. Historical requests are reused by exact digest.

| Four-call path | Original checks / 50 | Upstream cases / 19 | New locale inputs / 96 | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Llama draft, Qwen critique and two Qwen edits | 50 | 19 | 96 | 8,484 | 1,135 |
| Four Qwen calls | 49 | 12 | 96 | 9,345 | 1,425 |
| Four Llama calls | 0 | 0 | 0 | 7,502 | 551 |

The mixed path outperformed both equal-call controls on this selected case. All-Qwen passed the 96 locale inputs but still failed seven other upstream cases, including BigInt and unit formatting. The all-Llama edit did not execute. These are equal call counts, with different actual token usage. The comparison does not estimate a prospective success frequency or cost at commercial prices.

## Reproduce

Run in this directory. Public patch verification uses Python 3.11+, Deno and pinned public inputs. A byte-identical native replay additionally needs the sealed local journal. Four fourth-step treatment calls and two additional control calls used installed models and incurred zero new paid inference.

```sh
python3 -B pretty_bytes_suite.py --fetch "$cache" | diff - pretty-bytes-upstream.json
python3 -B locale_repair.py verify "$cache"
python3 -B locale_repair.py replay "$cache" | diff - locale-results.json
python3 -B four_calls.py verify "$cache"
python3 -B four_calls.py replay "$cache" | diff - four-call-results.json
python3 -B -m unittest -q
```
