# Pick a chart reader by the field being requested

With the same **one call per question**, calibration by requested chart field scored **3,447/3,990** on CharXiv descriptive questions, up from 3,372 for the best fixed model. It rescued 218 Claude misses and introduced 143 errors. The paired 95% interval for the difference was **+0.92 to +2.85 percentage points** across source papers. The route picked Claude 3.5 Sonnet 2,249 times, GPT-4o 1,456 times and Gemini 1.5 Pro 285 times. Randomizing those choices within the held folds gave 3,336.09 correct on average, with the same counts for each model.

| Descriptive questions | Best fixed reader | Choose one reader | Fixed three-reader consensus |
| --- | ---: | ---: | ---: |
| Calibrate on other papers with Sonnet 3.5, GPT-4o and Gemini 1.5 Pro | 3,372 | **3,447** | 3,389 |
| Apply that assignment to Opus 3, GPT-4V Turbo and Gemini 1.0 Pro Vision | **3,190** | 2,991 | 2,887 |
| Recalibrate on other papers with the older models | 3,190 | **3,206** | 2,887 |

The best fixed model changed from Claude to GPT in the older pool. Recalibration gained 16 answers on that pool, with a paired interval of −0.37 to +1.17 points. Keep concrete model versions with their field mapping. A field assignment learned for one generation can make the next one worse.

On 1,000 reasoning questions the single-reader route always chose Claude and tied Claude at 602. The common transfer subset contains 998 reasoning questions. Recalibrating the older readers gave 365 versus 371 for fixed GPT. These results concern an explicitly supplied task field. They do not test identifying that field from arbitrary text.

## How calibration works

The descriptive benchmark already asks for a specified field, such as the title, legend labels, or an axis tick. The reasoning benchmark supplies an answer format. These request fields enter selection. Chart category, figure captions, answers and grades from the held paper do not. Score data from other papers is used only to calibrate.

Separate papers into five folds by a fixed hash of the paper ID. The released validation figures come from 979 papers. For each held fold and requested field, compare correct counts for each model on the other four folds. Ties use Claude, then GPT, then Gemini. Unknown fields fall back to Claude. An optional consensus arm uses the [unchanged raw-answer rule](README.md). Its utility subtracts 0.005 from a correct-answer unit per request beyond the first. Zero and 0.02 penalties are also reported. The penalty is an experimental preference, not a dollar price.

Allowing either a single model or the panel at the primary penalty produced the same choices as single routing on all 3,990 descriptive questions. Constraining the menu to Claude or the panel yielded 3,390 with 5,067 calls versus fixed Claude's 3,372 with 3,990. The larger numerical gain came from assigning the field to a reader. The field experiment was designed after seeing the first pool's per-field consensus breakdown. The unchanged transfer was specified before inspecting the older pool's outcomes. Recalibrating the older pool was a follow-up to its transfer failure. Figures, model outputs and graders all come from the same release.

Run in this directory with Python 3.10+. The download option fetches only missing pinned JSON. The report includes fixed readers, adaptive menus, actual request counts, a 500-permutation control and paired paper-bootstrap intervals.

```sh
python3 -B field_routing.py /path/to/charxiv-cache --fetch
python3 -B -m unittest test_field_routing
```

[Chart reader usage](../../../../docs/fusion-chart-reader.md) · [Source release](https://huggingface.co/datasets/princeton-nlp/CharXiv/tree/f441eb632fc62f6f777830a0f47619e6e86459b0/existing_evaluations)

To exercise the JavaScript caller as well, pipe the validated descriptive samples through the command below. It fits separate profiles on the four other folds, dispatches exactly one local request for each held field, and looks up the corresponding archived grade after the caller returns. The transport uses a placeholder chart question and performs no inference.

```sh
python3 -B field_routing.py /path/to/charxiv-cache --reader-input | node reader_replay.mjs
```
