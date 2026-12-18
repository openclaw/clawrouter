"""Post-run transfer probes for the same public SQLite requirement."""

import json, sqlite3, sys
from pathlib import Path

source = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(source / "src"))
import sqlfluff
from sqlfluff.core import FluffConfig, Linter

assert Path(sqlfluff.__file__).resolve().is_relative_to(source / "src")
identifiers = (
    "action",
    "after",
    "begin",
    "conflict",
    "end",
    "filter",
    "key",
    "offset",
    "plan",
    "range",
)


def mixed(s):
    return "".join(c.upper() if i % 2 == 0 else c for i, c in enumerate(s))


def conf(style, mode="prefer_quoted_keywords"):
    text = (
        "[sqlfluff]\ndialect = sqlite\nrules = RF06\n[sqlfluff:rules:references.quoting]\n"
        + mode
        + " = True\n"
    )
    if style:
        text += "prefer_quoted_keyword_style = " + style + "\n"
    return FluffConfig.from_string(text)


linters = {
    k: Linter(config=conf(style, mode))
    for k, style, mode in [
        ("default", None, "prefer_quoted_keywords"),
        ("ticks", "backticks", "prefer_quoted_keywords"),
        ("double", "double_quotes", "prefer_quoted_keywords"),
        ("lint-only", None, "prefer_quoted_identifiers"),
    ]
}
db = sqlite3.connect(":memory:")
res = {}


def probe(name, setting, alias, before, after, warn=False):
    sql = "SELECT 7 AS " + before
    try:
        item = linters[setting].lint_string(sql, fix=True)
        actual = item.fix_string()[0]
        codes = sorted(set(v.rule_code() for v in item.get_violations()))
        cur = db.execute(actual)
        column = cur.description[0][0]
        value = cur.fetchall()
        ok = (
            actual == "SELECT 7 AS " + after
            and column == alias
            and value == [(7,)]
            and not {"PRS", "LXR", "TMP"}.intersection(codes)
            and (not warn or "RF06" in codes)
        )
        res[name] = {"passed": ok, "sql": actual, "column": column, "codes": codes}
    except Exception as e:
        res[name] = {"passed": False, "error": type(e).__name__}


for word in identifiers:
    alias = mixed(word)
    double = '"' + alias + '"'
    ticks = chr(96) + alias + chr(96)
    probe(f"{word}/bare-to-double", "default", alias, alias, double)
    probe(f"{word}/bare-to-ticks", "ticks", alias, alias, ticks)
    probe(f"{word}/convert-to-double", "double", alias, ticks, double)
    probe(f"{word}/convert-to-ticks", "ticks", alias, double, ticks)
for alias in ("fruit_col", "shelf_item"):
    probe(f"control/{alias}/bare", "default", alias, alias, alias)
    probe(f"control/{alias}/lint-only", "lint-only", alias, alias, alias, True)
print(json.dumps(res, sort_keys=True))
