import unittest

from checked_repair import ask_messages
from repair_report import ARMS, summarize


class CheckedRepairTest(unittest.TestCase):
    def test_treatment_inputs_are_isolated(self):
        base = [
            {"role": "system", "content": "instruction"},
            {"role": "user", "content": "task"},
        ]
        sample = {
            "id": 13,
            "input": "unique-input",
            "expected": "unique-expected",
            "actual": "unique-actual",
            "held": "never-forward",
        }
        for arm, includes in (
            ("draft", {"unique-parent"}),
            ("example", {"unique-input", "unique-expected"}),
            (
                "repair",
                {"unique-input", "unique-expected", "unique-actual", "unique-parent"},
            ),
        ):
            messages = ask_messages(base, arm, "unique-parent", sample)
            self.assertEqual([v["role"] for v in messages], ["system", "user"])
            for token in (
                "unique-parent",
                "unique-actual",
                "unique-expected",
                "unique-input",
                "never-forward",
            ):
                self.assertEqual(token in messages[1]["content"], token in includes)
        self.assertEqual(base[1]["content"], "task")

    def test_third_call_only_follows_failed_repair_and_all_attempts_cost(self):
        def cell(passed, held, elapsed, available=True):
            return {
                "available": available,
                "public": passed,
                "held": [held],
                "full": passed and held,
                "prompt_tokens": 4,
                "output_tokens": 1,
                "elapsed_ns": elapsed,
            }

        def task(ident, anchor, repair):
            peers = {k: cell(False, False, 3) for k in ARMS}
            peers.update(
                repair=repair,
                blindLlama=cell(True, True, 11),
                blindQwen=cell(False, False, 5),
            )
            return {"id": ident, "anchor": anchor, "peers": peers}

        rows = [
            task(1, cell(False, False, 2), cell(True, True, 3)),
            task(2, cell(False, False, 2), cell(False, False, 7, False)),
            task(3, cell(True, False, 2), None),
        ]
        observed = summarize(rows)
        mixed = observed["repairThenLlama"]
        self.assertEqual(
            (mixed["held"], mixed["calls"], mixed["elapsed_ns"]), (2, 6, 27)
        )
        self.assertEqual(
            mixed["legCounts"], {"anchor": 3, "repair": 2, "blindLlama": 1}
        )
        self.assertEqual(observed["repairThenQwen"]["held"], 1)
        # Held labels may change the score but cannot trigger additional calls.
        rows[0]["anchor"]["held"] = [True]
        self.assertEqual(
            summarize(rows)["repairThenLlama"]["legCounts"], mixed["legCounts"]
        )


if __name__ == "__main__":
    unittest.main()
