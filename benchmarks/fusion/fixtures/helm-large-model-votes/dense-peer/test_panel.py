import unittest

from panel import DEV, archive, cohorts


class ArchivedPanel(unittest.TestCase):
    @staticmethod
    def row(key, gold, gpt, claude, third):
        return {"id": key, "subject": DEV[0], "question": key, "options": ["one", "two", "three", "four"],
                "gold": [gold], "answers": {"gpt": gpt, "claude": claude, "llama": third,
                                            "medium": third, "small": third}}

    def test_three_way_split_and_agreement(self):
        rows = [self.row("rescued", "C", "A", "B", "C"), self.row("harmed", "A", "A", "B", "C"),
                self.row("shared-error", "B", "C", "C", "B"), self.row("missing", "A", "A", "B", None)]
        summary = archive(rows)
        self.assertEqual(summary["llama_gpt_rescues"], 1)
        self.assertEqual(summary["llama_gpt_harms"], 1)
        self.assertEqual(summary["llama_correct_on_wrong_agreements"], 1)
        self.assertEqual(summary["llama_gpt_open"], 2)
        self.assertEqual(summary["llama_gpt_vote"], 2)

    def test_all_duplicate_copies_are_excluded(self):
        dup = self.row("same", "C", "A", "B", "C")
        keep = self.row("different", "A", "A", "B", "C")
        eligible, selected = cohorts([dup, dup | {"subject": DEV[1]}, keep])
        self.assertEqual(eligible, [keep])
        self.assertEqual(selected, [keep])


if __name__ == "__main__":
    unittest.main()
