import unittest

from replay import COUNCIL, DIRECT, POOL, SOLO, coverage, judgments, keyed, summarize


class CouncilAuditTests(unittest.TestCase):
    def test_coverage_keeps_single_source_and_new_credit_separate(self):
        weights = {"solo": 3, "new": 1, "penalty": -2}
        scores = {m: dict.fromkeys(weights, 2) for m in (*POOL, COUNCIL, DIRECT, SOLO)}
        scores[POOL[0]]["solo"] = 3
        scores[COUNCIL].update(solo=3, new=4, penalty=4)
        cells = coverage(weights, scores)
        self.assertEqual(cells[0], {"criteria": 1, COUNCIL: 1, DIRECT: 0, SOLO: 0})
        self.assertEqual(cells[1], {"criteria": 1, COUNCIL: 1, DIRECT: 0, SOLO: 0})
        self.assertEqual(cells[2]["criteria"], 0)

    def test_duplicate_missing_and_noninteger_judgments_fail(self):
        with self.assertRaises(ValueError):
            keyed([{"id": "a"}, {"id": "a"}], lambda r: r["id"])
        for points in (
            [{"id": "b", "score": 1}],
            [{"id": "a", "score": True}],
            [{"id": "a", "score": 5}],
        ):
            with self.assertRaises(ValueError):
                judgments({"judgment": {"criteria": points}}, {"a"})

    def test_whole_oracle_uses_best_individual_per_task(self):
        rows = [
            {
                "scores": dict(zip((*POOL, COUNCIL, DIRECT, SOLO), vals, strict=True)),
                "tokens": {
                    "analyst": 1,
                    "council_writer": 2,
                    "direct_writer": 4,
                    "solo_writer": 4,
                    "candidates": 9,
                    "claude_candidate": 3,
                },
            }
            for vals in [(90, 70, 60, 89, 92, 94), (40, 80, 60, 88, 82, 80)]
        ]
        r = summarize(rows)
        self.assertEqual(r["whole_candidate_oracle_mean"], 85)
        self.assertEqual(r["direct_above_every_candidate"], 2)
        self.assertEqual(r["direct_above_all_four_solos"], 1)
        self.assertEqual(r["council_wins_ties_losses"], [1, 0, 1])
        self.assertEqual(r["post_candidate_tokens"]["analyst"], 2)
