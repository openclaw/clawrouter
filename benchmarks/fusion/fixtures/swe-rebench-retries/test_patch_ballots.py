import csv
import hashlib
import unittest
from collections import defaultdict

from patch_ballots import DIRECTORY, POSITIONS, VOTES, full_scope, judge_pair, replay_ballots, selections
from replay import GPT, OPUS, load_runs


class PatchBallotTest(unittest.TestCase):
    def test_reversing_the_display_preserves_identity(self):
        self.assertEqual(selections('primary', 'B', 'A'), ('peer', 'peer', True, 'peer'))
        self.assertEqual(selections('peer', 'A', 'B'), ('peer', 'peer', True, 'peer'))
        for first in ('A', 'B', 'abstain'):
            self.assertEqual(selections('peer', first, first)[3], 'primary')
            self.assertEqual(selections('primary', first, 'abstain')[3], 'primary')
        with self.assertRaises(ValueError):
            selections('primary', 'yes', 'A')

    def test_lazy_judge_matches_two_votes_in_both_orders(self):
        for first_a in POSITIONS:
            order = ('p-diff', 'q-diff') if first_a == 'primary' else ('q-diff', 'p-diff')
            for first in VOTES:
                for second in VOTES:
                    with self.subTest(first_a=first_a, first=first, second=second):
                        calls = []
                        votes = iter((first, second))

                        def judge(a, b):
                            calls.append((a, b))
                            return next(votes)

                        result = judge_pair('p-diff', 'q-diff', first_a=first_a, judge=judge)
                        self.assertEqual(result, selections(first_a, first, second)[3])
                        peer_slot = 'B' if first_a == 'primary' else 'A'
                        self.assertEqual(calls, [order, order[::-1]] if first == peer_slot else [order])

    def test_invalid_first_input_never_dispatches_a_reverse_request(self):
        for position, expected_calls in [('invalid', 0), ('primary', 1)]:
            calls = []

            def invalid(a, b):
                calls.append((a, b))
                return 'invalid'

            with self.assertRaises(ValueError):
                judge_pair('p', 'q', first_a=position, judge=invalid)
            self.assertEqual(len(calls), expected_calls)

    def test_recorded_votes_are_bound_to_each_complete_candidate_pair(self):
        runs, _ = load_runs(DIRECTORY / 'runs.csv')
        with (DIRECTORY / 'frontier-ballots.csv').open(newline='') as source:
            rows = list(csv.DictReader(source))
        coverage = defaultdict(set)
        for row in rows:
            coverage[row['study'], row['arm']].add(row['issue'])
        self.assertEqual(coverage['compiler', 'mixed'], coverage['compiler', 'same'])
        pilot = coverage['ui', 'mixed'] | coverage['compiler', 'mixed']
        self.assertTrue(coverage['ui', 'mixed'].isdisjoint(coverage['compiler', 'mixed']))
        scoped = (DIRECTORY / 'frontier-diagnostic-scope.txt').read_text().splitlines()
        self.assertTrue(pilot.isdisjoint(scoped))
        discordant = [i for i in scoped if runs[i][OPUS, 0].solved != runs[i][GPT, 1].solved]
        by_repo = {}
        for issue in sorted(discordant, key=lambda i: hashlib.sha256(i.encode()).digest()):
            by_repo.setdefault(issue.rsplit('-', 1)[0], issue)
        self.assertEqual((len(scoped), len(discordant), len(by_repo)), (38, 9, 8))
        self.assertEqual(set(by_repo.values()), coverage['discordance', 'mixed'])
        report = full_scope(rows, runs, scoped)
        self.assertEqual((report['gradeInvariant'], report['judgedPairs']), (29, 9))
        self.assertEqual((report['selected'], report['soloPrimary'], report['soloPeer']), (33, 30, 29))
        with self.assertRaises(ValueError):
            full_scope([r for r in rows if r['study'] != 'completion'], runs, scoped)
        groups = replay_ballots(rows, runs)
        self.assertEqual(sum(group['issues'] for group in groups), len(rows))
        self.assertEqual(sum(group['conditionalJudgeCalls'] for group in groups), 45)
        self.assertEqual(sum(group['conditionalJudgeMicros'] for group in groups), 2797968)
        for invalid in (rows + rows[:1], [dict(rows[0], peer_sha256=rows[0]['primary_sha256'])]):
            with self.assertRaises(ValueError):
                replay_ballots(invalid, runs)
