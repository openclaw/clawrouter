import json
import subprocess
import unittest
from unittest.mock import patch

from grade_repairs import decisions, matches
from library import HERE, definition, observed, replace
from trace_runtime import trace_call


class LibraryTest(unittest.TestCase):
    def test_only_the_named_definition_changes(self):
        source = "class TextWrapper:\n    def _handle_long_word(self):\n        return 1\n\n    marker = 7\n"
        proposed = "def _handle_long_word(self):\n    return 2\n"
        updated = replace(source, "textwrap", proposed)
        self.assertEqual(definition(updated, "textwrap"), proposed)
        self.assertTrue(updated.endswith("\n    marker = 7\n"))
        for bad in (
            None,
            proposed + "x = 1\n",
            "@other\n" + proposed,
            proposed.replace("_handle_long_word", "other"),
            "def (",
        ):
            self.assertIsNone(replace(source, "textwrap", bad))

    def test_trace_keeps_actual_return_and_named_types(self):
        from collections import namedtuple

        match = namedtuple("Match", "size")

        def target(value):
            return value

        def caller(pair):
            return [
                target([element])[0].size
                if isinstance(element, match)
                else target([element])[0][0]
                for element in pair
            ]

        evidence = trace_call(target, [], caller, [match(3), (4,)])
        self.assertEqual(evidence["outcome"], [3, 4])
        self.assertEqual(
            [r[-1] for r in evidence["head"] if r[0] == "return"],
            ["list[1](Match)", "list[1](tuple)"],
        )

    def test_per_case_results_preserve_order_across_batches(self):
        def fake_execute(_method, _code, cases):
            self.assertLessEqual(len(cases), 48)
            return [{"value": c[0]} for c in cases]

        with patch("library.execute", fake_execute):
            self.assertEqual(
                observed("", "textwrap", list(range(121))),
                [{"value": i} for i in range(121)],
            )
        self.assertEqual(matches([{"value": True}], [{"value": 1}]), [False])

    def test_check_diagnostics_alone_do_not_count_as_a_changed_decision(self):
        replay = {
            "selected": "first",
            "calls": ["first"],
            "steps": [{"accepted": True, "checkChanges": {"gained": ["public-0"]}}],
        }
        extended = {
            **replay,
            "steps": [
                {"accepted": True, "checkChanges": {"gained": ["public-0", "contract"]}}
            ],
        }
        self.assertEqual(decisions(replay), decisions(extended))
        self.assertNotEqual(
            decisions(replay), decisions({**extended, "calls": ["first", "second"]})
        )

    def test_policy_stops_on_public_success_and_keeps_parent_on_regression(self):
        def row(a, b):
            return {"available": True, "checks": {"a": a, "b": b}}

        rows = {
            "parent": row(False, True),
            "first/llama": row(True, False),
            "first/qwen": row(True, True),
        }
        for view in ("repeat", "trace"):
            rows[view + "/llama"] = row(True, False)
            rows[view + "/qwen"] = row(True, True)
        result = subprocess.run(
            ["node", HERE / "select.mjs"],
            check=True,
            text=True,
            capture_output=True,
            input=json.dumps({"sample": rows}),
        )
        policies = json.loads(result.stdout)["sample"]
        self.assertEqual(len(policies), 10)
        self.assertEqual(policies["qwen/trace/llama"]["calls"], ["first/qwen"])
        for view in ("repeat", "trace"):
            self.assertEqual(policies["llama/" + view + "/llama"]["selected"], "parent")
            mixed = policies["llama/" + view + "/qwen"]
            self.assertEqual(mixed["selected"], view + "/qwen")
            self.assertEqual(
                mixed["steps"][0]["checkChanges"], {"gained": ["a"], "lost": ["b"]}
            )


if __name__ == "__main__":
    unittest.main()
