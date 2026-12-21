import unittest
from dataclasses import replace

from quorum_replication import summarize
from resolve_entity import planned, resolve
from test_label_example import receipt
from test_retrieval_width import wide_example
from title_choice_transfer import packet_for


class QuorumReplicationTests(unittest.TestCase):
    def test_handoff_returns_the_actual_heavy_answer_including_invalid(self):
        p = packet_for(wide_example())
        p["preferred"] = p["candidates"][0]["id"]
        stages = planned(p, "qwen_handoff")
        self.assertEqual(stages, planned(p, "qwen_quorum"))
        first = next(
            label for label, value in stages[0][1].items() if value != p["preferred"]
        )

        def read(first_answer, second_answer):
            answers = iter([receipt(first_answer, "qwen"), receipt(second_answer)])
            return resolve(p, "qwen_handoff", stages, lambda req: next(answers))

        preferred = next(k for k, v in stages[0][1].items() if v == p["preferred"])
        chosen, receipts = read(preferred, "invalid")
        self.assertEqual((chosen, len(receipts)), (p["preferred"], 1))
        self.assertEqual(read(first, "C2")[0], stages[1][1]["C2"])
        self.assertIsNone(read(first, "invalid")[0])

    def test_added_coverage_and_changed_existing_links_remain_distinct(self):
        c = wide_example()
        cases = [c, replace(c, name="other"), c, c]
        answers = [c.gold, "wrong", None, c.gold]
        updated = [c.gold, c.gold, "wrong", None]
        observed = summarize(cases, answers, updated)
        self.assertEqual(observed["previously_linked_changed"], 2)
        self.assertEqual(observed["new_correct"], 0)
        self.assertEqual(observed["new_wrong"], 1)
        self.assertEqual(observed["gained_correct"], 1)
        self.assertEqual(observed["lost_correct"], 1)
