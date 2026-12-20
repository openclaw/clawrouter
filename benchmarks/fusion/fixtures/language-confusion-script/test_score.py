import unittest
from audit_format import has_table
from build import verdict
from score import score


def case(ordinal, outcome, eligible, grades):
    return dict(id=str(ordinal), task="crosslingual", source="source", lang="ja", family="0",
                strict=[outcome, "first"], peer_ok=[[eligible, eligible], [False, False]], grades=grades)


class ScoreTests(unittest.TestCase):
    def test_cost_and_random_control_count_rejected_probes(self):
        result = score([
            case(0, "peer", True, [[False, None], [True, True]]),
            case(1, "unresolved", False, [[False, False], [True, True]]),
            case(2, "first", True, [[True, True], [False, False]]),
        ], 0, "strict")
        self.assertEqual((result["first_pass"], result["peer_pass"], result["selected_pass"]), (1, 2, 2))
        self.assertEqual((result["logical_calls"], result["switches"], result["unresolved_probes"]), (5, 1, 1))
        self.assertEqual((result["analysis_groups"], result["rescued_groups"], result["delta_fraction_interval"]), (1, 1, None))
        self.assertEqual((result["random_probe_expected"], result["lines"]["comparable"]), (1, 2))

    def test_recognizer_absence_and_chinese_variants(self):
        self.assertEqual(verdict({"lines": []}, "ja"), [False, None])
        self.assertEqual(verdict({"document": "zh-Hant", "lines": ["zh-Hans", None]}, "zh"), [True, False])

    def test_table_requires_two_adjacent_nonempty_matching_rows(self):
        self.assertTrue(has_table("title\tcurator\nshow\tname"))
        for text in ("no table", "", "a\tb", "a\tb\n\nx\ty", "a\tb\nc\td\te", "x\t\na\tb"):
            self.assertFalse(has_table(text))


if __name__ == "__main__":
    unittest.main()
