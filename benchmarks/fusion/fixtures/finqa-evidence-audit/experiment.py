"""Prepare blinded filing questions, run local auditors, and replay sealed answers."""
import argparse
import ast
import hashlib
import json
import math
import operator
import re
import urllib.request
from collections import Counter
from pathlib import Path

SOURCE_SHA = "a847fb7e0d61a3125a1e2909852df6b89f1ee64d2c5ff1bf689e332214deee51"
MODELS = {
    "large": ("qwen3-coder-next:q4_K_M", "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074"),
    "peer": ("qwen3-coder:30b", "06c1097efce0431c2045fe7b2e5108366e43bee1b4603a7aded8f21689e90bca"),
}
ARMS = ("direct_large", "audit_large", "direct_peer", "audit_peer")
POLICIES = (*ARMS, "dispute_audit", "corroborated_audit")
COHORT_SHA = "f8fabf3f0b41fba21dc69476bc9b42001e445a9c642eb77de61909fae370d56a"
API = "http://127.0.0.1:11434/api/"
OPTIONS = {"temperature": 0, "seed": 41, "num_ctx": 8192, "num_predict": 240}
UNITS = ("Express rates and relative percentage changes as fractions (12% = 0.12). "
         "Express percentage-point differences in points. Use the requested units, "
         "otherwise retain the filing's displayed units. Use a numeric arithmetic expression "
         "with literals, parentheses and + - * / only. Do not round intermediate values.")
DRAFT = ("Answer the question from the filing. " + UNITS +
         ' Return JSON {"expression":"...", "check":"one specific source fact, unit or convention '
         'you would ask a second reader to check"}.')
AUDIT = ("Audit the draft below using the filing. Answer its requested check. If the draft "
         "already answers the original question correctly, keep it. If you can correct a material "
         "error, replace the entire expression and cite one verbatim substring of the filing "
         "(at least four nonspace characters) that supports the correction. " + UNITS +
         ' Return JSON {"action":"keep"} or {"action":"replace","quote":"...","expression":"..."}.')
EXCLUDE = re.compile(r"\b(?:weapon\w*|defen[cs]e|munitions?|military|firearms?|aerospace|"
                     r"crypt\w*|cyber\w*|missiles?|combat|hacking)\b", re.I)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()


def source(path):
    data = path.read_bytes()
    if sha(data) != SOURCE_SHA:
        raise ValueError("FinQA dev source digest mismatch")
    return json.loads(data)


def cohort(rows):
    seen = set()
    selected = []
    for row in sorted(rows, key=lambda r: sha(("finqa-evidence-audit-v1/" + r["id"]).encode())):
        issuer = row["id"].split("/")[0]
        question = row["qa"]["question"]
        table = [" | ".join(cells) for cells in row["table"]]
        filing = "\n".join([*row["pre_text"], *table, *row["post_text"]])
        if issuer in seen or len(filing + question) > 7000 or EXCLUDE.search(filing + " " + question):
            continue
        if not re.match(r"\s*(?:what\b|how (?:much|many)\b|calculate\b)", question, re.I):
            continue
        selected.append({"id": row["id"], "question": question, "filing": filing})
        seen.add(issuer)
        if len(selected) == 48:
            break
    if len(selected) != 48:
        raise ValueError("expected 48 distinct issuers")
    return selected


def value(expr):
    binary = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}
    unary = {ast.UAdd: operator.pos, ast.USub: operator.neg}

    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and type(node.op) in unary:
            return unary[type(node.op)](visit(node.operand))
        if isinstance(node, ast.BinOp) and type(node.op) in binary:
            return binary[type(node.op)](visit(node.left), visit(node.right))
        raise ValueError("not arithmetic")

    if not isinstance(expr, str) or len(expr) > 256 or not re.fullmatch(r"[0-9.eE+*/()\s-]+", expr):
        return None
    try:
        result = visit(ast.parse(expr.strip(), mode="eval").body)
        return round(result, 5) if math.isfinite(result) else None
    except (ArithmeticError, SyntaxError, ValueError, RecursionError):
        return None


def effective(draft, audit, filing):
    quote = audit.get("quote")
    if (audit.get("action") == "replace" and isinstance(quote, str)
            and len("".join(quote.split())) >= 4 and quote in filing
            and value(audit.get("expression")) is not None):
        return audit["expression"]
    return draft.get("expression")


def user_message(payload, question_first):
    if question_first:
        return json.dumps(payload, ensure_ascii=False, sort_keys=False, separators=(",", ":")) + "\n"
    return encoded(payload).decode()


