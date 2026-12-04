import { jsonParser as createParser } from "stream-json/core/parser.js";
import type { ParserOptions, Token } from "stream-json/core/parser.js";
import { none, type Many } from "stream-chain/core";

// stream-json's tokenizer stage is synchronous; its default `parser()` wraps it
// in async generator plumbing that cost more than the tokenizing itself. Its
// public input type omits the `none` sentinel used to flush the bare stage.
type TokenStage = (input: string | typeof none) => Many<Token> | typeof none;
const jsonParser = createParser as (options: ParserOptions) => TokenStage;

// Feed text, then `end()` once. Tokens of a feed are dispatched only after the
// whole feed tokenized, and a malformed feed throws before dispatching any.
// Adjacent string/number chunks of a feed arrive merged: stream-json splits a
// cross-feed string at every escape and 256-unit run, and chunk boundaries
// already follow arbitrary input boundaries, so consumers must not rely on them.
export function createJsonTokenizer(accept: (token: Token) => void) {
  // Consumers own depth limits; stream-json 3.9's default adds a new request cap.
  const step = jsonParser({ packValues: false, jsonStreaming: false, maxDepth: Infinity });
  function feed(input: string | typeof none) {
    const tokens = step(input);
    if (tokens === none) return;
    const values = tokens.values;
    for (let index = 0; index < values.length; index++) {
      const token = values[index];
      if (token.name !== "stringChunk" && token.name !== "numberChunk") { accept(token); continue; }
      let value = token.value;
      while (index + 1 < values.length && values[index + 1].name === token.name) value += (values[++index] as typeof token).value;
      accept(value === token.value ? token : { name: token.name, value } as Token);
    }
  }
  return { push: (text: string) => feed(text), end: () => feed(none) };
}
