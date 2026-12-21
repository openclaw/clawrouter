# When a second translation can still win

On a 0–100 scale, a translation scored above 90 cannot be beaten by ten points. A caller using a ten-point replacement margin can keep that translation immediately. At exactly 90, the challenger can still win with 100.

The example caller starts with the two models chosen by the existing language-direction priors. It generates the incumbent and gets one score. Where the margin is reachable it generates and scores the challenger. A primary margin win goes to a second reviewer, who scores the incumbent first and only scores the challenger if confirmation is still possible. Both reviewers must favor the challenger by at least ten points. The caller returns the original candidate on all other paths. Use this with reviewers that independently score one translation at a time on a bounded scale.

```python
from bounded_review import reviewed_translation

answer = reviewed_translation(
    first_model, second_model,
    generate=lambda model: translate(model, source),
    judge=lambda candidate: primary_score(source, candidate),
    confirm=lambda candidate: confirmation_score(source, candidate),
)
```

[Choose a reviewer order or enable an early confirmation](review-signal.md) compares both call orders against the same decisions and shows when the extra review saves challenger generations.

## Held-out replay

The two generators come from the published GPT 5.5, Gemini 3.1 Pro, DeepSeek V4 Pro and GPT OSS 120B pool. GPT-5.6 Sol medium and Terra supplied the two archived source-based, reference-free scores. The replay checks release digests, the source shared by the four candidates, and each translation against the text human evaluators actually saw. Of the original 3,323 held-out segments, 1,014 across 202 source documents and eight directions have complete matched evidence. The original split and inclusion rules are in the [human routing study](README.md). The score files and caveats are in the [organizers' evaluation release](https://huggingface.co/datasets/wmt/wmt26-mteval-data/tree/99e33155f88540c0c2855b810e42d5f3eab63fe7).

| Policy | Candidate translations | Primary scores | Confirmation scores | Mean human score | Segments with a major error |
| --- | ---: | ---: | ---: | ---: | ---: |
| One-call direction route | 1,014 | 0 | 0 | 81.57 | 183 |
| Generate both, confirm primary wins | 2,028 | 2,028 | 228 | 81.98 | 174 |
| Stop when the margin is unreachable | 1,353 | 1,353 | 214 | 81.98 | 174 |

The caller skipped **675 of 1,014 challenger translations (66.6%)** and their primary scores. It also skipped 14 confirmation scores. All 1,014 model choices matched the explicit two-reviewer decision, including all 81 switches away from the incumbent. These counts describe score observations and generated candidates. Actual billing depends on the serving implementation. Reuse of archived draws establishes decision parity for fixed scores. Fresh model draws can vary.

Against the one-call direction baseline, the score difference was +0.40 cESA points (paired 95% document-bootstrap interval −0.58 to +1.58). Fixed Gemini scored 81.80 on the same items. A caller buying reviews solely to improve overall translation quality has no conclusive gain here.

## Reproduce

Use the pinned human archive and builder from the [release instructions](README.md) and the organizer directories listed in [the score manifest](opening-judge-sources.json). Install the original replay dependencies and PyArrow. Run the following from this fixture directory.

```sh
python3 -m unittest test_bounded_review.py
python3 replay_bounded_review.py annotations.json 07-build_synthetic_references.py /path/to/wmt26-mteval-data
```
