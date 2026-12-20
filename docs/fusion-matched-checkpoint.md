# Comparing two workers at a checked repair

Use the caller-side checkpoint planner when testing whether to hand off the next model turn. Independent runs can pass the same public check with different patches. The planner preserves a single request's source, history, instructions, output schema, cache settings and token limit in both arms. Only the upstream model name changes.

```sh
node scripts/fusion-trajectory-checkpoint-pair.mjs stage.json openai/gpt-6-luna
```

Supply a one-request native Responses stage from a trusted benchmark journal. Its recorded worker and the alternative must be distinct OpenAI entries in the native benchmark catalog. The request must include current editable files, an applied source edit, a committed public check matching the visible workspace, and an empty draft segment. A passing or failing check qualifies. The planner accepts both the single-message workspace and the split cache layout. Verify the journal's provenance and the identity of the preceding worker separately when attributing a handoff.

The command prints the checkpoint revision, public verdict, file count, a digest of the shared wire settings, and the two conservative reservations in microdollars at the repository's benchmark tariffs. To export the private request rows to a new file, append `--write-requests pair.json`. Both rows retain the original task ID and have separate arm labels. The planner works offline.

For a live comparison, preflight both rows against current tariffs and the experiment's remaining budget. Give each continuation its own copy of the checkpoint workspace and the same remaining tool, time and model limits. Grade the retained checkpoint, the recorded worker's continuation and the alternative's continuation with the same held-out verifier. Record the shared prefix cost once and each suffix separately. The estimate covers one model turn per arm. Later turns require separate admission.
