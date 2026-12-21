import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { arms, digest, readArchive, transcript } from "./archives.mjs";
import { boundedAdviserHistory, draftReviewHistory } from "../../../../shared/fusion-context.ts";
import { draftSourceRequest } from "../../../../scripts/fusion-draft-sources.mjs";

const [indexDir, simulationDir, documentDir] = process.argv.slice(2);
if (!documentDir) throw new Error("Usage: node holdout.mjs INDEX_DIRECTORY SIMULATION_DIRECTORY DOCUMENT_DIRECTORY");
const sample = JSON.parse(readFileSync(new URL("holdout.json", import.meta.url)));
const limit = 24000;
function gitObject(type, data) {
  return createHash("sha1").update(type + " " + data.length + "\0").update(data).digest();
}
function loadCorpus(directory) {
  const tree = [];
  const docs = readdirSync(directory).sort().map(name => {
    const data = readFileSync(join(directory, name));
    tree.push(Buffer.from("100644 " + name + "\0"), gitObject("blob", data));
    return JSON.parse(data);
  });
  assert.equal(gitObject("tree", Buffer.concat(tree)).toString("hex"), "3b9506137142d433153e001ce9d40c6f7c28a527");
  return docs;
}
const docs = loadCorpus(documentDir);
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const orderedDocs = docs.slice().sort(byId);
const methods = ["recent", "engine", "engineWhole", "catalog", "bm25", "oracle"];
const corpusById = new Map(docs.map(doc => [doc.id, doc]));

function recentPassages(history) {
  const tools = new Map(), batches = [];
  for (const message of history) {
    for (const call of message.tool_calls ?? []) tools.set(call.id, call.function.name);
    if (message.role !== "tool" || !["KB_search_bm25", "KB_search_dense"].includes(tools.get(message.tool_call_id))) continue;
    const hits = [];
    const pattern = /^[ \t]*id:[ \t]*(\S+)[ \t]*\r?\n[ \t]*score:[^\n]*\n[ \t]*content:[ \t]*/gim;
    const matches = [...message.content.matchAll(pattern)];
    for (const [i, m] of matches.entries()) {
      assert.ok(corpusById.has(m[1]), "search response cites a document outside the pinned corpus");
      const content = message.content.slice(m.index + m[0].length, matches[i + 1]?.index).trim();
      if (content.replace(/\s/gu, "").length >= 80) hits.push({ id: m[1], title: m[1], content });
    }
    batches.push(hits);
  }
  return batches.reverse();
}

function score(ids, required) {
  const found = required.filter(id => ids.includes(id)).length;
  return { ready: ids.length > 0, recall: found / required.length, full: found === required.length };
}

function recentReview(messages, passages, required) {
  const visible = draftReviewHistory(messages, limit, "draft-text");
  if (!("messages" in visible)) return score([], required);
  let remaining = limit - visible.messages.reduce((sum, m) => sum + m.content.length, 0);
  const ids = new Set();
  const selected = [];
  for (const { id, content } of passages) {
    const text = "[Tool result]\n" + id + "\n" + content;
    if (ids.has(id) || text.length > remaining) continue;
    remaining -= text.length;
    ids.add(id);
    selected.push({ role: "user", content: text });
  }
  const wire = [...visible.messages.slice(0, -2), ...selected.reverse(), ...visible.messages.slice(-2)];
  assert.deepEqual(boundedAdviserHistory(wire, limit), wire);
  return score([...ids], required);
}

function assess(body, sources, order, required) {
  // Rankers receive only the caller's request and source documents.
  const ready = draftSourceRequest(body, sources, limit, order);
  let ids = [];
  if (ready.status === "ready") {
    const review = draftReviewHistory(ready.body.messages, limit, "draft-text");
    assert.ok(review.messages);
    const wire = boundedAdviserHistory(review.messages, limit);
    assert.equal(wire.at(-1).content, ready.body.messages.at(-1).content);
    assert.deepEqual(ready.body.messages.slice(0, -1), body.messages.slice(0, -1));
    ids = ready.sourceIds;
  }
  return score(ids, required);
}

