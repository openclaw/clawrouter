from itertools import product
import unittest

from process_transfer import fit, select, solve
from service_archive import Trial, execution_evidence


class TransferTests(unittest.TestCase):
    def test_evidence_joins_tool_results_by_id_without_using_text_or_inputs(self):
        messages = [{"role": "assistant", "tool_calls": [
            {"name": name, "id": i} for i, name in enumerate([
                "cancel_pending_order", "modify_user_address", "get_user_details", "transfer_to_human_agents"])]}]
        messages += [{"role": "tool", "requestor": "assistant", "id": i, "error": i in (0, 2),
                      "content": "untrusted text"} for i in (3, 2, 1, 0)]
        messages += [{"role": "tool", "requestor": "user", "id": 0, "error": True}]
        self.assertEqual(execution_evidence(messages, "retail"), (1, 1/3, 1/3, 1/3, 1, 0, 1/40, 1/3))
        with self.assertRaises(ValueError):
            execution_evidence(messages[:1], "retail")
        with self.assertRaises(ValueError):
            execution_evidence(messages[1:], "retail")

    def test_ridge_solution_and_task_conditioning(self):
        # The score offsets of the two tasks must have no effect on the fit.
        def train(offset):
            rows = {(task, i): Trial(None, (offset if task == "b" else 0) + i/4, 0, 0, 0, 0, 0,
                                     evidence=(i/4,)) for task in ("a", "b") for i in range(4)}
            return fit({"demo": rows}, ["a", "b"])
        self.assertEqual(solve([[2, 1], [1, 2]], [1, 2]), (0., 1.))
        self.assertEqual(train(0), train(.25))
        self.assertAlmostEqual(train(0)[0], (5/24) / ((5/24) + .01))

    def test_majority_before_rank_and_incumbent_first_on_ties(self):
        for keys in product((None, "a", "b", "c"), repeat=3):
            chosen, calls = select(keys, (1, 3, 3))["hybrid"]
            majority = next((k for k in keys if k is not None and keys.count(k) >= 2), None)
            self.assertEqual(chosen, keys.index(majority) if majority is not None else 1)
            self.assertEqual(calls, 2 if keys[0] is not None and keys[0] == keys[1] else 3)
        self.assertEqual(select([None] * 3, [0] * 3)["hybrid"], (0, 3))
