"""Compare the archived SWE-like issue section to a separately published statement."""

import argparse
import hashlib
import json
from pathlib import Path

START = "# ISSUE DESCRIPTION\n\n"
END = "\n\n# ADDITIONAL ADVICE\n\n"


def normalize(text):
    return text.replace("\r\n", "\n").strip()


def issue_section(trajectory):
    request = next((e for e in trajectory["events"] if "messages" in e), None)
    if request is None:
        return None
    candidates = []
    for msg in request["messages"]:
        content = msg.get("content")
        if msg.get("role") != "user" or not isinstance(content, str):
            continue
        content = content.replace("\r\n", "\n")
        if content.startswith(START) and content.count(END) == 1:
            section = normalize(content[len(START) :].split(END, 1)[0])
            if section:
                candidates.append(section)
    return candidates[0] if len(candidates) == 1 else None


def fingerprint(text):
    return hashlib.sha256(text.encode()).hexdigest() if text is not None else None


def compare(trajectory, published):
    actual = issue_section(trajectory)
    expected = normalize(published)
    if actual is None or not expected:
        status = "unavailable"
    elif actual == expected:
        status = "exact"
    elif expected.startswith(actual + "\n"):
        status = "archive-prefix"
    elif actual.startswith(expected + "\n"):
        status = "published-prefix"
    else:
        status = "different"
    return {
        "status": status,
        "archivedSha256": fingerprint(actual),
        "publishedSha256": fingerprint(expected),
        "archivedChars": len(actual) if actual is not None else None,
        "publishedChars": len(expected),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "trajectory", type=Path, help="One decoded SWE-like trajectory JSON object"
    )
    parser.add_argument(
        "statement", type=Path, help="Public problem statement as UTF-8 text"
    )
    args = parser.parse_args()
    print(
        json.dumps(
            compare(
                json.loads(args.trajectory.read_text(encoding="utf-8")),
                args.statement.read_text(encoding="utf-8"),
            ),
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
