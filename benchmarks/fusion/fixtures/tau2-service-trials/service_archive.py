"""Join the original Sierra four-trial retail and airline model archives."""
import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path

REVISION = "9daa383b5fe51615248e320759c86a9e100ba5fa"
FILES = json.loads(Path(__file__).with_name("paper-files.json").read_text())
MODELS = ("gpt-4.1-2025-04-14", "claude-3-7-sonnet-20250219", "o4-mini-2025-04-16")
WRITES = {
    "retail": {"cancel_pending_order", "exchange_delivered_order_items", "modify_pending_order_address",
               "modify_pending_order_items", "modify_pending_order_payment", "modify_user_address",
               "return_delivered_order_items"},
    "airline": {"book_reservation", "cancel_reservation", "send_certificate", "update_reservation_baggages",
                "update_reservation_flights", "update_reservation_passengers"},
}
HANDOFF = "transfer_to_human_agents"


def proposal(messages, domain):
    """Hash assistant-proposed changes in order, omitting reads and free-text handoff summaries."""
    sequence = []
    for msg in messages:
        if msg["role"] != "assistant":
            continue
        for call in msg.get("tool_calls") or []:
            if call.get("requestor", "assistant") != "assistant":
                continue
            name = call["name"]
            if name == HANDOFF:
                sequence.append([name])
            elif name in WRITES[domain]:
                if not isinstance(call["arguments"], dict):
                    raise ValueError("expected structured action arguments")
                sequence.append([name, call["arguments"]])
    if not sequence:
        return None
    canonical = json.dumps(sequence, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


@dataclass(frozen=True)
class Trial:
    proposal: str | None
    reward: float
    agent_cost: float | None
    user_cost: float
    input_tokens: int
    output_tokens: int
    agent_turns: int
    transcript_digest: str | None = None
    evidence: tuple[float, ...] = ()


def execution_evidence(messages, domain):
    """Count agent-visible tool results. Never inspect tool content or arguments."""
    pending = {}
    successful_writes = []
    failed_writes = failed_reads = reads = turns = 0
    handed_off = False
    for message in messages:
        if message["role"] == "assistant":
            turns += 1
            for call in message.get("tool_calls") or []:
                if call.get("requestor", "assistant") == "assistant":
                    call_id = call["id"]
                    if call_id in pending:
                        raise ValueError("duplicate pending tool call")
                    pending[call_id] = call["name"]
        elif message["role"] == "tool" and message.get("requestor") == "assistant":
            name = pending.pop(message["id"], None)
            error = message["error"]
            if name is None or type(error) is not bool:
                raise ValueError("unmatched or ungraded tool response")
            if name == HANDOFF:
                handed_off |= not error
            elif name in WRITES[domain]:
                if error:
                    failed_writes += 1
                else:
                    successful_writes.append(name)
            elif error:
                failed_reads += 1
            else:
                reads += 1
    if pending:
        raise ValueError("missing tool response")
    return (int(bool(successful_writes)), min(len(successful_writes), 3) / 3,
            min(failed_writes, 3) / 3, min(failed_reads, 3) / 3,
            int(handed_off), min(reads, 20) / 20, min(turns, 40) / 40,
            min(len(set(successful_writes)), 3) / 3)


def observe(row, domain):
    reward = row["reward_info"]["reward"]
    costs = [row["agent_cost"], row["user_cost"]]
    if any(type(x) not in (int, float) or not math.isfinite(x) for x in (reward, *costs)):
        raise ValueError("missing or invalid grade or cost")
    if not 0 <= reward <= 1 or min(costs) < 0:
        raise ValueError("out-of-range reward or cost")
    messages = [m for m in row["messages"] if m["role"] == "assistant"]
    usage = [m["usage"] for m in messages if m.get("usage")]
    if any(not m.get("usage") and (m.get("cost") != 0 or m.get("tool_calls")) for m in messages):
        raise ValueError("unaccounted assistant usage")
    if any(type(u[k]) is not int or u[k] < 0 for u in usage for k in ("prompt_tokens", "completion_tokens")):
        raise ValueError("invalid agent token count")
    transcript = json.dumps(row["messages"], sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    digest = hashlib.sha256(transcript.encode()).hexdigest()
    return Trial(proposal(messages, domain), reward, *costs, sum(u["prompt_tokens"] for u in usage),
                 sum(u["completion_tokens"] for u in usage), len(usage), digest, execution_evidence(row["messages"], domain))


def index_release(release, domain):
    tasks = {t["id"]: t for t in release["tasks"]}
    if len(tasks) != len(release["tasks"]):
        raise ValueError("duplicate task definitions")
    records, seeds = {}, {}
    for row in release["simulations"]:
        key = (row["task_id"], row["trial"])
        if key in records:
            raise ValueError("duplicate simulation")
        records[key] = observe(row, domain)
        seeds[key] = row["seed"]
    if records.keys() != {(task, i) for task in tasks for i in range(4)}:
        raise ValueError("missing or extra simulations")
    return tasks, records, seeds


def load_domain(cache, domain):
    panel = {}
    reference = None
    for model in MODELS:
        name = f"{model}_{domain}_default_gpt-4.1-2025-04-14_4trials.json"
        raw = (cache / name).read_bytes()
        meta = FILES[name]
        if len(raw) != meta["size"] or hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest() != meta["blob"]:
            raise ValueError("pinned simulation source differs")
        release = json.loads(raw)
        info = dict(release["info"])
        agent = info.pop("agent_info")
        if (agent["llm"] != model or agent["implementation"] != "llm_agent" or info["num_trials"] != 4
                or info["environment_info"]["domain_name"] != domain or info["user_info"]["llm"] != MODELS[0]):
            raise ValueError("wrong model, simulator or trial configuration")
        tasks, records, seeds = index_release(release, domain)
        context = (info, tasks, seeds)
        if reference is not None and context != reference:
            raise ValueError("task definitions, simulator conditions or per-trial seeds differ")
        reference = context
        panel[model] = records
    return panel
