import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from category_evidence import card_packet, category_match, fetch_batch
from category_handoff import evaluate, evaluate_overlay, readings
from local_receipts import key


class CategoryHandoffTests(unittest.TestCase):
    def test_cards_keep_order_and_rank_distinct_context_before_shared_labels(self):
        packet = {
            "before": "She played the violin",
            "after": "",
            "mention": "Meridian",
            "candidates": [
                {"id": "a", "title": "A"},
                {"id": "b", "title": "B"},
                {"id": "c", "title": "C"},
            ],
        }
        pages = {
            "A": {
                "categories": [
                    "Violin players",
                    "Violin stubs",
                    "A shared category",
                    "Baroque composers",
                    "A specific category",
                ]
            },
            "B": {"categories": ["A shared category"]},
            "C": None,
        }
        for strict, expected in [
            (False, "Violin players; Violin stubs; A specific category"),
            (True, "Violin players; A specific category; Baroque composers"),
        ]:
            result = card_packet(packet, pages, omit_stubs=strict)
            self.assertEqual([c["id"] for c in result["candidates"]], ["a", "b", "c"])
            self.assertEqual(
                [c["description"] for c in result["candidates"]],
                [expected, "A shared category", ""],
            )
        self.assertNotIn("description", packet["candidates"][0])

    def test_category_baseline_counts_distinctive_terms_and_breaks_ties_by_rank(self):
        p = {
            "before": "jazz jazz drummer",
            "after": "",
            "candidates": [
                {"id": "a", "description": "jazz musicians"},
                {"id": "b", "description": "jazz drummer"},
            ],
        }
        self.assertEqual(category_match(p, ["extra", "a", "b"]), "b")
        self.assertEqual(category_match({**p, "before": "jazz"}, ["b", "a"]), "b")

    def test_overlay_pins_original_before_first_read_and_rejects_changed_sources(self):
        with (
            TemporaryDirectory() as d,
            patch("category_handoff.evaluate", return_value=1) as score,
        ):
            path = Path(d) / "overlay.original.sha256"
            j = SimpleNamespace(live=True, done={})

            def run(pin):
                return evaluate_overlay(None, j, prior={}, source_pin=pin, binding=path)

            self.assertEqual(run("a" * 64), 1)
            self.assertEqual(path.read_text().strip(), "a" * 64)
            j.live = False
            with self.assertRaisesRegex(ValueError, "another original"):
                run("b" * 64)
            self.assertEqual(run("a" * 64), 1)
            path.unlink()
            with self.assertRaisesRegex(ValueError, "missing"):
                run("a" * 64)
            j.live = True
            j.done = {"k": {}}
            with self.assertRaisesRegex(ValueError, "missing"):
                run("a" * 64)
            self.assertEqual(score.call_count, 2)

    def test_metadata_ignores_redirects_and_normalizations_across_pages(self):
        page = {"title": "A", "pageid": 1, "ns": 0, "lastrevid": 3}
        first = {
            "query": {
                "pages": [
                    {**page, "categories": [{"title": "Category:A type"}]},
                    {**page, "title": "B", "redirect": True},
                    {**page, "title": "C", "missing": True},
                    {**page, "title": "Normalized"},
                ]
            },
            "continue": {"clcontinue": "next"},
        }
        second = {
            "query": {
                "pages": [
                    {
                        **page,
                        "categories": [
                            {"title": "Category:B type"},
                            {"title": "Category:Wikipedia articles"},
                        ],
                    }
                ]
            }
        }
        responses = []
        for data in (first, second):
            response = MagicMock()
            response.__enter__.return_value.read.return_value = json.dumps(
                data
            ).encode()
            responses.append(response)
        with patch(
            "category_evidence.urllib.request.urlopen", side_effect=responses
        ) as open_url:
            self.assertEqual(
                fetch_batch(["A", "B", "C", "normalized"]),
                {"A": {"page": 1, "revision": 3, "categories": ["A type", "B type"]}},
            )
        self.assertIn("clcontinue=next", open_url.call_args.args[0].full_url)

    def test_challengers_share_schema_and_cutover_does_not_duplicate_paid_reads(self):
        p = {
            "before": "from",
            "mention": "Place",
            "after": "was a band",
            "preferred": "a",
            "candidates": [
                {"id": "a", "title": "Island"},
                {"id": "b", "title": "Band"},
            ],
        }
        c = {**p, "candidates": [{**v, "description": "type"} for v in p["candidates"]]}
        stages = readings(p, c)
        for arm in ("llama_categories", "qwen_categories"):
            req, labels = stages[arm]
            self.assertEqual(stages["llama_blank"][1], labels)
            self.assertEqual(
                req["messages"][0], stages["llama_blank"][0]["messages"][0]
            )

        k = key(stages["llama_categories"][0])
        with self.assertRaisesRegex(ValueError, "previously measured"):
            journal = SimpleNamespace(done={k: {}})
            evaluate(([(None, "a", stages, "a")], {}), journal, prior={k: {}})


if __name__ == "__main__":
    unittest.main()
