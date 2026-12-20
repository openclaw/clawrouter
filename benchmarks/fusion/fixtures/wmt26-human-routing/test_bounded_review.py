import itertools
import unittest

from bounded_review import reviewed_translation


class BoundedReviewTest(unittest.TestCase):
    def run_pair(self, scores):
        calls = []
        def generate(name):
            calls.append(('generate', name))
            return name
        def reviewer(name):
            def score(candidate):
                calls.append((name, candidate))
                return scores[name][candidate]
            return score
        result = reviewed_translation(0, 1, generate=generate, judge=reviewer('first'), confirm=reviewer('second'))
        return result, calls

    def test_exact_margin_and_unreachable_calls(self):
        for a, b, c, d in itertools.product((0, 89.5, 90, 90.5, 100), repeat=4):
            picked, calls = self.run_pair({'first': [a, b], 'second': [c, d]})
            self.assertEqual(picked, int(b - a >= 10 and d - c >= 10))
            self.assertEqual(('generate', 1) in calls, a <= 90)
            self.assertEqual(('second', 0) in calls, b - a >= 10)
            self.assertEqual(('second', 1) in calls, b - a >= 10 and c <= 90)

    def test_invalid_observation(self):
        for score in (True, -1, 101, float('nan'), '100'):
            with self.assertRaises(ValueError):
                self.run_pair({'first': [score, 100], 'second': [0, 100]})
