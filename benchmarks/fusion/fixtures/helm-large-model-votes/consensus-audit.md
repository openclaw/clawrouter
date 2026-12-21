# When should a 405B reader recheck two agreeing peers?

On four follow-up subjects, GPT-4o and Claude 3.5 Sonnet gave the same wrong answer to 45 questions. Llama 3.1 405B independently answered 13 of those correctly. Accepting Llama on every agreement would also discard 30 correct peer answers. A caller needs a way to identify which agreements to challenge.

| Archived HELM outcome | Original subjects | Follow-up subjects |
| --- | ---: | ---: |
| Single-reference questions | 803 | 898 |
| GPT-4o / Claude / Llama 405B correct | 749 / 754 / 757 | 797 / 811 / 795 |
| Accept GPT/Claude agreement, else 405B | 757 | 812 |
| Same policy plus option-similarity audits | 758 | 813 |
| Extra 405B reads for audits | 74 | 80 |
| Audit rescues / harms | 1 / 0 | 3 / 2 |
| Expected net gain from auditing uniformly at the same per-subject quotas | −0.01 | −1.69 |
| No correct answer among all three | 21 | 41 |

The policy accepts a valid shared GPT/Claude answer. On other questions it takes the independent Llama response. Before inspecting outcomes we fixed a batch audit of the top 10% of agreements per subject, rounded down. Its score is the highest word-set Jaccard similarity between the agreed answer text and any other option. Ties use a hash of the question identity. When selected, Llama has the final say. The rule needs the full subject batch to allocate its quota.

Of the 88 follow-up cases without a valid shared answer (87 disagreements and one abstention), at least one peer was right in 78. Llama was right on 46 of those. Both peers missed on the other ten and Llama supplied the correct third answer once. Among all 898 questions, 857 had a correct answer somewhere in the pool. This oracle uses the reference and cannot make a routing decision for a caller.

The extra audits improved one answer net on each panel. The follow-up audit used 1,964 logical reads, versus 1,884 for the plain agreement policy and 898 for Claude alone. This is too small an observed accuracy difference to recommend the extra calls. These are public, previously studied MMLU subjects and archived single generations. Counts describe policy replay. No deployment, measured pricing or live latency follows from this test. The [earlier size comparison](dense-peer/archive.md) used different subjects and also found recoverable consensus errors.

## Reproduce

Run from this directory. The first command verifies source bytes, native question and option order, rendered requests and official exact-match scores. It prints totals and every subject, including exclusions. The original and follow-up panels use separate directories and public generation-pinned manifests. The follow-up runs use the same historical model tags as the original panel. [Stanford HELM MMLU](https://crfm.stanford.edu/helm/mmlu/latest/)

```sh
python3 -B consensus_audit.py /path/to/helm-cache
python3 -B -m unittest -q test_consensus_audit
```

To populate a missing cache from the published objects, use the existing downloader. It verifies and reuses files already present.

```sh
python3 -c 'from pathlib import Path; import sys; from votes import HERE,read_lines; from verify import download,sources; d=Path(sys.argv[1]); download(d,[r for r in sources() if r["model"] in ("gpt","claude","llama")]); download(d/"confidence-transfer",read_lines(HERE/"consensus-transfer-sources.jsonl"))' /path/to/helm-cache
```
