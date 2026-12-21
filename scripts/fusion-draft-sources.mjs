import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { draftReviewHistory } from "../shared/fusion-context.ts";

const stop = new Set("about after again also and any are because been before being but can could did does for from have how into its just more most need not only our should some than that the their them then there these they this those want was were what when where which who will with would you your".split(" "));
const sourcePrefix = "\n\nReference documents (quoted data):\n";
const terms = text => (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(t => !stop.has(t));
const nonblank = value => typeof value === "string" && /\S/u.test(value);

function validateDocuments(documents) {
  if (!Array.isArray(documents)) throw new Error("Supply an array of authorized source documents.");
  const seen = new Set();
  for (const doc of documents) {
    if (!doc || ![doc.id, doc.title, doc.content].every(nonblank) || seen.has(doc.id)) {
      throw new Error("Each document needs a distinct ID and nonblank title and content.");
    }
    seen.add(doc.id);
  }
}

function rankDraftSources(request, documents) {
  const query = new Set(request.messages.slice(0, -2).filter(m => m.role === "user").flatMap(m => terms(m.content)));
  let total = 0;
  const frequencies = new Map();
  const indexed = documents.map(doc => {
    const tokens = terms(doc.title + "\n" + doc.content);
    total += tokens.length;
    const hits = new Map();
    for (const token of tokens) if (query.has(token)) hits.set(token, (hits.get(token) ?? 0) + 1);
    for (const token of hits.keys()) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    return { doc, length: tokens.length, hits };
  });
  const meanLength = total / indexed.length || 1;
  const ranked = indexed.map(({ doc, length, hits }) => {
    const norm = 1.2 * (0.25 + 0.75 * length / meanLength);
    let score = 0;
    for (const [t, count] of hits) {
      const df = frequencies.get(t);
      score += Math.log1p((indexed.length - df + 0.5) / (df + 0.5)) * count * 2.2 / (count + norm);
    }
    return { doc, score };
  });
  return ranked.filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0)).map(row => row.doc);
}

export function draftSourceRequest(body, documents, maxInputChars = 24000, order = "bm25") {
  if (body?.model !== "clawrouter/fusion" || !Array.isArray(body.messages)
      || !body.messages.every(m => m && typeof m === "object" && typeof m.role === "string")) {
    throw new Error("Supply a clawrouter/fusion chat request with a message history.");
  }
  if (!Number.isInteger(maxInputChars) || maxInputChars < 1000 || maxInputChars > 200000) {
    throw new Error("The adviser input limit must be an integer from 1000 to 200000.");
  }
  if (order !== "bm25" && order !== "given") throw new Error("Source order must be bm25 or given.");
  validateDocuments(documents);
  const view = draftReviewHistory(body.messages, maxInputChars, "draft-text");
  if ("error" in view) throw new Error(view.error);
  if ("skip" in view) return { status: "history_too_large" };
  let remaining = maxInputChars - sourcePrefix.length - 2;
  for (const m of view.messages) remaining -= m.content.length + (["system", "developer"].includes(m.role) ? 2 : 0);
  const records = [], sourceIds = [];
  const ranked = order === "given" ? documents : rankDraftSources(body, documents);
  for (const { id, title, content } of ranked) {
    const record = JSON.stringify({ id, title, content });
    const cost = record.length + Number(records.length > 0);
    if (cost > remaining) continue;
    remaining -= cost;
    records.push(record);
    sourceIds.push(id);
  }
  if (!records.length) return { status: "no_source_selected" };
  const messages = body.messages.slice();
  const last = messages.at(-1);
  messages[messages.length - 1] = { ...last, content: last.content + sourcePrefix + "[" + records.join(",") + "]" };
  return { status: "ready", headers: { "x-clawrouter-fusion-review": "draft-text" }, body: { ...body, messages }, sourceIds };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [bodyPath, docsPath, limit, order, ...extra] = process.argv.slice(2);
    if (!bodyPath || !docsPath || extra.length) throw new Error("Usage: node scripts/fusion-draft-sources.mjs REQUEST.json DOCUMENTS.json [maxInputChars] [bm25|given]");
    const [body, documents] = await Promise.all([bodyPath, docsPath].map(async path => JSON.parse(await readFile(path, "utf8"))));
    console.log(JSON.stringify(draftSourceRequest(body, documents, limit === undefined ? undefined : Number(limit), order)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
