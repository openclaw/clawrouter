import unittest

from production_patch import signature
from score import choose, ordered_draws


def edit(path, before, after):
    return (
        f"diff --git a/{path} b/{path}\nindex a12..b34 100644\n"
        f"--- a/{path}\n+++ b/{path}\n@@ -5 +5 @@ function\n-{before}\n+{after}\n"
    )


class ConsensusTests(unittest.TestCase):
    def test_code_equivalence_ignores_test_edits_and_git_object_names(self):
        patch = edit("astropy/model.py", "old", "new")
        tests = edit("astropy/tests/test_model.py", "True", "False")
        equivalent = patch.replace("a12..b34", "c56..d78").replace("@@ function", "@@ f")
        tracked = {"astropy/model.py", "astropy/tests/test_model.py"}
        expected = signature(patch, "astropy", tracked)
        self.assertTrue(expected)
        self.assertEqual(signature(tests + equivalent, "astropy", tracked), expected)
        self.assertNotEqual(signature(patch.replace("+new", "+    new"), "astropy", tracked), expected)
        self.assertNotEqual(signature(patch.replace("-5 +5", "-6 +6"), "astropy", tracked), expected)
        self.assertEqual(signature(patch, "astropy", set()), "")

    def test_abstains_on_unsupported_or_incomplete_input(self):
        patch = edit("sklearn/a.py", "old", "new")
        tracked = {"sklearn/a.py", "README.md", "sklearn/tests/test_a.py"}
        for other in ("", None, patch + patch, patch.replace("+++ b/", "+++ /dev/null"),
                      patch.replace("-5 +5", "-5,2 +5"), edit("README.md", "old", "new"),
                      edit("sklearn/tests/test_a.py", "old", "new")):
            with self.subTest(patch=other):
                self.assertEqual(signature(other, "sklearn", tracked), "")

    def test_draws_and_observable_choice(self):
        for pool, size in [("D", 10), ("DDD", 720), ("DDS", 900), ("DSS", 900)]:
            draws = list(ordered_draws(pool))
            self.assertEqual(len(draws), size)
            self.assertTrue(all(len(set(draw)) == len(pool) for draw in draws))
        self.assertEqual(choose("a", "a", "b"), (0, 2))
        self.assertEqual(choose("a", "b", "b"), (1, 3))
        self.assertEqual(choose("", "b", "b"), (1, 3))
        self.assertEqual(choose("a", "", ""), (0, 3))
        self.assertEqual(choose("", "", ""), (0, 3))


if __name__ == "__main__":
    unittest.main()
