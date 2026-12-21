# Fixed-choice Fusion with 405B, 123B and 72B models

On 803 single-answer questions, the primary dense-model vote (405B Llama,
123B Mistral and 72B Qwen) scored **755** against **757** for Llama alone.
It rescued four Llama misses and spoiled six correct answers. A prespecified
supplementary vote from Llama, GPT-4o and Claude 3.5 Sonnet scored **758**,
with nine rescues and eight harms. All five models tied Llama at 757. Pool
membership and tie priority were fixed before inspecting predictions.

The [Stanford HELM MMLU](https://crfm.stanford.edu/helm/mmlu/latest/) releases
provide the original test inputs, option order, model responses and per-instance
scores. These are historical runs of named model versions. There were no live
model calls in this experiment. The three open-model checkpoints are
[Llama 3.1 405B](https://huggingface.co/meta-llama/Llama-3.1-405B-Instruct),
[Mistral Large 2407](https://huggingface.co/mistralai/Mistral-Large-Instruct-2407)
and [Qwen2.5 72B](https://huggingface.co/Qwen/Qwen2.5-72B-Instruct).

| Subject | Questions | Llama 405B | Mistral 123B | Qwen 72B | GPT-4o | Claude Sonnet | Dense three | Llama + GPT + Claude | All five |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| High school geography | 198 | 189 | 185 | 184 | 189 | 186 | 188 | 190 | 187 |
| Marketing | 234 | 225 | 220 | 223 | 220 | 223 | 225 | 226 | 227 |
| Sociology | 200 | 188 | 182 | 185 | 189 | 191 | 188 | 191 | 191 |
| World religions | 171 | 155 | 148 | 154 | 151 | 154 | 154 | 151 | 152 |
| Total | 803 | 757 | 735 | 746 | 749 | 754 | 755 | 758 | 757 |

Votes use equal weights. Abstentions contribute nothing. A tie goes to the
earliest tied participant in each pool's displayed order. Llama abstained
three times. The other four answered every question. On 782 questions at
least one member of the Llama/GPT/Claude trio was correct. Its vote recovered
758 of those. This gap measures the room for a better selection rule on this
archive. Across four subjects weighted equally, accuracy was 94.09% for that
trio and 94.06% for Llama. Public exam questions and four subject areas limit
the scope of the comparison.

## Calls that can affect the answer

The live fixed-choice runner knows each worker's weight and tie priority. When
the unheard votes can at best force a tie they would lose, it can return the
same answer as a full call sequence. The replay below compares the previous
strict-lead rule with the current runner on exactly the same observations.

| Panel in call and tie-priority order | Always call all | Previous stopping rule | Current runner | Correct |
| --- | ---: | ---: | ---: | ---: |
| GPT-4o, Claude | 1,606 | 1,606 | 803 | 749 |
| Llama, Mistral, Qwen | 2,409 | 1,659 | 1,656 | 755 |
| Llama, GPT-4o, Claude | 2,409 | 1,655 | 1,652 | 758 |
| Llama, Mistral, Qwen, GPT-4o, Claude | 4,015 | 2,513 | 2,505 | 757 |

The two-worker row is a separate check of the scheduling change. With equal
weights, GPT-4o's first valid answer wins regardless of Claude's answer. This
does not describe how a draft-and-critique workflow behaves. For the five-model
pool, 8 of the 1,510 avoided calls are attributable to the new tie rule. Each
early result was compared with the actual runner in full-panel mode. These are
counterfactual call counts, with no measured billing or latency savings.

## Reproduce

Run from this directory. The first two commands use only checked-in response
letters and references. The Python report includes scores per subject, macro
accuracy, abstentions, paired rescues and harms and oracle coverage.

```sh
python3 votes.py
node calls.mjs
python3 -m unittest -v test_votes
```

The optional source check retrieves 80 generation-pinned public Google Cloud
Storage objects, 1,881,931 compressed bytes in total. It verifies object length
and MD5, decoded SHA-256, all 4,020 native predictions and official exact-match
scores. It reuses verified local files on subsequent runs.

```sh
python3 verify.py /path/to/helm-cache
python3 votes.py --verify-source-dir /path/to/helm-cache
```

All 804 source questions align by subject, question text and ordered answer
texts across all five runs. One sociology question has two identically worded
correct alternatives. The prespecified primary analysis requires one correct
letter. The all-official sensitivity includes it, increasing every total by
one. No sample supplies alternative-token log probabilities, so this archive
can test categorical voting only. The generation and checksums for every source
file are in [the manifest](sources.jsonl).

The [same-prompt adjudicator comparison](dense-peer/archive.md) measures what changes on GPT/Claude disagreements when the independent third model grows from 8B to 70B to 405B.

The [local 70B ballot and review study](dense-peer/README.md) includes runnable callers and paired outcomes.

The [consensus audit](consensus-audit.md) tests whether similar answer options identify wrong GPT/Claude agreements that an independent 405B reader can correct.

[Pooling complete option scores](../large-reader-score-pool/README.md) compares first-choice voting with equal and fitted probability mixtures on four larger readers.
