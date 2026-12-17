# Provider-reported structured-output failures

Fusion error diagnostics classify an upstream `json_validate_failed` code as
`providerErrorHint: "invalid-structured-output"`. The fixed hint is retained in
the failed attempt and ledger. Provider messages and `failed_generation` text
remain excluded from these diagnostics.

This distinguishes a generation/JSON-validation failure from an unknown HTTP
error or a credit failure. It does not identify whether the prompt, schema,
provider implementation or another component caused the failure.

The hint does not change admission, enable retries or settle charges. Without
qualified usage, the request reservation remains held and its ledger blocked.
A successful trivial schema probe also does not qualify every coding schema or
response size.
