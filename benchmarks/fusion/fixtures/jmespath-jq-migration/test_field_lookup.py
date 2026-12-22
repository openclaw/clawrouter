"""Exercise syntax qualification and short-circuit behavior through migrate()."""

import json
import unittest
from unittest.mock import Mock, patch

import jmespath

from field_lookup import field_filter, field_path
from migrate import migrate


class FieldLookupTests(unittest.TestCase):
    def test_path_uses_parsed_field_names(self):
        names = ["a.b", 'é"\\key']
        expr = ".".join(map(json.dumps, names))
        tree = jmespath.compile(expr).parsed
        self.assertEqual(field_path(tree), names)
        for name in names:
            self.assertIn(".[" + json.dumps(name) + "]", field_filter(tree))
        for exp in ("a[0]", "a[].b", "a|b", "length(a)", "@", "a || b", "a.*"):
            self.assertIsNone(field_filter(jmespath.compile(exp).parsed), exp)

    def test_qualified_lookup_returns_before_model_or_compiler(self):
        with patch("migrate.emit_filters") as emit, patch("migrate.execute") as run:
            run.return_value = [
                [{"status": "ok", "value": False}, {"status": "ok", "value": None}]
            ]
            fallback = Mock()
            result = migrate(
                None,
                "a.b",
                [{"a": {"b": False}}, {"a": 7}],
                [],
                lookup_first=True,
                fallback=fallback,
            )
            self.assertEqual(result, field_filter(jmespath.compile("a.b").parsed))
            emit.assert_not_called()
            fallback.assert_not_called()

    def test_failed_check_and_unsupported_syntax_reach_normal_pool(self):
        for exp, count in (("a", 2), ("a[0]", 1)):
            with (
                patch("migrate.emit_filters", return_value=[["answer"]]) as emit,
                patch("migrate.execute") as run,
            ):
                good = [[{"status": "ok", "value": None}]]
                run.side_effect = (
                    [[[{"status": "ok", "value": 0}]]] if count == 2 else []
                ) + [good]
                self.assertEqual(
                    migrate(None, exp, [{}], ["compiler"], lookup_first=True), "answer"
                )
                self.assertEqual(run.call_count, count)
                emit.assert_called_once()


if __name__ == "__main__":
    unittest.main()