let commonTasks, commonEnvironment;
for (const [arm, [submission, hash]] of Object.entries(arms)) {
  const index = readArchive(join(indexDir, submission + "-bank-index.json"), hash);
  const tasks = index.tasks.slice().sort((a, b) => a.id.localeCompare(b.id, "en"));
  const environment = { ...index.info };
  delete environment.agent_info;
  if (commonTasks) { assert.deepEqual(tasks, commonTasks); assert.deepEqual(environment, commonEnvironment); }
  commonTasks = tasks; commonEnvironment = environment;
  const pilotKey = task => digest("fusion-draft-evidence-v1/" + task.id);
  const heldout = tasks.slice().sort((a, b) => pilotKey(a).localeCompare(pilotKey(b), "en")).slice(24);
  const rows = sample.filter(s => s.arm === arm);
  assert.deepEqual(rows.map(s => s.task).sort(), heldout.map(t => t.id).sort());
  assert.equal(rows.length, 73);
  const stats = Object.fromEntries(methods.map(key => [key, { ready: 0, sumRecall: 0, full: 0 }]));
  const versus = { recent: [0, 0, 0], engine: [0, 0, 0], engineWhole: [0, 0, 0], catalog: [0, 0, 0] };
  let completeFit = 0, noDraft = 0, visibleOversize = 0;
  const recordedGrades = { pass: 0, missing: 0, misses: {}, failedWithoutLaterToolCalls: 0, usesNaturalLanguageGrade: 0 };
  for (const row of rows) {
    const upstream = index.simulation_index.filter(r => r.trial === 0 && r.task_id === row.task);
    assert.equal(upstream.length, 1); assert.equal(upstream[0].id, row.id);
    const run = readArchive(join(simulationDir, row.id + ".json.gz"), row.sha256, row.bytes);
    assert.deepEqual([run.task_id, run.id, run.trial, run.seed], [row.task, row.id, 0, 626729]);
    // Retrospective diagnostics only. None of these values enter request construction.
    assert.equal(run.reward_info?.reward ?? null, upstream[0].reward);
    if (!run.reward_info) recordedGrades.missing++;
    else {
      const { reward, reward_basis, reward_breakdown } = run.reward_info;
      assert.deepEqual(Object.keys(reward_breakdown).sort(), [...reward_basis].sort());
      if (reward_basis.includes("NL_ASSERTION")) recordedGrades.usesNaturalLanguageGrade++;
      if (reward === 1) recordedGrades.pass++;
      else {
        assert.equal(reward, 0);
        const missed = reward_basis.filter(k => reward_breakdown[k] !== 1).sort().join("+");
        assert.ok(missed);
        recordedGrades.misses[missed] = (recordedGrades.misses[missed] ?? 0) + 1;
        const end = run.messages.findLastIndex(m => m.role === "assistant" && m.content?.trim() && !m.tool_calls?.length);
        if (end >= 0 && !run.messages.slice(end + 1).some(m => m.tool_calls?.length)) recordedGrades.failedWithoutLaterToolCalls++;
      }
    }
    const messages = transcript(run.messages);
    if (!messages) {
      noDraft++;
      for (const tally of Object.values(versus)) tally[1]++;
      continue;
    }
    const body = { model: "clawrouter/fusion", messages };
    const full = draftReviewHistory(messages, limit), visible = draftReviewHistory(messages, limit, "draft-text");
    assert.ok(!("error" in full) && !("error" in visible));
    if ("messages" in full) completeFit++;
    if ("skip" in visible) visibleOversize++;
    const required = heldout.find(t => t.id === row.task).required_documents;
    assert.ok(required.length && new Set(required).size === required.length);
    const batches = recentPassages(messages);
    const engine = batches.flat();
    const uniqueIds = new Set(engine.map(d => d.id));
    const res = {
      recent: recentReview(messages, batches.flatMap(batch => batch.slice().reverse()), required),
      engine: recentReview(messages, engine, required),
      engineWhole: assess(body, [...uniqueIds].map(id => corpusById.get(id)), "given", required),
      catalog: assess(body, orderedDocs, "given", required),
      bm25: assess(body, docs, "bm25", required),
    };
    // Diagnostic only. With equal reward per required ID, the shortest serialized
    // required records maximize the number that fit. Never feed these IDs to BM25.
    const matches = docs.filter(doc => required.includes(doc.id));
    assert.equal(matches.length, required.length);
    const size = ({ id, title, content }) => JSON.stringify({ id, title, content }).length;
    res.oracle = assess(body, matches.sort((a, b) => size(a) - size(b) || byId(a, b)), "given", required);
    for (const key of methods) {
      stats[key].ready += Number(res[key].ready); stats[key].full += Number(res[key].full);
      stats[key].sumRecall += res[key].recall;
    }
    for (const [key, tally] of Object.entries(versus)) tally[1 - Math.sign(res.bm25.recall - res[key].recall)]++;
  }
  const metrics = Object.fromEntries(methods.map(k => [k, { ready: stats[k].ready, full: stats[k].full,
    meanRecall: Number((stats[k].sumRecall / rows.length).toFixed(5)) }]));
  console.log(JSON.stringify({ arm, tasks: rows.length, noDraft, visibleOversize, completeFit, metrics, versus, recordedGrades }));
}
