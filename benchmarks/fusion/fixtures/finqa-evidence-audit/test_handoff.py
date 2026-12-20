import copy
import unittest

from handoff import (DIRECT, DRAFT, LOCATE, MODELS, OPTIONS, SELECTORS, check_request, encoded,
                     grade, lexical_ids, location_metrics, resolve, sha, views)

QUESTION = "What is the 2021 revenue?"
ROW = {"pre_text": ["Amounts in millions."], "post_text": ["A shorter reporting year."],
       "table": [["year", "2020", "2021"], ["revenue", "36", "45"]],
       "qa": {"question": QUESTION, "exe_ans": 45, "gold_inds": {"table_1": "revenue"}}}


def receipt(size, prompt, text, **fields):
    user = encoded({"question": QUESTION, "filing": text}).decode()
    wire = {"model": MODELS[size][0], "format": "json", "stream": False, "options": OPTIONS,
            "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": user}]}
    return dict(request=sha(encoded(wire)), reason="stop", input=101, output=5, **fields)


class EvidenceHandoffTest(unittest.TestCase):
    def test_binding_preserves_cell_header_and_text_order(self):
        full, spans = views(ROW)
        self.assertEqual(resolve(["T1C2", "P1"], full["addressed"], spans),
                         'T1C2: row "revenue", column "2021": 45\nP1: Amounts in millions.')
        self.assertEqual(spans["P2"], "A shorter reporting year.")
        self.assertEqual(resolve(None, full["addressed"], spans), full["addressed"])
        for ids in ([], ["P1", "P1"], ["T1C9"], ["P1"] * 9):
            with self.assertRaises(ValueError):
                resolve(ids, full["addressed"], spans)
        self.assertEqual(lexical_ids("revenue", {"P2": "revenue", "P1": "revenue"}), ["P2", "P1"])
        self.assertEqual(lexical_ids("unknown", spans), [])

    def test_annotated_row_overlap_reports_label_only_matches(self):
        metrics = location_metrics({"table_1", "table_3"}, ["T1C0", "T3C0", "T3C2"], False)
        self.assertEqual(metrics["all_locations_touched"], 1)
        self.assertEqual(metrics["annotated_rows_only_column_zero"], 1)
        self.assertEqual(metrics["all_touched_but_wrong"], 1)

    def test_replay_counts_reused_requests_once_and_checks_the_actual_input(self):
        full, spans = views(ROW)
        legs = {arm: receipt(size, DRAFT, full[view], expression="45")
                for arm, (size, view) in DIRECT.items()}
        for arm, size in SELECTORS.items():
            legs[arm + "_selector"] = receipt(size, LOCATE, full["addressed"], ids=None)
            legs[arm] = dict(legs["addressed"])
        text = resolve(lexical_ids(QUESTION, spans), full["addressed"], spans)
        legs["lexical"] = receipt("large", DRAFT, text, expression=None)
        items = [{"id": "sample", "legs": legs}]
        report = grade({"sample": ROW}, items)
        self.assertEqual(report["unique_requests"], 7)
        self.assertEqual(report["usage"]["peer"]["calls"], 2)
        self.assertEqual(report["usage_by_model"]["peer"]["large"]["calls"], 1)
        self.assertEqual(report["usage_by_model"]["peer"]["peer"]["input"], 101)
        self.assertEqual(report["peer_vs"]["lexical"]["wins"], 1)
        self.assertEqual(report["evidence"]["peer"]["fallbacks"], 1)
        changed = copy.deepcopy(ROW)
        changed["table"][1][2] = "54"
        with self.assertRaisesRegex(ValueError, "request"):
            grade({"sample": changed}, items)
        with self.assertRaisesRegex(ValueError, "token"):
            check_request(dict(legs["raw"], input=-1), "large", DRAFT, QUESTION, full["raw"])


if __name__ == "__main__":
    unittest.main()
