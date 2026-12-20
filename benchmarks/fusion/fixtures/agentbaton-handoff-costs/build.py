"""Extract measured accuracy and mean API cost from AgentBaton v1, Tables 3 and 6."""
import argparse
import csv
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

COLUMNS = ("table", "suite", "start", "finish", "effort", "score_pct", "cost_usd")
TABLES = {"S4.T3": 3, "A4.T6": 6}


class TableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = {}
        self.number = None
        self.row = self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "figure":
            self.number = TABLES.get(dict(attrs).get("id"))
            if self.number:
                self.tables[self.number] = []
        elif self.number and tag == "tr":
            self.row = []
        elif self.row is not None and tag in ("td", "th"):
            self.cell = []

    def handle_data(self, text):
        if self.cell is not None:
            self.cell.append(text)

    def handle_endtag(self, tag):
        if tag in ("th", "td") and self.cell is not None:
            self.row.append(" ".join(" ".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.tables[self.number].append(self.row)
            self.row = None
        elif tag == "figure":
            self.number = None


def point(table, suite, start, finish, effort, accuracy, price):
    # Table 3 appends a relative delta as a subscript after the measurement.
    score = Decimal(accuracy.split()[0])
    cost = Decimal(price.split()[0])
    if not (0 <= score <= 100 and cost.is_finite() and cost >= 0):
        raise ValueError("invalid published measurement")
    return (table, suite, start, finish, effort, str(score), str(cost))


def extract(html):
    parser = TableParser()
    parser.feed(html)
    rows = []
    start = None
    for cells in parser.tables[3][2:]:
        source, target = cells[:2]
        if source:
            start = source
        solo = "—" in (source, target)
        name = target if source == "—" else start
        finish = "" if solo else target
        if len(cells) == 8:
            scores = (cells[3:5], cells[6:8])
        elif len(cells) == 6 and not solo:
            scores = (cells[2:4], cells[4:6])
        else:
            raise ValueError("unexpected main table structure")
        for suite, (acc, price) in zip(("DeepSWE v1.1", "Terminal-Bench 2.1"), scores, strict=True):
            rows.append(point(3, suite, name, finish, "", acc, price))
    start = None
    for source, effort, sa, sc, qa, qc, la, lc in parser.tables[6][2:]:
        start = source or start
        for finish, acc, price in (("", sa, sc), ("Qwen 3.8 27B", qa, qc), ("GPT-5.6 Luna", la, lc)):
            if (acc == "—") != (price == "—"):
                raise ValueError("incomplete measurement")
            if acc != "—":
                rows.append(point(6, "DeepSWE v1.1", start, finish, effort, acc, price))
    if len({r[:5] for r in rows}) != len(rows) or not all(r[2] for r in rows):
        raise ValueError("ambiguous measurement")
    return rows


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    with args.out.open("w", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(COLUMNS)
        writer.writerows(extract(args.html.read_text()))
