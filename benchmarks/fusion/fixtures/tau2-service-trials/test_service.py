from itertools import product
import unittest

from service_archive import proposal
from study import read_record


def call(name, **args):
    return {"name": name, "arguments": args, "requestor": "assistant"}


def signature(*calls):
    return proposal([{"role": "assistant", "tool_calls": calls}], "retail")


class ServiceTests(unittest.TestCase):
    def test_proposal_preserves_write_order_and_typed_arguments(self):
        a = call("modify_user_address", user_id="demo", parts=[2, 1])
        b = call("cancel_pending_order", order_id="example")
        self.assertEqual(signature(call("get_order_details"), a, b),
                         signature(call("modify_user_address", parts=[2, 1], user_id="demo"), b))
        self.assertNotEqual(signature(a, b), signature(b, a))
        self.assertNotEqual(signature(a), signature(call("modify_user_address", user_id="demo", parts=["2", 1])))
        self.assertNotEqual(signature(a), signature(call("modify_user_address", user_id="demo", parts=[1, 2])))
        self.assertIsNone(signature(call("get_order_details")))
        handoff = lambda summary: call("transfer_to_human_agents", summary=summary)
        self.assertEqual(signature(handoff("example one")), signature(handoff("example two")))
        self.assertNotEqual(signature(handoff("example")), signature())

    def test_corroboration_keeps_incomplete_incumbent_until_both_peers_agree(self):
        candidates = [{}, {"x": 1}, {"x": "", "y": "b"}, {"x": 2, "y": "c"}, {"x": "2", "y": "C "}]
        def key(r):
            if "x" in r and "y" in r:
                return tuple(str(r[k]).strip().lower() for k in ("x", "y"))
        for rows in product(candidates, repeat=3):
            seen = []
            def reader(i):
                seen.append(i)
                return rows[i]
            result = read_record(["x", "y"], [lambda i=i: reader(i) for i in range(3)], policy="corroborated")
            a, b, c = map(key, rows)
            selected = 1 if b is not None and b == c and a != b else 0
            self.assertEqual(result["record"], rows[selected])
            self.assertEqual(result["sources"], dict.fromkeys(rows[selected], selected))
            self.assertEqual(seen, [0, 1] if a is not None and a == b else [0, 1, 2])
            self.assertEqual(result["calls"], len(seen))
