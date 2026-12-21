import tempfile
import unittest
from pathlib import Path

from strong_member import MIXTRAL, PALMYRA, REFEREE, cli_vote, evaluate


class StrongestMember(unittest.TestCase):
    def test_cli_translates_numeric_options_and_requests_only_disputed_rows(self):
        panel = (MIXTRAL, PALMYRA + "_think", REFEREE)
        cases = [
            {
                "id": str(idx),
                "choices": ["1", "2", "3"],
                "arms": {
                    arm: {"answer": label}
                    for arm, label in zip(panel, votes, strict=True)
                },
            }
            for idx, votes in enumerate(
                (("1", "1", "3"), (None, "2", "3"), ("3", "2", None))
            )
        ]
        with tempfile.TemporaryDirectory() as scratch:
            decisions = cli_vote(cases, panel, Path(scratch))
        self.assertEqual([r["answer"] for r in decisions], ["1", "3", "3"])
        self.assertEqual([len(r["used"]) for r in decisions], [2, 3, 3])

    def test_empty_reference_subset_has_no_inferred_scores(self):
        self.assertEqual(evaluate([], None), {"cases": 0})
