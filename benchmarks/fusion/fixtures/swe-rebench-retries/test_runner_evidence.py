import unittest
from runner_evidence import invocation, last_test, passed


def call(ident, command):
    return {'type': 'tool_call', 'tool': 'bash_terminal', 'tool_call_id': ident, 'input': {'command': command}}


def result(ident, output, status='success'):
    return {'type': 'tool_result', 'tool_call_id': ident, 'content': output, 'status': status}


class RunnerEvidenceTest(unittest.TestCase):
    def test_direct_runner_and_literal_mentions(self):
        self.assertEqual(invocation('cd /project && .venv/bin/python -m pytest -q 2>&1 | tail -20'), ('python', True))
        self.assertEqual(invocation('cargo test || true'), ('cargo', False))
        self.assertEqual(invocation('go test -v ./... | grep PASS'), ('go', False))
        self.assertIsNone(invocation('echo "pytest -q"'))
        self.assertIsNone(invocation('cat tests/test_sample.py'))
        self.assertIsNone(invocation("python -c 'print(\"pytest\")'"))

    def test_nonempty_runner_summaries(self):
        for runner, summary in [('python', '207 passed, 1 skipped in 1.78s'),
                                ('python', 'Ran 12 tests in 0.01s\n\nOK'),
                                ('cargo', 'test result: ok. 3 passed; 0 failed; 0 ignored;'),
                                ('go', '--- PASS: TestExample (0.00s)\nok example/format 0.156s'),
                                ('js', ' Tests  2 passed (2)')]:
            self.assertTrue(passed(runner, summary), (runner, summary))
        for runner, summary in [('python', '28 failed, 1358 passed in 146.75s'),
                                ('python', '2 skipped in 0.12s'), ('python', 'Ran 1 test in 0.01s\nOK (skipped=1)'),
                                ('cargo', 'test result: ok. 0 passed; 0 failed;'), ('go', 'ok pkg (cached)'),
                                ('js', 'Tests: 1 failed, 2 passed, 3 total')]:
            self.assertFalse(passed(runner, summary), (runner, summary))

    def test_last_dispatch_owns_evidence_and_missing_or_failed_result_does_not_pass(self):
        success = '3 passed in 0.22s'
        prefix = [call('a', 'pytest'), result('a', success)]
        self.assertEqual(last_test(prefix + [call('b', 'git status')]), 'pass')
        self.assertEqual(last_test(prefix + [call('b', 'pytest'), result('a', success)]), 'unconfirmed')
        self.assertEqual(last_test(prefix + [call('b', 'pytest'), result('b', success, 'error')]), 'unconfirmed')
        self.assertEqual(last_test([call('b', 'echo pytest'), result('b', success)]), 'no_run')


class GateReplayTest(unittest.TestCase):
    def test_next_draw_control_and_exclusion(self):
        from evidence_replay import load_grid, score
        rows = [dict(cohort='spring', issue=issue, repo='example/plot', index=str(d),
                     last_test='pass' if issue == 'a' else 'no_run', primary=str(int(d == 0 and issue == 'b')),
                     peer=str(int(d == 1)) if issue != 'incomplete' or d != 3 else '')
                for issue in ('a', 'b', 'incomplete') for d in range(5)]
        grid, inventory = load_grid(rows)
        self.assertEqual((len(grid), len(inventory)), (2, 3))
        mixed, same = [score(grid, 0, arm) for arm in ('mixed', 'same')]
        self.assertEqual((mixed['requested'], mixed['rescuesAvailable'], mixed['rescuesRequested'],
                          mixed['falseReassurance'], mixed['randomExpectedRescues']), (1, 1, 0, 1, .5))
        self.assertEqual((same['directRegressions'], same['directSwitch']), (1, 0))
        self.assertEqual(score(grid, 4, 'same')['peer'], 1)
        with self.assertRaises(ValueError):
            load_grid(rows + rows[:1])

    def test_conditional_ballots_bind_identity_and_cost(self):
        from evidence_replay import Attempt, observed_spring
        from replay import GPT, OPUS
        grid = {('spring', 'id'): {d: Attempt('example/plot', 'no_run', 0, 1) for d in range(5)}}
        candidates = [dict(issue='id', config=m, index=str(d), solved=str(int(m == GPT)), patch=h * 64)
                      for m, d, h in ((OPUS, 0, 'a'), (OPUS, 1, 'b'), (GPT, 1, 'c'))]
        mixed = dict(issue='id', arm='mixed', first_a='primary', primary_sha256='a' * 64, peer_sha256='c' * 64,
                     first_vote='B', reverse_vote='A', first_cost_micros='10', reverse_cost_micros='11')
        same = dict(mixed, arm='same', peer_sha256='b' * 64, first_vote='A', reverse_vote='', reverse_cost_micros='')
        result = observed_spring(grid, [mixed, same], candidates)
        self.assertEqual((result['mixed']['rescued'], result['mixed']['judgeMicros'], result['same']['judgeCalls']), (1, 21, 1))
        for changed in [dict(mixed, reverse_vote=''), dict(mixed, peer_sha256='b' * 64), dict(mixed, first_cost_micros='')]:
            with self.assertRaises(ValueError):
                observed_spring(grid, [changed, same], candidates)
