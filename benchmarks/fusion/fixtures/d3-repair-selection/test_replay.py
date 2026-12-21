import unittest

from cases import BRIEFS
from drafts import FAMILIES
from report import policies


class GateTest(unittest.TestCase):
    def test_gate_sizes_and_ungated_writer(self):
        def candidate(bits, *, solved=False):
            return {
                "public": bits,
                "upstream": {"A": solved},
                "solved": solved,
                "available": True,
                "prompt_tokens": 7,
                "output_tokens": 3,
                "elapsed_ns": 11,
            }

        rows = {"parent": candidate([False, True, True, True, True])}
        for family in FAMILIES:
            rows["first/" + family] = candidate([True, True, True, True, False])
            rows["second/" + family] = candidate([True] * 5, solved=True)
        two, five = policies(rows, 2), policies(rows, 5)
        self.assertEqual(two["llama/qwen"]["calls"], ["first/llama"])
        self.assertTrue(two["llama/qwen"]["candidates_contain_solve"])
        self.assertFalse(two["llama/qwen"]["solved"])
        self.assertEqual(five["llama"]["selected"], "parent")
        self.assertEqual(five["direct/llama"]["selected"], "first/llama")
        self.assertEqual(five["llama/qwen"]["calls"], ["first/llama", "second/qwen"])
        self.assertTrue(five["llama/qwen"]["solved"])
        self.assertEqual(five["llama/qwen"]["input_tokens"], 14)
        self.assertEqual(len(BRIEFS), 3)
