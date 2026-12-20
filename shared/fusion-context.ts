const TOOL_LABEL = "[Tool result]\n";
const OMISSION = "\n[... middle of message omitted ...]\n";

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

export function fusionContentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.flatMap((part) => part && typeof part === "object" && typeof part.text === "string" ? [part.text as string] : []).join("\n");
}

function isToolResult(role: string | undefined): boolean {
  return role === "tool" || role === "function";
}

/** Project admitted chat history into the adviser's shared text budget. */
export function boundedAdviserHistory(messages: ReadonlyArray<{ role: string; content: unknown }>, maxChars: number) {
  const normalized: Array<{ role: string; content: string }> = [];
  let userIndex = -1;
  for (const message of messages) {
    const text = fusionContentText(message.content);
    if (message.role === "user") userIndex = text ? normalized.length : -1;
    if (!text) continue;
    normalized.push({ role: message.role, content: text });
  }

  // A tool result is evidence for the latest request. Keep room for both
  // even when a single result could consume the entire character budget.
  const task = isToolResult(messages.at(-1)?.role) ? normalized[userIndex] : undefined;
  const reserved = task && /\S/.test(task.content) ? Math.min(task.content.length, Math.floor(maxChars / 2)) : 0;
  const selected: typeof normalized = [];
  let remaining = maxChars;
  for (let i = normalized.length - 1; i >= 0 && remaining > 0; i--) {
    const message = normalized[i];
    const available = i > userIndex ? remaining - reserved : remaining;
    const label = isToolResult(message.role) ? TOOL_LABEL : "";
    if (available <= label.length) continue;
    const text = boundedFusionText(message.content, available - label.length);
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
  if (content.length <= maxChars) return content;
  if (maxChars < OMISSION.length + 2) return suffix(content, maxChars);
  const available = maxChars - OMISSION.length;
  const headSize = Math.floor(available / 2);
  let head = content.slice(0, headSize);
  // Do not turn a valid supplementary character into an isolated surrogate.
  if (isHighSurrogate(head.charCodeAt(head.length - 1))) head = head.slice(0, -1);
  return head + OMISSION + suffix(content, available - headSize);
}

function suffix(content: string, size: number): string {
  if (size <= 0) return "";
  const start = content.length - size;
  return content.slice(isLowSurrogate(content.charCodeAt(start)) ? start + 1 : start);
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;
