import unittest

from source_maps import join_shards


class SourceMapTests(unittest.TestCase):
    def test_preserves_independent_source_ids_and_discards_nulls(self):
        self.assertEqual(
            join_shards(
                [
                    ({"A": "North Lake."}, '{"A":"North Lake"}'),
                    ({"B": "South.", "C": "Rain."}, '{"C":null,"B":"South"}'),
                ]
            ),
            {"A": "North Lake", "B": "South"},
        )

    def test_rejects_entire_join_for_wrong_scope_overlap_or_uncopied_name(self):
        first = ({"A": "North."}, '{"A":"North"}')
        for other in [
            ({"A": "North."}, "{}"),
            ({"B": "South."}, '{"A":null}'),
            ({"B": "South."}, '{"B":"East"}'),
            ({"B": "South."}, '{"B":"South","B":null}'),
            ({"B": "South."}, "[]"),
            ({"B": "South."}, '{"B":""}'),
        ]:
            self.assertIsNone(join_shards([first, other]))
