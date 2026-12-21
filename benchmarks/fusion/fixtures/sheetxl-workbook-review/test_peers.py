import unittest
from decimal import Decimal

from peers import cell_value, select
from workbook import EMPTY, Cell


class WorkbookPeerTests(unittest.TestCase):
    def test_value_kinds(self):
        self.assertEqual(
            cell_value(Cell("n", Decimal("1.000"))), cell_value(Cell("n", Decimal("1")))
        )
        self.assertNotEqual(
            cell_value(Cell("text", "1")), cell_value(Cell("n", Decimal("1")))
        )
        self.assertNotEqual(
            cell_value(Cell("text", "#N/A")), cell_value(Cell("e", "#N/A"))
        )
        self.assertNotEqual(
            cell_value(Cell("b", "1")), cell_value(Cell("n", Decimal("1")))
        )
        self.assertEqual(cell_value(Cell("text", "", "formula")), cell_value(EMPTY))

    def test_requires_two_peers_to_match_the_entire_range(self):
        self.assertEqual(
            select({"sheetxl": [1, 2], "grid": [2, 2], "leni": [2, 2]}), "grid"
        )
        self.assertEqual(
            select({"sheetxl": [1, 2], "grid": [2, 2], "leni": [2, 3]}), "sheetxl"
        )
        self.assertEqual(
            select({"sheetxl": [1, 2], "grid": [1, 2], "leni": [1, 2]}), "sheetxl"
        )
