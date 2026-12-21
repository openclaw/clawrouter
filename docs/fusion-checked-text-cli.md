# Check an existing text answer

Run a trusted acceptance check on a text file. In its default mode, when every check passes the CLI returns the original file's content and makes zero model calls. When a check fails it can spend a configured amount on one additional answer from an ordinary chat model in your ClawRouter catalog. Supply the messages you want that model to answer. In this default mode only the configured messages go to the model.

For example, an importer expects a JSON object containing a currency and an integer amount in cents. Save this verifier as `verify.mjs`:

```js
export function verify(text) {
  let value;
  try { value = JSON.parse(text); } catch { value = null; }
  return {
    currency: value?.currency === 'USD',
    amount: value?.amountCents === 1250,
  };
}
```

Save an existing answer in `answer.txt`. Set `fallbackModel` below to an eligible ordinary chat model from a catalog fetched with your proxy key. Put the following in `job.json`:

```json
{
  "version": 1,
  "answerPath": "answer.txt",
  "verifierModule": "verify.mjs",
  "messages": [{"role": "user", "content": "Encode USD 12.50 as JSON with currency and amountCents."}],
  "fallbackModel": "provider/model",
  "maxCompletionTokens": 128,
  "budgetMicros": 10000
}
```

```sh
node scripts/fusion-checked-text-cli.mjs --config job.json --out checked-answer \
  --catalog catalog.json --base-url https://router.example
```

Use `CLAWROUTER_API_KEY` for the proxy key. `CLAWROUTER_BASE_URL` can supply the base URL. A passing original can finish with only `--config` and `--out`. Answer and verifier paths resolve relative to the config. `budgetMicros` bounds the new call using the gateway's pinned catalog estimate in millionths of a US dollar. Set `deadlineMs` to override the default 15-minute cascade deadline.

The verifier returns a nonempty map of stable check names to booleans. It receives `(text, {signal})`. The CLI loads this caller-authored module in the local Node process. Treat model output as input data; use a separate execution sandbox if verifying generated programs.

A fallback replaces the original only when it passes a previously failing check and keeps every previous pass. A truncated response or a regression leaves the original selected. Inspect `answer.txt` and `result.json` in the new output directory. The CLI prints a compact summary and exits successfully only when all checks pass. It can retain a partial improvement with exit code 1.

The directory must be new for each run. `ledger.json` records reservations before dispatch and settlements as they arrive. An uncertain provider charge remains reserved. An interrupted run or a provider or verifier error may leave a ledger without a finished result. Reconcile the attempt before starting another run. The gateway's [pricing and accounting contract](fusion-gateway-pricing.md) applies.

## Compare a strong answer with a peer

For a strong existing answer that can pass known examples while behaving incorrectly on other inputs, add this field to the job:

```json
"corroboration": {"peerModel": "provider/peer", "probeCount": 2}
```

The CLI asks the peer for an independent answer using the same messages, even when the saved answer passes its public checks. It asks `fallbackModel` for a tiebreaker only if a verified peer challenges the saved answer. A replacement must match the peer on every probe. The saved answer stays selected when the peer is ineligible or the tiebreaker fails to corroborate it.

Export `probe(text, {signal})` from the same trusted verifier module as `verify`. Return one canonical string per probe in a fixed order. Return `null` if an output is unavailable. The CLI runs probes only after all named checks pass. A wrong count or a non-string output is a verifier error. For example, a submitted JSON sorting rule can be exercised on two additional record sets without knowing their desired order:

```js
const probes = [
  [{id: 'a', priority: 2, created: 1}, {id: 'b', priority: 1, created: 4}],
  [{id: 'c', priority: 3, created: 8}, {id: 'd', priority: 4, created: 2}],
];

export function probe(text) {
  const {field, direction} = JSON.parse(text);
  if (!['priority', 'created'].includes(field) || !['asc', 'desc'].includes(direction)) return null;
  const sign = direction === 'asc' ? 1 : -1;
  return probes.map(rows => JSON.stringify(rows.toSorted((a,b) => sign * (a[field] - b[field])).map(r => r.id)));
}
```

Supply a matching `verify` for the sorting-rule shape and your public examples, and put that task in `messages`. Only the configured messages go to the models. Probe vectors stay local. Both model IDs must have eligible ordinary chat offers in the supplied catalog. Each dispatched leg reserves against the same budget, and a settled peer charge counts against the tiebreaker's available budget. If a reservation fails, the CLI stops and leaves the ledger for inspection.

In corroborated mode, `fallbackCalls` counts the additional gateway requests, including the peer. `selectedAttempt` is 0 for the saved answer or 2 for the corroborated tiebreaker. The result records public checks, probe completion and comparison mismatch counts. See the [measured R1/Claude/R1 call and quality tradeoff](fusion-agreement-cascade.md).

## Repair a failed answer with a public example

Set `repairModel` to let a model see the original answer and one public example after verification fails. Omit `fallbackModel` for a single repair attempt. To allow one further independent answer when the repair still fails any checks, set `fallbackModel` as well. Each model call requires a separate reservation within the job budget.

For the importer above, the following verifier export illustrates the three strings the repair model will receive. Construct these strings from data approved for that model. Only the original job messages go to the final independent writer. Repair and corroboration are separate job modes.

```js
export function repairFeedback(text, {signal}) {
  signal.throwIfAborted();
  return {
    input: 'USD 12.50',
    expected: '{"currency":"USD","amountCents":1250}',
    actual: [...text].slice(0, 800).join(''),
  };
}
```

The record must have exactly `input`, `expected` and `actual`, each a string of at most 800 Unicode code points. The CLI calls this export only after the original fails. It appends the failed answer and these values to the last user message, or adds a user turn if the last role differs. Use optional `repairInstruction` for a final output-format instruction, for example `"Return only the Python code for the requested solution."`. A repair that gains a public pass and preserves earlier passes becomes the incumbent. An optional final writer must improve on that incumbent to replace it. The ledger and result omit the repair prompt and the three feedback values.

On a 40-problem Pandas panel this approach solved 23 held tasks at 60 calls, versus 18 for blind Qwen and 20 for blind Llama. Escalating the remaining 13 public failures to Llama solved one more. [Benchmark protocol and replay](../benchmarks/fusion/fixtures/ds1000-pandas-pairs/checked-repair.md)

When choosing which model supplies `answerPath`, benchmark each candidate on its own across the whole workload. A fallback observed only on failed checks has a different mix of tasks. In the [80-task numerical comparison](../benchmarks/fusion/fixtures/ds1000-numeric-repair/direct-pair.md), archived GPT-4o alone solved 57 full suites. Qwen with Llama repairing failed examples solved 48. An exploratory replay using the GPT-4o answer first and an independent Qwen fallback solved 59 in 100 total calls. Verify model order and costs on held tasks from your own workload before making it a default.
