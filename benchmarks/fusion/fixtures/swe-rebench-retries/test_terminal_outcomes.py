import unittest

from terminal_observer import last_summary
from terminal_outcomes import choose, panel_rates, report


def events(command, output, status="success"):
    return [
        {"type": "tool_call", "tool": "bash_terminal", "tool_call_id": "1", "input": {"command": command}},
        {"type": "tool_result", "tool_call_id": "1", "status": status, "content": output},
    ]


class TerminalEvidenceTests(unittest.TestCase):
    def test_observed_runner_and_filtered_suite(self):
        self.assertEqual(last_summary(events("cd repo && python -m pytest tests -q 2>&1 | tail -8", "3 passed in 1.2s")), ("pass", 1))
        self.assertEqual(last_summary(events("pytest -k 'not example'", "2 passed, 1 deselected in 1.2s")), ("filtered", 1))
        self.assertEqual(last_summary(events("pytest", "1 failed, 12 passed in 1.2s")), ("nonpass", 1))
        self.assertEqual(last_summary(events("pytest", "1 passed in 1.2s", "error")), ("nonpass", 1))

    def test_output_must_come_from_a_recognized_invocation(self):
        for cmd in ("echo 'pytest -q'", "pytest | head -8 | sed s/a/b/", "cat <<'END'\npytest -q\nEND",
                    "pytest; echo '3 passed in 1s'", "echo '&&' pytest -q",
                    "printf '%s' " + chr(92) + "\npytest '3 passed in 1s'"):
            with self.subTest(cmd=cmd):
                self.assertEqual(last_summary(events(cmd, "3 passed in 1s")), ("unknown", 0))

    def test_summary_and_selection_are_distinct(self):
        r = events("pytest", "3 passed in 0.2s") + events("pytest", "output truncated")
        self.assertEqual(last_summary(r), ("pass", 1))
        states = {"O0": "pass", "S1": "filtered"}
        self.assertEqual(choose(states, "S1", "O0", {"pass", "filtered"}), "S1")
        self.assertEqual(choose(states, "S1", "O0", {"pass"}), "O0")

    def test_same_family_cannot_draw_an_attempt_twice(self):
        scores = {f"O{i}": int(i == 0) for i in range(5)}
        scores.update({f"S{i}": 0 for i in range(5)})
        self.assertEqual(panel_rates({"one": scores})["O/O"], 40)
        self.assertEqual(panel_rates({"one": scores})["O/S"], 20)

    def test_full_replay(self):
        r = report()
        self.assertEqual(r["repositories"], 23)
        self.assertEqual(r["ceilingsPercent"]["panel"]["issues"], 30)
        self.assertEqual(r["ceilingsPercent"]["panel"]["O/S"], 83.6)
        self.assertEqual(r["ceilingsPercent"]["panel"]["O/O"], 85.667)
        mixed = r["rotations"]["shell/O/S"]
        self.assertEqual((mixed["primary"], mixed["selected"], mixed["rescues"], mixed["harms"]), (123, 122, 0, 1))
        self.assertEqual(r["ceilingsPercent"]["july/python"]["issues"], 20)


if __name__ == "__main__":
    unittest.main()
