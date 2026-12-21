import unittest

from contextual_entity import request
from entity_runoff import adjudicate, disputes, judge_requests
from qampari import FAMILIES
from shortlist_confirmation import shortlist
from synthesize import key
from test_retrieval_width import wide_example


class Journal:
    def __init__(self, answer):
        self.answer = answer
        self.done = {}
        self.new = 0

    def ask(self, req):
        h = key(req)
        if h not in self.done:
            self.new += 1
            self.done[h] = {
                "stop": "stop",
                "answer": self.answer(req),
                "model": req["model"],
                "elapsed_ns": 1,
                "prompt_tokens": 8,
                "output_tokens": 3,
            }
        return self.done[h]


class EntityRunoffTests(unittest.TestCase):
    def test_judge_is_blind_and_orders_are_role_independent(self):
        items = [("B", "Blue"), ("A", "Amber")]
        plan = judge_requests("The ", "Delta", " name.", items)
        self.assertEqual(plan, judge_requests("The ", "Delta", " name.", items[::-1]))
        self.assertEqual(list(plan[0][1].values()), list(plan[1][1].values())[::-1])
        for req, labels in plan:
            self.assertEqual(set(labels.values()), {"A", "B"})
            self.assertNotIn("challenger", str(req))
            self.assertNotIn('"A"', str(req))

    def test_skip_and_stable_override_charge_exact_judgments(self):
        for lead, peer, votes, expected, count in (
            (None, None, (), None, 0),
            (None, "p", (), "p", 0),
            ("l", None, (), "l", 0),
            ("l", "l", (), "l", 0),
            ("l", "p", [None], "l", 1),
            ("l", "p", ["l"], "l", 1),
            ("l", "p", ["p", None], "l", 2),
            ("l", "p", ["p", "l"], "l", 2),
            ("l", "p", ["p", "p"], "p", 2),
        ):
            used = []

            def judge(i, used=used, votes=votes):
                used.append(i)
                return votes[i]

            self.assertEqual(adjudicate(lead, peer, judge), expected)
            self.assertEqual(used, list(range(count)))
        self.assertEqual(
            adjudicate("l", "p", lambda i: ["p"][i], both_orders=False), "p"
        )

    def test_overlapping_challengers_share_the_two_judgments(self):
        c = wide_example()
        req, labels = request(shortlist(c), "llama", True)
        peer, lead = labels["C1"], labels["C2"]
        prior = [{("llama", 8): (lead, {}), ("qwen", 8): (peer, {})}]
        journal = Journal(lambda _: '{"choice":"C1"}')
        challengers, orders = disputes([c], prior, journal)
        self.assertEqual(challengers[0]["self"][0], peer)
        self.assertEqual(set(orders), {(0, peer)})
        self.assertEqual(journal.new, 3)
        self.assertIn(key(req), journal.done)
        self.assertEqual(disputes([c], prior, journal), (challengers, orders))
        self.assertEqual(journal.new, 3)

    def test_reject_foreign_judgments_before_new_calls(self):
        c = wide_example()
        prior = [{("llama", 8): ("x", {}), ("qwen", 8): ("x", {})}]
        journal = Journal(lambda _: '{"choice":"C1"}')
        journal.done["foreign"] = {}
        with self.assertRaises(ValueError):
            disputes([c], prior, journal)
        self.assertEqual(journal.new, 0)

    def test_wrong_model_or_incomplete_usage_blocks_partial_acquisition(self):
        from dataclasses import replace

        c = wide_example()
        later = replace(c, before=c.before + "Another ")
        item = request(shortlist(later), "llama", True)
        prior = [{("llama", 8): ("x", {}), ("qwen", 8): ("x", {})} for _ in (c, later)]
        for invalid in ("model", "elapsed_ns"):
            journal = Journal(lambda _: '{"choice":"C1"}')
            receipt = journal.ask(item[0])
            if invalid == "model":
                receipt["model"] = FAMILIES["qwen"]
            else:
                del receipt["elapsed_ns"]
            journal.new = 0
            with self.assertRaises(ValueError):
                disputes([c, later], prior, journal)
            self.assertEqual(journal.new, 0)
