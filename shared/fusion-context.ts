const TOOL_LABEL = "[Tool result]\n";
const OMISSION = "\n[... middle of message omitted ...]\n";
const COMPACT_OMISSION = "\n[omitted]\n";

/** Instruction text alone cannot give text-only advisers the contents of media. */
export function hasFusionText(messages: ReadonlyArray<{ role?: unknown; content?: unknown }>): boolean {
  let instructionsHaveText = false;
  let instructionsOnly = true;
  for (let index = messages.length - 1; index >= 0; index--) {
    const { role, content } = messages[index];
    const hasText = typeof content === "string" ? /\S/.test(content)
      : Array.isArray(content) && content.some(part => part && typeof part === "object"
        && typeof part.text === "string" && /\S/.test(part.text));
    if (role === "system" || role === "developer") {
      instructionsHaveText ||= hasText;
    } else {
      instructionsOnly = false;
      if (hasText) return true;
      if (role === "user") return false;
    }
  }
  return instructionsOnly && instructionsHaveText;
}

export function* fusionTextParts(value: unknown): Generator<string> {
  if (typeof value === "string") {
    yield value;
  } else if (Array.isArray(value)) {
    for (const part of value) {
      if (part && typeof part === "object" && typeof part.text === "string") yield part.text;
    }
  }
}

export function fusionContentText(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.from(fusionTextParts(value)).join("\n");
}

function isToolResult(role: string | undefined): boolean {
  return role === "tool" || role === "function";
}

type HistoryMessage = { role: string; content: unknown; tool_call_id?: unknown; tool_calls?: unknown };

export type DraftReviewMode = "draft" | "draft-text";

export function draftReviewHistory(messages: HistoryMessage[], maxChars: number, mode: DraftReviewMode = "draft"):
    { messages: HistoryMessage[] } | { error: string } | { skip: "input_limit" } {
  if (messages.at(-2)?.role !== "assistant" || messages.at(-1)?.role !== "user"
      || !messages.some((m, i) => m.role === "user" && i < messages.length - 2)) {
    return { error: "Draft review requires the original user request, an assistant draft, and a final user revision request." };
  }
  const projected: Array<{ role: string; content: string }> = [];
  const pending = new Map<string, string>();
  let lastRequest = "";
  let units = 0;
  for (const [index, message] of messages.entries()) {
    const { role, content } = message;
    if (role === "tool") {
      const label = typeof message.tool_call_id === "string" && pending.get(message.tool_call_id);
      if (!label || typeof message.tool_call_id !== "string"
          || typeof content !== "string"
          || Object.keys(message).some(key => !["role", "content", "tool_call_id"].includes(key))) {
        return { error: "Draft review requires one text result for each preceding tool call." };
      }
      pending.delete(message.tool_call_id);
      if (mode === "draft-text") continue;
      units += label.length + content.length;
      projected.push({ role: "user", content: label + content });
      continue;
    }
    if (pending.size) return { error: "Complete the preceding tool calls before continuing the draft history." };
    if (role === "assistant" && "tool_calls" in message) {
      if (index >= messages.length - 2 || !Array.isArray(message.tool_calls) || !message.tool_calls.length
          || (content != null && typeof content !== "string")
          || Object.keys(message).some(key => !["role", "content", "tool_calls"].includes(key))) {
        return { error: "Only earlier assistant turns can supply function calls for draft review." };
      }
      const count = message.tool_calls.length;
      for (const [offset, call] of message.tool_calls.entries()) {
        if (call?.type !== "function" || typeof call.id !== "string" || !call.id.trim() || pending.has(call.id)
            || typeof call.function?.name !== "string" || !call.function.name.trim()
            || typeof call.function.arguments !== "string") {
          return { error: "Draft review requires function calls with distinct IDs, names and string arguments." };
        }
        pending.set(call.id, count === 1 ? TOOL_LABEL : `[Tool result for call ${offset + 1} of ${count}]\n`);
      }
      if (mode === "draft" && count > 1 && count <= 32 && lastRequest.length <= 8192) {
        const batch = messages.slice(index, index + count + 1);
        if (batch.length === count + 1 && batch.slice(1).every(m => m.role === "tool" && typeof m.tool_call_id === "string")) {
          const labels = parallelSubjectLabels(batch, 1, lastRequest);
          labels?.forEach((label, offset) => pending.set(batch[offset + 1].tool_call_id as string, label));
        }
      }
      if (typeof content === "string" && /\S/.test(content)) {
        units += content.length;
        projected.push({ role, content });
      }
      continue;
    }
    if (!["system", "developer", "user", "assistant"].includes(role)
        || typeof content !== "string" || !/\S/.test(content)
        || Object.keys(message).some(key => key !== "role" && key !== "content")) {
      return { error: "Draft review accepts text turns and completed function-call exchanges." };
    }
    if (role === "user") lastRequest = content;
    units += content.length + (role === "system" || role === "developer" ? 2 : 0);
    projected.push({ role, content });
  }
  return units <= maxChars ? { messages: projected } : { skip: "input_limit" };
}

