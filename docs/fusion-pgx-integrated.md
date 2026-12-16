# Fresh comparison with stronger verification and import recovery

Two previous fixes addressed different failure modes in the cached pgx task: the [waiting-reader contract](fusion-pgx-waiting-reader.md) catches a deadlock missed by the original public tests, and [import-anchor recovery](fusion-go-import-anchors.md) admits otherwise valid edits with a blank-line mismatch. This experiment combines those fixes before generating fresh samples.

Three new medium-effort Luna drafts each seed four outcomes:

- Cheap-only retains the initial draft.
- Repair-first allows one Luna repair after public failure, then one fresh Sol fallback if needed.
- Immediate fallback sends public failures directly to a fresh Sol call.
- Direct strong uses an independent medium-effort Sol draft.

The first three outcomes share the same cheap draft. All physical calls receive the same import-recovery step and the same public verifier. Raw proposed edits and recovered edits are retained separately. Recovery cannot rescue malformed responses, alter model replacements or bypass verification.

The independent strong call and the two branch orders alternate over three repeats, producing a 2-to-1 order split. Three repeats of one exposed task are not three independent tasks. All twelve selections finish before full grading; identical files can reuse a full receipt explicitly.

## Predeclared development gate

Repair-first must pass all three full grades, exercise at least two cheap repairs, successfully finish at least one cheap repair and gain at least one full pass over cheap-only. Both charged and normalized model costs must be no greater than immediate fallback and at most 80% of direct strong. Total and median operation time must remain within 110% of each control.

The published shared-prefix summary computes these conditions. Control failures remain observations. No earlier result is rewritten, and passing this development gate would not qualify a production default.

Physical spending counts each shared prefix once. Outcome costs and timing attribute that prefix to each branch, so those rows are correlated and their costs must not be summed as independent spending. Operation time includes generation, admission and public verification; full grading and warmup are excluded.

## Result

All three new cheap drafts passed public and full verification. The three independent direct-Sol drafts also passed. No cheap repair, strong fallback or import recovery was needed, so the three shared-prefix policies selected the same artifacts.

| Outcome | Full passes | Attributed model cost | Total operation time |
| --- | ---: | ---: | ---: |
| Cheap-only | 3/3 | $0.002811 | 53.57 s |
| Repair-first | 3/3 | $0.002811 | 53.57 s |
| Immediate fallback | 3/3 | $0.002811 | 53.57 s |
| Direct strong | 3/3 | $0.027198 | 55.19 s |

The cheap path cost 89.7% less on the charged-estimate basis and 91.2% less on the normalized basis. Total operation time was 2.9% lower, with a 4.9% lower median. These are descriptive results from one exposed task and three repeats, not production estimates.

The published efficiency checks passed against direct strong. The predeclared **fusion development gate failed** because no repair was exercised and there was no improvement over cheap-only. This is evidence for stopping after a verified cheap success, not evidence that multiple models combined their capabilities.

The six physical model calls cost **$0.030009** and used 13 native checks. Summing the first three table rows would double-count their shared drafts. The [curated results and all six patches](../test/fixtures/fusion/pgx-integrated-results.json) retain every call, output and admission outcome. Private replay verified all six generation receipts, 13 native receipts and 12 selections; every exported patch reapplied byte-identically.

The task now includes the previously qualified public waiting-reader test. The admission-recovery hook was enabled for every arm but unused in this sample. No isolated causal effect is claimed for either change. Earlier scores remain unchanged, and this run supplies no new evidence for harder tasks, cross-provider complementarity or a deployment default. Raw receipts remain private; published hashes identify them rather than independently authenticating execution.
