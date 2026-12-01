# MiniMax H3 (Hailuo 3.0) V2 video generation

ClawRouter exposes MiniMax H3 V2 video generation on the existing `minimax` provider through ClawRouter's standard managed lifecycle pattern (`protocol: minimax.h3_video`), leaving legacy V1 `minimax.video` (`/v1/video_generation`) and all existing MiniMax Chat models and endpoints untouched.

## Endpoints

| Endpoint ID | Method | Upstream path | Request format | Response format |
| --- | --- | --- | --- | --- |
| `h3_video_create` | `POST` | `/v2/video_generation` | `minimax.h3_video_create` | `minimax.h3_video` |
| `h3_video_get` | `GET` | `/v2/query/video_generation/${task_id}` | `minimax.h3_video_get` | `minimax.h3_video` |
| `h3_video_cancel` | `DELETE` | `/v2/video_generation/${task_id}` | `minimax.h3_video_cancel` | `minimax.h3_video_cancel` |

`h3_video_create` advertises `media.predict` with lifecycle `{ protocol: minimax.h3_video, retrieve: h3_video_get, cancel: h3_video_cancel }` and uses the provider's canonical `https://api.minimax.io` origin and `MINIMAX_API_KEY` Bearer credential.

## Models

All four models are declared with `capabilities: [media.predict]` and are explicitly unpriced (requiring an explicit `policy_fixed` tariff before dispatch, matching other managed video providers in ClawRouter):

| Model ID | Upstream | Resolutions | Duration (seconds) |
| --- | --- | --- | --- |
| `minimax/MiniMax-H3` | `MiniMax-H3` | `768P`, `2K` | `4`–`15` |
| `minimax/MiniMax-H3-Highspeed` | `MiniMax-H3-Highspeed` | `480P`, `768P` | `4`–`15` |
| `minimax/MiniMax-H3-Lite` | `MiniMax-H3-Lite` | `480P`, `768P` | `4`–`15` |
| `minimax/MiniMax-H3-Max` | `MiniMax-H3-Max` | `480P`, `768P` | `5`–`15` |

Because these models only declare `media.predict`, sending them to `/v1/chat/completions` or `/v1/proxy/minimax/chat_completions` is rejected with `model_capability_unsupported`.

## Request and lifecycle rules

- Allowed create body keys: `model`, `content`, `resolution`, `duration`, `ratio` (`model`, `content`, `resolution`, and `duration` are required before admission).
- `content` must be a non-empty array of typed items:
  - Exactly one `{ type: "text", text }` item (non-empty trimmed, well-formed UTF-16, at most 2000 Unicode code points).
  - Frame mode: `{ type: "image_url", image_url: { url }, role?: "first_frame" | "last_frame" }` (at most one `first_frame` and one `last_frame`; lone `first_frame`, lone `last_frame`, and `first_frame` + `last_frame` are all supported).
  - Reference mode: `image_url` (`role: "reference_image"`, max 9), `video_url` (`role: "reference_video"`, max 3), and `audio_url` (`role: "reference_audio"`, max 3), up to 12 reference items total.
  - Frame roles (`first_frame` / `last_frame`) and reference roles (`reference_*`) are mutually exclusive.
  - Media URLs must be either canonical `https://` URLs (≤ 8192 characters, no credentials or hash) or canonical base64 `data:` URIs (`image/png|jpeg|webp`, `video/mp4|webm`, `audio/mpeg|mp3|wav`, ≤ 5 MiB decoded). `mm_file://`, `http://`, and `file://` URIs are rejected.
- `ratio` accepts `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, or `adaptive`; text-only requests and `MiniMax-H3-Lite` reference-mode requests require a concrete ratio (rejecting omitted or `adaptive`).
- Create returns `task_id` and schedules retrieval; retrieve reads `body.task`, verifies `task.id`, and maps `succeeded`, `failed`, `canceled`/`cancelled`, and pending states (`queued`, `preparing`, `processing`, `running`, `pending`).
- Background collector polls (`collectManagedPrediction`) reauthorize the original caller credential/principal against `/authorization/snapshot` before issuing upstream `GET` requests, honoring credential revocation, principal disablement, and policy revocation.
- Cancel (`DELETE /v2/video_generation/${task_id}`) accepts HTTP `200` (validating and preserving the bounded JSON acknowledgement such as `task_id`, `action`, and `status`) or HTTP `204` (bodyless) and records `observationUnavailable: "canceled_or_deleted"` conservatively without inferring a refund or polling further. If MiniMax rejects DELETE with HTTP `400`, ClawRouter returns `409 minimax_h3_video_cancel_rejected`; keep polling the original task.

## Primary documentation

- [MiniMax Video Generation V2 Create](https://platform.minimax.io/docs/api-reference/video-generation-v2-create)
- [MiniMax Video Generation V2 Query](https://platform.minimax.io/docs/api-reference/video-generation-v2-query)
- [MiniMax Video Generation V2 Delete](https://platform.minimax.io/docs/api-reference/video-generation-v2-delete)
