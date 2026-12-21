"""Build and seal source-only predictions, then grade the sealed observations."""

import argparse
import gzip
import hashlib
import json
import tarfile
from collections import Counter
from io import BytesIO
from pathlib import Path

from source import (
    PREFIX,
    get_task,
    inventory,
    source_file,
    source_ids,
    verified_archive,
)
from workbook import Workbook, targets

FLAGS = (
    "new_error",
    "any_error",
    "empty_target",
    "unchanged_target",
    "uncached_formula",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Verified:
    def __init__(self, root):
        with gzip.open(verified_archive(root), "rb") as archive:
            self.tar = tarfile.open(fileobj=BytesIO(archive.read()))  # noqa: SIM115 - kept open for all cases
        self.prefix = "spreadsheetbench_verified_400/"
        rows = json.load(self.tar.extractfile(self.prefix + "dataset.json"))
        self.rows = {str(r["id"]): r for r in rows}
        assert len(self.rows) == len(rows) == 400
        self.files = {}
        for m in self.tar:
            if (
                m.isfile()
                and m.name.endswith(".xlsx")
                and not Path(m.name).name.startswith("._")
            ):
                folder, name = m.name.rsplit("/", 1)
                self.files.setdefault(folder, []).append(name)

    def book(self, task, kind):
        folder = self.prefix + self.rows[task]["spreadsheet_path"].strip("/")
        if kind not in ("init", "golden"):
            raise ValueError("Unknown source role")
        names = [n for n in self.files[folder] if kind in n.lower()]
        if len(names) != 1:
            raise ValueError("ambiguous_" + kind)
        return self.tar.extractfile(folder + "/" + names[0]).read()


def prompt_fields(path):
    tail = path.read_text().rsplit("\n### instruction\n", 1)[1]
    instruction, tail = tail.split("\n### instruction_type\n", 1)
    task_type, position = tail.split("\n### answer_position\n", 1)
    return instruction.strip(), task_type.strip(), position.strip()


def flags(pairs):
    return {
        "new_error": sum(
            b.kind == "e" and (a.kind != "e" or a.value != b.value) for a, b in pairs
        ),
        "any_error": sum(b.kind == "e" for _, b in pairs),
        "empty_target": all(b.blank for _, b in pairs),
        "unchanged_target": all(
            a == b and a.formula != "" and b.formula != "" for a, b in pairs
        ),
        "uncached_formula": sum(b.formula is not None and b.blank for _, b in pairs),
    }


def observe(root):
    tree, source = inventory(root), Verified(root)
    assert set(source_ids(tree)) == source.rows.keys()
    results = []
    for task in source_ids(tree):
        prompt, out = get_task(root, tree, task)
        instruction, typ, pos = prompt_fields(prompt)
        row = source.rows[task]
        assert (
            instruction == row["instruction"].strip() and typ == row["instruction_type"]
        )
        item = {"id": task}
        results.append(item)
        if out is None:
            item["exclude"] = "missing_output"
        elif typ != "Cell-Level Manipulation":
            item["exclude"] = "sheet_level"
        elif pos != row["answer_position"].strip():
            item["exclude"] = "position_mismatch"
        else:
            try:
                data = source.book(task, "init")
                returned = out.read_bytes()
                a, b = Workbook(data), Workbook(returned)
                try:
                    cells = targets(pos, a.sheets, b.sheets)
                    pairs = [(a.cell(*c), b.cell(*c)) for c in cells]
                    item.update(
                        count=len(cells),
                        input=digest(data),
                        output=digest(returned),
                        **flags(pairs),
                    )
                finally:
                    a.close()
                    b.close()
            except ValueError as exc:
                if str(exc) not in {
                    "ambiguous_init",
                    "unsupported_range",
                    "over_range_limit",
                    "ambiguous_default_sheet",
                    "missing_target_sheet",
                }:
                    raise
                item["exclude"] = str(exc)
    source.tar.close()
    return results


def grade(root, path, expected):
    raw = path.read_bytes()
    if digest(raw) != expected:
        raise ValueError("Prediction seal mismatch")
    rows = [json.loads(l) for l in raw.splitlines()]
    tree = inventory(root)
    published = json.loads(
        source_file(
            root, tree, PREFIX + "eval_single_sheetxl.json", "grade", ".json"
        ).read_bytes()
    )
    grades = {str(r["id"]): r["hard_restriction"] for r in published}
    assert len(grades) == len(rows) == 400 and {r["id"] for r in rows} == grades.keys()
    assert Counter(grades.values()) == {1: 384, 0: 16}
    eligible = [r for r in rows if "exclude" not in r]
    labels = {flag: Counter() for flag in FLAGS}
    for r in eligible:
        failed = grades[r["id"]] == 0
        for flag, matrix in labels.items():
            key = ("true" if bool(r[flag]) == failed else "false") + (
                "_positive" if r[flag] else "_negative"
            )
            matrix[key] += 1
    return {
        "eligible": len(eligible),
        "failures": sum(grades[r["id"]] == 0 for r in eligible),
        "excluded": dict(Counter(r["exclude"] for r in rows if "exclude" in r)),
        "flags": {
            k: {
                c: v.get(c, 0)
                for c in [
                    "true_positive",
                    "false_positive",
                    "false_negative",
                    "true_negative",
                ]
            }
            for k, v in labels.items()
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["observe", "grade"])
    parser.add_argument("root", type=Path)
    parser.add_argument("file", type=Path)
    parser.add_argument("seal", nargs="?")
    opts = parser.parse_args()
    if opts.mode == "observe":
        rows = observe(opts.root)
        raw = "".join(
            json.dumps(r, separators=(",", ":")) + "\n" for r in rows
        ).encode()
        with opts.file.open("xb") as f:
            f.write(raw)
        eligible = [r for r in rows if "exclude" not in r]
        print(
            "seal",
            digest(raw),
            "eligible",
            len(eligible),
            "triggers",
            {k: sum(bool(r[k]) for r in eligible) for k in FLAGS},
        )
    else:
        print(json.dumps(grade(opts.root, opts.file, opts.seal), indent=2))
