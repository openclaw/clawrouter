import { inputRetirement } from "./input-retirement.ts";
import type { NativeResponse } from "./native-response.ts";

type DecodedSpeech = { audio: Uint8Array; generationId?: string | null };

// Each codec owns its chunk/EOF rules. Keep the original reader until both
// the pipe and any pending source cancellation have settled.
export function nativeSpeechReader(
  mime: string,
  invalid: () => never,
  createTransform: () => TransformStream<Uint8Array, Uint8Array>,
  decode: (response: Response, signal: AbortSignal) => Promise<DecodedSpeech>,
): NativeResponse["read"] {
  return async (response, signal) => {
    const encoding = response.headers.get("content-encoding");
    if (response.status !== 200 || response.redirected || !response.body || response.headers.has("content-range")
      || response.headers.get("content-type")?.trim().toLowerCase() !== mime
      || encoding !== null && encoding.trim().toLowerCase() !== "identity") {
      if (response.body) await inputRetirement(response.body.getReader()).retire("cancel");
      invalid();
    }
    const headers = new Headers(response.headers);
    // Identity must not trigger the codec's encoded-body length exemption.
    headers.delete("content-encoding");
    // workerd's pipe completion can precede source cancellation cleanup.
    // Retain the original reader independently; this forwarding body adds no
    // copies or read-ahead, and cannot publish after retirement begins.
    const inputReader = response.body.getReader(), input = inputRetirement(inputReader);
    let inputDone = false, inputStopped = false;
    const inputBody = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await input.read(() => inputReader.read());
          if (inputStopped) return;
          if (next.done) { inputDone = true; controller.close(); }
          else controller.enqueue(next.value);
        } catch (error) { if (!inputStopped) controller.error(error); }
      },
      cancel(reason) { inputStopped = true; return input.retire("cancel", reason); },
    }, { highWaterMark: 0 });
    const transform = createTransform();
    const pipe = inputBody.pipeTo(transform.writable);
    void pipe.catch(() => undefined);
    const bounded = transform.readable;
    try {
      const observed = await decode(new Response(bounded, { status: 200, headers }), signal);
      await pipe;
      signal.throwIfAborted();
      const outputHeaders = new Headers({
        "content-type": mime, "content-length": String(observed.audio.byteLength),
        "cache-control": "no-store", "x-content-type-options": "nosniff",
      });
      if (Object.hasOwn(observed, "generationId") && observed.generationId != null) {
        outputHeaders.set("x-generation-id", observed.generationId);
      }
      const audio = new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(observed.audio); controller.close();
      } });
      return { response: new Response(audio, { status: 200, headers: outputHeaders }),
        usage: { tokens: null, outcome: "success" as const } };
    } catch { invalid(); }
    finally {
      inputStopped = true;
      const retired = input.retire(inputDone ? "eof" : "cancel", signal.reason);
      await Promise.all([retired, pipe.catch(() => undefined)]);
    }
  };
}