export function pairedAdviserHistory(messages: ReadonlyArray<HistoryMessage>, maxChars: number, priority: string):
    { messages: HistoryMessage[] } | { error: string } | { skip: "input_limit" } {
  if (messages.length < 2 || messages.length % 2 !== 0
      || !messages.every((message, i): message is { role: string; content: string } => {
        const expected = i === 0 ? "system" : i % 2 === 1 ? "user" : "assistant";
        return message.role === expected && typeof message.content === "string" && /\S/.test(message.content)
          && Object.keys(message).every(key => key === "role" || key === "content");
      })) {
    return { error: "Example-pair history requires a plain text system instruction, user/assistant examples and a final user task with only role and content fields." };
  }
  const instruction = messages[0];
  const task = messages[messages.length - 1];
  const count = (messages.length - 2) / 2;
  const order = [];
  if (priority === "recent") {
    for (let index = count - 1; index >= 0; index--) order.push(index);
  } else {
    const seen = new Set<number>();
    for (const token of priority.split(",")) {
      const value = token.trim();
      const index = Number(value);
      if (!/^(0|[1-9][0-9]*)$/.test(value) || index >= count || seen.has(index)) {
        return { error: "Fusion example priority must be recent or distinct zero-based indices of supplied example pairs." };
      }
      seen.add(index);
      order.push(index);
    }
  }
  let remaining = maxChars - instruction.content.length - task.content.length - "\n\n".length;
  if (remaining < 0) return { skip: "input_limit" };
  const selected = [];
  for (const index of order) {
    const offset = 1 + 2 * index;
    const units = messages[offset].content.length + messages[offset + 1].content.length;
    if (units > remaining) continue;
    selected.push(offset);
    remaining -= units;
  }
  selected.sort((a, b) => a - b);
  return { messages: [instruction, ...selected.flatMap(i => [messages[i], messages[i + 1]]), task] };
}

function trailingParallelStart(messages: ReadonlyArray<HistoryMessage>): number {
  let start = messages.length;
  while (start > 0 && messages[start - 1].role === "tool") start--;
  const caller = messages[start - 1];
  if (messages.length - start < 2 || caller?.role !== "assistant" || !Array.isArray(caller.tool_calls)) return messages.length;
  const ids = new Set(caller.tool_calls.map(call => call?.id));
  if (ids.size !== caller.tool_calls.length) return messages.length;
  for (let i = start; i < messages.length; i++) {
    const id = messages[i].tool_call_id;
    if (typeof id !== "string" || !id || !ids.delete(id)) return messages.length;
  }
  return start;
}

function mentionedSubject(value: unknown, task: string): value is string {
  if (typeof value !== "string" || value.length < 2 || value.length > 80 ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ._:/+@-]*[\p{L}\p{N}]$/u.test(value)) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u").test(task);
}

