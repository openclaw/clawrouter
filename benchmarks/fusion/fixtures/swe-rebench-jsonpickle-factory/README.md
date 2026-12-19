# Can a second frontier writer preserve a working mapping?

This fixture replays six real Astra and DeepSeek generations for SWE-rebench instance `jsonpickle__jsonpickle-588`. A standard Python defaultdict could lose a user entry named `default_factory` during an encode/decode round trip. The encoder already used that name to store the factory.

**Prospective test.** Only the public issue and parent were available to the two writers. GPT-6.3 Astra and DeepSeek V4 Pro saw the same localized encoder function and had the same 256-token output cap. The original three-draw design exceeded the available worst-case reservation in an offline preflight. We removed the repeat Astra draw before any provider call.

The Astra draft passed the reported example, all seven previously working mapping checks and six withheld checks. DeepSeek abstained. With or without the preservation checks, the native selector delivered the Astra draft. The released suite found two regressions involving local function factories. The direct and delivered programs each fixed 1/1 target and preserved 80/82 existing labels. This is case 14 in a fixed repository sequence with an evolving protocol.

**Development test.** After opening the released grades we added eight factory observations. They cross two local factories (produce zero or an empty list), presence of the colliding key and shared or single mappings. We gave one ordinary zero-factory observation to a DeepSeek reviser and retained a neutral revision control. Neither produced a passing repair. We then handed the actual applied Astra source to Astra and DeepSeek, exposing only the added condition for editing. Both saw the same observation. Admission required the original eight visible checks plus that one factory check. No reference code or released tests went to a writer.

| Program | Mapping checks / 14 | Local factory checks / 8 | Released fix / 1 | Preserved / 82 |
| --- | ---: | ---: | ---: | ---: |
| Parent | 8 | 4 | 0 | 82 |
| Initial Astra and delivered prospective panel | 14 | 0 | 1 | 80 |
| Either whole-draft DeepSeek revision | 14 | 0 | 1 | 80 |
| Applied Astra draft + Astra condition | 14 | 4 | 1 | 82 |
| Applied Astra draft + DeepSeek condition | 9 | 4 | 0 | 82 |
| Upstream reference | 13 | 8 | 1 | 82 |

The applied-source selector chose the Astra revision. Its four remaining failures all combined a callable factory with the colliding key. The reference did handle those four, but lost a user entry with a `None` factory in the separate 14-case panel. Passing the released suite certified neither behavior. The original issue had disclosed a suggested encoding approach, and the operator localized the editable source. This study does not isolate the benefits of localization, model choice and prompt design across tasks.

Astra's direct call cost $0.006024. The initial mixed pool cost $0.006645. A targeted Astra condition cost $0.003424, the DeepSeek condition $0.000526. The paired development guard stage costs $0.009974 including the upstream Astra draft. Two additional DeepSeek revisions took the total recorded tariff across all six generations to $0.012828. Native pool costs in `case.json` are incremental. For the standalone cross arm, `selected: null` records the abstention; `fallbackOrSelected` includes the external direct fallback and its generation is priced separately.

## Replay

Use Node 22.16+ and Python 3.12. Supply the [upstream source archive](https://codeload.github.com/jsonpickle/jsonpickle/tar.gz/8fcc1a7a0d22943d8343453b6532aaed45d445d3). The replay extracts the verified archive into a temporary directory and runs the actual edit-union workflow. The consumer probes only decode values encoded from ordinary local Python objects. No model calls are needed.

```sh
python -I -B replay.py /path/to/source.tar.gz
python -I -B replay.py /path/to/source.tar.gz --release-row /path/to/instance.json
```

For the second command use a virtual environment with the pinned packages in `requirements.txt`. The optional JSON is the single matching row of [Nebius SWE-rebench leaderboard](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet). The replay validates both patches and both released node lists before running pytest. Two preservation labels are Ruff checks, enabled explicitly using the project's pytest plugin. The test module duplication comes from the published command. [Upstream revision](https://github.com/jsonpickle/jsonpickle/tree/8fcc1a7a0d22943d8343453b6532aaed45d445d3) · [Upstream license](upstream-LICENSE.txt)
