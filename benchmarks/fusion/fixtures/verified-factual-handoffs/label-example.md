# Does the example answer label steer the judge?

On 26 disputed entity links the 70B Llama judge saw the same two titles twice, with their positions reversed. It chose the first displayed label twice on 18 cases. Its system instruction illustrated the output format using the literal label C1. This follow-up tests that wording on the original disputes. [Blinded runoff](entity-runoff.md)

Use all 52 earlier order-specific judgments as the C1 baseline. Send the exact same requests with two changes tested separately. The C2 treatment changes one digit in the example. The neutral treatment replaces the final example sentence with an instruction to return a single key named choice whose value is the chosen label. The neutral treatment therefore tests a whole wording change. Candidate IDs, displayed titles, option order, passage, model, decoding seed and JSON mode stay fixed. Both alternatives are captured for every dispute, including cases on which both readers proposed incorrect entities.

The primary diagnostic counts displayed C1 answers out of 52, paired by the original request, and passages where the number of C1 answers fell or rose across the two orders. The 52 readings come from 26 passages. A displayed label and an underlying entity are distinct when order reverses. Report entity-order sensitivity and run the original serving rule across the full 96-passage population. The 70 agreements consume both proposals and trigger no judgment. The other 26 receive one judge call and receive a second only when the first supports the challenger. No new first-stage model calls are charged to acquisition.

```sh
python3 -B label_example.py acquire DATA_DIR retrieval-width-v1.jsonl entity-runoff-v1.jsonl label-example-v1.jsonl
python3 -B label_example.py replay DATA_DIR retrieval-width-v1.jsonl entity-runoff-v1.jsonl label-example-v1.jsonl --expect-sha256 JOURNAL_DIGEST
```

The two input receipt digests come from the committed width and runoff results. This is a mechanism check on a known failure set. It cannot establish population transfer of a revised prompt.

## Results

| Example | C1 / 52 | C2 / 52 | Disputes where reversal changed the entity / 26 | Stable route correct / 96 | Serving calls | Serving tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| C1 | 43 | 9 | 19 | 75 | 229 | 47,174 |
| C2 | 18 | 34 | 8 | 75 | 230 | 47,324 |
| No literal label | 34 | 18 | 12 | 75 | 229 | 47,322 |

Changing only the example digit caused 25 readings to switch from C1 to C2. None switched in the opposite direction. Twenty of the 26 passages received fewer C1 answers across their two displays and the remaining six were unchanged. Replacing the example sentence with the neutral wording flipped nine readings to C2 and none to C1. All comparison outputs were valid.

The actual two-order policy started from 74 correct Llama incumbents. The original example produced one gain and zero losses, the C2 example produced three gains and two losses, and the neutral wording produced two gains and one loss. The interventions moved preferences and reduced order sensitivity, but each finished at 75 correct. Display stability alone would have favored a different prompt without delivering an additional correct link. These findings apply to this pinned Llama model and the disputed binary choices.

The additional 104 local requests consumed 15,108 tokens. The sealed journal digest is `f86c99a6584ad7f36271c1d237ca4c154ec7cb4054d84a6d7d2c8e29fb481c50`. [Complete aggregates and transitions](label-example-results.json)
