import unittest
from types import SimpleNamespace

from reader_popularity import audit


class ReaderPopularityTests(unittest.TestCase):
    def test_expected_wrong_option_is_conditioned_on_each_actual_menu(self):
        case = SimpleNamespace(
            kind="Shadow",
            gold="a",
            scores={
                k: [0, 0, 0, v]
                for k, v in {"a": 2, "b": 5, "c": 2, "d": 1, "e": 9}.items()
            },
        )
        rows = [
            (case, ["a", "b", "c", "d"], "b"),
            (case, ["a", "c", "e"], "c"),
            (case, ["a", "d"], "d"),
            (case, ["a", "e"], "a"),
            (case, ["b", "c"], "b"),
            (case, ["a", "e"], None),
        ]
        s = audit(rows)
        self.assertEqual(s["all"], s["by_kind"]["Shadow"])
        self.assertEqual(
            [
                s["all"][k]
                for k in (
                    "cases",
                    "correct",
                    "higher",
                    "tied",
                    "lower",
                    "gold_absent",
                    "invalid_on_menu",
                )
            ],
            [6, 1, 1, 1, 1, 1, 1],
        )
        self.assertEqual(s["all"]["uniform_expected_higher_fraction"], "5/6")
        with self.assertRaisesRegex(ValueError, "outside"):
            audit([(case, ["a", "b"], "c")])
