import csv
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path

from language_benchmark import predictions
from language_route import Example, choose, fit, read_examples
from replay import GPT, OPUS


class LanguageRouteTest(unittest.TestCase):
    def test_requires_coverage_and_a_strict_advantage_with_normalized_language_lookup(self):
        cases = [Example(str(i), 'owner/' + str(i % 3), 'rust', Fraction(i % 2)) for i in range(5)]
        self.assertEqual(choose(fit(cases, OPUS, GPT), ' Rust '), GPT)
        self.assertEqual(choose(fit(cases, OPUS, GPT), 'unseen'), OPUS)
        for insufficient in (cases[:4], [Example(x.issue, 'one/repo', x.language, 1) for x in cases],
                             [Example(x.issue, x.repo, x.language, 0) for x in cases]):
            self.assertEqual(choose(fit(insufficient, OPUS, GPT), 'rust'), OPUS)

    def test_target_repo_and_owner_never_supply_their_own_fit_labels(self):
        support = [Example(str(i), f'org{i}/repo', 'go', 0) for i in range(5)]
        target = [Example('target', 'shared/target', 'go', 1), Example('sibling', 'shared/sibling', 'go', 1)]
        data = support + target
        self.assertEqual(predictions(data, by_owner=False, fixed=False, pooled=False)['target'], GPT)
        self.assertEqual(predictions(data, by_owner=True, fixed=False, pooled=False)['target'], OPUS)
        self.assertEqual(predictions(support + target[:1], by_owner=False, fixed=False, pooled=False)['target'], OPUS)

    def test_averages_draws_within_an_issue_and_refuses_unpaired_draws(self):
        with tempfile.TemporaryDirectory() as root:
            issues, attempts = (Path(root) / n for n in ('issues.csv', 'attempts.csv'))
            issues.write_text('issue,repo,language\na,one/r,Rust\n')
            with attempts.open('w', newline='') as f:
                writer = csv.writer(f)
                writer.writerow(['issue', 'config', 'index', 'resolved'])
                writer.writerows([('a', 'p', 0, 0), ('a', 'q', 0, 1), ('a', 'p', 1, 1), ('a', 'q', 1, 1)])
            self.assertEqual(read_examples(issues, attempts, 'p', 'q'), [Example('a', 'one/r', 'rust', Fraction(1, 2))])
            with attempts.open('a') as f:
                f.write('a,p,2,1\n')
            with self.assertRaisesRegex(ValueError, 'same draw indices'):
                read_examples(issues, attempts, 'p', 'q')
