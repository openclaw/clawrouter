# Does another writer resolve a missing button-state contract?

Six GPT-6.3 Astra calls repaired the same WTForms parent from the exact published issue and five original source modules. Two direct calls saw no drafts. Two calls saw anonymous diffs from two Opus 5 attempts. Two saw an Opus 5 and a GPT-5.6 Sol diff. Only production code entered the draft slots. All arms used the same editing instructions, medium reasoning and a 4,096-token output limit. Block B reversed draft order and input-field order. Each output was applied once without retry. This is one deliberately selected issue on which none of the ten archived repairs passed the registered tests.

| Inputs to Astra | Registered tests, block A | Block B | Browser and application checks, A / B |
| --- | ---: | ---: | ---: |
| Issue and parent code | 9/10 | 9/10 | 10/26 · 10/26 |
| Two Claude drafts | 0/10 collected | 9/10 | could not import · 10/26 |
| Claude and OpenAI drafts | 9/10 | 9/10 | 10/26 · 10/26 |

The original browser probe confirmed that five runnable repairs submitted the activated control's correct value. The registered suite additionally expects a display default to leave the Python field's data empty before submission. All five missed that requirement. In the other output the widget referenced a missing class, preventing collection. The six larger-writer calls cost $1.358884 at the recorded model tariff. Archived donor generation costs are unknown. The mixed arm supplied no additional registered solve.

## A concrete application consequence

We inspected the registered failure before designing this diagnostic. A form declares Save before Discard and supplies a nonempty default value for each button. Chromium activates Discard. Its entry list contains only `discard=discard`. Rebinding the uncorrected direct-A and mixed-A patches gives the following application state.

| Patch | Save field data | Discard field data | First action with non-None data |
| --- | --- | --- | --- |
| Both original writers | `"publish"` | `"discard"` | Save |
| Both supervised corrections | `None` | `"discard"` | Discard |

The two corrected variants each retain their writer's patch and change the field's handling of initial data. The field renders its original object/default value until it receives input and sets its submitted data only from the entry list. An explicit empty submitted string remains distinct from absence. This correction was written after diagnosis. It is separate from every model output and gives the same result on the direct and mixed repairs.

Both corrected variants passed 10/10 registered tests and 26/26 application checks. Both original variants passed 9/10 and 10/26 respectively. The 26 checks exercise four form configurations on the same issue, including declaration order, omitted and empty input, callable defaults, special characters, and existing fields. Each comparison ran twice against Chromium and the patched WTForms source. The registered reference also passed 26/26. This is evidence of a real application fix on one case. It cannot establish an advantage from mixing model providers.

## Reproduce

```sh
python3 -B replay.py
python3 -B replay.py --variant mixedA-state-repair > prediction.json
python3 -B -m unittest test_study
python3 -B check_actions.py --source "$PATCHED_WTFORMS" --python "$PROBE_PYTHON" --chromium "$CHROMIUM"
```

`replay.py` verifies all eight patch digests. Apply the emitted `model_patch` on pinned WTForms commit `22fb0dc9cc57327e5a7ce620f59d7f6da1788343`. Use a separate checkout per patch. The public consumer probes, Python dependencies and Chromium version are in the [parent benchmark](../README.md).

To rebuild any of the six actual gateway requests, place the verbatim task table's `problem_statement` in `statement.txt` and the full archived `model_patch` values in `O0.diff`, `O1.diff` and `S1.diff` in one directory. The exact trajectory IDs and source digests are in `study.json`. The tool filters production files, rebuilds the original numbered source spans, and checks the canonical gateway hash without sending a request.

```sh
node request.mjs mixedB "$WTFORMS_GIT" "$INPUT_DIRECTORY" > request.json
```

The archived inputs and public task derive from Nebius SWE-rebench under CC BY 4.0. Predictions contain WTForms source context under its included [license](LICENSE-WTForms.rst). [Task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Archived trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026)
