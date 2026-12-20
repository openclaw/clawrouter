import json
import unittest

from literal_lookup import lookup, run_lookup
from replay_lookup import observations, score

CONTEXT = {"title": "League results", "table": [["Club", "Goals"], ["Blue FC", "1,040"], ["Green FC", "0"]],
           "question": "How many goals did Blue FC score?"}


def reply(model, value):
    return {"done": True, "done_reason": "stop", "model": model,
            "message": {"role": "assistant", "content": json.dumps({"answer": value})}}


class LookupTest(unittest.TestCase):
    def test_source_only_proposal_reports_the_cell(self):
        result = run_lookup(CONTEXT, invoke=lambda _: self.fail("unexpected model call"))
        self.assertEqual((result["status"], result["answer"], result["calls"]), ("proposed", 1040, 0))
        self.assertEqual((result["evidence"]["rows"], result["evidence"]["column"]), ([1], 2))
        zero = {**CONTEXT, "question": "How many goals did Green FC score?"}
        self.assertEqual(run_lookup(zero)["answer"], 0)

    def test_only_one_blind_confirmation_is_dispatched(self):
        seen = []
        def confirm(body):
            seen.append(body)
            prompt = json.loads(body["messages"][1]["content"])
            self.assertEqual(set(prompt), {"question", "rows", "columns", "table_title"})
            self.assertEqual(prompt["rows"][0], [1, ["Blue FC", "1,040"]])
            return reply(body["model"], 1040)
        result = run_lookup(CONTEXT, "large", invoke=confirm)
        self.assertEqual(len(seen), 1)
        self.assertEqual((result["status"], result["answer"]), ("accepted", 1040))

    def test_confirmation_checks_integer_and_provider_terminal_state(self):
        for response in [reply("large", "1040"), reply("large", True), reply("large", 1039),
                         reply("other", 1040), {**reply("large", 1040), "done_reason": "length"}]:
            result = run_lookup(CONTEXT, "large", invoke=lambda _: response)
            self.assertEqual((result["status"], result["answer"], result["calls"]), ("abstained", None, 1))

    def test_ambiguity_aggregate_and_additional_number_skip_inference(self):
        for q in ("What goals did FC score?", "What goals did Blue FC or Green FC score?",
                  "What goals did Blue FC score in 2019?", "What total goals did Blue FC score?",
                  "What goals did Darkblue FC score?"):
            result = run_lookup({**CONTEXT, "question": q}, "large", invoke=lambda _: self.fail("unexpected call"))
            self.assertEqual((result["status"], result["calls"]), ("abstained", 0))
        self.assertIsNone(lookup([*CONTEXT["table"], ["Blue FC", "9"]], CONTEXT["question"]))
        self.assertIsNone(lookup([["Club", "Goals", "Points"], ["Blue FC", "3", "4"]],
                                 "What goals / points did Blue FC get?"))

    def test_preserves_numbers_in_a_literal_name(self):
        table = [["Club", "Points"], ["Athletic 1901", "20"]]
        self.assertEqual(lookup(table, "What points did Athletic 1901 get?")["value"], 20)

    def test_header_cannot_supply_its_own_row_name(self):
        table = [["Type", "Team Score"], ["Team", "1"], ["Other", "2"]]
        self.assertIsNone(lookup(table, "What was the Team Score?"))
        self.assertIsNone(lookup(table, "Show the Team Score (Team Score)"))
        self.assertEqual(lookup(table, "What was the Team Score for Team?")["value"], 1)
        self.assertEqual(lookup(table, "What was the Team Score for Other?")["value"], 2)
        laps = [["Time/retired", "Laps"], ["+8 laps", "72"]]
        self.assertEqual(lookup(laps, "Tell me the laps for time/retired of +8 laps")["value"], 72)

    def test_frozen_label_includes_nonnumeric_questions(self):
        all_rows = observations()
        rows = [r for r in all_rows if r["split"] == "test"]
        self.assertEqual(len(rows), 48)
        self.assertEqual(sum(r["reference"] is None for r in rows), 2)
        s = score(rows)
        self.assertEqual(s["source"], {"correct": 41, "wrong": 7, "abstained": 0})
        self.assertEqual(s["source+large"], {"correct": 38, "wrong": 5, "abstained": 5})
        confirmation = [r for r in all_rows if r["split"] == "dev"]
        self.assertEqual(len(confirmation), 33)
        self.assertEqual(score(confirmation)["source+large"], {"correct": 30, "wrong": 3, "abstained": 0})
