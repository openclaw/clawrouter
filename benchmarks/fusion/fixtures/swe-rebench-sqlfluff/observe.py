"""Independent public SQLFluff probes. Execute with an explicitly supplied candidate source tree."""

import json
import re
import sys
from pathlib import Path

source = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(source / "src"))
import sqlfluff
from sqlfluff.core import FluffConfig, Linter

assert Path(sqlfluff.__file__).resolve().is_relative_to(source / "src")
issue = sys.argv[2]
results = {}


def run(sql, core, rules_config="", fix=False):
    cfg = FluffConfig.from_string("[sqlfluff]\n" + core + "\n" + rules_config)
    result = Linter(config=cfg).lint_string(sql, fix=fix)
    codes = sorted(set(v.rule_code() for v in result.get_violations()))
    return {"sql": result.fix_string()[0] if fix else sql, "codes": codes}


def probe(name, fn, predicate):
    try:
        actual = fn()
    except Exception as exc:
        results[name] = {
            "passed": False,
            "error": type(exc).__name__,
            "message": str(exc)[:240],
        }
        return
    results[name] = {"passed": bool(predicate(actual)), "actual": actual}


def parsed(r):
    return not set(r["codes"]) & {"PRS", "LXR", "TMP"}


if issue == "7615":
    core = "templater = placeholder\ndialect = postgres"
    cfg = "[sqlfluff:templater:placeholder]\nparam_style = colon"

    def check(name, sql, alias, col, parameter, cast=None):
        def ok(r):
            out = r["sql"].lower()
            tokens = re.findall(r"(?<!:):[a-z_]\w*", out)
            return (
                parsed(r)
                and tokens == [":" + parameter]
                and re.search(r'(?:\w+|")\s*\.\s*:' + parameter + r"\b", out) is None
                and re.search(
                    r"\b" + alias + r"\s*\.\s*" + col + r"\s*=\s*:" + parameter + r"\b",
                    out,
                )
                is not None
                and (
                    cast is None
                    or re.search(":" + parameter + r"\s*::\s*" + cast + r"\b", out)
                    is not None
                )
            )

        probe(name, lambda: run(sql, core, cfg, True), ok)

    check(
        "target/reported",
        "with mysel as (select * from mytable mt\nwhere mt.colname = :colname :: text\n)\nselect * from mysel ms;",
        "mt",
        "colname",
        "colname",
        "text",
    )
    check(
        "target/tight-cast",
        "select x.item from sample as x where x.item = :other::integer;",
        "x",
        "item",
        "other",
        "integer",
    )
    check(
        "control/no-cast",
        "select mt.colname from mytable as mt where mt.colname = :colname;",
        "mt",
        "colname",
        "colname",
    )
    probe(
        "control/plain-column",
        lambda: run("select mt.colname from mytable as mt;", core, cfg, True),
        lambda r: (
            parsed(r)
            and re.search(r"\bmt\.colname\b|\bselect\s+colname\b", r["sql"], re.I)
            is not None
        ),
    )
    probe(
        "control/literal",
        lambda: run("select 'constant:word' as label;", core, cfg, True),
        lambda r: parsed(r) and "'constant:word'" in r["sql"],
    )
elif issue == "7617":

    def lint(sql, ignore, more="", cfg=""):
        core = (
            "templater = python\ndialect = bigquery\n"
            + ("ignore = templating\n" if ignore else "")
            + more
        )
        return run(sql, core, cfg)

    published = """WITH stuff AS (
  SELECT '2024-05-01' AS dates UNION ALL
  SELECT '2023-01-01'
)
SELECT
  stuff
FROM
  stuff
 WHERE DATE(dates) > DATE('{start_date}')"""
    layout = "[sqlfluff:indentation]\nindent_unit = space\ntab_space_size = 2\nindented_ctes = True"
    caps = "[sqlfluff:rules:capitalisation.keywords]\ncapitalisation_policy = upper"
    probe(
        "target/reported-layout",
        lambda: lint(published, True, "max_line_length = 90", layout),
        lambda r: "TMP" not in r["codes"] and bool({"LT02", "LT05"} & set(r["codes"])),
    )
    probe(
        "target/two-names",
        lambda: lint("select '{first}', '{second}'", True, "rules = CP01", caps),
        lambda r: "TMP" not in r["codes"] and "CP01" in r["codes"],
    )
    probe(
        "control/missing", lambda: lint(published, False), lambda r: "TMP" in r["codes"]
    )
    probe(
        "control/clean",
        lambda: lint("SELECT 1\n", True, "rules = CP01", caps),
        lambda r: r["codes"] == [],
    )
    probe(
        "control/ordinary-violation",
        lambda: lint("select 1\n", True, "rules = CP01", caps),
        lambda r: r["codes"] == ["CP01"],
    )
elif issue == "7622":

    def quote(sql, style=None, mode="prefer_quoted_keywords", dialect="sqlite"):
        extra = "[sqlfluff:rules:references.quoting]\n" + mode + " = True"
        if style:
            extra += "\nprefer_quoted_keyword_style = " + style
        return run(sql, "dialect = " + dialect + "\nrules = RF06", extra, True)

    def aliases(n, before, after, **opts):
        probe(
            n,
            lambda: quote("SELECT 1 AS " + before, **opts),
            lambda r: parsed(r) and r["sql"].strip() == "SELECT 1 AS " + after,
        )

    aliases("target/default", "date", '"date"')
    aliases("target/backticks", "date", "`date`", style="backticks")
    aliases("target/convert-to-double", "`date`", '"date"', style="double_quotes")
    aliases("target/convert-to-backtick", '"date"', "`date`", style="backticks")

    def invalid():
        try:
            quote("SELECT 1 AS date", style="wrongstyle")
        except Exception as e:
            return {"kind": type(e).__name__, "message": str(e)[:1400]}
        return {"kind": None, "message": ""}

    probe(
        "target/invalid",
        invalid,
        lambda r: (
            r["kind"] is not None
            and all(
                k in r["message"] for k in ("wrongstyle", "double_quotes", "backticks")
            )
        ),
    )
    aliases("control/bare", "ordinary_col", "ordinary_col")
    aliases("control/keep-preferred", '"date"', '"date"')
    probe(
        "control/lint-only",
        lambda: quote("SELECT 1 AS plain_alias", mode="prefer_quoted_identifiers"),
        lambda r: (
            parsed(r) and "RF06" in r["codes"] and r["sql"] == "SELECT 1 AS plain_alias"
        ),
    )
    aliases("control/other-dialect", "date", "date", dialect="postgres")
else:
    raise ValueError(issue)
print(json.dumps(results, sort_keys=True))
