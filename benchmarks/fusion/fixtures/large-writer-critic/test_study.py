import json
import unittest
from unittest.mock import patch

from checks import execute, same_json
from correction import PartialCorrection
from study import ADVICE, JUDGE, WRITER, accept, apply, generate, key, parse


class WriterRepairTests(unittest.TestCase):
    def test_original_line_edits_are_simultaneous(self):
        patchset = {
            "edits": [
                {"first": 3, "last": 3, "replacement": "last"},
                {"first": 1, "last": 1, "replacement": "first\nextra"},
            ]
        }
        self.assertEqual(apply("a\nb\nc\n", patchset), "first\nextra\nb\nlast\n")
        patchset["edits"][1]["last"] = 3
        self.assertIsNone(apply("a\nb\nc\n", patchset))
        self.assertIsNone(
            apply("a", {"edits": [{"first": True, "last": 1, "replacement": "x"}]})
        )

    def test_truncated_and_ambiguous_submissions(self):
        data = {
            "message_role": "assistant",
            "stop": "stop",
            "projection": {"answer_only": True},
            "answer": '{"edits":[]}',
        }
        self.assertEqual(parse(data), {"edits": []})
        for change in (
            {"stop": "length"},
            {"message_role": "tool"},
            {"projection": {"answer_only": False}},
            {"answer": '{"edits":[],"edits":[{}]}'},
        ):
            self.assertIsNone(parse({**data, **change}))

    def test_js_numbers_and_booleans_have_distinct_contracts(self):
        self.assertFalse(same_json({"value": [0]}, {"value": [False]}))
        self.assertTrue(same_json({"value": [2.0]}, {"value": [2]}))

    def test_loads_the_candidates_module_format(self):
        self.assertEqual(
            execute("function f(x){return x};export {f as default}", [[17]], "esm"),
            [{"value": 17}],
        )
        self.assertEqual(
            execute("module.exports = x => -x", [[17]], "commonjs"), [{"value": -17}]
        )

    def test_correction_reuses_old_reads_and_bounds_new_requests(self):
        from unittest.mock import Mock

        initial = {"role": "user", "content": "original"}
        draft = {"role": "assistant", "content": "draft"}
        req = {
            "model": JUDGE,
            "messages": [initial, draft, {"role": "user", "content": "recheck"}],
        }
        extra = Mock()
        extra.done = {}
        extra.ask.return_value = {"new": True}
        old = {"model": JUDGE, "messages": [initial]}
        before = {key(old): {"old": True}}
        pool = PartialCorrection(before, extra, initial, draft)
        self.assertIs(pool.ask(old, project=None), before[key(old)])
        extra.ask.assert_not_called()
        with self.assertRaisesRegex(ValueError, "outside"):
            pool.ask(
                {
                    **req,
                    "messages": [
                        initial,
                        {**draft, "content": "another draft"},
                        req["messages"][2],
                    ],
                },
                project=None,
            )
        self.assertEqual(pool.ask(req, project=None), {"new": True})
        extra.done = {i: {} for i in range(6)}
        with self.assertRaisesRegex(ValueError, "exhausted"):
            pool.ask(req, project=None)

    def test_public_nonregression_is_the_only_acceptance_condition(self):
        def sample(n, runs=True):
            return {
                "public": {"passed": n, "executable": runs},
                "hidden": {"passed": 0},
            }

        self.assertTrue(accept(sample(1), sample(1)))
        self.assertFalse(accept(sample(2), sample(1)))
        self.assertFalse(accept(sample(0), sample(0, False)))

    def test_cross_critic_writes_once_and_both_revisers_receive_identical_context(self):
        class Journal:
            def __init__(self):
                self.done, self.requests = {}, {}

            def ask(self, req, *, project):
                k = key(req)
                self.requests[k] = req
                is_critic = req["format"] == ADVICE
                payload = (
                    {"advice": "inspect the output width for " + req["model"]}
                    if is_critic
                    else {"edits": []}
                )
                result = {
                    "model": req["model"],
                    "answer": json.dumps(payload),
                    "stop": "stop",
                    "message_role": "assistant",
                    "projection": project({"message": {"role": "assistant"}}),
                }
                self.done[k] = result
                return result

        j = Journal()
        visible = {
            "executable": True,
            "passed": 1,
            "total": 3,
            "first_failure": {"actual": "witness"},
        }
        with patch("study.grade", return_value=visible):
            blocks, _ = generate(
                {"trim": {"parent": "export default v=>v;"}},
                {"trim": {"public": {"expected": ["trimmed"]}}},
                j,
            )
        b = blocks["trim", JUDGE]
        same, cross = j.requests[b["same_critic"]], j.requests[b["cross_critic"]]
        take = j.requests[b["peer_takes_over"]]
        self.assertEqual(cross["messages"], take["messages"])
        self.assertEqual((cross["model"], take["model"]), (JUDGE, WRITER))
        self.assertEqual(
            j.requests[b["self_review"]]["messages"],
            j.requests[b["cross_review"]]["messages"],
        )
        self.assertNotEqual(same["messages"][-1], cross["messages"][-1])
        self.assertIn("witness", cross["messages"][-1]["content"])


if __name__ == "__main__":
    unittest.main()
