import unittest

from archive import order_report, project, replay, restore
from experiment import ARMS, cohort, effective, score, sign_p, user_message, value


def receipt(arm, answer):
    return {"id": "ACME/2001/1", "arm": arm, "answer": answer, "input": 10, "output": 2,
            "duration_ns": 3, "reason": "stop"}


class EvidenceAudit(unittest.TestCase):
    def setUp(self):
        self.row = {"id": "ACME/2001/1", "filing": "net income | 17 | 9", "question": "what was the increase?"}
        self.draft = {"expression": "17 + 9", "check": "is this a difference?"}
        self.fix = {"action": "replace", "expression": "17-9", "quote": "income | 17 | 9"}
        self.gold = {self.row["id"]: 8}

    def test_expression(self):
        self.assertEqual(value(" ((17 - 9)/9) "), 0.88889)
        for invalid in (None, True, "1/0", "True", "abs(-1)", "2**400", "4//2", "1e309", "2+" * 200):
            with self.subTest(invalid=invalid):
                self.assertIsNone(value(invalid))

    def test_requires_usable_replacement_and_exact_quote(self):
        self.assertEqual(effective(self.draft, self.fix, self.row["filing"]), "17-9")
        for bad in ({"action": "keep"}, {"quote": "Net income"}, {"quote": "17"}, {"expression": "17/0"}):
            with self.subTest(bad=bad):
                self.assertEqual(effective(self.draft, {**self.fix, **bad}, self.row["filing"]), "17 + 9")

    def test_corroboration_call_count_and_archive(self):
        for independent, expected, calls in [("8", 1, 3), ("9", 0, 3), ("26", 0, 2), ("?", 0, 3)]:
            with self.subTest(independent=independent):
                answers = (self.draft, self.fix, {"expression": independent}, {"action": "keep"})
                legs = [receipt(arm, a) for arm, a in zip(ARMS, answers)]
                result = score([self.row], legs, self.gold)
                self.assertEqual(result["total_correct"]["corroborated_audit"], expected)
                self.assertEqual(result["policy_usage"]["corroborated_audit"]["calls"], calls)
                self.assertEqual(result["policy_usage"]["corroborated_audit"]["output"], 2*calls)
                self.assertEqual(result["total_correct"]["audit_large"], 1)
                compact = [project(leg, self.row["filing"]) for leg in legs]
                self.assertEqual(replay([self.row], compact, self.gold), result)
                with self.assertRaises(ValueError):
                    restore(compact[1], "x" * len(self.row["filing"]))
                with self.assertRaises(ValueError):
                    score([self.row], legs[::-1], self.gold)

    def test_ungradeable_or_missing_is_never_a_hit(self):
        legs = [receipt(a, {}) for a in ARMS]
        scores = score([self.row], legs, {self.row["id"]: "n/a"})
        self.assertEqual(set(scores["total_correct"].values()), {0})
        self.assertFalse(scores["details"][0]["numeric_gold"])
        self.assertEqual(sign_p(4, 0), 0.125)
        self.assertEqual(sign_p(0, 0), 1)

    def test_prompt_order_changes_only_field_order(self):
        import json
        p = {"question": "what?", "filing": "source"}
        a, b = (user_message(p, swap) for swap in (False, True))
        self.assertEqual(json.loads(a), json.loads(b))
        self.assertEqual(list(json.loads(a)), ["filing", "question"])
        self.assertEqual(list(json.loads(b)), ["question", "filing"])
        self.assertEqual(sorted(a), sorted(b))
        base = [project(receipt(arm, self.draft), self.row["filing"]) for arm in ARMS]
        alt = [project(receipt("order_large", self.fix), self.row["filing"])]
        result = order_report([self.row], alt, self.gold, base)
        self.assertEqual(result["wins"], 1)
        self.assertEqual(result["invalid_draft_recovery"]["order_large"]["extra_calls"], 0)
        base[0].pop("expression")
        recovered = order_report([self.row], alt, self.gold, base)
        self.assertEqual(recovered["invalid_draft_recovery"]["order_large"],
                         {"extra_calls": 1, "usable": 1, "rescues": 1})
        with self.assertRaises(ValueError):
            order_report([self.row], [], self.gold, base)

    def test_selection_ignores_reference_answers(self):
        rows = [{"id": f"issuer{i}/filing", "pre_text": ["source"], "post_text": [], "table": [["x", "123"]],
                 "qa": {"question": "what was revenue?", "exe_ans": 123}} for i in range(55)]
        selected = cohort(rows)
        for r in rows:
            del r["qa"]["exe_ans"]
        self.assertEqual(cohort(rows[::-1]), selected)
        self.assertEqual(len({row["id"].split("/")[0] for row in selected}), 48)
        self.assertTrue(all(set(row) == {"id", "filing", "question"} for row in selected))
