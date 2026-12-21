import json
import unittest
from dataclasses import replace
from types import SimpleNamespace

from contextual_entity import parse, rank, request, variant
from local_receipts import key
from resolve_entity import decode, make_request, planned, run
from shortlist_confirmation import shortlist
from test_label_example import receipt
from test_retrieval_width import wide_example
from title_choice_transfer import audit, packet_for


class TitleChoiceTests(unittest.TestCase):
    def test_only_unique_exact_titles_can_add_a_choice(self):
        labels = {"C1": "a", "C2": "b", "C3": "c"}
        menu = {
            "C1": "C2",
            "C2": "Plain Title",
            "C3": {"title": "Plain Title", "description": "other"},
        }

        def choose(s):
            return parse(receipt(s), labels, candidates=menu)

        self.assertEqual(choose("C2"), "b")
        self.assertIsNone(choose("Plain Title"))
        menu["C2"] = "Original"
        self.assertEqual(choose("Plain Title"), "c")
        self.assertIsNone(parse(receipt("Plain Title"), labels))
        for bad in ("plain title", "Plain Title ", " Plain Title", "C4", ""):
            self.assertIsNone(choose(bad))
        menu["C1"] = "C4"
        self.assertIsNone(choose("C4"))
        for raw in (
            '{"choice":"Plain Title","extra":true}',
            '{"choice":"Plain Title","choice":"Original"}',
        ):
            self.assertIsNone(
                parse(receipt("C1") | {"answer": raw}, labels, candidates=menu)
            )
        self.assertIsNone(
            parse(receipt("Original") | {"stop": "length"}, labels, candidates=menu)
        )

    def test_schema_control_changes_only_format_and_uses_the_displayed_labels(self):
        stage = planned(packet_for(wide_example()), "qwen_neutral")[0]
        req, labels = planned(
            packet_for(wide_example()), "qwen_neutral", qwen_label_schema=True
        )[0]
        self.assertEqual(req | {"format": "json"}, stage[0])
        self.assertEqual(labels, stage[1])
        self.assertEqual(req["format"]["properties"]["choice"]["enum"], list(labels))
        self.assertEqual(req["format"]["required"], ["choice"])
        self.assertFalse(req["format"]["additionalProperties"])
        packet = packet_for(wide_example())
        packet["preferred"] = packet["candidates"][0]["id"]
        self.assertEqual(
            planned(packet, "qwen_quorum", qwen_label_schema=True)[1],
            planned(packet, "qwen_quorum")[1],
        )
        with self.assertRaisesRegex(ValueError, "Qwen-first"):
            planned(packet, "lead", qwen_label_schema=True)

    def test_benchmark_and_packet_quorum_decode_the_heavy_title(self):
        c = wide_example()
        sc = shortlist(c)
        top = rank(c, "semantic_pop")[0][0]
        chosen = next(u for u in sc.options if u != top)
        c = replace(c, gold=chosen)
        qreq, labels = request(sc, "qwen", True)
        qlabel = next(k for k, v in labels.items() if v == chosen)
        qreceipt = receipt(qlabel, "qwen") | {"key": key(variant(qreq, "neutral"))}
        packet = {**packet_for(c), "preferred": top}
        q, l = planned(packet, "qwen_quorum")
        name = next(
            item["title"] for item in packet["candidates"] if item["id"] == chosen
        )
        heavy = receipt(name) | {"key": key(l[0])}
        rows = [{"original": (qreq, labels), "neutral": q}]
        prior = [{("qwen", 8): (chosen, qreceipt), ("llama", 8): (None, heavy)}]
        report = audit([c], rows, [qreceipt], prior)["fusion_with_original_llama"]
        records = {key(q[0]): qreceipt, key(l[0]): heavy}
        journal = SimpleNamespace(done=records, ask=lambda req: records[key(req)])
        for flag, policy in ((False, "labels"), (True, "titles")):
            result = run((packet, "qwen_quorum"), journal, accept_exact_title=flag)
            self.assertEqual(result["candidate_id"], chosen if flag else None)
            self.assertEqual(report[policy]["quorum"]["correct"], int(flag))
            self.assertEqual(
                report[policy]["quorum"]["calls"], result["usage"]["calls"]
            )

    def test_prompt_size_applies_to_final_instruction(self):
        packet = packet_for(wide_example())
        original, _ = make_request(packet, "qwen", reverse=True)
        size = sum(len(m["content"].encode()) for m in original["messages"])
        packet["before"] += "x" * (7400 - size)
        self.assertEqual(len(make_request(packet, "qwen")), 2)
        with self.assertRaisesRegex(ValueError, "prompt size"):
            planned(packet, "qwen_neutral")

    def test_qwen_first_quorum_shortcuts_and_defers(self):
        packet = packet_for(wide_example())
        packet["preferred"] = packet["candidates"][0]["id"]
        stages = planned(packet, "qwen_quorum")
        q, l = stages
        qt = packet["candidates"][0]["title"]
        qr = receipt(qt, "qwen") | {"key": key(q[0])}

        def replay(first, second=None, enabled=True):
            entries = {key(q[0]): first}
            if second is not None:
                entries[key(l[0])] = second
            journal = SimpleNamespace(done=entries, ask=lambda req: entries[key(req)])
            return run((packet, "qwen_quorum"), journal, accept_exact_title=enabled)

        quick = replay(qr)
        self.assertEqual(
            (quick["candidate_id"], quick["usage"]["calls"]), (packet["preferred"], 1)
        )
        other = next(k for k, v in l[1].items() if v != packet["preferred"])
        lr = receipt(other) | {"key": key(l[0])}
        self.assertEqual(replay(qr, lr, False)["decision"], "defer")
        same_q = next(k for k, v in q[1].items() if v == l[1][other])
        qr = receipt(same_q, "qwen") | {"key": key(q[0])}
        confirmed = replay(qr, lr)
        self.assertEqual(
            (confirmed["candidate_id"], confirmed["usage"]["calls"]), (l[1][other], 2)
        )

    def test_qwen_entry_and_charged_escalation_use_the_same_decoder(self):
        packet = packet_for(wide_example())
        qreq, labels = planned(packet, "qwen_neutral")[0]
        self.assertNotIn('{"choice":"C1"}', qreq["messages"][0]["content"])
        title = json.loads(qreq["messages"][1]["content"])["candidates"]["C1"]
        answer = receipt(title, "qwen") | {"key": key(qreq)}
        j = SimpleNamespace(done={key(qreq): answer}, ask=lambda req: answer)
        self.assertIsNone(run((packet, "qwen_neutral"), j)["candidate_id"])
        result = run((packet, "qwen_neutral"), j, accept_exact_title=True)
        self.assertEqual(result["candidate_id"], labels["C1"])
        self.assertEqual(result["usage"]["calls"], 1)

        packet = {**packet, "preferred": packet["candidates"][0]["id"]}
        stages = planned(packet, "cross_titles")
        first, second = (stage[0] for stage in stages)
        title = packet["candidates"][0]["title"]
        entries = {
            key(first): receipt(title) | {"key": key(first)},
            key(second): receipt("C2", "qwen") | {"key": key(second)},
        }
        journal = SimpleNamespace(done=entries, ask=lambda req: entries[key(req)])
        self.assertEqual(run((packet, "cross_titles"), journal)["usage"]["calls"], 2)
        with self.assertRaisesRegex(ValueError, "unused escalation"):
            run((packet, "cross_titles"), journal, accept_exact_title=True)
        self.assertEqual(
            decode(entries[key(first)], stages[0], True), packet["preferred"]
        )
