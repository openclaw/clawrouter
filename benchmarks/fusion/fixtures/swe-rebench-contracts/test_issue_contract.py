import unittest
from issue_contract import compare, fingerprint


def trace(issue='plot problem'):
    return dict(instance_id='example__plots-1',
                prompts=[dict(role='user', content=f'# ISSUE DESCRIPTION\n{issue}\n\n# ADDITIONAL ADVICE\nRun tests')])

def task(text, interface):
    return dict(instance_id='example__plots-1', problem_statement=text, interface=interface)


class IssueContractTest(unittest.TestCase):
    def test_missing_exact_suffix_and_matched_full_criteria(self):
        full = 'plot problem\n\n## Acceptance\nPreserve existing ticks.'
        interface = '\n\n## Acceptance\nPreserve existing ticks.'
        r = compare(trace(), task(full, interface))
        self.assertEqual(r['status'], 'criteria_missing_from_worker')
        self.assertEqual(r['published_without_interface_sha256'], r['worker_sha256'])
        self.assertEqual(compare(trace(full), task(full, interface))['status'], 'same')
        self.assertEqual(compare(trace(), task(' plot problem\n', None))['published_sha256'], fingerprint('plot problem'))

    def test_differences_and_ambiguous_input(self):
        self.assertEqual(compare(trace(), task('plot  problem', None))['status'], 'different')
        self.assertEqual(compare(trace(), task('plot problem\nnotes', 'plot'))['status'], 'different')
        with self.assertRaises(ValueError):
            compare(trace('example\n# ADDITIONAL ADVICE\nother'), task('example', ''))
        with self.assertRaises(ValueError):
            compare(trace(), dict(task('example', None), instance_id='other'))
