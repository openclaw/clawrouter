import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from solve_source_list import solve


class LocalListTests(unittest.TestCase):
    def execute(self, outputs, docs=None):
        calls = []

        j = SimpleNamespace(done={})

        def submit(planned, journal, earlier=None):
            result = {}
            for tag, _ in planned:
                k = str(len(calls))
                calls.append(tag)
                entry = {
                    "key": k,
                    "answer": outputs[len(calls) - 1],
                    "elapsed_ns": 1,
                    "stop": "stop",
                    "prompt_tokens": 5,
                    "output_tokens": 4,
                }
                result[tag] = entry
                journal.done[k] = entry
            return result

        with patch("solve_source_list.native_batch", submit):
            return solve(
                ("Which names?", docs or {"S1": "Alpha here.", "S2": "Beta here."}),
                j,
                ("qwen", "qwen"),
            ), calls

    def test_valid_shards_return_one_object_without_a_third_call(self):
        result, calls = self.execute(['{"S1":"Alpha"}', '{"S2":"Beta"}'])
        self.assertEqual(
            (calls, result["route"], result["usage"]["calls"]), ([0, 1], "joined", 2)
        )
        self.assertEqual(json.loads(result["answer"]), {"S1": "Alpha", "S2": "Beta"})

    def test_foreign_key_triggers_one_full_context_call(self):
        result, calls = self.execute(['{"S2":"Beta"}', "{}", '{"S1":"Alpha"}'])
        self.assertEqual(
            (calls, result["route"], result["usage"]["calls"]),
            ([0, 1, "direct"], "fallback", 3),
        )
        self.assertEqual(result["answer"], '{"S1":"Alpha"}')

    def test_one_source_reads_it_once(self):
        result, calls = self.execute(["{}"], {"A": "Rain"})
        self.assertEqual((calls, result["route"]), (["direct"], "direct"))
