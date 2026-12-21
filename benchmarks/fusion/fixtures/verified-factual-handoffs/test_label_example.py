import json
import unittest

from entity_runoff import judge_requests
from label_example import ENDINGS, evaluate, variant
from qampari import FAMILIES
from shadowlink import title
from synthesize import key
from test_retrieval_width import wide_example


def receipt(answer, model="llama"):
    return {
        "model": FAMILIES[model],
        "answer": json.dumps({"choice": answer}),
        "prompt_tokens": 10,
        "output_tokens": 2,
        "stop": "stop",
        "elapsed_ns": 2,
    }


class LabelExampleTests(unittest.TestCase):
    def test_c2_changes_only_example_and_leaves_native_request_intact(self):
        c = wide_example()
        prompts = judge_requests(
            c.before, c.mention, c.after, [(u, title(u)) for u in c.options[:2]]
        )
        for original, _ in prompts:
            new = variant(original, "C2")
            self.assertEqual(
                original["messages"][0]["content"].replace("C1", "C2"),
                new["messages"][0]["content"],
            )
            self.assertEqual(new["messages"][1:], original["messages"][1:])
            self.assertEqual(original | {"messages": new["messages"]}, new)
            self.assertNotIn(
                "C1", variant(original, "neutral")["messages"][0]["content"]
            )
            self.assertNotEqual(key(original), key(new))

    def test_option_flips_and_population_cost_use_the_original_mapping(self):
        c = wide_example()
        lead, peer = c.options[:2]
        prompts = judge_requests(
            c.before, c.mention, c.after, [(u, title(u)) for u in (lead, peer)]
        )
        original = [(labels["C1"], receipt("C1")) for _, labels in prompts]
        rows = [
            {
                ("llama", 8): (lead, receipt("C1")),
                ("qwen", 8): (peer, receipt("C1", "qwen")),
            },
            {
                ("llama", 8): (lead, receipt("C1")),
                ("qwen", 8): (lead, receipt("C1", "qwen")),
            },
        ]

        class Journal:
            def __init__(self):
                self.done = {}

            def ask(self, body):
                return self.done.setdefault(key(body), receipt("C2"))

        result = evaluate(([c, c], rows, {0: (prompts, original)}), Journal())
        self.assertEqual(result["acquisition"]["calls"], 4)
        for arm in ENDINGS:
            self.assertEqual(result["arms"][arm]["vs_original_labels"], {"C1_to_C2": 2})
            self.assertEqual(result["arms"][arm]["pairs"]["order_changed_entity"], 1)
            self.assertIn(result["arms"][arm]["serving"]["calls"], (5, 6))
            self.assertEqual(result["arms"][arm]["vs_lead"]["gained_correct"], 0)
