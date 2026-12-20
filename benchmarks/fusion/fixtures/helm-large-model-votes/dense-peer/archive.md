# Does a larger third model resolve the disagreement?

Stanford HELM published individual GPT-4o (2024-08-06), Claude 3.5 Sonnet (2024-10-22), and Llama 3.1 Instruct Turbo 8B, 70B and 405B outputs. The 1,975 rendered requests per model matched across all fields other than deployment and model identity. We checked all 9,875 predictions against the official exact-match scores before excluding 26 repeated instances and one question with multiple correct options. [HELM MMLU](https://crfm.stanford.edu/helm/mmlu/latest/)

| Policy | Initial four subjects (1,256) | Four confirmation subjects (692) |
| --- | ---: | ---: |
| GPT-4o alone | 1,164 | 591 |
| Claude alone | 1,168 | 615 |
| Llama 405B alone | 1,155 | 572 |
| Accept GPT/Claude agreement, else independent 8B | 1,160 | 584 |
| Same, independent 70B | 1,160 | 594 |
| Same, independent 405B | 1,170 | 603 |
| Vote with 405B, GPT takes a three-way tie | 1,172 | 607 |
| Vote with 405B, Claude takes a three-way tie | 1,174 | 609 |

There were 79 and 95 disagreements respectively. Both proposals missed on 5 and 9 of those. A complete ranking can express a second preference when the independent judge's top answer lies outside the offered pair. A separate limit is the 85 unanimous GPT/Claude errors. The 405B model independently answered 21 correctly, but a disagreement-only policy has no opportunity to consult it on those requests. A perfect selector of the two proposed letters could recover 66 of Claude’s 165 errors. The remaining 99 require an answer outside the pair. The existing `scripts/fusion-choice-cascade.mjs` plan/apply commands reproduced every GPT-priority vote. They requested 79 and 95 third answers for 2,591 and 1,479 total logical worker calls. These are public test questions from historical deployments. The cached study measures answer quality and logical calls. An all-question two-worker front end uses more calls than either fixed worker.

The initial subjects were public relations, psychology, macroeconomics and microeconomics. The confirmation subjects were management, econometrics, government and politics, and professional accounting. The compared GPT/Claude letters come from independent native completions on the same source choices. The archived adjudicator also solved the entire question privately. It never received the other workers’ answers. A GPT-priority vote on three different letters therefore returns GPT. An unrestricted independent adjudicator can return a third letter. Invalid adjudicator output falls back to the named priority worker.

## Reproduce

From this directory, use Python 3.10 or later. The first command optionally downloads the 160 generation-pinned Stanford objects (5,134,631 compressed bytes). Existing objects must pass checksum validation. The script verifies the model responses against the released scores, checks the original request fields and prints denominators, per-policy totals, rescues and harms. The unit tests run offline.

```sh
python3 panel.py /path/to/helm-cache --download
python3 -B -m unittest discover -p 'test_panel.py'
```

For another adjudicator, `--emit-inputs first` and `--emit-inputs confirmation` emit JSONL from a deterministic sample of up to 12 disagreements per subject. Rows include a question, its options, the two proposals and the source ID. The exported input excludes gold and the third model’s answer. These samples are enriched for disagreement; score end-to-end policies on the complete population.
