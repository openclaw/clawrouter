# Native Claude transport diagnostic

One minimal request returned HTTP 400 with `invalid_request_error` and the finite
`insufficient-credit` hint. The native Claude route remains unqualified. This
result points to a funding problem for this request; it does not establish the
cause of earlier failures or an authoritative account balance.

The [machine-readable report](../../benchmarks/fusion/native-transport-diagnostic-report.json)
records the frozen request, code and catalog hashes, sanitized outcome and
accounting disposition. The diagnostic implementation landed in
[PR #1906](https://github.com/openclaw/clawrouter/pull/1906).

## Scope and outcome

The smoke made exactly one call to `anthropic/claude-haiku-5-5`, asking for `OK`
with a 32-token output limit. Its native wire hash matches the earlier minimal
smoke. No schema, effort, request-field changes or automatic retries were used.
The runtime was copied from the merged commit and every module hash was checked
before dispatch.

The response supplied no qualified usage or usable completion. The full
$1.000080 reservation remains held as an unknown charge; an HTTP 400 does not
prove a free request. Earlier unknown charges remain held independently.
No credentials, billing settings or provider routing were changed.

## Implication for Fusion

Pause paid probes on this native route until its funding or access changes.
Continue experiments on independently working low-cost routes. Do not attribute
this transport failure to model quality, schema support or orchestration.

The hint comes from a bounded read of recognized provider wording. Raw response
bodies and prose are not retained. It is diagnostic evidence for this one
request, not proof of the exact root cause or the earlier 400 responses. This
smoke establishes neither a successful Claude call nor a Fusion quality gain.
