import unittest
from dataclasses import replace

from contextual_entity import rank, request
from reader_transfer import evaluate, fusion, panel_result
from test_label_example import receipt
from test_retrieval_width import wide_example


class ReaderTransferTests(unittest.TestCase):
    def test_deferred_choices_and_conditional_heavy_calls(self):
        c = wide_example()
        top = rank(c, "semantic_pop")[0][0]
        other = next(x for x in c.options if x not in (top, c.gold))
        cases = [replace(c, gold=top), c, c]
        rows = [
            {
                ("qwen", "neutral"): (q, receipt("C1", "qwen")),
                ("llama", "original"): (l, receipt("C1")),
            }
            for q, l in [(top, other), (other, c.gold), (None, c.gold)]
        ]
        summary = fusion(cases, rows, "original", "neutral")
        self.assertEqual(summary["proposal_coverage"]["llama_only"], 2)
        routes = summary["routes"]
        self.assertEqual(
            (routes["handoff"]["correct"], routes["handoff"]["calls"]), (3, 5)
        )
        self.assertEqual(routes["quorum_qwen_first"]["deferred"], 2)
        self.assertEqual(routes["qwen_first_agreement"]["calls"], 5)
        self.assertEqual(routes["qwen_first_agreement"]["deferred"], 3)

    def test_displayed_labels_follow_each_family_menu(self):
        c = wide_example()
        menus = {f: request(c, f, f == "qwen")[1] for f in ("llama", "qwen")}
        row = {
            (f, arm): (c.options[0] if arm == "original" else None, receipt("C1", f))
            for f in menus
            for arm in ("original", "neutral")
        }
        result = panel_result([c], [row], [menus])["direct"]
        self.assertEqual(
            result["qwen"]["transitions"], {f"C{len(c.options)}_to_invalid": 1}
        )
        self.assertEqual(result["llama"]["transitions"], {"C1_to_invalid": 1})
        for f in menus:
            self.assertEqual(result[f]["neutral"]["invalid"], 1)

    def test_foreign_request_fails_before_inference(self):
        class Journal:
            def __init__(self):
                self.done = {"foreign": None}

            def ask(self, request):
                raise AssertionError("unexpected inference")

        with self.assertRaisesRegex(ValueError, "duplicate or unexpected"):
            evaluate(([wide_example()], [{}]), Journal())
