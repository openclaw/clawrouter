import { InternalHttpAbort } from "./http-operation.ts";
import { inputRetirement } from "./input-retirement.ts";

export async function readJsonBeforeDeadline(response: Response, maxBytes: number, deadline: number, retain?: (work: Promise<unknown>) => void): Promise<unknown> {
  if (!response.body) throw new Error("fusion adviser response has no body");
  const reader = response.body.getReader();
  const input = inputRetirement(reader);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    retain?.(input.retired);
    while (true) {
      const { done, value } = await beforeDeadline(input.read(() => reader.read()), deadline);
      if (done) {
        break;
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("fusion adviser response exceeds byte limit");
      text += decoder.decode(value, { stream: true });
    }
    const result = JSON.parse(text + decoder.decode());
    void input.retire("eof");
    return result;
  } catch (error) {
    void input.retire("cancel", error instanceof InternalHttpAbort ? error : new InternalHttpAbort("upstream", "fusion adviser response could not be consumed"));
    throw error;
  }
}

export async function beforeDeadline<T>(operation: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    void operation.catch(() => undefined);
    throw new InternalHttpAbort("deadline", "fusion adviser deadline exceeded");
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new InternalHttpAbort("deadline", "fusion adviser deadline exceeded")), remaining);
  });
  try {
    return await Promise.race([operation, expired]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
