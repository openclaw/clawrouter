# A frontier fallback when the first coding agent submits an empty patch

On 500 SWE-bench Verified issues, Claude Opus 4.6 solved 378. Eight of its published `patch.diff` artifacts contained exactly zero bytes. Returning Claude’s answer on the other 492 issues and running GPT-5.2 high on just those eight delivered **384 solves**, six recoveries and zero regressions. Both model submissions used mini-SWE-agent 2.0.0 and one attempt per issue.

| Previously fixed partition | Issues | Empty first patch | Always Claude | With GPT fallback | Extra historical cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Training | 300 | 2 | 235 | 237 | $1.89 |
| Test | 200 | 6 | 143 | 147 | $7.71 |
| All | 500 | 8 | 378 | 384 | $9.60 |

The rule costs $285.36 in published attempts versus $275.76 for Claude alone. It makes 508 agent attempts, summing the first run on every issue and the second only where called. These are reconstructed costs from independent historical submissions. No live agent saw or continued the first agent’s conversation. The replay charges no model inference.

The primary input is the size of the final submitted diff. It can be measured before release grading. We proposed the rule after seeing aggregate model scores and the count of empty patches, before looking up GPT’s outcomes on those eight. The partition was fixed in the earlier paired-model study; the test partition does not turn this retrospective baseline into a prospective deployment trial. A zero-byte artifact is observable. Its underlying cause is unknown.

## Reproduce

Use Python 3.8+ and the two `per_instance_details.json` files from the pinned model submissions. The plan command reads only the captured patch sizes and their digest. The score command uses those choices to join the two complete, hash-pinned outcome and cost rosters. [Claude submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus) · [GPT submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high)

```sh
python3 -I -B replay.py plan
python3 -I -B replay.py score opus-per_instance_details.json gpt-per_instance_details.json
```

The 500 lengths come from S3 object metadata for the public Claude submission. Every issue has a present patch object, including the eight zero-length files. To verify the snapshot against a saved or fresh AWS CLI listing, use the following commands. Only the optional listing step requires network access.

```sh
aws s3api list-objects-v2 --no-sign-request --bucket swe-bench-submissions \
  --prefix bash-only/20260217_mini-v2.0.0_claude-4-6-opus/logs/ \
  --query 'Contents[?ends_with(Key, `/patch.diff`)].[Key, Size]' --output json > sizes.json
python3 -I -B replay.py check-inventory sizes.json
```
