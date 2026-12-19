# Can printer output distinguish two frontier patches?

On four SWE-bench Verified printing issues, Claude Opus 4.6 and GPT-5.2 high both passed all ten checks derived from the issue reports. Only Opus solved the matrix-subtraction and MathML issues in the published benchmark. Both solved nested printer settings. Neither solved custom LaTeX multiplication. The frozen checks distinguished every unpatched parent from its repairs. They gave the two models identical scores on all four issues.

| SymPy issue | Parent | Opus | GPT | Official Opus / GPT |
| --- | ---: | ---: | ---: | --- |
| 13798, arbitrary LaTeX multiplication separator | 0/2 | 2/2 | 2/2 | fail / fail |
| 14248, matrix subtraction in three printers | 0/3 | 3/3 | 3/3 | pass / fail |
| 14531, nested settings and code generation | 0/3 | 3/3 | 3/3 | pass / pass |
| 15976, visible MathML subscripts | 0/2 | 2/2 | 2/2 | pass / fail |

Of 75 SymPy issues, 12 public titles contained at least one of the case-insensitive substrings `print`, `latex`, `pretty`, `unicode`, `render`, `format`, `repr`, or `subscript`. We took the first four by lexicographically sorted instance ID. We used only the instance ID, parent revision and public problem statement to build the probes. We froze their source and parent observations before fetching the eight patches. We recorded all four decisions before joining the published per-issue grades. Earlier pool studies had seen the aggregate grades. This four-issue convenience sample covers old SymPy renderers.

Each patch is applied independently to its exact parent. Prefer a patch preserving every control output, then the one passing more issue checks. Retain Opus if both regress, either candidate could not be observed, or scores tie. All eight candidates preserved every control. The selector retained Opus four times and scored 3/4, tying the best fixed model and the perfect-choice ceiling for this sample. The eight archived attempts cost $6.91 combined, compared with $3.52 for Opus alone and $3.40 for GPT alone. This replay made zero inference calls. The official labels come from the published evaluator; the local run executes the public probes.

The probes intentionally expose their limits. The custom-separator check removed ordinary spaces before comparison and hid a real difference. On an additional `2*x` probe with separator `\star`, Opus emitted `2\starx` and GPT emitted `2 \star x`. TeX reads the first control word as `starx` and the second as `star`. Both patches still failed the official issue. The MathML probe checks a subscript token in the serialized XML. It does not run a browser. The frozen local observations are in [expected.json](expected.json). The whole-pool selector and digests for the two complete grade files are in [the frontier-pair fixture](../swe-verified-frontier-pair/).

## Replay

Use Python 3.12+ to drive extraction and Python 3.9.6 with mpmath 1.3.0 to execute the historical SymPy modules. Set `inputs` to the directory holding the input files and `python39` to the Python 3.9 interpreter. Run from this directory. The inputs are public SymPy source archives and the two mini-SWE-agent 2.0.0 submissions in the SWE-bench artifact bucket. The selector checks each file against [its recorded SHA-256](inputs.json).

```sh
mkdir -p "$inputs"
jq -r 'to_entries[] | [.key, .value.base] | @tsv' inputs.json |
while read -r issue revision; do
  curl -fL "https://codeload.github.com/sympy/sympy/tar.gz/$revision" -o "$inputs/$issue.tar.gz"
  for model in opus gpt; do
    case "$model" in
      opus) submission=20260217_mini-v2.0.0_claude-4-6-opus ;;
      gpt) submission=20260217_mini-v2.0.0_gpt-5-2-high ;;
    esac
    curl -fL "https://swe-bench-submissions.s3.amazonaws.com/bash-only/$submission/logs/$issue/patch.diff" -o "$inputs/$issue.$model.diff"
  done
done
python3 select_patches.py "$inputs" --python "$python39" > decisions.json
diff -u expected.json decisions.json
```

Skip the download loop when the pinned files are present. [Public issue dataset](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/tree/c104f840cc67f8b6eec6f759ebc8b2693d585d4a) · [Opus grade file](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus/per_instance_details.json) · [GPT grade file](https://raw.githubusercontent.com/SWE-bench/experiments/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high/per_instance_details.json)
