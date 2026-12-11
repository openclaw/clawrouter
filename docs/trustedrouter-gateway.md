# TrustedRouter gateway route

This experimental manifest implements API-key Chat Completions and SSE only
through `https://api.trustedrouter.com/v1/chat/completions`. Endpoint and
routing-pool references were checked on 2026-11-30; live upstream inference
qualification remains separate from deterministic Worker proof.

| ID | Key binding | Base URL | Bundled routing pools |
| --- | --- | --- | --- |
| `trustedrouter` | `TRUSTEDROUTER_API_KEY` | `https://api.trustedrouter.com/v1` | `trustedrouter/auto`, `trustedrouter/zdr`, `trustedrouter/e2e`, `trustedrouter/fast`, `trustedrouter/cheap`, `trustedrouter/free` |

## Routing and credential boundaries

- Requests append `/chat/completions` to `https://api.trustedrouter.com/v1` and
  authenticate with `Authorization: Bearer <secret>` from a scoped stored
  API-key grant or `TRUSTEDROUTER_API_KEY`. Direct lab keys and other gateway
  credentials are never fallbacks.
- Bundled routing-pool models (`trustedrouter/auto`, `trustedrouter/zdr`,
  `trustedrouter/e2e`, `trustedrouter/fast`, `trustedrouter/cheap`,
  `trustedrouter/free`) retain their exact `trustedrouter/<pool>` upstream IDs
  on both unified `/v1/chat/completions` and native
  `/v1/native/trustedrouter/chat/completions`.
- Additional catalog models use `modelPassthrough: {}`: unified requests strip
  the `trustedrouter/` prefix (for example,
  `trustedrouter/anthropic/claude-sonnet-4.6` forwards as
  `anthropic/claude-sonnet-4.6`), while native requests preserve the caller's
  upstream identifier unchanged.
- No rate cards or static capability metadata are bundled. Hard-budget requests
  require an explicit fixed policy request price; unmetered policies can use
  these routes. Fixed policy charges are not authoritative upstream costs.

## Separate products and contracts

- Public model catalog (`GET https://api.trustedrouter.com/v1/models`) is
  keyless and returns a `{ data: [...] }` envelope without OpenAI's
  `object: "list"` field, alongside `trustedrouter.*` routing and privacy
  metadata. Because `openai.models` requires `object: "list"`, dynamic model
  discovery belongs in a dedicated qualified catalog format/reader rather than
  reusing `openai.models`.
- `POST /v1/responses` remains a separate qualification contract and is not
  declared in this Chat-only manifest.
- Google Confidential Space TEE attestation (`GET https://api.trustedrouter.com/attestation`
  and release manifest `https://trust.trustedrouter.com/gcp-release.json`) is
  not verified on the Worker request hot path. ClawRouter does not emit a
  confidentiality badge or attest upstream enclave identity.

## Primary references

- [TrustedRouter documentation](https://trustedrouter.com/docs)
- [TrustedRouter public model catalog](https://api.trustedrouter.com/v1/models)
- [TrustedRouter attestation endpoint](https://api.trustedrouter.com/attestation)
- [TrustedRouter Confidential Space release manifest](https://trust.trustedrouter.com/gcp-release.json)
