import unittest
from decimal import Decimal
from io import BytesIO
from zipfile import ZipFile

from audit import flags
from boundary import snapshot, sql_snapshots
from report import matrix
from workbook import EMPTY, Cell, Workbook, targets


class WorkbookTests(unittest.TestCase):
    def test_ranges(self):
        names = ["Main", "One's Sheet"]
        self.assertEqual(
            targets("B1:B2, 'One''s Sheet!\u0024A\u00241", names, names),
            [("Main", "B1"), ("Main", "B2"), ("One's Sheet", "A1")],
        )
        with self.assertRaisesRegex(ValueError, "ambiguous_default_sheet"):
            targets("A1", names, names[::-1])
        with self.assertRaisesRegex(ValueError, "over_range_limit"):
            targets("A1:B3", names, names, 5)
        with self.assertRaisesRegex(ValueError, "unsupported_range"):
            targets("XFE1", names, names)

    def test_observable_errors(self):
        err = Cell("e", "#N/A", "NA()")
        pairs = [
            (err, err),
            (EMPTY, Cell("text", "#N/A")),
            (EMPTY, Cell("n", None, "A1")),
        ]
        self.assertEqual(
            flags(pairs),
            {
                "new_error": 0,
                "any_error": 1,
                "empty_target": False,
                "unchanged_target": False,
                "uncached_formula": 1,
            },
        )
        self.assertEqual(flags([(EMPTY, err)])["new_error"], 1)

    def test_text_and_empty_caches(self):
        data = BytesIO()
        ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        with ZipFile(data, "w") as z:
            z.writestr(
                "xl/workbook.xml",
                f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets><sheet name="One" r:id="s"/></sheets></workbook>',
            )
            z.writestr(
                "xl/_rels/workbook.xml.rels",
                f'<Relationships><Relationship Id="s" Target="worksheets/s.xml"/><Relationship Id="t" Type="{rel}/sharedStrings" Target="/xl/sharedStrings.xml"/></Relationships>',
            )
            z.writestr(
                "xl/sharedStrings.xml",
                f'<sst xmlns="{ns}"><si><r><t>#N</t></r><r><t>/A</t></r></si></sst>',
            )
            z.writestr(
                "xl/worksheets/s.xml",
                f'<worksheet xmlns="{ns}"><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="e"><v>#N/A</v></c><c r="C1"><f>A2</f><v/></c></row></sheetData></worksheet>',
            )
        w = Workbook(data.getvalue())
        try:
            self.assertEqual(w.cell("One", "A1"), Cell("text", "#N/A"))
            self.assertEqual(w.cell("One", "B1"), Cell("e", "#N/A"))
            self.assertTrue(w.cell("One", "C1").blank)
            self.assertEqual(w.cell("One", "C1").formula, "A2")
        finally:
            w.close()

    def test_same_day_termination(self):
        dates = [(Decimal(45000), Decimal(45005)), (Decimal(45004), None)]
        days = [Decimal(i) for i in range(45004, 45007)]
        expected = [(2, 2), (2, 1), (1, 1)]
        self.assertEqual(
            [(snapshot(dates, d, True), snapshot(dates, d, False)) for d in days],
            expected,
        )
        self.assertEqual(sql_snapshots(dates, days), expected)

    def test_detection_matrix(self):
        rows = [{"id": str(i), "flag": i % 2} for i in range(4)]
        self.assertEqual(
            matrix(rows, {"1", "2"}, lambda r: r["flag"]),
            {"tp": 1, "fp": 1, "fn": 1, "tn": 1},
        )


if __name__ == "__main__":
    unittest.main()