def infer(model, system, payload, question_first=False):
    request = {"model": model, "format": "json", "stream": False, "options": OPTIONS,
               "messages": [{"role": "system", "content": system},
                            {"role": "user", "content": user_message(payload, question_first)}]}
    call = urllib.request.Request(API + "chat", data=encoded(request), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(call, timeout=240) as response:
        raw = json.load(response)
    content = raw["message"]["content"]
    if "this content can't be shown" in content.casefold() or "cybersecurity safety notice" in content.casefold():
        raise RuntimeError("provider safety notice: " + content)
    answer = {}
    if raw.get("done") and raw.get("done_reason") == "stop":
        try:
            parsed = json.loads(content)
            if isinstance(parsed, dict):
                answer = parsed
        except ValueError:
            pass
    return {"answer": answer, "reason": raw.get("done_reason"), "input": raw["prompt_eval_count"],
            "output": raw["eval_count"], "duration_ns": raw["total_duration"]}


def entries(root, block):
    data = (root / "cohort.json").read_bytes()
    if sha(data) != COHORT_SHA:
        raise ValueError("cohort changed")
    start = 24 * (block - 1)
    return json.loads(data)[start:start + 24]


def run(root, block, *, question_first=False):
    arms = ("order_large",) if question_first else ARMS
    rows = entries(root, block)
    directory = root / f"block-{block}"
    directory.mkdir(exist_ok=True)
    with urllib.request.urlopen(API + "tags", timeout=10) as r:
        tags = {m["name"]: m["digest"] for m in json.load(r)["models"]}
    for size in {arm.split("_")[1] for arm in arms}:
        model, digest = MODELS[size]
        if tags.get(model) != digest:
            raise ValueError("model digest mismatch: " + model)
    receipts = {}
    for arm in arms:
        action, size = arm.split("_")
        for index, row in enumerate(rows):
            dest = directory / f"{index:02d}-{arm}.json"
            if dest.exists():
                receipt = json.loads(dest.read_bytes())
                if receipt["id"] != row["id"] or receipt["arm"] != arm:
                    raise ValueError("receipt identity mismatch")
            else:
                payload = {"question": row["question"], "filing": row["filing"]}
                if action == "audit":
                    primary = receipts[index, "direct_large"]["answer"]
                    payload["draft"] = {key: primary.get(key) for key in ("expression", "check")}
                pending = dest.with_suffix(".pending")
                pending.touch(exist_ok=False)
                reply = infer(MODELS[size][0], AUDIT if action == "audit" else DRAFT, payload, question_first)
                receipt = {"id": row["id"], "arm": arm, **reply}
                pending.write_bytes(encoded(receipt))
                pending.replace(dest)
            receipts[index, arm] = receipt
        print(f"block {block} {arm} complete", flush=True)
    sealed = encoded([receipts[i, arm] for i in range(len(rows)) for arm in arms])
    (directory / ("order-sealed.json" if question_first else "sealed.json")).write_bytes(sealed)
    print("sealed", sha(sealed), flush=True)


def sign_p(wins, losses):
    n = wins + losses
    return min(1, 2 * sum(math.comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n)


def score(rows, sealed, labels):
    expected = [(r["id"], arm) for r in rows for arm in ARMS]
    if [(x["id"], x["arm"]) for x in sealed] != expected:
        raise ValueError("incomplete or unordered receipts")
    details = []
    usage = {policy: Counter() for policy in POLICIES}
    for i, row in enumerate(rows):
        start = len(ARMS) * i
        legs = {r["arm"]: r for r in sealed[start:start + len(ARMS)]}
        answers = {arm: leg["answer"] for arm, leg in legs.items()}
        draft = answers["direct_large"]
        results = {arm: value(a.get("expression") if arm.startswith("direct") else
                              effective(draft, a, row["filing"])) for arm, a in answers.items()}
        large, peer = results["direct_large"], results["direct_peer"]
        dispute = large is None or large != peer
        results["dispute_audit"] = results["audit_large"] if dispute else large
        results["corroborated_audit"] = peer if dispute and peer is not None and results["audit_large"] == peer else large
        disputed_legs = ["direct_large", "direct_peer"] + (["audit_large"] if dispute else [])
        policy_legs = {
            "direct_large": ["direct_large"], "direct_peer": ["direct_peer"],
            "audit_large": ["direct_large", "audit_large"], "audit_peer": ["direct_large", "audit_peer"],
            "dispute_audit": disputed_legs, "corroborated_audit": disputed_legs,
        }
        for policy, used in policy_legs.items():
            for arm in used:
                usage[policy].update({key: legs[arm][key] for key in ("input", "output", "duration_ns")})
                usage[policy]["calls"] += 1
        gold = labels[row["id"]]
        try:
            gold = round(float(gold), 5)
        except (TypeError, ValueError):
            gold = None
        correct = {arm: ans is not None and ans == gold for arm, ans in results.items()}
        details.append({"id": row["id"], "answers": results, "correct": correct,
                        "numeric_gold": gold is not None})
    pairs = {}
    for control, trial in [("direct_large", "audit_peer"), ("direct_large", "audit_large"),
                           ("audit_large", "audit_peer"), ("direct_large", "corroborated_audit"),
                           ("dispute_audit", "corroborated_audit")]:
        wins = sum(d["correct"][trial] and not d["correct"][control] for d in details)
        losses = sum(d["correct"][control] and not d["correct"][trial] for d in details)
        pairs[control + "_to_" + trial] = {"wins": wins, "losses": losses, "sign_p": sign_p(wins, losses)}
    return {"count": len(rows), "total_correct": {a: sum(d["correct"][a] for d in details) for a in POLICIES},
            "paired": pairs, "policy_usage": usage, "details": details}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "run", "order", "score"))
    parser.add_argument("root", type=Path)
    parser.add_argument("--block", type=int, choices=(1, 2), default=1)
    args = parser.parse_args()
    root = args.root
    if args.action == "prepare":
        data = encoded(cohort(source(root / "dev.json")))
        if sha(data) != COHORT_SHA:
            raise ValueError("cohort selection changed")
        (root / "cohort.json").write_bytes(data)
    elif args.action in ("run", "order"):
        run(root, args.block, question_first=args.action == "order")
    else:
        sealed = json.loads((root / f"block-{args.block}" / "sealed.json").read_bytes())
        labels = {r["id"]: r["qa"]["exe_ans"] for r in source(root / "dev.json")}
        print(json.dumps(score(entries(root, args.block), sealed, labels), indent=2))


if __name__ == "__main__":
    main()
