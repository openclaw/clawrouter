# MiniMax H3 image generation and edits

ClawRouter supports **JSON MiniMax H3 image generation and multi-image edits**
for `minimax/MiniMax-H3-Image` and `minimax/MiniMax-H3-Image-Highspeed` through
the existing global `minimax` provider (`https://api.minimax.io`, original Bearer
`MINIMAX_API_KEY` API-key auth).

No unified `/v1/images/*` route is added for MiniMax; callers use the qualified
native or manifest routes below. The existing `minimax.images` (`image-01` /
`/v1/image_generation`) and `minimaxImageBinding` contracts remain unchanged.

## Routes and models

All routes use `POST`; the manifest route wraps the payload in `{ body }`.

| Route | Generation | Edits |
| --- | --- | --- |
| Native | `/v1/native/minimax/v1/images/generations` | `/v1/native/minimax/v1/images/edits` |
| Manifest | `/v1/proxy/minimax/images_generations` | `/v1/proxy/minimax/images_edits` |

- `images_generations`: request format `minimax.h3_images_generations`, response format `minimax.h3_images`, capability `image.generate`, timeout `600000` ms.
- `images_edits`: request format `minimax.h3_images_edits`, response format `minimax.h3_images`, capability `image.generate`, timeout `600000` ms.

Registered models (capability `image.generate`, unpriced):

- `minimax/MiniMax-H3-Image` (upstream `MiniMax-H3-Image`)
- `minimax/MiniMax-H3-Image-Highspeed` (upstream `MiniMax-H3-Image-Highspeed`)

Native routes accept the upstream model ID (or the prefixed catalog ID), and
manifest routes normalize `minimax/<upstream>` to `<upstream>` before dispatch.
Cross-endpoint requests (for example sending a MiniMax H3 image model to
`/v1/chat/completions`) are rejected before dispatch.

## Qualified request options and limits

All requests are validated strictly before upstream dispatch (`400 invalid_minimax_h3_image_request`):

- `model`: required; must match the selected registered H3 image model (`MiniMax-H3-Image` or `MiniMax-H3-Image-Highspeed`).
- `prompt`: required nonempty string of at most 32,000 well-formed Unicode code points excluding leading and trailing whitespace (no lone UTF-16 surrogates); the original outbound text is preserved.
- `response_format`: required `"b64_json"` (URL outputs and omitted `response_format` are rejected). Aggregate `b64_json` output area (`n * pixels`, using explicit `WIDTHxHEIGHT` or the `area` target of `1K`/`2K`/`4K`, defaulting to `4K`) is bounded to `20,000,000` pixels for `png` and `80,000,000` pixels for `jpeg`/`jpg`/`webp` (default `jpeg`).
- `n`: optional safe integer `1..10`.
- `stream`: optional `false` only (`stream: true` is rejected).
- `output_format`: optional `"png"`, `"jpeg"`, `"jpg"`, or `"webp"`.
- `output_compression`: optional safe integer `0..100`; rejected when `output_format` is `"png"` (allowed with `"jpeg"`, `"jpg"`, `"webp"`, or omitted since MiniMax defaults to `jpeg`).
- `size`: optional `"auto"` or `"WIDTHxHEIGHT"` (positive canonical integers with `655,360 <= width * height <= 20,000,000` and aspect ratio at most `3:1`). Explicit `WIDTHxHEIGHT` cannot be combined with `aspect_ratio` or `area`.
- `aspect_ratio`: optional `"auto"` or `"X:Y"` (canonical integers `1..300`, within `3:1`).
- `area`: optional `"1K"`, `"2K"`, or `"4K"`.
- `disable_prompt_enhanced` (generation only): optional boolean. When `true` and `size` is omitted or `"auto"`, `aspect_ratio` must be an explicit `"X:Y"` ratio.
- `images` (edits only): required array of `1..16` reference objects, each with only `{ image_url }`, using canonical base64 data URLs (`image/png`, `image/jpeg`, or `image/webp`), verified container signature, and at most 4 MiB decoded per image within the 8 MiB UTF-8 JSON request envelope. HTTP(S) URLs, file IDs, masks, unknown fields, and caller query parameters are rejected before dispatch.

## Accounting and streaming pass-through

Neither `MiniMax-H3-Image` nor `MiniMax-H3-Image-Highspeed` carries a
source-qualified whole-request dollar tariff card in the manifest:

- `requestPricingGap` returns `"opaque_input_bound"` for both `minimax.h3_images_generations` and `minimax.h3_images_edits`.
- Hard upstream-dollar budgets (policy monthly/daily/weekly or provider monthly) fail closed with `400 pricing_required` unless a `policy_fixed` tariff (including `0`) applies.
- Soft-budget and unmetered policies admit normally and record `cost_basis: "unpriced_usage"` on billable completion (and `cost_basis: "none"` with `actual_cost_micros: 0` on pre-output upstream HTTP rejection), with null token counters so unpriced image metadata can never become chat-token charges.
- `policy_fixed` tariffs charge their exact configured fixed amount on billable delivery and `0` on upstream rejection.
- Responses stream directly through `observeUsage` without buffering or JSON-parsing the full base64 payload in Worker memory, so large 4K (up to 20 MP) base64 JSON responses pass through under backpressure and caller cancellation. Edits retain the 600-second operation deadline through response delivery, and paid POST requests never follow redirects or replay across grants.

## Official sources

Checked **2026-12-01**:

- https://platform.minimax.io/docs/api-reference/image-generation-h3-generations
- https://platform.minimax.io/docs/api-reference/image-generation-h3-edits
- https://platform.minimax.io/docs/pricing/overview
