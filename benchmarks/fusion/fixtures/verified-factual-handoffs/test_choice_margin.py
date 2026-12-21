import unittest
from unittest.mock import Mock

from choice_margin import allocate, annotated_plan, fit, observation, project_choice
from local_receipts import key
from resolve_margin_batch import prepare, run
from test_batch_order import packet


def token(text, score):
    return {"bytes": list(text.encode()), "logprob": score}


def response(text, parts, i, alternatives):
    records = [token(part, -0.1) for part in parts]
    records[i]["top_logprobs"] = [token(part, score) for part, score in alternatives]
    return {"message": {"content": text}, "done_reason": "stop", "logprobs": records}


class Reader:
    def __init__(self):
        self.done = {}
        self.fresh = []

    def ask(self, req, *, project=None):
        k = key(req)
        if k not in self.done:
            self.fresh.append(k)
            text = '{"choice":"C1"}'
            data = response(
                text, ['{"choice":"C', "1", '"}'], 1, [("1", -0.1), ("2", -2)]
            )
            r = {
                "answer": text,
                "stop": "stop",
                "model": req["model"],
                "key": k,
                "elapsed_ns": 1,
                "prompt_tokens": 4,
                "output_tokens": 1,
            }
            if project:
                r["projection"] = project(data)
            self.done[k] = r
        return self.done[k]


class MarginTests(unittest.TestCase):
    def test_exact_censored_and_unaligned(self):
        labels = {"C1": "a", "C2": "b"}
        text = '{ "choice": "C2" }'
        parts = ['{ "choice": "', 'C2"', " }"]
        data = response(text, parts, 1, [('C2"', -0.1), ('C1"', -1.3), ("1", -0.4)])
        s = project_choice(data, labels)
        self.assertEqual(s["kind"], "exact")
        self.assertAlmostEqual(s["margin"], 1.2)
        data = response(
            text,
            parts,
            1,
            [('C2"', -0.1), ('C3"', -0.5), ("x", -1), ("1", -2), ("z", -3)],
        )
        self.assertEqual(project_choice(data, labels)["kind"], "censored")
        self.assertAlmostEqual(project_choice(data, labels)["margin"], 2.9)
        data["logprobs"][1]["bytes"] = [49]
        self.assertEqual(project_choice(data, labels), {"kind": "unscorable"})
        data["done_reason"] = "length"
        self.assertEqual(project_choice(data, labels), {"kind": "invalid"})

    def test_optional_metadata_and_impossible_cached_margins(self):
        text = '{"choice":"C1"}'
        for bad in (
            None,
            {"bytes": None},
            {"bytes": [49]},
            {"bytes": [49], "logprob": True},
        ):
            data = response(text, ['{"choice":"C', "1", '"}'], 1, [("1", -0.1)])
            data["logprobs"][1]["top_logprobs"].append(bad)
            self.assertEqual(
                project_choice(data, {"C1": "a", "C2": "b"}), {"kind": "unscorable"}
            )
        stage, _ = annotated_plan(packet("margin"))
        r = Reader().ask(stage[0], project=lambda d: project_choice(d, stage[1]))
        for kind, margin in (("exact", -4), ("censored", -0.05)):
            r["projection"] = {"kind": kind, "margin": margin, "chosen_logprob": -0.1}
            with self.assertRaisesRegex(ValueError, "stored choice"):
                observation(stage, r)

    def test_rank_and_shrinkage(self):
        rows = [
            {"id": "1", "choice": "a", "preferred": "b", "kind": "exact", "margin": 1},
            {"id": "2", "choice": "a", "preferred": "a", "kind": "exact", "margin": 2},
            {"id": "3", "choice": None, "preferred": "b", "kind": "invalid"},
        ]
        p = fit(list(zip(rows, [1, -1, 1], strict=True)))
        self.assertEqual(p["median_margin"], 1.5)
        self.assertEqual(allocate(rows, 1), {2})
        self.assertEqual(allocate(rows, 2, p), {0, 2})
        self.assertEqual(allocate(rows, 0, p), set())
        with self.assertRaises(ValueError):
            allocate(rows, 4)

    def test_cached_foreign_and_projection_fail_without_a_call(self):
        p = fit([({"choice": "a", "preferred": "b", "kind": "exact", "margin": 1}, 1)])
        plans = prepare([packet("a"), packet("b")], p, 1)
        for k in ("id", "order"):
            j = Reader()
            stage = plans[0 if k == "id" else 1][1][0]
            req, labels = stage
            r = j.ask(req, project=lambda d, labels=labels: project_choice(d, labels))
            if k == "id":
                r["projection"]["id"] = "fake"
            j.ask = Mock(side_effect=AssertionError)
            with self.assertRaises(ValueError):
                run(plans, j, policy=p, quota=1)
            j.ask.assert_not_called()

    def test_duplicates_and_matched_disagreement_quota(self):
        p = fit([({"choice": "a", "preferred": "b", "kind": "exact", "margin": 1}, 1)])
        a = packet("one")
        plans = prepare([a, {**a, "preferred": "b"}], p, "disagreements")
        j = Reader()
        result = run(plans, j, policy=p, quota="disagreements")
        self.assertEqual((result["dense_packets"], result["usage"]["calls"]), (1, 2))
        self.assertEqual([v["candidate_id"] for v in result["results"]], ["a", "b"])
        self.assertEqual(run(plans, j, policy=p, quota="disagreements"), result)
        j.ask = Mock(side_effect=AssertionError)
        with self.assertRaises(ValueError):
            run(plans, j, policy=p, quota=0)
        j.ask.assert_not_called()