function parallelSubjectLabels(messages: ReadonlyArray<HistoryMessage>, start: number, task: string, spare?: number) {
  const calls = messages[start - 1]?.tool_calls;
  if (!Array.isArray(calls) || calls.length > 32 || (spare !== undefined && spare <= 0)) return;
  const byId = new Map(calls.map(call => [call?.id, call]));
  const args: Record<string, unknown>[] = [];
  let name: string | undefined;
  for (let i = start; i < messages.length; i++) {
    const call = byId.get(messages[i].tool_call_id);
    if (call?.type !== "function") return;
    const fn = call.function;
    if (typeof fn?.name !== "string" || !fn.name || (name !== undefined && name !== fn.name) ||
        typeof fn.arguments !== "string" || fn.arguments.length > 4096) return;
    name = fn.name;
    try {
      const parsed = JSON.parse(fn.arguments, (_key, value, context?: { source?: string }) => {
        if (typeof value === "number") {
          if (typeof context?.source !== "string") throw new Error("missing numeric source");
          return context.source;
        }
        if (typeof value === "string") return JSON.stringify(value);
        if (!value || typeof value !== "object" || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
      });
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      args.push(parsed);
    } catch { return; }
  }
  const keys = Object.keys(args[0]);
  if (keys.length > 32 || !args.every(arg => Object.keys(arg).length === keys.length &&
      keys.every(key => Object.hasOwn(arg, key)))) return;
  let subjects: string[] | undefined;
  for (const key of keys) {
    const values = args.map(arg => arg[key]);
    if (values.every(v => Object.is(v, values[0]))) continue;
    if (values.every(v => v !== null && typeof v === "object") &&
        new Set(values.map(v => JSON.stringify(v))).size === 1) continue;
    if (subjects || new Set(values).size !== args.length) return;
    const names = values.map(v => typeof v === "string" && v.startsWith('"') ? JSON.parse(v) as string : undefined);
    if (!names.every(v => mentionedSubject(v, task))) return;
    subjects = names;
  }
  const labels = subjects?.map(v => `[Tool result for ${JSON.stringify(v)}]\n`);
  if (spare === undefined || (labels && labels.reduce((sum, label) => sum + label.length - TOOL_LABEL.length, 0) <= spare)) return labels;
}

function parallelToolLimits(batch: ReadonlyArray<{ content: string }>, budget: number): number[] | undefined {
  if (batch.length < 2 || budget < batch.length * (TOOL_LABEL.length + 1)) return;
  const sizes = batch.map(({ content }) => TOOL_LABEL.length + content.length);
  if (sizes.reduce((sum, size) => sum + size, 0) <= budget) return;
  const limits = batch.map(({ content }) => TOOL_LABEL.length + (
    isLowSurrogate(content.charCodeAt(content.length - 1)) && isHighSurrogate(content.charCodeAt(content.length - 2)) ? 2 : 1
  ));
  let remaining = budget - limits.reduce((sum, limit) => sum + limit, 0);
  if (remaining < 0) return;
  const needs = sizes.map((size, index) => ({ index, extra: size - limits[index] })).sort((a, b) => a.extra - b.extra);
  for (const [position, tool] of needs.entries()) {
    const extra = Math.min(tool.extra, Math.floor(remaining / (needs.length - position)));
    limits[tool.index] += extra;
    remaining -= extra;
  }
  return limits;
}

/** Project admitted chat history into the adviser's shared text budget. */
export function boundedAdviserHistory(messages: ReadonlyArray<HistoryMessage>, maxChars: number) {
  const normalized: Array<{ role: string; content: string }> = [];
  const batchStart = trailingParallelStart(messages);
  let firstParallel = -1;
  let userIndex = -1;
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (index === batchStart) firstParallel = normalized.length;
    const text = fusionContentText(message.content);
    if (message.role === "user") userIndex = text ? normalized.length : -1;
    if (!text) continue;
    normalized.push({ role: message.role, content: text });
  }

  // A tool result is evidence for the latest request. Keep room for both
  // even when a single result could consume the entire character budget.
  const task = isToolResult(messages.at(-1)?.role) ? normalized[userIndex] : undefined;
  const reserved = task && /\S/.test(task.content) ? Math.min(task.content.length, Math.floor(maxChars / 2)) : 0;
  const batch = firstParallel < 0 ? [] : normalized.slice(firstParallel);
  const limits = parallelToolLimits(batch, maxChars - reserved);
  const labels = task && batch.length >= 2 && batch.length === messages.length - batchStart && (!limits || task.content.length === reserved)
    ? parallelSubjectLabels(messages, batchStart, task.content, limits ? undefined : maxChars - normalized.slice(userIndex).reduce(
      (sum, m) => sum + m.content.length + (isToolResult(m.role) ? TOOL_LABEL.length : 0), 0))
    : undefined;
  const selected: typeof normalized = [];
  let remaining = maxChars;
  for (let i = normalized.length - 1; i >= 0 && remaining > 0; i--) {
    const message = normalized[i];
    const available = limits?.[i - firstParallel] ?? (i > userIndex ? remaining - reserved : remaining);
    const named = labels?.[i - firstParallel];
    let label = isToolResult(message.role) ? (!limits && named ? named : TOOL_LABEL) : "";
    if (available <= label.length) continue;
    let text: string | undefined;
    const genericPayload = available - TOOL_LABEL.length;
    if (limits && named && message.content.length > genericPayload
        && genericPayload >= OMISSION.length + 2
        && named.length - TOOL_LABEL.length <= OMISSION.length - COMPACT_OMISSION.length) {
      const clipped = boundedText(message.content, genericPayload, COMPACT_OMISSION);
      if (named.length + clipped.length <= available) {
        label = named;
        text = clipped;
      }
    }
    text ??= boundedFusionText(message.content, available - label.length);
    if (!text) continue;
    const role = message.role === "developer" ? "system"
      : message.role === "system" || message.role === "assistant" ? message.role : "user";
    const content = label + text;
    selected.push({ role, content });
    remaining -= content.length;
  }
  return selected.reverse();
}

/** Keep task instructions and recent source within the same UTF-16 budget. */
export function boundedFusionText(content: string, maxChars: number): string {
  return boundedText(content, maxChars, OMISSION);
}

function boundedText(content: string, maxChars: number, omission: string): string {
  if (content.length <= maxChars) return content;
  if (maxChars < OMISSION.length + 2) return suffix(content, maxChars);
  const available = maxChars - OMISSION.length;
  const headSize = Math.floor(available / 2);
  let head = content.slice(0, headSize);
  // Do not turn a valid supplementary character into an isolated surrogate.
  if (isHighSurrogate(head.charCodeAt(head.length - 1))) head = head.slice(0, -1);
  const tail = suffix(content, available - headSize);
  return head || tail ? head + omission + tail : suffix(content, maxChars);
}

function suffix(content: string, size: number): string {
  if (size <= 0) return "";
  const start = content.length - size;
  return content.slice(isLowSurrogate(content.charCodeAt(start)) ? start + 1 : start);
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;
