import csv
import hashlib
import unittest
from collections import defaultdict

from patch_ballots import DIRECTORY, full_scope, replay_ballots, selections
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
        self.assertEqual(sum(group['issues'] for group in replay_ballots(rows, runs)), len(rows))
        for invalid in (rows + rows[:1], [dict(rows[0], peer_sha256=rows[0]['primary_sha256'])]):
            with self.assertRaises(ValueError):
                replay_ballots(invalid, runs)
