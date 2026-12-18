import json
import unittest
from pathlib import Path

from cases import MODULE, REPORTED
from probe import bindings, opening_directive
from replay import decisions, select, summarize


class ConsumerTest(unittest.TestCase):
    def test_directive_must_share_the_import_line(self):
        self.assertTrue(opening_directive(REPORTED.replace("  #", " #")))
        self.assertFalse(
            opening_directive(
                "# type: ignore[attr-defined]\n" + REPORTED.split("#")[0] + "x,\n)\n"
            )
        )
        self.assertNotEqual(
            bindings(f"from {MODULE} import x"), bindings(f"from .{MODULE} import x")
        )

    def test_only_promote_a_checked_improvement(self):
        base = {
            "headline": True,
            "targets": {"save": False},
            "controls": {"existing": True},
        }
        better = {**base, "targets": {"save": True}}
        self.assertFalse(select(base, better, "headline"))
        self.assertTrue(select(base, better, "downstream"))
        self.assertFalse(select(better, better, "downstream"))
        self.assertFalse(
            select(base, {**better, "controls": {"existing": False}}, "downstream")
        )
        with self.assertRaises(ValueError):
            select(base, {**better, "targets": {}}, "downstream")

    def test_archive_replay(self):
        here = Path(__file__).resolve().parent
        record = json.loads((here / "observations.json").read_text())
        grades = json.loads((here / "grades.json").read_text())
        choices = {
            issue: decisions(
                {k: record["values"][v["observation"]] for k, v in arms.items()}
            )
            for issue, arms in record["attempts"].items()
        }
        panels = summarize(choices, grades)
        self.assertEqual(panels["S"]["downstream"]["pairs"], 10)
        self.assertEqual(panels["S"]["downstream"]["switches"], 2)
        self.assertEqual(panels["O"]["downstream"]["switches"], 0)
        self.assertEqual(panels["S"]["downstream"]["either"], 0)
        self.assertEqual(panels["S"]["downstream"], panels["S"]["headline"])
