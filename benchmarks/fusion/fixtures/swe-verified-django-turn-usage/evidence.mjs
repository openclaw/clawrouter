import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boundedAdviserHistory } from "../../../../shared/fusion-context.ts";

const [traceFolder, patchFolder, cohort = "formatting"] = process.argv.slice(2);
const timezone = cohort === "timezones";
if (!traceFolder || !patchFolder || (!timezone && cohort !== "formatting")) {
  throw new Error("usage: node evidence.mjs TRAJECTORIES PATCHES [formatting|timezones]");
}
const traces = JSON.parse(readFileSync(new URL(timezone ? "timezone-trajectories.json" : "trajectories.json", import.meta.url)));
const inputs = JSON.parse(readFileSync(new URL(
  timezone ? "../swe-verified-django-timezones/inputs.json" : "../swe-verified-django-format/inputs.json", import.meta.url,
)));
const models = ["mini", "opus", "gpt"];
const budgets = [1000, 4000, 24000];
const toolLabel = "[Tool result]\n";

function pinnedText(path, digest) {
  const bytes = readFileSync(path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, path);
  return bytes.toString("utf8");
}

function originalLines(patch) {
  const lines = new Set();
  let production = false;
  let hunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      production = false;
      hunk = false;
    } else if (!hunk && line.startsWith("--- ")) {
      production = /^--- a\/django\/.+\.py$/.test(line);
    } else if (line.startsWith("@@ ")) {
      hunk = true;
    } else if (production && hunk && line.startsWith("-")) {
      const text = line.slice(1).trim();
      if (text.length >= 12 && !text.startsWith("#")) lines.add(text);
    }
  }
  return lines;
}

function visibleMessage(message) {
  if (message.object === "response") {
    const parts = message.output.filter(item => item.type === "message").flatMap(item => item.content);
    return { role: "assistant", content: parts.filter(p => p.type === "output_text").map(p => p.text).join("\n") };
  }
  if (message.type === "function_call_output") return { role: "tool", content: message.output };
  assert.ok(["system", "user", "assistant", "tool"].includes(message.role));
  return { role: message.role, content: message.content ?? "" };
}

function measure(trace, lines, totals, unarchivedCalls) {
  const history = [];
  const seen = new Set();
  const newlySeen = new Set();
  const wrappers = trace.messages.filter(m => m.role === "user" && typeof m.content === "string" && m.content.startsWith("<pr_description>"));
  assert.equal(wrappers.length, 1);
  const wrapper = wrappers[0].content;
  const match = /^<pr_description>\s*Consider the following PR description:\n([\s\S]+?)\n<\/pr_description>/.exec(wrapper);
  assert.ok(match, "unrecognized issue wrapper");
  const issue = match[1].trim();
  assert.ok(issue);
  let calls = 0;
  for (const message of trace.messages) {
    if (message.role === "exit") continue;
    if (Object.hasOwn(message.extra ?? {}, "cost")) {
      calls++;
      const latest = history.at(-1);
      for (const budget of budgets) {
        const projected = boundedAdviserHistory(history, budget);
        const tools = projected.filter(m => m.role === "user" && m.content.startsWith(toolLabel));
        const userMessages = projected.filter(m => m.role === "user" && !m.content.startsWith(toolLabel));
        const row = totals[budget];
        row.calls++;
        row.fullWrapper += Number(userMessages.some(m => m.content === wrapper));
        row.fullIssue += Number(userMessages.some(m => m.content.includes(issue)));
        if (latest.role === "tool") {
          row.toolTurns++;
          row.fullLatestTool += Number(projected.at(-1)?.content === toolLabel + latest.content);
        }
        row.firstSeenLines += newlySeen.size;
        for (const line of newlySeen) {
          const retained = tools.some(m => m.content.slice(toolLabel.length).includes(line));
          row.retainedLines += Number(retained);
          if (latest.role !== "tool" || !latest.content.includes(line)) {
            row.earlierToolOnly++;
            row.retainedEarlierToolOnly += Number(retained);
          }
        }
      }
      newlySeen.clear();
    }
    const entry = visibleMessage(message);
    history.push(entry);
    if (entry.role === "tool") {
      assert.equal(typeof entry.content, "string");
      for (const line of lines) {
        if (!seen.has(line) && entry.content.includes(line)) {
          seen.add(line);
          newlySeen.add(line);
        }
      }
    }
  }
  assert.equal(calls + unarchivedCalls, trace.info.model_stats.api_calls);
  for (const budget of budgets) totals[budget].patchLines += lines.size;
}

const result = Object.fromEntries(budgets.map(budget => [budget, {
  calls: 0, fullWrapper: 0, fullIssue: 0, toolTurns: 0, fullLatestTool: 0,
  patchLines: 0, firstSeenLines: 0, retainedLines: 0,
  earlierToolOnly: 0, retainedEarlierToolOnly: 0,
}]));
assert.deepEqual(Object.keys(traces).sort(), Object.keys(inputs).sort());
for (const [id, roster] of Object.entries(traces)) {
  assert.deepEqual(Object.keys(roster).sort(), [...models].sort());
  for (const model of models) {
    const stem = id + "." + model;
    const trace = JSON.parse(pinnedText(join(traceFolder, stem + ".json"), roster[model]));
    assert.equal(trace.instance_id, id);
    const patch = pinnedText(join(patchFolder, stem + ".diff"), inputs[id].patches[model]);
    // This pinned run declares 38 calls and provides only 37 response records.
    const unarchivedCalls = id === "django__django-11138" && model === "mini" ? 1 : 0;
    measure(trace, originalLines(patch), result, unarchivedCalls);
  }
}
console.log(JSON.stringify(result, null, 2));
