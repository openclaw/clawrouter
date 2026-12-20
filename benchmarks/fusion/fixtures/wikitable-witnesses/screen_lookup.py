"""Rebuild the original label-blind WikiSQL screen from questions and tables."""
import hashlib
import json
from pathlib import Path
import re

from literal_lookup import lookup, words
from run_local import compact

TOPIC = re.compile(
    r"\b(football|baseball|basketball|volleyball|soccer|hockey|tennis|cricket|rugby|golf|grand prix|formula one|"
    r"swimming|cycling|nascar|skating|athletics|olympics?|olympic games|league|tournament|fifa|uefa|ncaa|"
    r"nba|nhl|nfl|mlb|dallas cowboys|filmography|films?|movies?|television|episodes?|discography|albums?|"
    r"singles|songs?|music|billboard|concerts?)\b", re.I)
SALT = "clawrouter-wikisql-literal-1/"


def title_id(title):
    return hashlib.sha256(" ".join(words(title)).encode()).hexdigest()


def eligible(table):
    rows = [table["header"], *table["rows"]]
    if not (2 <= len(rows) - 1 <= 36 and 2 <= len(rows[0]) <= 12):
        return False
    return (all(isinstance(row, list) and len(row) == len(rows[0]) and all(isinstance(s, str) for s in row)
                for row in rows) and len(compact(rows)) <= 6500)


def screen(tables, questions, excluded_titles):
    pool = {}
    for key, table in tables.items():
        title = table.get("page_title")
        if title and TOPIC.search(title) and title_id(title) not in excluded_titles and eligible(table):
            pool[key] = table
    matches = {}
    screened = 0
    for i, q in enumerate(questions):
        table = pool.get(q["table_id"])
        if table is None:
            continue
        screened += 1
        if lookup([table["header"], *table["rows"]], q["question"]) is not None:
            matches[i] = (q["table_id"], title_id(table["page_title"]))
    chosen, used = [], set()
    for i in sorted(matches, key=lambda n: hashlib.sha256((SALT + str(n)).encode()).digest()):
        title = matches[i][1]
        if title not in used:
            chosen.append(i)
            used.add(title)
            if len(chosen) == 48:
                break
    titles = {t for _, t in matches.values()}
    return {"screened": screened, "tables": len(pool), "matched": len(matches), "titles": len(titles),
            "matched_tables": len({k for k, _ in matches.values()})}, set(chosen), titles


def initial_exclusions():
    return set(json.loads(Path(__file__).with_name("lookup-exclusions.json").read_text()))
