# Choosing between passing monitor metadata repairs

This fixture replays 12 recorded generations from GPT-6.3 Astra and DeepSeek V4 Pro on SWE-rebench instance `allenneuraldynamics__aind-data-schema-1677`. A caller reported trouble importing `GenericModel` and loading a monitor with brightness but no unit. The pinned parent already supported the import. It rejected brightness 50 without a unit.

The first four calls were a prospective trial. All four saw the public issue before any released tests were opened. Only the Astra direct writer changed the program. Its repair passed all nine selector checks and five withheld checks, but failed the released fix and all three adjacent checks. It gave an empty monitor a brightness unit and missed the corresponding contrast behavior.

The other eight calls were development comparisons after grading. Each model received two revision prompts and saw the original draft, with or without concrete discrepancies. Neither revision strategy fixed contrast. Next, each model was prompted about both settings as a whole writer and about contrast alone as a specialist. The separate brightness specialist was the previously recorded neutral Astra revision. The selector used nine public and three adjacent checks. The final comparison also required matching six outcomes from the unmodified parent. Those six controls were chosen after inspecting where the candidate behaviors differed.

| Selected program or control | Reference behavior / 60 | Released fix / 1 | Released preservation / 68 |
| --- | ---: | ---: | ---: |
| Parent | 54 | 0 | 68 |
| Initial direct writer and initial panel | 55 | 0 | 68 |
| Astra brightness specialist alone | 57 | 0 | 68 |
| Astra contrast specialist alone | 57 | 0 | 68 |
| Two Astra specialists, native candidate-pair recovery | 60 | 1 | 68 |
| Astra brightness + DeepSeek contrast, forced diagnostic join | 56 | 0 | 68 |
| Whole-writer pool, cheaper passing repair (DeepSeek) | 54 | 1 | 68 |
| Same whole-writer pool, preserve explicit nulls (Astra) | 60 | 1 | 68 |

The cross-family specialist workflow actually abstained. The forced join above measures the rejected program. Both whole-writer selections in the table used the same two archived calls ($0.009952 at catalog rates). Checking six additional outcomes changed the winner. They cover values 0, 37 and 100 with an explicitly null unit for each setting. A single whole-task Astra call cost $0.008200. The two Astra specialist calls cost $0.016552, plus $0.005024 if generating the original draft for the brightness revision. Both candidates matched the reference on all 54 rows outside those six controls.

A second replay restricts selection to the original nine checks and varies only whether to preserve the parent on **all 24 brightness inputs with an explicitly supplied unit**. The router switches from DeepSeek to Astra. The selected patch goes from 27/30 to 30/30 on contrast, even though no contrast outcome enters that selection decision. This tests transfer to a sibling field within the same known issue. It was designed after observing both candidates. This is one repository and one draw per prompt.

## Can a reviewer find the missing check?

We asked four frontier calls for one JSON input each. The two Astra calls returned an input. Both whole-task writers passed the 12 public and adjacent checks and every released check. The cheaper draft scored 54/60 against the separate reference matrix. Each reviewer either saw the issue requirement alone or also saw anonymous excerpts of the two proposed fixes. Both models used low reasoning effort and a 128-token completion limit. No reviewer received the reference, test grades, or outputs from another reviewer.

| Reviewer | Issue only | With both edits |
| --- | --- | --- |
| GPT-6.3 Astra | `{"brightness":50}` | `{"brightness":50,"brightness_unit":null}` |
| DeepSeek V4 Pro | Truncated | Truncated |

The issue explicitly changes how an *omitted* unit is handled. We preserved the parent's observed behavior for an *explicitly supplied* unit. Only the comparative Astra input distinguished the two fixes under that rule. The parent and the Astra fix rejected the explicit null. The cheaper fix silently converted it to percent. The selector chose the matching Astra fix and scored 60/60, including 30/30 on contrast. The other three arms kept the cheaper fix and scored 54/60, including 27/30 on contrast. No contrast input entered selection.

The four reviewer calls cost $0.004143 at catalog rates. The two original writers cost $0.009952, so using those two writers and just the comparative Astra reviewer cost $0.011744. A single direct whole-task Astra writer already scored 60/60 for $0.008200. Both successful roles here came from the same family. The case and excerpts were chosen after earlier grading. The issue-only Astra control was collected separately after the other three calls settled. One draw per condition and two truncated responses do not establish a provider ranking.

The ordinary offline replay replays both submitted inputs and both truncated attempts, then emits the actual outcomes, selected programs and sibling scores under `reviewers`. The prompt components, source excerpts, limits, observed statuses and costs are in `review-inputs.json`. Comparative Astra saw the excerpts in listed order, and comparative DeepSeek saw them reversed.

## Offline reproduction

Use Node 22.16+ and Python 3.12 with the packages in `runtime-requirements.txt`. Supply the pinned [upstream source archive](https://codeload.github.com/AllenNeuralDynamics/aind-data-schema/tar.gz/c1d1457d99927bdf79dbbdc6194e6449561c57e9). The script verifies the archive SHA-256 before extraction, works on a temporary copy, and never calls a provider. Run from this fixture directory with the prepared Python interpreter.

```sh
python -I -B replay.py /path/to/source.tar.gz
python -I -B replay.py /path/to/source.tar.gz --release-row /path/to/instance.json
```

The optional JSON object is the matching row from the [SWE-rebench leaderboard dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39). The recorded task-table SHA-256 is `1497b218db0a8259d22471812f0de12b779c699daf741b930d68bc717636f0bf`. It must contain the pinned test patch and both ordered node lists. This mode runs the five upstream pytest modules and checks the release grades. Without the row, the replay checks program digests, the 17 consumer assertions, the 60-case matrix and the native selector's actual output for all seven policies.

The matrix derives the two sibling field names from the **parent** Pydantic schema, comparing both the value and unit definitions after removing titles and descriptions. For each field it crosses six value states with five unit states. Each comparison measures acceptance, serialized value, serialized unit and serialization round trip. The scorer obtains reference outcomes by applying the recorded upstream patch. In addition to their named consumer checks, `whole_preserve` checks six parent explicit-null outcomes across both fields and `reported_preserve` checks all 24 parent brightness outcomes with an explicitly supplied unit. The released labels and reference patch are used for scoring only. Upstream's MIT license accompanies the patch.

The same replay compares the two pair-order policies across all six orders of the three specialist patches and at limits of four and six checks. It reports the number of accepted repairs and verifier calls for each policy under `pairOrders`.
