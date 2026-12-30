# Media JSON request limits

The ordinary Worker accepts up to **32 MB (32,000,000 bytes)** on media-bearing generation routes: Claude Messages and token counting, OpenAI-format Responses (create, compact and input-token counting), and Chat Completions. This covers their unified, native, and manifest-envelope forms, and every provider using those request formats. Other JSON routes retain the 8 MiB limit. For the manifest route, the envelope counts toward the ingress limit too. Unified `/v1/responses` and `/v1/chat/completions` admit the larger envelope before the model is resolved; a body above 8 MiB that resolves to another format, or to `clawrouter/fusion`, receives 413.

**Responses HTTP create and compact can go above 32 MB.** The default Cloudflare deployment sends larger bodies up to **64 MiB (67,108,864 bytes)** to [dedicated native runtimes](large-http.md). This applies to `/v1/responses` and `/v1/responses/compact`, their `/v1/native/openai/v1/` equivalents, and `/v1/proxy/openai/responses` and `/v1/proxy/openai/responses_compact`. Send uncompressed JSON. Input-token counting, Chat Completions and WebSocket messages do not get this extension.

The self-hosted Docker profile disables native HTTP admission, so its limit stays at **32,000,000 bytes** for these routes.

This is a transport limit, not a guarantee of admission. [Retention](#budget-and-retention-behavior) can reject a smaller request. Above 32 MB, unavailable native capacity can return `429` (tenant) or `503` (pool). A `424` means delivery or admission is uncertain; do not replay the request automatically.

## What fits, and what does not

The limit applies to the **whole request**. When a client resends the conversation, every earlier screenshot in that request counts again. Codex prepares high-detail images at up to 2048 px and 2,500 patches (about 2048×1248), so a screenshot costs roughly:

| Screenshot content | Base64 per image | Images per 32 MB request |
| --- | --- | --- |
| Text-heavy UI (editor, terminal, docs) | ~0.5 MiB | ~60 |
| UI with photos or gradients (about a quarter of the area) | ~2.5 MiB | ~12 |
| Incompressible worst case (noise, dense photos) | ~9.8 MiB | 3 |

Historical production probe before the native extension, 2026-10-27, synthetic screenshots of those three kinds at 2048×1248, `openai/gpt-6.1-sol`:

| Request | Size | Result |
| --- | --- | --- |
| Responses input tokens, 10 / 25 / 50 UI screenshots | 4.8 / 12.1 / 24.2 MiB | 200 (30k / 75k / 150k tokens) |
| Responses input tokens, 11 mixed / 3 worst-case images | 27.0 / 29.3 MiB | 200 |
| Chat Completions, 40 UI screenshots | 19.4 MiB | 200 |
| Responses WebSocket `generate: false`, 25 UI / 3 worst-case images | 12.1 / 29.3 MiB | `response.completed` |
| 4 concurrent 22 MiB Responses requests from one client | 4 × 22.1 MiB | all 200 |
| Responses input tokens, 4 worst-case images | 39 MiB | 413 `request_too_large` |
| Responses WebSocket frame | 33.2 MB | `error` event, status 413 `request_too_large` |

The probe key could not reach Claude models, so Claude routes are covered by the Worker tests (29 MiB turns), not this probe.

### Limitations

- **A 413 calls for a smaller request.** Retrying the same history does not shrink it. Remote compaction can hit the same limit if it sends that history. Drop or downscale images before retrying.
- **WebSocket limits apply per message.** A continuation with `previous_response_id` can send just new items. If the client sends full history instead, that history must fit in 32,000,000 bytes.
- **Concurrent large requests may get 503.** Requests in one isolate share the 96 MiB body budget below, so a burst of near-limit bodies can receive a nonbillable `503` with `Retry-After: 1`. Codex retries it. Bursts are often spread across isolates; the probe above saw none.
- **Upload time scales with size.** A 25–30 MB body took 14–16 s end to end on the probe's connection, nearly all of it upload.
- **Claude has separate image limits.** The [first-party Claude API](https://platform.claude.com/docs/en/build-with-claude/vision#request-limits) allows up to 10 MB per base64-encoded image and up to 100 or 600 images per request, depending on the model. With **more than 20 images**, including earlier turns and tool results, Anthropic recommends keeping both dimensions of every image at or below 3,000 px. ClawRouter does not resize images.

## Ingress parsing

Ingress reads incrementally, checks actual byte counts before decoding each chunk, and cancels at the first over-limit chunk. A `Content-Length` above the limit is rejected without reading the body; an absent or understated length cannot bypass the limit. Bodies **at or below 8 MiB** retain `JSON.parse` semantics and cost. Only after crossing 8 MiB does ingress switch to the streaming JSON tokenizer with 4 KiB feeds. It assembles values directly rather than retaining a second whole decoded document. Until then ingress holds raw bytes, not a decoded prefix: parser values sliced from one decoded 8 MiB string would keep all of it alive. Malformed JSON remains a 400; oversized or structurally excessive expanded input is a 413.

## Isolate body budget

The 128 MB isolate is shared by every in-flight request, and request bodies are the one allocation callers size. Bodies of **1 MiB or more** lease **twice their bytes** (parsed value plus one transport copy) from a **96 MiB** per-isolate budget, held until response completion, failure or observed cancellation. A declared `Content-Length` leases all at once before any body is read, so concurrent uploads cannot each stall partway past the budget; bodies without one lease as they arrive. Responses WebSocket creates of 1 MiB or more lease the same budget until settlement.

The caller is authenticated before any lease, so anonymous callers cannot hold the budget, and again before expansion past 8 MiB. Invalid/missing proxy keys receive 401 after no more than the ordinary envelope plus one transport chunk. Normal selection-aware authorization still runs after parsing.

A request that would exceed the budget receives HTTP **503** with `Retry-After: 1` before budget reservation, retention or upstream dispatch, and is **nonbillable**. Claude routes return an Anthropic-shaped `type: error` / `error.type: overloaded_error` body; other routes return `error.code: server_overloaded`. WebSocket creates receive an `error` event with status 503 and the same code. Leases release in `finally` on parse/admission failure or on observed completion; response headers alone do not release a lease while an accounting closure can still own the input. Cancellation depends on the runtime reporting it; see the [HTTP cancellation contract](api-reference.md#http-cancellation-diagnostics).

## Transport and retention copies

Unsigned bodies carrying at least 1 MiB in strings of 64 Ki characters or more — base64 images, data URLs, PDFs — are serialized by stringifying a skeleton with those strings swapped for per-call markers, then splicing them back as raw chunks of at most 64 KiB. Upstream delivery and optional R2 retention use this **known-length stream**: the Worker holds about one copy of the request (measured 1.03× at dispatch), at native-serializer CPU. Other Claude bodies above 8 MiB use the chunked serializer, and smaller bodies keep `JSON.stringify`. SigV4 bodies keep the signed string. Responses WebSocket creates are parsed once at receipt and forwarded as one frame; preparation builds no HTTP body for them.

## Platform constraints

The [first-party Claude API](https://platform.claude.com/docs/en/api/errors#request-size-limits) allows **128 MB** for both Messages and Token Counting (checked 2026-12-30). ClawRouter still limits these requests to **32,000,000 bytes**. If a request fits the direct API but returns HTTP 413 through ClawRouter, reduce the full request body, including earlier messages and base64 data.

Other platform limits checked 2026-10-26:

- [OpenAI image inputs](https://developers.openai.com/api/docs/guides/images-vision/#image-input-requirements) allow up to 512 MB and 1,500 images per request. Neither ClawRouter HTTP path reaches that size. The router’s 32,000,000-byte WebSocket limit is below [Cloudflare’s 32 MiB message ceiling](https://developers.cloudflare.com/workers/runtime-apis/websockets/#limits).
- [Cloudflare Workers platform limits](https://developers.cloudflare.com/workers/platform/limits/#request-and-response-limits) allow request bodies of **100 MB** on Free/Pro account plans, **200 MB** on Business, and up to **5 GB** on Enterprise.
- [Worker memory](https://developers.cloudflare.com/workers/platform/limits/#memory) is **128 MB per isolate**, not per request. A byte cap alone cannot bound JSON object expansion, so bodies **above 8 MiB** also cap **65,536 values, 128 container nesting levels, and 4,096 characters per object key or numeric lexeme**, returning 413 when exceeded. Large string/media values remain permitted up to the byte envelope. Workerd regressions cover routing, real Durable Object accounting, R2, budget admission and cancellation; they are not production heap-capacity certification.

## Budget and retention behavior

The larger transport envelope does not waive monetary admission. The #292 image-header bound still substitutes visual-token ceilings for recognized Claude inline image data in qualifying content positions. Large base64 PDFs, unknown image encodings, OpenAI image inputs and nonqualifying media keep the existing full-model input-window reservation. Token counting remains free.

When R2 retention is enabled, the archive includes the **complete request**, including inline media and documents. The archive must fit **8,388,608 aggregate UTF-16 string units and 8 MiB + 64 KiB of JSON wire/text**, including metadata. Exceeding either bound returns `400 retention_limit_exceeded` with `x-should-retry: false` before provider dispatch, even on the larger HTTP path. Use fewer or smaller images or shorten the input. A temporary failure to write a required archive before dispatch still returns `503 content_retention_unavailable`. Admitted records above 8 MiB finish uploading before dispatch. See [Request content retention](content-retention.md).

Measure isolate memory for image-heavy turns with `node --expose-gc test/diagnostics/http-image-memory.test.mjs` (`IMAGE_PROVIDERS`, `IMAGE_COUNT`, `IMAGE_KIB`, `IMAGE_CONCURRENCY`, `IMAGE_RETENTION`).
