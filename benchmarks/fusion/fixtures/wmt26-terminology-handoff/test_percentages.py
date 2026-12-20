from collections import Counter
import unittest

from percentages import decision, percentages


class PrintedPercentagesTest(unittest.TestCase):
    def test_normalizes_values_and_counts_repeats(self):
        self.assertEqual(percentages("升至＋０３．２０％、3.2% 以及 −0.50%", False),
                         Counter({"3.2": 2, "-0.5": 1}))
        self.assertEqual(percentages("3.20 per cent and 3.2 percent", True), Counter({"3.2": 2}))
        self.assertEqual(percentages("3.2 percent", False), Counter())
        self.assertEqual(percentages("增幅，2%", False), Counter({"2": 1}))

    def test_abstains_on_ambiguous_numbers(self):
        for text in ("1,25%", "1–2%", "5%–.5", "1% - 2%", "1/2%", "1e-2%", "A5%", "1 234%"):
            with self.subTest(text=text):
                self.assertIsNone(percentages(text, True))

    def test_requests_only_on_a_parseable_mismatch_and_switches_only_on_exact_agreement(self):
        source = Counter({"1": 2})
        self.assertEqual(decision(source, source, None), {"request": False, "switch": False})
        self.assertEqual(decision(source, None, source), {"request": False, "switch": False})
        self.assertEqual(decision(source, Counter({"1": 1}), source), {"request": True, "switch": True})
        self.assertEqual(decision(source, Counter(), None), {"request": True, "switch": False})


if __name__ == "__main__":
    unittest.main()
