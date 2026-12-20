# When is a second model worth calling for the requested language?

An English instruction can ask for a Japanese answer. If the first answer contains a paragraph of Latin text and no Japanese letters, a caller has a cheap reason to try another model. We tested that decision on archived responses from four larger models. This is a caller-side, opt-in benchmark helper.

## Use with a prose request

Supply the writing system the user explicitly requested. Keep provider admission, deadlines, usage receipts and cost reservations in the caller's existing invocation path. The callback runs at most once. Its exceptions propagate to the caller.

```js
import { selectResponseScript } from '../../../../scripts/fusion-response-script.mjs';

const first = await invoke(primary, messages);
const result = await selectResponseScript('Jpan', first.content, async () => {
  const next = await invoke(peer, messages);
  return next.content;
});
```

The first response must be a completed string. The selector ignores named double-brace placeholders, normalizes text to NFC and requests a peer only after five Latin runs of at least two letters and zero letters from the requested script. It accepts a peer with two or more target letters comprising a strict majority of its letters. Callers can supply a fourth argument `{ acceptPeer: text => matchesRequiredFormat(text) }` to require their own output contract. A failed content check retains the original. The rule abstains on Latin/unknown targets, first responses containing a target-script letter, and first responses below the five-run threshold. Chinese and Japanese share Han characters. This check alone cannot distinguish languages that share a script, score meaning or validate a program.

## Paired archive replay

The authors' release has 6,586 paired, nonblank answers per model pair. For six supported targets (Arabic, Hindi, Japanese, Korean, Russian and Chinese), there are 1,794 crosslingual requests and 900 monolingual requests. The other 3,892 pairs abstain. Each cell below counts whole answers classified as the requested language by Apple's system recognizer. One first call is charged per request and every probe costs a second logical call, including probes that return an unusable answer. The archive has no paired second sample of the same worker or per-call billing. [Pinned submissions and inputs](https://github.com/Cohere-Labs-Community/language-confusion/tree/0cfdbb4a64502648938c456b2fa9689968f22298) · [Language Confusion Benchmark paper](https://arxiv.org/abs/2406.20052)

| Crosslingual first → peer | Fixed first | Fixed peer | Selected | Probes | Replacements |
| --- | ---: | ---: | ---: | ---: | ---: |
| Command R+ → GPT-4 Turbo | 1,680 | 1,568 | 1,690 | 51 | 11 |
| GPT-4 Turbo → Command R+ | 1,568 | 1,680 | 1,645 | 120 | 78 |
| Mistral Large → Llama 3 Instruct | 887 | 610 | 992 | 473 | 113 |
| Llama 3 Instruct → Mistral Large | 610 | 887 | 963 | 838 | 353 |

The 1,794 crosslingual requests represent 113 base prompts with different target languages and placements of the language instruction. The builder verifies the common English text across languages, ordinal alignment to the original files and the shared text within placement variants. Clustered bootstrap intervals resample base prompts with all their rows. Command R+ gained 0.56 percentage points (95% interval 0.00–1.55). All ten rescues came from three complex prompts. Mistral Large gained 5.85 points (4.39–7.54) across 51 base prompts. Both stronger-first orders had zero whole-answer language regressions. Randomly probing the same number of rows and applying the same peer acceptance gives 1,680.57 and 928.66 expected passes respectively. Command R+ alone still exceeds both workers in the Mistral/Llama transfer pair.

The first pair informed the stricter peer acceptance rule. The second pair uses different models on the same prompts. On that transfer pair, allowing any two target letters would select 224 alternatives and yield 1,001 passes with Mistral first. Requiring a majority selected 113 alternatives and yielded 992. On monolingual prompts, Command R+ and GPT-4 Turbo each scored 896/900 with zero probes. Mistral first rose from 502 to 558/900 with 375 probes. Llama first rose from 216 to 490/900 with 572 probes.

The independent scorer also checks every physical line with at least 12 letters. Both responses must have a qualifying line. In the two stronger-first crosslingual orders, the scores went from 1,548 to 1,558 of 1,770 and from 639 to 679 of 1,761. This uses the macOS 26.6 arm64 recognizer without language hints. The authors used fastText and a separate word metric. Their reported generation limit was 100 tokens. A recognized response can be incomplete.

One of the ten Command R+ rescues asked for a TSV of museum exhibitions. The alternative was in Korean but supplied no table. A post-hoc audit considers all 18 language and placement variants of this one base request. It checks only for two adjacent tab-separated rows with the same number of nonempty fields. With Llama first, script-only selection reduced the number passing that format check from eight to seven. Supplying the format check to the selector retained all eight. No worker order produced an answer passing both this table check and requested-language recognition for that family. Exhibit accuracy was ungraded.

## Reproduce

Run from this directory with Node and Python 3.10+. Scoring the committed, text-free rows works without macOS, network access or provider credentials.

```sh
python3 score.py
python3 -m unittest test_score
node --test ../../../../test/fusion-response-script.test.mjs
```

For a full rebuild, place the four CSV files and original test_sets.zip listed in sources.json in one directory under their basenames. The builder checks the Git blob and byte count of each file. Compile the recognizer on macOS and write the regenerated cases.jsonl and coverage.json into an existing output directory. OS language-model revisions may change the predictions. The selector receives no recognizer grades.

```sh
swiftc -O recognize.swift -o "$BUILD_DIR/recognize"
python3 build.py "$RELEASE_DIR" "$BUILD_DIR/recognize" "$BUILD_DIR"
cmp cases.jsonl "$BUILD_DIR/cases.jsonl"
cmp coverage.json "$BUILD_DIR/coverage.json"
python3 audit_format.py "$RELEASE_DIR"
```
