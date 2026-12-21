from itertools import product

from r1_opportunity import DIRECT, MIXTRAL, REFEREE, batches, confirmation


def test_confirmations_schedule_only_consulted_answers():
    for d, r, w in product((None, "A", "B", "C"), repeat=3):
        rows = confirmation(d, r, w)
        expected = r if r is not None and r == w else d
        standard, early = rows["confirmed"], rows["witness_first"]
        assert standard["answer"] == early["answer"] == expected
        consult = d is None or r is not None and r != d
        assert standard["used"] == (
            (DIRECT, REFEREE, MIXTRAL) if consult else (DIRECT, REFEREE)
        )
        assert early["used"] == (
            (DIRECT, MIXTRAL, REFEREE) if w not in (None, d) else (DIRECT, MIXTRAL)
        )
        fill = rows["fill_final_abstention"]
        assert fill["used"] == standard["used"]
        assert fill["answer"] == (w if expected is None else expected)
        if expected is None:
            assert MIXTRAL in standard["used"]


def test_quota_is_per_workload_and_independent_of_delivery_order():
    rows = [
        {
            "id": f"{task}-{i}",
            "task": task,
            "arms": {
                DIRECT: {
                    "answer": None if i == 2 else "A",
                    "multiple": i == 8,
                }
            },
        }
        for task in ("a", "b")
        for i in range(10)
    ]
    picks = batches(rows, DIRECT)
    assert picks == batches(list(reversed(rows)), DIRECT)
    assert picks["priority"] == {"a-2", "b-2", "a-8", "b-8"}
    assert picks["abstention"] == {"a-2", "b-2"}
    assert sum(q.startswith("a-") for q in picks["random"]) == 2
    assert len(picks["random"]) == 4
