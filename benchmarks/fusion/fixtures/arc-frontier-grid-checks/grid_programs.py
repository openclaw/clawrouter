"""Infer complete test grids from a bounded class of demonstrated transformations."""

from collections import Counter

from replay import shape


def grid(rows):
    return tuple(tuple(row) for row in rows)


def crop(board, mode):
    if mode == "all":
        return board
    background = 0
    if mode == "modal":
        counts = Counter(v for row in board for v in row).most_common(2)
        if len(counts) > 1 and counts[0][1] == counts[1][1]:
            return None
        background = counts[0][0]
    cells = [
        (i, j)
        for i, row in enumerate(board)
        for j, v in enumerate(row)
        if v != background
    ]
    if not cells:
        return None
    rr, cc = zip(*cells, strict=True)
    return tuple(row[min(cc) : max(cc) + 1] for row in board[min(rr) : max(rr) + 1])


def orientations(board):
    for base in (board, tuple(row[::-1] for row in board)):
        turn = base
        for _ in range(4):
            yield turn
            turn = tuple(zip(*turn[::-1], strict=True))


def expand(board, h, w, tile):
    if h == w == 1:
        return board
    if tile:
        return tuple(row * w for row in board) * h
    return tuple(
        tuple(v for v in row for _ in range(w)) for row in board for _ in range(h)
    )


def predict_colors(demos, outputs, queries):
    if demos == outputs:
        yield tuple(queries)
    table = {}
    support = Counter()
    for demo, target in zip(demos, outputs, strict=True):
        seen = set()
        for row, out in zip(demo, target, strict=True):
            for a, b in zip(row, out, strict=True):
                if table.setdefault(a, b) != b:
                    return
                seen.add(a)
        support.update(seen)
    if min(support.values()) < 2:
        return
    if any(v not in table for board in queries for row in board for v in row):
        return
    yield tuple(
        tuple(tuple(table[v] for v in row) for row in board) for board in queries
    )


def hypotheses(examples, test_inputs):
    if len(examples) < 2 or not test_inputs:
        return set()
    sources = [s["input"] for s in examples] + list(test_inputs)
    targets = [s["output"] for s in examples]
    if not all(shape(b) for b in sources + targets):
        raise ValueError("malformed puzzle grid")
    boards = [grid(b) for b in sources]
    outputs = [grid(b) for b in targets]
    n = len(outputs)
    predictions = set()
    seen = set()
    for mode in ("all", "zero", "modal"):
        cropped = [crop(board, mode) for board in boards]
        if None in cropped:
            continue
        for layout in zip(*(orientations(board) for board in cropped), strict=True):
            if layout in seen:
                continue
            seen.add(layout)
            h, rh = divmod(len(outputs[0]), len(layout[0]))
            w, rw = divmod(len(outputs[0][0]), len(layout[0][0]))
            if rh or rw or not (1 <= h <= 4 and 1 <= w <= 4):
                continue
            if any(
                len(b) * h != len(t) or len(b[0]) * w != len(t[0])
                for b, t in zip(layout[:n], outputs, strict=True)
            ):
                continue
            if any(len(b) * h > 30 or len(b[0]) * w > 30 for b in layout[n:]):
                continue
            for tile in (False,) if (h, w) == (1, 1) else (False, True):
                transformed = [expand(b, h, w, tile) for b in layout]
                predictions.update(
                    predict_colors(transformed[:n], outputs, transformed[n:])
                )
    return predictions
