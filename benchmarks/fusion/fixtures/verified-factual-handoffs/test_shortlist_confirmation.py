import itertools
import unittest
from dataclasses import replace

from shadowlink import URI, make_case
from shortlist_confirmation import Ballots, routes, shortlist
from test_contextual_entity import example


class ShortlistConfirmationTest(unittest.TestCase):
    def test_early_quorum_matches_independent_eager_vote(self):
        for first, second in itertools.product(("a", "b", "c", None), repeat=2):
            votes = ["a", first, second]
            majority = next((u for u in ("a", "b", "c") if votes.count(u) >= 2), None)
            results = routes(Ballots("a", 0.2, first, second), 0.2)
            for family in ("llama", "qwen"):
                candidate, used = results["quorum_" + family + "_first"]
                self.assertEqual(candidate, majority)
                leader = first if family == "llama" else second
                self.assertEqual(len(used), 1 if leader == "a" else 2)
            self.assertEqual(results["quorum_eager"][0], majority)

    def test_margin_applies_only_to_valid_top_choice(self):
        b = Ballots("A", 0.5, "B", "A")
        self.assertEqual(routes(b, 0.5)["calibrated"], ("A", ("qwen",)))
        self.assertEqual(routes(b, None)["calibrated"], (None, ("qwen", "llama")))
        self.assertEqual(
            routes(replace(b, qwen=None), 0)["calibrated"], (None, ("qwen",))
        )
        self.assertEqual(
            routes(replace(b, qwen="B"), 0)["calibrated"], ("B", ("qwen", "llama"))
        )

    def test_truncation_keeps_missing_gold_and_original_presentation(self):
        c = make_case("Top", *example())
        options = tuple(URI + str(i) for i in range(14))
        c = replace(
            c,
            options=options,
            scores={u: [0, 0, i, 0] for i, u in enumerate(options)},
            gold=options[0],
        )
        cut = shortlist(c)
        self.assertEqual(cut.options, options[6:])
        self.assertNotIn(cut.gold, cut.options)
        self.assertEqual(set(cut.scores), set(cut.options))
