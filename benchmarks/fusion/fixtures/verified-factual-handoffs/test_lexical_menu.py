import unittest

from contextual_entity import rank
from resolve_entity import planned
from retrieval_width import menu_request
from shadowlink import title
from test_retrieval_width import wide_example


class LexicalMenuTests(unittest.TestCase):
    def test_unlabeled_packet_builds_studied_prompt_across_widths(self):
        c = wide_example()
        order, _ = rank(c, "semantic_pop")
        packet = {
            "before": c.before,
            "mention": c.mention,
            "after": c.after,
            "ranking": order,
            "candidates": [{"id": u, "title": title(u)} for u in c.options],
        }
        for winners, width in (
            ([order[0], order[0]], 8),
            ([order[8], order[13]], 12),
            ([order[12], order[13]], 8),
            ([order[11], order[0]], 12),
        ):
            selected = planned({**packet, "lexical_winners": winners}, "lexical_width")
            self.assertEqual(selected, [menu_request(c, "llama", order, width)])
        with self.assertRaises(ValueError):
            planned(
                {**packet, "lexical_winners": ["unknown", order[1]]}, "lexical_width"
            )
        with self.assertRaises(ValueError):
            planned(
                {
                    **packet,
                    "lexical_winners": [order[0], order[1]],
                    "ranking": order[:-1],
                },
                "lexical_width",
            )

    def test_short_pool_and_optional_preferred(self):
        p = {
            "before": "",
            "after": " sings.",
            "mention": "Delta",
            "candidates": [
                {"id": "z", "title": "Music"},
                {"id": "a", "title": "Water"},
            ],
            "ranking": ["a", "z"],
            "lexical_winners": ["a", "a"],
        }
        _, labels = planned(p, "lexical_width")[0]
        self.assertEqual(list(labels.values()), ["z", "a"])
        with self.assertRaises(ValueError):
            planned({**p, "preferred": "z"}, "lexical_width")
