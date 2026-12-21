import unittest
from fractions import Fraction
from unittest.mock import Mock, call

from calibrated import GROUPS, MODELS, decide, fit, group, run, select, split


class CalibratedRoutingTests(unittest.TestCase):
    def test_normalized_questions_stay_in_one_split_and_lengths_do_not_shift(self):
        self.assertEqual(split("  Who   wrote it?"), split("who wrote it?"))
        self.assertEqual(
            [group(s) for s in (None, "I don't know.", "a " * 4, "a " * 5, "a " * 81)],
            ["missing", "abstention", "up_to_4", "up_to_12", "over_80"],
        )

    def test_selection_reads_only_acquired_categories_and_preserves_ties(self):
        a, b, _ = MODELS
        scores = {
            a: {"short": Fraction(3, 4), "long": Fraction(1, 3)},
            b: {"short": Fraction(3, 4), "long": Fraction(1, 3)},
        }
        ask = Mock(side_effect=["short"])
        self.assertEqual(decide(a, b, Fraction(1, 2), scores, ask), a)
        self.assertEqual(ask.call_args_list, [call(a)])
        for other, expected in (("short", b), ("long", a)):
            ask = Mock(side_effect=["long", other])
            self.assertEqual(decide(a, b, Fraction(1, 3), scores, ask), expected)
            self.assertEqual(ask.call_args_list, [call(a), call(b)])

    def test_budget_counts_losing_peer_calls_and_fixed_is_an_option(self):
        lead, peer, _ = MODELS

        def cases():
            out = []
            for i in range(8):
                records = {}
                groups = {}
                for m in MODELS:
                    success = i < 6 if m == lead else i >= 6
                    records[m] = {
                        "raw_output": "X",
                        "prediction": "A" if success else "B",
                        "prompt_tokens": 1,
                        "completion_tokens": 1,
                        "cost": 0.01,
                    }
                    groups[m] = "up_to_4" if success else "over_80"
                out.append((str(i), records, groups))
            return out

        rows = cases()
        a, scores = fit(rows)
        self.assertEqual(a, lead)
        # Use transparent test scores so the fixture isolates the call quota.
        scores = {
            m: dict.fromkeys(GROUPS, Fraction(0)) | {"up_to_4": Fraction(1)}
            for m in MODELS
        }
        b, t = select(rows, a, scores)
        self.assertEqual((b, t), (peer, 0))
        row, _ = run(rows, a, b, t, scores)
        self.assertEqual(
            (row["correct"], row["requests_by_model"], row["vs_lead"]),
            (8, {a: 8, b: 2}, {"gains": 2, "losses": 0}),
        )
        self.assertEqual(select(rows[:6], a, scores)[0], None)
