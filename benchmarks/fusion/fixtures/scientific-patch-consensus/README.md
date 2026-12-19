# Does agreement justify replacing a scientific Python patch?

On a nested Astropy model, four predictions from three model families produced the same production module. We tested whether a matching pair is a reason to replace a strong first answer on other issues. The policy and cohort were specified before examining individual predictions or outcomes for this comparison. The cohort includes all 21 remaining Astropy issues and all 32 scikit-learn issues in SWE-bench Verified. Both repositories also appear in earlier aggregate studies.

Each issue has ten separately recorded submissions from Devstral 2 (123B) and ten from DeepSWE-Preview. The original authors used the same nano-agent scaffold and temperature-zero setting for both. We replayed 1,060 archived submissions with no inference calls. [Pinned artifacts](https://huggingface.co/datasets/ASSERT-KTH/agentic-evals-artifacts/tree/5db0c4b69382d160a313d7ceaded915398c63e13)

## What the chooser can see

Start with Devstral. Generate the second attempt. Stop and keep the first if their nonempty production signatures agree. Otherwise generate a third attempt. If the second and third have the same nonempty signature, take the second. In every other case keep the first. Empty or unsupported patches abstain from voting. Tests and resolution labels are unavailable to the chooser.

The signature covers the names of existing production modules, hunk positions, edit lines, indentation, comments and context. It discards existing test-file edits, Git object identifiers and trailing hunk labels. Eligibility requires that every file in the diff existed at the issue’s pinned parent. We verified all 108 distinct issue/path pairs against their Git blob IDs. Unsupported formats and other file types cause abstention. [Parent commits and files](parent-files.csv) A matching signature measures agreement about an edit. It provides no guarantee of correctness or applicability. Of 530 submissions per model, 527 Devstral and 404 DeepSWE submissions had comparable signatures. All predictions were present. The published runs recorded 2 empty Devstral patches, 121 empty DeepSWE patches and one DeepSWE evaluator error. Operational scores count unresolved attempts as failures. Across the 85 signatures repeated on the same issue, none had conflicting recorded resolution labels.

## Results

The rates below average within each issue, then weight all 53 issues equally. Within a model we draw different run indices without replacement. Across models we draw independently. This yields 720 ordered combinations per issue for three Devstral attempts and 900 for each mixed pool. Reusing the ten recorded attempts in these combinations does not add independent trials. The perfect chooser can inspect all three outcomes, including the third outcome on an early stop.

| Attempts in order | Resolved | Perfect chooser | Mean calls | Switched | Rescued | Regressed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Devstral | 69.81% | 69.81% | 1 | 0 | 0 | 0 |
| DeepSWE | 25.47% | 25.47% | 1 | 0 | 0 | 0 |
| Devstral, Devstral, Devstral | 69.73% | 75.99% | 2.814 | 7.06% | 0.03% | 0.11% |
| Devstral, Devstral, DeepSWE | 69.81% | 74.26% | 2.814 | 1.12% | 0 | 0 |
| Devstral, DeepSWE, DeepSWE | 68.25% | 70.08% | 2.954 | 10.88% | 0 | 1.56% |

Two DeepSWE votes displaced successful first answers in both repositories. Astropy fell from 48.57% to 46.23%. Scikit-learn fell from 83.75% to 82.69%. Two additional Devstral attempts offered the largest perfect-selection ceiling, but exact agreement captured none of the aggregate headroom. Repeated agreement alone did not justify automatically purchasing extra attempts in this pool. These are solve rates and expected call counts for the published generators. Token costs, wall time, interactive revision and other model families were unmeasured.

## Reproduce

Run the scorer and its focused tests from this directory with Python 3.9 or later. The table includes an issue ID, model, run index, observable signature, published outcome and missing/error indicators for every attempt. The scorer prints both repositories and the combined cohort. [Attempt table](attempts.csv)

```sh
python3 score.py
python3 -m unittest test_consensus
```

To regenerate the table, place the 40 files listed in the manifest under a directory preserving their paths in the pinned Hugging Face revision. The generator verifies SHA-256 before reading each artifact and selects only this cohort.

```sh
python3 build_table.py "$ARTIFACT_ROOT" > reproduced.csv
cmp attempts.csv reproduced.csv
```

[Source paths and digests](artifacts.csv)
