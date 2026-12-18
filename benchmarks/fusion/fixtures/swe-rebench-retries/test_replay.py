import unittest
from decimal import Decimal

from replay import GPT, OPUS, Run, compare


class MatchedAttemptsTest(unittest.TestCase):
    def test_empty_retry_and_matching_nonempty_early_exit_have_separate_costs(self):
        def run(patch, solved, seconds):
            return Run(patch, solved, Decimal(seconds), 0)

        issues = {
            'a': {(OPUS, 0): run('null', False, 1), (GPT, 1): run('x', True, 2), (OPUS, 2): run('y', False, 3)},
            'b': {(OPUS, 0): run('z', False, 1), (GPT, 1): run('z', True, 2), (OPUS, 2): run('w', True, 3)},
        }
        result = compare(issues, [0], GPT)
        self.assertEqual(result['emptyRetry'], dict(resolved=1, rescued=1, regressed=0, calls=3, recorded_seconds=4))
        self.assertEqual(result['agreement'], dict(resolved=0, rescued=0, regressed=1, calls=5, recorded_seconds=9))
        self.assertEqual((result['triggers'], result['earlyExits'], result['twoAttemptOracle']), (1, 1, 2))

    def test_wraps_indices_without_reusing_primary_as_retry(self):
        rows = {(OPUS, 4): Run('null', False, Decimal(1), 0), (OPUS, 0): Run('null', True, Decimal(2), 0),
                (OPUS, 1): Run('x', True, Decimal(3), 0)}
        result = compare({'i': rows}, [4], OPUS)
        self.assertEqual((result['earlyExits'], result['emptyRetry']['resolved'], result['agreement']['calls']), (0, 1, 3))
