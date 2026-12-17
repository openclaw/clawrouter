# Preflight a scoped Fusion worker

`preflightGatewayScopedRepair(options)` validates the same static source,
ownership, model, request and quote inputs as `runGatewayScopedRepair(options)`.
It returns request phases, worker IDs, model IDs, request hashes and quoted
reservations. It does not dispatch a model, reserve budget, run a verifier or
return prompts and credentials.

An ordered workflow can preflight every planned stage before starting its
first model call. Actual execution still calls `runGatewayScopedRepair` with
the latest verified artifact. That call prepares and quotes its requests again;
changed source, feedback, pricing or context can change the request size and
reservation.

This is a static configuration check, not budget admission or artifact
verification. The ledger remains authoritative at dispatch. Returned quotes
cover the listed initial, fallback and overridden repair templates only; they
are not a complete workflow cost ceiling or quotes for future dynamic repairs.
Caller-provided transport preparation and pricing callbacks still execute.

The helper has no gateway or CLI default effect. Sequential execution remains
an explicit caller responsibility.
