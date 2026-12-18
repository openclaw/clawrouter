"""Project a worker's last interpretable pytest summary without running its commands."""

import argparse
import json
import re
import shlex
from pathlib import Path

from runner_evidence import ANSI

COUNT = r"(\d+) (passed|failed|errors?|skipped|deselected|xfailed|xpassed|warnings?)"
SUMMARY = re.compile(
    rf"\s*=*\s*(?:{COUNT}(?:,\s*|\s+))+in \d+(?:\.\d+)?s(?:\s+\([\d:]+\))?\s*=*",
    re.IGNORECASE,
)
HERE = re.compile(r"""<<(-?)\s*(['"]?)([A-Za-z_]\w*)\2""")
STATES = ("pass", "filtered", "nonpass", "unknown")


def final_command(command):
    if not isinstance(command, str):
        return ""
    last = ""
    delimiter = None
    for line in command.splitlines():
        if delimiter:
            marker, strip_tabs = delimiter
            if (line.lstrip("\t") if strip_tabs else line) == marker:
                delimiter = None
            continue
        # A following physical line can be an argument to this command.
        if line.endswith("\\"):
            return ""
        markers = HERE.findall(line)
        if markers:
            if len(markers) != 1:
                return ""
            strip, _, marker = markers[0]
            delimiter = marker, bool(strip)
            last = ""
        elif line.strip():
            last = line.strip()
    return "" if delimiter else last


def pytest_args(command):
    line = final_command(command)
    if not line or re.search(r"[`]|\$\(|\\$", line):
        return None
    line = re.sub(r"\s*\|\s*tail\s+(?:-\d+|-n\s*\d+)\s*$", "", line)
    line = re.sub(r"\s+2>&1\s*$", "", line)
    lex = shlex.shlex(line, posix=False, punctuation_chars="();<>|&")
    lex.whitespace_split = True
    try:
        words = list(lex)
    except ValueError:
        return None
    while words and words[-1] == ";":
        words.pop()
    start = max((i + 1 for i, word in enumerate(words) if word in ("&&", ";")), default=0)
    args = words[start:]
    if any(word in ("||", "|", "&", "(", ")", ">", "<", ">>", "<<") for word in args):
        return None
    while args and re.fullmatch(r"[A-Za-z_]\w*=[^;&|]+", args[0]):
        args.pop(0)
    if args[:2] in (["uv", "run"], ["poetry", "run"], ["pdm", "run"]):
        args = args[2:]
    if not args:
        return None
    executable = args[0].rsplit("/", 1)[-1]
    if executable == "pytest":
        return args[1:]
    if re.fullmatch(r"python(?:3(?:\.\d+)?)?", executable) and args[1:3] == ["-m", "pytest"]:
        return args[3:]
    return None


def last_summary(events):
    calls = {}
    state = "unknown"
    seen = 0
    for event in events:
        if event["type"] == "tool_call" and event.get("tool") == "bash_terminal":
            data = event.get("input")
            args = pytest_args(data.get("command")) if isinstance(data, dict) else None
            if args is not None:
                calls[event["tool_call_id"]] = args
            continue
        if event["type"] != "tool_result" or event.get("tool_call_id") not in calls:
            continue
        output = event.get("content")
        if not isinstance(output, str):
            continue
        lines = ANSI.sub("", output).strip().splitlines()
        if not lines or not SUMMARY.fullmatch(lines[-1].strip()):
            continue
        seen += 1
        counts = {key.lower(): int(n) for n, key in re.findall(COUNT, lines[-1], re.IGNORECASE)}
        green = (
            event.get("status") == "success" and counts.get("passed", 0) > 0
            and not any(counts.get(key) for key in ("failed", "error", "errors", "xpassed"))
        )
        args = calls[event["tool_call_id"]]
        filtered = counts.get("deselected") or any(
            arg == "-x" or arg.startswith(("-k", "-m", "--ignore", "--deselect", "--maxfail"))
            for arg in args
        )
        state = ("filtered" if filtered else "pass") if green else "nonpass"
    return state, seen


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trajectory", type=Path, help="one decoded Nebius canonical trajectory JSON")
    trace = json.loads(parser.parse_args().trajectory.read_bytes())
    state, count = last_summary(trace["events"])
    print(json.dumps({"trajectory": trace["trajectory_id"], "state": state, "summaries": count}))
