# Compare mixed-model repair drafts with a strong test author

Use the native pair benchmark's mixed-probe-selection policy to compare one draft from each configured model. It runs the cheap and strong controls alongside the mixed arm. Set cheap and strong in the normal pair configuration to two supported native model IDs. The mixed arm works with models from the same provider or from different providers.

```sh
FUSION_PAIR_POLICY=mixed-probe-selection node scripts/fusion-pair-benchmark.mjs \
  "$QUALIFICATION" "$TASK_MANIFEST" "$PAIR_CONFIG" "$FRESH_OUTPUT_DIRECTORY"
```

The cheap model drafts first and the strong model drafts second. If both pass visible checks and differ, the strong model sees both previews and the public requirements. It can propose one executable regression check or return an empty probe when it cannot justify a distinction. The same check runs against the parent and both drafts. A check that reproduces a failure on the parent and passes on exactly one intact draft selects that draft.

The mixed arm uses two calls for identical public-passing drafts. An explicit author abstention or a reproduced check that both drafts pass uses three calls. In each case the benchmark reuses its existing strong draft. In pair.json, retainedStrongDraft records this decision and selectedCandidate stays null. A uniquely selected draft has a candidate index and retainedStrongDraft is false.

Incomplete candidates, a failed reproduction, invalid evidence, or two failing drafts use the existing strong interactive fallback within the remaining budget. Allow at least four calls per arm so the fallback can run. Trial and campaign reservations still price each call against the actual model. The original probe-selection policy uses two cheap drafts and a cheap author. Compare the saved grades, cost and latency to both fixed-model controls before drawing a quality conclusion.
