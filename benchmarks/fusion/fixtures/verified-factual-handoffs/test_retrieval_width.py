import unittest
from dataclasses import replace

from contextual_entity import rank, request
from retrieval_width import menu_request, paired, routing
from shadowlink import URI, make_case
from shortlist_confirmation import shortlist
from test_contextual_entity import example


def wide_example():
    ids = [URI + str(i) for i in range(14)]
    return replace(
        make_case("Top", *example()),
        options=tuple(ids[::2] + ids[1::2]),
        scores={u: (i == 10, i == 0, 1 - i / 14, 0) for i, u in enumerate(ids)},
        gold=ids[10],
    )


class RetrievalWidthTests(unittest.TestCase):
    def test_extension_preserves_both_models_original_labels_and_order(self):
        c = wide_example()
        order, _ = rank(c, "semantic_pop")
        for f in ("llama", "qwen"):
            short, labels = menu_request(c, f, order, 8)
            self.assertEqual((short, labels), request(shortlist(c), f, f == "qwen"))
            _, wide = menu_request(c, f, order, 12)
            self.assertEqual(list(wide.items())[:8], list(labels.items()))
            presentation = c.options if f == "llama" else c.options[::-1]
            self.assertEqual(
                list(wide.values())[8:], [v for v in presentation if v in order[8:12]]
            )
            self.assertEqual(
                menu_request(replace(c, gold="hidden"), f, order, 12),
                menu_request(c, f, order, 12),
            )

    def test_secondary_routes_use_only_visible_inputs_and_charge_called_readers(self):
        c = wide_example()
        order, _ = rank(c, "semantic_pop")
        row = {(f, w): (order[2], None) for f in ("llama", "qwen") for w in (8, 12)}
        row["llama", 12] = (None, None)
        arms, chosen = routing(c, order, row)
        self.assertEqual(chosen, 12)
        self.assertEqual(arms["handoff_llama_12"], (None, [("qwen", 8), ("llama", 12)]))
        self.assertEqual(arms["agree_12_8"][0], None)
        self.assertEqual(arms["qwen_lexical_width"][1], [("qwen", 12)])
        self.assertEqual(routing(replace(c, gold="hidden"), order, row), (arms, chosen))
        row["qwen", 8] = (order[0], None)
        self.assertEqual(
            routing(c, order, row)[0]["handoff_llama_12"], (order[0], [("qwen", 8)])
        )
        scores = {v: (0, 0, s, p) for v, (_, _, s, p) in c.scores.items()}
        scores[order[0]] = (1, 1, 1, 0)
        self.assertEqual(routing(replace(c, scores=scores), order, row)[1], 8)

    def test_case_and_name_pairing_keep_offsetting_outcomes(self):
        c = wide_example()
        other = replace(c, name="different")
        cases = [c, c, other, other]
        r = paired(
            cases, [c.gold, None, "wrong", None], ["wrong", c.gold, c.gold, None]
        )
        self.assertEqual((r["gained_correct"], r["lost_correct"]), (2, 1))
        self.assertEqual((r["names_won"], r["names_lost"], r["names_tied"]), (1, 0, 1))
        self.assertEqual(
            (r["gained_wrong"], r["removed_wrong"], r["removed_deferrals"]), (1, 1, 1)
        )

    def test_full_evaluation_counts_omitted_targets_and_standalone_controls(self):
        from retrieval_width import evaluate
        from synthesize import key

        c = wide_example()
        order, _ = rank(c, "semantic_pop")

        class Journal:
            def __init__(self):
                self.done = {}

            def ask(self, req):
                h = key(req)
                row = {
                    "answer": '{"choice":"C1"}',
                    "stop": "stop",
                    "prompt_tokens": 10,
                    "output_tokens": 1,
                    "elapsed_ns": 50,
                }
                self.done[h] = row
                return row

        result = evaluate([replace(c, gold=order[13])], Journal())
        self.assertEqual(result["retrieval_strata"]["outside_twelve"]["cases"], 1)
        self.assertEqual(result["acquisition"]["calls"], 4)
        for arm in ("llama_8", "llama_12", "qwen_12"):
            self.assertIn(f"handoff_{arm}-vs-{arm}", result["comparisons"])
        for metrics in result["routes"].values():
            self.assertEqual(metrics["correct"], 0)
            self.assertEqual(metrics["wrong"] + metrics["deferred"], 1)
            self.assertEqual(metrics["tokens"], 11 * metrics["calls"])
