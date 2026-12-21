# Can a second translator correct a number?

On 704 text segments graded by the same human reviewer, Gemini 3.1 Pro scored 86.27/100. Requesting GPT 5.5 on a source-number mismatch and keeping GPT when it copied the source sequence scored 86.25. The 15 replacements earned four higher scores, six lower scores and five ties. Segments with a major error rose from 99 to 101. This benchmark gives no reason to enable the rule for ordinary translations.

## Where the opportunity disappeared

A perfect retrospective selector could have improved 156 of the 704 Gemini responses, for a final mean of 89.71. The source-number trigger would have requested a peer on 41 segments, **only nine** of which offered a higher-scoring GPT response. Even a perfect selector inside that gate could reach only 86.53. Checking for an absent four-digit year from 1000 through 2099 triggered zero times. In reverse, GPT started at 82.16. Of 28 hypothetical Gemini calls the rule selected two responses, both human-score ties. No model calls were made.

The 704 segments span 48 source documents and 20 language directions in the existing WMT26 document holdout. There were 1,144 paired items with both translations graded on the same screen. We excluded 440 with media in the source or displayed translations. An asset filename such as `figure17.png` cannot establish that the image contains “17”. We strip markup, including attributes, and compare visible ASCII digit groups (decimals or groups separated by comma or period stay together). Repeated grades get one vote per reviewer. The document-resampled 95% interval for the Gemini-first change was −0.269 to +0.232 cESA. The human grades only score published whole responses. [Organizer release and filtering procedure](README.md)

## A separate human evaluation

On the three published WMT24 MQM directions, the same rater assessed both systems on each of 1,670 matched segments. With GPT-4 first, 89 segments qualified to ask Claude 3.5. Six responses switched. Three lost a major/critical target-error flag and one acquired one, going from 150 to 148 flagged segments. All three rescues arose in Japanese→Chinese, the regression in English→German. Claude first went from 153 to 151 after 26 switches and 109 peer checks. The missing-year restriction changed no flag in either order. A flag here describes the whole translation; it does not establish that the numerical expression was the cause. Annotation span tags are removed before the decision. [Pinned WMT24 human ratings](https://github.com/google/wmt-mqm-human-evaluation/tree/29acd6999aaea3586378c9dcb58d8cc4820cede3/generalMT2024)

## A local edit versus handing over the paragraph

The WMT26 terminology replay compares the no-example GPT-5.6 Sol and Amazon Hyderabad Claude Opus submissions. These are archived workflows. Results below use the GPT-first order. The strict local edit borrows one source-supported number from a peer between two unique matching target words. The source-only control substitutes one differing number at the same sequence position. The full swap keeps the peer paragraph if its full number sequence matches the source and the incumbent's does not.

| Domain | Documents | Graded paragraphs | With source or reference digits | Reference sequences matched, GPT / source only / local / swap / Opus | chrF2, GPT / swap |
| --- | ---: | ---: | ---: | --- | --- |
| Machine tools, Spanish→Basque | 35 | 2,097 | 301 | 271 / 270 / 270 / 272 / 273 | 79.161 / 79.140 |
| Railways, Spanish→Basque | 28 | 1,380 | 373 | 304 / 310 / 305 / 320 / 309 | 76.844 / 76.868 |
| Mechanical engineering, English→Polish | 7 | 48 | 48 | 43 / 42 / 43 / 43 / 43 | 74.543 / 74.649 |
| Financial reports, Chinese→English | 53 | 53 | 53 | 4 / 4 / 4 / 4 / 3 | 77.933 / 77.933 |

All 123 documents aligned for both workers. Twelve paragraphs lacked a usable reference. An entire finance report is a single grading unit here, which makes exact sequence matches especially scarce. The strict local edit changed just two GPT paragraphs across all four domains. Its railway edit gained a reference match and its machine-tool edit lost one. The railway whole-paragraph result includes equivalent thousands formatting, valid reordering, and cases in which the peer copied an apparent source typography error. The reference measure rewards all three when the reference does likewise. chrF2 averages per-document character overlap. [Organizer terminology release](https://github.com/wmt-conference/wmt26-terminology)

## Replay

Use the existing pinned archives and Python environments documented in the two fixture READMEs. WMT24 uses the standard library, the WMT26 organizer builder imports NumPy, and the terminology replay uses sacreBLEU 2.5.1. The terminology script accepts an optional `--fetch` to fill missing pinned inputs. The source-number rule is independently implemented in the reference and human replays. The score-based upper bounds run only after deciding.

```sh
python3 mqm_numbers.py /path/to/generalMT2024
python3 frontier_numbers.py /path/to/annotations.json /path/to/07-build_synthetic_references.py
python3 ../wmt26-terminology-handoff/number_edits.py /path/to/terminology-release
```
