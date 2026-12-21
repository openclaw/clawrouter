import unittest

from disagreement import (
    FLAGSHIP,
    LEAD,
    MODELS,
    WITNESS,
    describe,
    needs_flagship,
    overlap,
    study_rows,
    supported,
)


class DisagreementTests(unittest.TestCase):
    def test_shared_question_words_and_distinct_quantities(self):
        question = {"rate", "reported"}
        a, b, c = (
            describe(t, question)
            for t in ("rate reported: -0.5%", "rate: 0.5%", "-0.5%")
        )
        self.assertEqual(overlap(a, b), 0)
        self.assertEqual(overlap(a, c), 1)
        self.assertTrue(needs_flagship(a, b))
        self.assertFalse(supported(a, b, c))
        self.assertTrue(supported(a, b, b))

    def test_units_and_signed_leading_decimals(self):
        for left, right in (("5mg", "50mg"), ("-.5", "+.5")):
            self.assertNotEqual(
                describe(left, set()).evidence, describe(right, set()).evidence
            )
        self.assertEqual(describe("−.5%", set()).evidence, {"-.5%"})

    def test_missing_peer_and_lead_abstention(self):
        a, b = describe("Lima", set()), describe("I don't know.", set())
        self.assertFalse(needs_flagship(a, b))
        self.assertTrue(needs_flagship(b, a))
        self.assertTrue(supported(b, b, a))
        self.assertFalse(supported(b, a, b))

    def test_equal_quota_charges_withheld_and_failed_calls(self):
        def arm(text, grade):
            return {
                "raw_output": text,
                "prediction": grade,
                "prompt_tokens": 1,
                "completion_tokens": 2,
                "cost": 0.01,
            }

        rows = [
            (
                {"problem": f"Which city {i}?", "topic": "Geography"},
                {
                    ("test", m): arm(text, g)
                    for m, text, g in zip(MODELS, texts, grades, strict=True)
                },
            )
            for i, (texts, grades) in enumerate(
                [
                    (("Lima", "Lima", "Paris"), ("A", "A", "B")),
                    (("Paris", "Lima", "Lima"), ("B", "A", "A")),
                    (
                        ("Generation failed: error", "Rome", "I don't know."),
                        ("B", "B", "C"),
                    ),
                    (("Rome", "Paris", "Rome"), ("A", "B", "A")),
                ]
            )
        ]
        result = study_rows(rows)
        self.assertEqual(result["fixed"][LEAD]["missing"], 1)
        route = result["substitutions"]["supported"]
        self.assertEqual(route["requests_by_model"], {LEAD: 4, WITNESS: 4, FLAGSHIP: 3})
        self.assertEqual(
            (route["correct"], route["missing"], route["recorded_usd"]), (3, 1, "0.11")
        )
        self.assertEqual(result["opportunity"]["requested"]["gpt_only_correct"], 1)
        for pct, withheld in ((50, 2), (80, 1)):
            actual = result["selective"][pct]["agreement"]
            placebo = result["selective"][pct]["mismatched_agreement"]
            self.assertEqual(actual["withheld"], withheld)
            self.assertEqual(actual["tokens"], 24)
            self.assertEqual(actual["recorded_usd"], placebo["recorded_usd"])
