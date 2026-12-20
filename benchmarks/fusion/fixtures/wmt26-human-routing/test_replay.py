import unittest

from replay import MODELS, agreement, consensus, fit, ngrams, route


class RoutingTests(unittest.TestCase):
    def test_a_small_direction_inherits_global_preference_after_shrinkage(self):
        def row(direction, scores):
            return dict(direction=direction, answers={m: {"score": n} for m, n in zip(MODELS, scores)})
        rows = [row("common", [90, 70, 65, 50]) for _ in range(100)]
        rows.extend(row("specialist", [45, 95, 60, 50]) for _ in range(25))
        rows.append(row("sparse", [89, 91, 65, 50]))
        rank, policy = fit(rows)
        self.assertEqual(rank[0], MODELS[0])
        self.assertEqual(policy["domains"], {"specialist": MODELS[1]})
        self.assertEqual(route(policy, "unknown"), MODELS[0])
        self.assertEqual(route(policy, "sparse"), MODELS[0])

    def test_agreement_is_symmetric_and_ties_use_priority(self):
        self.assertEqual(agreement(ngrams(""), ngrams("one")), 0)
        self.assertEqual(agreement(ngrams("a b"), ngrams("ab")), 1)
        self.assertAlmostEqual(agreement(ngrams("happy"), ngrams("happier")),
                               agreement(ngrams("happier"), ngrams("happy")))
        answers = {m: {"text": "same"} for m in MODELS}
        self.assertEqual(consensus(answers, MODELS[::-1]), MODELS[-1])


if __name__ == "__main__":
    unittest.main()
