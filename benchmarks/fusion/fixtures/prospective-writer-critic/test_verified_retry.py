import unittest

from verified_retry import select


class RetryTest(unittest.TestCase):
    def test_superset_requirement(self):
        self.assertEqual(
            select([True, False, False], [False, True, True], [True, False, False]),
            ("parent", True),
        )
        self.assertEqual(
            select([True, False, False], [True, True, False], [True, False, True]),
            ("first", True),
        )
        self.assertEqual(
            select([True, False, False], None, [True, True, True]), ("second", True)
        )

    def test_early_exit_and_mismatched_panels(self):
        self.assertEqual(select([True, False], [True, True], [False]), ("first", False))
        with self.assertRaises(ValueError):
            select([True, False], [True])
