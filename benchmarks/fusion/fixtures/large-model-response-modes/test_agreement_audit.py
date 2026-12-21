import unittest

from agreement_audit import MIXTRAL, PALMYRA, REFEREE, recheck, selection


class AgreementAudit(unittest.TestCase):
    def test_abstaining_review_is_counted_and_preserves_answer(self):
        base = {"answer": "A", "used": (MIXTRAL, PALMYRA)}
        self.assertEqual(
            recheck(base, {REFEREE: {"answer": None}}, REFEREE),
            {"answer": "A", "used": (MIXTRAL, PALMYRA, REFEREE)},
        )

    def test_only_agreements_are_considered_and_controls_match_by_task(self):
        cases, votes = [], []
        for task in ("one", "two"):
            for i in range(4):
                cases.append(
                    {
                        "task": task,
                        "id": task + str(i),
                        "arms": {
                            MIXTRAL: {"answer": "B", "multiple": i < 2},
                            PALMYRA: {"answer": "B", "multiple": False},
                        },
                    }
                )
                votes.append(
                    {
                        "answer": "B",
                        "used": (MIXTRAL, PALMYRA)
                        if i
                        else (MIXTRAL, PALMYRA, REFEREE),
                    }
                )
        flagged, matched = selection(cases, votes)
        self.assertEqual(flagged, {"one1", "two1"})
        for task in ("one", "two"):
            self.assertEqual(sum(qid.startswith(task) for qid in matched), 1)
            self.assertNotIn(task + "0", matched)
