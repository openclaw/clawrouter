import json
import unittest

from adjudicate import MODEL, adjudicate, choose_between, decision, prepare
from rank import ballot, reversed_ballot, select
from replay import HERE, paired, read_lines, replay, score

CASE = {"question": "Which letter ends this list?", "options": ["C", "X", "V", "Z"], "suggestions": ["D", "B"]}


def responder(reply):
    def send(body):
        return {"model": MODEL, "done": True, "done_reason": "stop",
                "message": {"role": "assistant", "content": json.dumps(reply)}}
    return send


class Reviews(unittest.TestCase):
    def test_fork_same_first_turn_without_identities(self):
        bodies = []
        def send(body):
            bodies.append(body)
            return responder({"fact": "The last letter is Z.", "answer": "D"})(body)
        calls = adjudicate(CASE, control=True, send=send)
        self.assertEqual(len(calls), 3)
        self.assertEqual(bodies[1]["messages"][:-1], bodies[2]["messages"][:-1])
        self.assertNotIn("suggested", str(bodies[0]["messages"]))
        self.assertEqual(sum("suggested B and D" in b["messages"][-1]["content"] for b in bodies), 1)
        self.assertEqual(decision(calls, "peer"), "D")

    def test_truncated_or_malformed_reply(self):
        def truncated(body):
            return responder({"fact": "first", "answer": "D"})(body) | {"done_reason": "length"}
        calls = adjudicate(CASE, control=True, send=truncated)
        self.assertEqual(set(calls), {"first"})
        self.assertIsNone(decision(calls, "peer"))
        calls = adjudicate(CASE, send=lambda b: (truncated if len(b["messages"]) > 2
                                                else responder({"fact": "first", "answer": "D"}))(b))
        self.assertIsNone(calls["peer"]["answer"])
        self.assertEqual(decision(calls, "peer"), "D")
        invalid = ballot(CASE, send=responder({"fact": "test", "ranking": "DDAC"}))
        self.assertIsNone(invalid["ranking"])

    def test_private_ballot_independent_of_candidates(self):
        bodies = []
        def send(body):
            bodies.append(body)
            return responder({"fact": "example", "ranking": "CBDA"})(body)
        r = ballot(CASE, send=send)["ranking"]
        ballot(CASE | {"suggestions": ["C", "A"]}, send=send)
        self.assertEqual(bodies[0], bodies[1])
        self.assertEqual(select(r, CASE["suggestions"]), "B")
        self.assertEqual(select(None, CASE["suggestions"]), "D")

    def test_permuted_ranking_mapped_back_to_original(self):
        observed = []
        def send(body):
            observed.append(body["messages"][1]["content"])
            return responder({"fact": "Z is last in the alphabet.", "ranking": "ABCD"})(body)
        r = reversed_ballot(CASE, send=send)
        self.assertIn("A. Z", observed[0])
        self.assertIn("D. C", observed[0])
        self.assertEqual(r["ranking"], "DCBA")
        self.assertEqual(select(r["ranking"], CASE["suggestions"]), "D")

    def test_one_call_pair_selection_rejects_an_outside_answer(self):
        observed = []
        def send(body):
            observed.append(body)
            return responder({"fact": "example", "answer": "A"})(body)
        self.assertIsNone(choose_between(CASE, send=send)["answer"])
        self.assertEqual(len(observed), 1)
        self.assertEqual(observed[0]["format"]["properties"]["answer"]["enum"], ["B", "D"])
        self.assertTrue(observed[0]["messages"][0]["content"].endswith("B and D."))

    def test_private_only_uses_the_exact_control_requests(self):
        def run(case, **kwargs):
            seen = []
            def send(body):
                seen.append(body)
                return responder({"fact": "example", "answer": "C"})(body)
            result = adjudicate(case, send=send, **kwargs)
            return seen, result
        all_calls, _ = run(CASE, control=True)
        alone, result = run({k: CASE[k] for k in ("question", "options")}, private_only=True)
        self.assertEqual(set(result), {"first", "private"})
        self.assertEqual(decision(result, "private"), "C")
        self.assertEqual(alone, [r for r in all_calls if "suggested" not in r["messages"][-1]["content"]])

    def test_invalid_input_and_model(self):
        for proposals in (["A", "A"], ["B", ""], ["BA", "C"], []):
            with self.assertRaises(ValueError):
                prepare(CASE | {"suggestions": proposals})
        with self.assertRaises(ValueError):
            adjudicate(CASE, send=lambda b: {"model": "other"})
        self.assertEqual(paired(["B", "C", "D"], ["A", "C", "B"], ["B", "C", "D"]),
                         {"rescues": 2, "harms": 0, "two_sided_p": 0.5})


class Replay(unittest.TestCase):
    def test_replay_joint_error_and_invalid_ballot_sensitivity(self):
        r = {"id": "missing", "gold": ["A"], "answers": {"gpt": "A", "claude": "D", "llama": "B"}}
        both = {"id": "both", "gold": ["C"], "answers": {"gpt": "A", "claude": "D", "llama": "C"}}
        observations = {k: {"calls": {}, "ballot": {"ranking": ranking, "finish": finish,
                        "input_tokens": 7, "output_tokens": 3}}
                        for k, ranking, finish in [("missing", None, "length"), ("both", "CBAD", "stop")]}
        for item in observations.values():
            item["calls"]["first"] = {"answer": None, "finish": "length", "input_tokens": 6, "output_tokens": 3}
            item["direct_pair"] = {"answer": "A", "finish": "stop", "input_tokens": 5, "output_tokens": 2}
        result = score([r, both], observations, confirmation=True)
        self.assertEqual(result["correct"]["rank_top_or_claude"], 1)
        self.assertEqual(result["joint_errors"]["n"], 1)
        self.assertEqual(result["joint_errors"]["recovered"]["rank_top"], 1)
        self.assertEqual(result["joint_errors"]["recovered"]["rank_pair"], 0)

    def test_released_decisions_score_offline(self):
        report = replay(read_lines(HERE / "decisions.jsonl"))
        for split, n, initial, private, peer in (("first", 45, 20, 27, 22), ("confirmation", 35, 18, 20, 17)):
            self.assertEqual(report[split]["n"], n)
            correct = report[split]["correct"]
            self.assertEqual([correct[k] for k in ("first", "private", "peer")], [initial, private, peer])
        self.assertEqual(report["confirmation"]["correct"]["direct_pair"], 23)
        self.assertEqual(report["order"]["decision_flips_including_fallback"], 13)


if __name__ == "__main__":
    unittest.main()
