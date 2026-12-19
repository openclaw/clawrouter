# Can frontier patch execution improve the delivered LaTeX?

On SWE-bench Verified issue `sympy__sympy-13798`, both published frontier patches missed the official regression. Two GPT-6.3 Astra calls chose among the same 12 hand-designed formatting policies. Both choices passed the regression and all 102 preservation tests. The call given concrete output from both archived patches also chose to terminate TeX control words. Its emitted formulas matched the expected Matplotlib MathText layout on 24/24 configurations. The unaided choice matched 12/24.

| Program | Official fix / 1 | Preserved / 102 | Rendered configurations / 24 |
| --- | ---: | ---: | ---: |
| Original SymPy | 0 | 102 | 0 |
| Published Claude Opus 4.6 | 0 | 102 | 8 |
| Published GPT-5.2 high | 0 | 102 | 18 |
| DeepSeek V4 Pro writing the method block | 0 | 101 | 2 |
| DeepSeek V4 Pro writing with both archived drafts | 0 | 102 | 18 |
| Astra choosing a policy from the issue | 1 | 102 | 12 |
| Astra choosing with observed donor behavior | 1 | 102 | 24 |
| Published reference repair | 1 | 102 | 12 |

### What changed the answer

The [four-issue pilot](https://github.com/openclaw/clawrouter/pull/2162) identified this case after seeing its two failed issue-level verdicts. We withheld the reference, registered test changes and individual test labels during generation. DeepSeek got the original request and method context on both calls. The guided call also saw both full archived diffs. The unaided output repeated the lookup table and still rejected custom separators. The guided output produced the same registered grade as its two donors.

A new pair of Astra calls got identical action choices. Both selected a centered dot between numeric factors when the configured separator only adds spacing. The unaided arm otherwise kept the raw custom separator. The guided arm saw that the Opus patch produced `2\starx`, the GPT patch produced `2 \star x`, and a blank separator could visually concatenate two numbers. It kept a trailing delimiter after an alphabetic TeX control word. The complete prompts and choices are in [programs.json](programs.json). [policy.py](policy.py) constructs their exact source.

The seven source programs were sealed before reading the official tests. We replayed the reference as an eighth control. The public donor reports and our patched test module agreed on every one of the 103 registered labels for each donor. The 24 renderer cases were specified **after** the official grades and choices were known. They compare glyph identity, placement and dimensions against separately written formulas. Twelve cases exercise four control words followed by three letter-leading factors. The other twelve cover thin spaces and numeric factors. These are correlated configurations on one retrospectively selected issue. MathText implements a subset of TeX. The twelve-action menu supplies implementation knowledge to both Astra arms, so comparing Astra and DeepSeek here cannot isolate model quality.

After sealing and grading the choices, we ran every action in the fixed 3 × 4 menu. Four policies passed the official regression and all 102 preservation tests. Two matched all 24 layouts. Only `word/spacecmd`, the guided Astra choice, passed both. Padding all custom separators also rendered every configuration correctly, but failed the exact serialized string required by the official test. The menu was designed around this issue and the two observed failures. These counts measure how selective the checks were on that menu.

### Cost

The four new calls cost $0.011573 at recorded catalog rates. Direct and guided DeepSeek calls cost $0.001315 and $0.002698. Direct and guided Astra calls cost $0.003832 and $0.003728. We reused the saved donor diffs. Buying both original attempts at their published prices would add $1.41637725 to each standalone donor-assisted workflow. The replay below makes zero model requests.

### Reproduce

Use Python 3.12 with pyarrow 26.0.1 and Matplotlib 3.10.1 for the driver. Supply a separate Python 3.9.6 interpreter with mpmath 1.3.0 for historical SymPy. The four file digests and all eight source digests are checked before scoring. Run from this directory with the following local inputs.

- `archive` is the [SymPy source archive](https://codeload.github.com/sympy/sympy/tar.gz/7121bdf1facdd90d05b6994b4c2e5b2865a4638a).
- `parquet` is the [pinned SWE-bench Verified test table](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/resolve/c104f840cc67f8b6eec6f759ebc8b2693d585d4a/data/test-00000-of-00001.parquet).
- `opus` and `gpt` are the [Opus patch](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_claude-4-6-opus/logs/sympy__sympy-13798/patch.diff) and [GPT patch](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_gpt-5-2-high/logs/sympy__sympy-13798/patch.diff).
- `python39` is the historical interpreter path.

```sh
python3 -B replay.py --archive "$archive" --parquet "$parquet" \
  --opus "$opus" --gpt "$gpt" --python "$python39" > results.json
python3 -c 'import json; assert json.load(open("results.json")) == json.load(open("expected.json"))'
```

Add `--menu` to replay the twelve policies. Its [expected results](expected-menu.json) list the official regression passes, preservation passes and matching layouts for each policy. The eight main program results are in [expected.json](expected.json). SymPy source excerpts are covered by the [SymPy license](../swe-verified-sympy/sympy-LICENSE.txt). Full historical reports are available for [Opus](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_claude-4-6-opus/logs/sympy__sympy-13798/report.json) and [GPT](https://swe-bench-submissions.s3.amazonaws.com/bash-only/20260217_mini-v2.0.0_gpt-5-2-high/logs/sympy__sympy-13798/report.json).
