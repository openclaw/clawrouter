import unittest

from build import read_lines
from score import summarize
from external import summarize as summarize_external


def row(id_, usable, success, probed, peer_fields, tokens=None, human=None):
    mode = {"usable": usable, "valid": success}
    return {"id": id_, "doc": "family", "lang": "target", "fields": 2, "tokens": tokens or [None, None],
            "strict": {**mode, "probed": probed, "raw": [False, False], "peer_fields": peer_fields, "human": human or []},
            "prefix": mode, "lines": mode}


class ScoreTest(unittest.TestCase):
    def test_separates_projection_true_joint_repair_and_failed_probes(self):
        rows = [row("a", [2, 0], True, False, 0, [[1, 2, 3], [9, 9, 9]]),
                row("b", [1, 1], True, True, 1, [[2, 3, 4], [4, 5, 6]], [[10, 80, True, 3]]),
                row("c", [1, 1], False, True, 0)]
        r = summarize(rows)
        self.assertEqual(r["intact_either"], 0)
        self.assertEqual(r["strict"], {"first": 1, "peer": 0, "either": 1, "combined": 2, "joint_only": 1})
        self.assertEqual((r["mixed_catalogs"], r["logical_calls"]), (1, 5))
        self.assertEqual((r["compatible_token_records"], r["token_counts"]["selected_calls"]), (2, [7, 10, 13]))
        self.assertEqual((r["same_screen"]["peer_fields_rated"], r["same_screen"]["change_on_peer_fields"]), (1, 70))

    def test_line_control_abstains_on_prose_after_a_closed_value(self):
        self.assertIsNone(read_lines('{\n"a":"ok",\n"b":"closed" prose\n}'))
        self.assertIsNone(read_lines('{\n"a":"ok",\n"a":"broken\n}'))
        self.assertEqual(read_lines('{\n"a":"ok",\n"b":"broken\n}'), {"a": "ok"})

    def test_unobserved_quality_and_tokens_are_unknown(self):
        r = summarize([row("a", [0, 2], True, True, 2)])
        self.assertIsNone(r["same_screen"]["selected_mean"])
        self.assertIsNone(r["token_counts"])

    def test_external_comparison_reports_uncovered_and_unrated_catalogs(self):
        x = summarize_external([{"covered": False}, {"covered": True, "intact": [False, True],
                                "normalized": [False, True], "votes": []}])
        self.assertEqual((x["eligible"], x["catalogs"], x["both_intact"], x["rated_fields"]), (2, 1, 0, 0))
        self.assertIsNone(x["means"])

    def test_missing_duplicate_or_lost_complete_input(self):
        r = row("a", [2, 2], False, False, 0)
        for data in ([], [r, r], [r]):
            with self.assertRaises(ValueError):
                summarize(data)


if __name__ == "__main__":
    unittest.main()
