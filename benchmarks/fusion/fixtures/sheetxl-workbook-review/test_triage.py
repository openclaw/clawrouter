import unittest
from types import SimpleNamespace

from triage import compare_returns
from triage_grades import metrics
from workbook import EMPTY, Cell


class QueueTests(unittest.TestCase):
    def test_matched_random_budget_without_replacement(self):
        rows = [{"id": str(i), "review": i < 2, "pass": i >= 2} for i in range(4)]
        result = metrics(rows, "pass")
        self.assertEqual(result["tp"], 2)
        self.assertEqual(result["expected_random"], 1)
        self.assertAlmostEqual(result["one_sided_p"], 1 / 6)

    def test_zero_flags_and_no_failures(self):
        result = metrics([{"id": "a", "pass": True, "review": False}], "pass")
        self.assertIsNone(result["precision"])
        self.assertIsNone(result["recall"])
        self.assertEqual(result["one_sided_p"], 1)

    def test_returns_differing_locations_in_stable_order_without_values(self):
        def book(changed):
            return SimpleNamespace(
                sheets=["Rows"],
                cell=lambda s, c: Cell("text", "value") if changed else EMPTY,
            )

        r = compare_returns(book(False), book(True), book(False), "A1:A10")
        self.assertEqual(r["status"], "review")
        self.assertEqual(r["different"], 10)
        self.assertEqual(
            r["first_differences"],
            [{"sheet": "Rows", "cell": "A" + str(i)} for i in range(1, 9)],
        )
        self.assertEqual(
            compare_returns(book(False), book(True), book(True), "A1")["status"],
            "agree",
        )
        self.assertEqual(
            compare_returns(book(False), book(True), book(True), "A1:A5000"),
            {"status": "unavailable", "reason": "over_range_limit"},
        )
