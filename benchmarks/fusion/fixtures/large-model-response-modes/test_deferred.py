import unittest

from deferred import MIXTRAL, PALMYRA, REFEREE, REVISION, clean_hellaswag, splice


class DeferredViews(unittest.TestCase):
    def test_upstream_markers_preserve_choice_order_and_text(self):
        self.assertEqual(
            clean_hellaswag("  Well [title] Done [meta] today  "), "Well. Done today"
        )

    def test_concordant_direct_views_never_read_an_upgrade(self):
        direct = {"answer": "A", "used": (MIXTRAL, PALMYRA)}
        self.assertEqual(splice(direct, {}), direct)

    def test_disagreement_buys_one_revision_and_only_its_required_referee(self):
        direct = {"answer": "B", "used": (MIXTRAL, PALMYRA, REFEREE)}
        for tail in ((), (REFEREE,)):
            revised = {"answer": "C", "used": (MIXTRAL, REVISION, *tail)}
            self.assertEqual(
                splice(direct, revised),
                {"answer": "C", "used": (MIXTRAL, PALMYRA, REVISION, *tail)},
            )
