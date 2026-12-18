import unittest
from compare_prompt import compare, END, START


def trajectory(*sections):
    return {
        "events": [
            {
                "messages": [
                    {
                        "role": "user",
                        "content": START + s + END + "scaffold instructions",
                    }
                    for s in sections
                ]
            }
        ]
    }


class PromptTests(unittest.TestCase):
    def test_preserves_significant_internal_whitespace(self):
        self.assertEqual(
            compare(trajectory("one  two"), "one two")["status"], "different"
        )
        self.assertEqual(
            compare(trajectory("one\r\ntwo"), "one\ntwo")["status"], "exact"
        )

    def test_only_classifies_a_whole_line_prefix(self):
        self.assertEqual(
            compare(trajectory("abc"), "abc\n\ndef")["status"], "archive-prefix"
        )
        self.assertEqual(
            compare(trajectory("abc\ndef"), "abc")["status"], "published-prefix"
        )
        self.assertEqual(compare(trajectory("ab"), "abc")["status"], "different")

    def test_ambiguous_or_missing_section(self):
        self.assertEqual(compare(trajectory("a", "b"), "a")["status"], "unavailable")
        self.assertEqual(compare({"events": []}, "a")["status"], "unavailable")
        self.assertEqual(compare(trajectory(""), "a")["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
