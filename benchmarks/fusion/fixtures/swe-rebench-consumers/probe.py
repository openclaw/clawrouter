"""Observe a type checker or a native HTML form consuming a candidate's output."""

import argparse
import ast
import base64
import io
import json
import re
import subprocess
import tempfile
import tokenize
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path

from cases import BUTTONS, MODULE, PROGRAMS

HERE = Path(__file__).resolve().parent


def bindings(code):
    return sorted(
        (node.level, node.module or "", alias.name, alias.asname or "")
        for node in ast.walk(ast.parse(code))
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
    )


def opening_directive(program):
    import_lines = {
        node.lineno
        for node in ast.walk(ast.parse(program))
        if isinstance(node, ast.ImportFrom)
        and node.module == MODULE
        and node.level == 0
    }
    tokens = tokenize.generate_tokens(io.StringIO(program).readline)
    return any(
        token.type == tokenize.COMMENT
        and token.start[0] in import_lines
        and re.fullmatch(r"#\s*type:\s*ignore\[attr-defined\]\s*", token.string)
        for token in tokens
    )


def diagnostics(python, programs, work):
    with tempfile.TemporaryDirectory(dir=work) as directory:
        root = Path(directory)
        folder = root
        for part in MODULE.split(".")[:-1]:
            folder = folder / part
            folder.mkdir()
            (folder / "__init__.pyi").write_text("")
        (folder / "two_lines.pyi").write_text("available_attribute: int\n")
        (root / "other_module.pyi").write_text("available: str\n")
        (root / "mypy.ini").write_text("[mypy]\n")
        for name, code in programs.items():
            (root / f"{name}.py").write_text(code)
        proc = subprocess.run(
            [
                str(python),
                "-I",
                "-m",
                "mypy",
                "--output=json",
                "--config-file=mypy.ini",
                "--warn-unused-ignores",
                "--cache-dir=/dev/null",
                "--no-incremental",
                *[f"{name}.py" for name in programs],
            ],
            cwd=root,
            text=True,
            capture_output=True,
            timeout=90,
            check=False,
        )
        if proc.returncode not in (0, 1):
            raise RuntimeError(proc.stderr[-1000:])
        errors = {name: [] for name in programs}
        for line in proc.stdout.splitlines():
            entry = json.loads(line)
            if entry["severity"] != "note":
                errors[Path(entry["file"]).stem].append(
                    [entry["code"], entry["message"]]
                )
        if proc.returncode == 1 and not any(errors.values()):
            raise ValueError("mypy exited unsuccessfully without diagnostics")
        return errors


def check_isort(formatted, python, work):
    programs = {name: formatted[name]["text"] for name in PROGRAMS}
    errors = diagnostics(python, programs, work)

    def only_missing(name, symbol):
        problems = errors[name]
        return (
            len(problems) == 1
            and problems[0][0] == "attr-defined"
            and f'"{symbol}"' in problems[0][1]
        )

    headline = opening_directive(programs["reported"])
    targets = {
        "reported": not errors["reported"],
        "renamed": not errors["renamed"],
        "adjacent": only_missing("adjacent", "unhandled_attribute"),
    }
    controls = {
        "valid": not errors["valid"],
        "unignored": only_missing("unignored", "a_random_attribute"),
        "bindings": all(
            bindings(programs[n]) == bindings(original)
            for n, original in PROGRAMS.items()
        ),
        "idempotent": all(formatted[n]["idempotent"] for n in PROGRAMS),
    }
    return {
        "headline": headline,
        "targets": targets,
        "controls": controls,
        "diagnostics": errors,
    }


class BrowserOutput(HTMLParser):
    def __init__(self):
        super().__init__()
        self.result = []
        self.in_result = False

    def handle_starttag(self, tag, attrs):
        if tag == "pre" and ("id", "result") in attrs:
            self.in_result = True

    def handle_endtag(self, tag):
        if tag == "pre":
            self.in_result = False

    def handle_data(self, data):
        if self.in_result:
            self.result.append(data)


def submit_in_browser(chromium, fields, work):
    payload = json.dumps(fields, ensure_ascii=True).replace("<", "\\u003c")
    script = (HERE / "form.js").read_text().replace("PAYLOAD", payload)
    allowed = base64.b64encode(sha256(script.encode()).digest()).decode()
    with tempfile.TemporaryDirectory(dir=work) as directory:
        root = Path(directory)
        page = root / "form.html"
        page.write_text(f"""<!doctype html><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-{allowed}'; form-action 'none'">
<pre id="result"></pre><script>{script}</script>""")
        proc = subprocess.run(
            [
                str(chromium),
                "--headless",
                "--disable-gpu",
                "--disable-background-networking",
                "--no-first-run",
                f"--user-data-dir={root / 'profile'}",
                "--dump-dom",
                page.as_uri(),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=40,
        )
        parsed = BrowserOutput()
        parsed.feed(proc.stdout)
        return json.loads("".join(parsed.result))


def check_wtforms(call_candidate, chromium, work):
    rendered = call_candidate("render", {})
    dom = submit_in_browser(chromium, rendered.get("html", {}), work)
    posted = {name: row["pairs"] for name, row in dom.items()}
    data = call_candidate("consume", posted).get("stored", {})
    labels = {"save": "Save", "delete": "Discard", "inspect": "Save & keep"}

    def is_button(name):
        row = dom.get(name, {})
        return (
            row.get("tag") == "BUTTON"
            and row.get("type") == "submit"
            and row.get("label") == labels[name]
        )

    targets = {}
    for name, value in BUTTONS.items():
        targets[name] = (
            is_button(name)
            and posted[name] == [[name, value]]
            and data.get(name) == value
            and (name != "delete" or dom[name]["action"] == "/discard")
        )
    controls = {
        "legacy": rendered["legacy"],
        "inactive_excluded": set(dom) == set(BUTTONS)
        and all(
            len(pairs) == 1 and pairs[0][0] == name for name, pairs in posted.items()
        ),
    }
    return {
        "headline": is_button("save"),
        "targets": targets,
        "controls": controls,
        "browser": dom,
        "stored": data,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", choices=["isort", "wtforms"])
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--python", type=Path, required=True)
    parser.add_argument("--chromium", type=Path)
    parser.add_argument(
        "--isort-profile",
        help="Optional isort formatter profile for sensitivity checks",
    )
    args = parser.parse_args()
    if args.project == "wtforms" and not args.chromium:
        parser.error("WTForms requires --chromium")
    # Keep the environment interpreter path intact when it is a venv symlink.
    python = args.python.absolute()
    source = args.source.resolve(strict=True)

    def candidate(mode, data):
        options = (
            ["--isort-profile", args.isort_profile]
            if args.isort_profile and mode == "format"
            else []
        )
        proc = subprocess.run(
            [
                str(python),
                "-I",
                "-B",
                str(HERE / "candidate.py"),
                str(source),
                mode,
                *options,
            ],
            input=json.dumps(data),
            text=True,
            capture_output=True,
            check=True,
            timeout=45,
        )
        return json.loads(proc.stdout)

    if args.project == "isort":
        output = check_isort(candidate("format", PROGRAMS), python, None)
    else:
        output = check_wtforms(candidate, args.chromium.absolute(), None)
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
