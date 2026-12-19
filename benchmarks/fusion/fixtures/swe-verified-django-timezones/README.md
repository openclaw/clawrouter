# Escalation across Django timezone contracts

We froze the two SWE-bench Verified Django issues outside the earlier eight-issue formatting cohort whose titles contained `tzinfo` or `timezone-aware`. The cases exercise different choices of timezone. On 11138 a database stores local wall-clock times; a date lookup, hour lookup or time truncation should return the instant in the active timezone. On 13363 an explicit timezone on a truncation expression should override the active one.

The fixture creates a real in-memory SQLite database through each pinned Django revision, inserts UTC instants around day and DST boundaries, and checks ORM results against independent timezone conversions. There are 36 targeted observations and six controls on 11138, and 24 targeted observations and 15 controls on 13363. On the original parents 10/36 and 6/24 targets passed. Both passed every control. We froze these parent results before acquiring the six donor patches. We then froze both primary cascades’ selections before joining the published evaluation results.

| Policy | Official solves | Historical model attempts | Historical cost |
| --- | ---: | ---: | ---: |
| GPT-5 mini | 1/2 | 2 | $0.149367 |
| Claude Opus 4.6 | 2/2 | 2 | $1.785216 |
| GPT-5.2 high | 2/2 | 2 | $1.057936 |
| Mini → Opus, executable gate | 2/2 | 3 | $1.765869 |
| Opus → GPT-5.2 high, executable gate | 2/2 | 2 | $1.785216 |

Mini's 11138 patch passed all six controls but raised SQLite `OperationalError` on all 36 targeted observations. Opus passed all 42. Mini passed all 39 observations on 13363 and the cascade kept it. This recovers one miss over mini. Always using GPT-5.2 high was cheaper on these two issues at the same quality. SQLite is the exercised backend. The first issue also describes MySQL and Oracle; their live behavior remains unmeasured.

## Reproduce

Use an offline disposable environment with Node, Git, Python 3.12+ for extraction and Python 3.9 for Django. The original run used asgiref 3.8.1, pytz 2025.2, sqlparse 0.5.3 and typing_extensions 4.12.2. [inputs.json](inputs.json) pins both parent archives and all six patches. Use existing local inputs when available.

* Source `https://codeload.github.com/django/django/tar.gz/<base>` → `<issue>.tar.gz`.
* Patch `https://swe-bench-submissions.s3.amazonaws.com/bash-only/<submission>/logs/<issue>/patch.diff` → `<issue>.<model>.diff`. For `mini`, `opus` and `gpt` use submissions `20260217_mini-v2.0.0_gpt-5-mini`, `20260217_mini-v2.0.0_claude-4-6-opus` and `20260217_mini-v2.0.0_gpt-5-2-high`.
* The three corresponding [public evaluation directories](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified) contain `per_instance_details.json`. For each selection, count the chosen patch's `resolved` flag and sum the `cost` of **every** attempted model, including a rejected first attempt.

```sh
node route.mjs "$INPUTS" mini opus python3.9 python3.12 > predictions.jsonl 2> selections.json
```

The native cascade emits one SWE-bench prediction per issue and a separate selection trace. To examine individual checks, run `python3.12 observe.py "$INPUTS" django__django-11138 mini python3.9`. The replay never calls a model.
