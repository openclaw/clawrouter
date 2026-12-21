"""Generate legal, unlabeled function inputs from the forty task specifications."""

import random

SIZES = (1, 2, 3, 4, 6, 8, 12, 17)


def probes(ident):
    rng = random.Random("livecodebench-behavior-v1/" + ident)
    out = []
    for i in range(24):
        n = SIZES[i % len(SIZES)]
        form = i % 5

        def values(size, lo=1, hi=9, *, form=form):
            width = hi - lo + 1
            if form == 0:
                return [lo] * size
            if form == 1:
                return [lo + j % width for j in range(size)]
            if form == 2:
                return [hi if j % 2 else lo for j in range(size)]
            if form == 3:
                return sorted((rng.randint(lo, hi) for _ in range(size)), reverse=True)
            return [rng.randint(lo, hi) for _ in range(size)]

        def letters(size, alphabet="acdf"):
            return "".join(alphabet[v] for v in values(size, 0, len(alphabet) - 1))

        k = rng.randint(1, n)
        a = values(n)
        if ident == "2791":
            args = [n, k]
        elif ident == "2808":
            args = [a, values(n, 1, 5)]
        elif ident in {"2810", "2891", "2916", "3219"}:
            args = [a, rng.randint(1, 20)]
        elif ident in {"2844", "2919", "3163", "3166", "3209", "3211", "3242"}:
            args = [a]
        elif ident == "2845":
            args = [values(max(n, 2))]
        elif ident == "2849":
            args = [values(n, 1, n)]
        elif ident == "2850":
            args = [n, k, rng.randint(1, 24)]
        elif ident == "2857":
            args = [rng.randint(1, 100), n]
        elif ident == "2867":
            args = [values(n, 0, 1)]
        elif ident == "2876":
            args = [values(n, 0, 20), rng.randint(0, 20)]
        elif ident == "2878":
            args = [values(n, 0, 9), k]
        elif ident == "2879":
            size = max(n, 2)
            args = [letters(size), rng.randint(1, size // 2)]
        elif ident == "2893":
            args = [values(max(n, 2)), rng.randint(1, 20)]
        elif ident == "2915":
            m = rng.randint(1, 7)
            args = [a, m, rng.randrange(m)]
        elif ident == "2952":
            args = [a, values(n, 0, 9), rng.randint(0, 2 * sum(a))]
        elif ident == "2955":
            args = [(5 * i) % 101]
        elif ident == "2979":
            offers = []
            for _ in range(n + 1):
                start = rng.randrange(n)
                offers.append([start, rng.randrange(start, n), rng.randint(1, 9)])
            args = [n, offers]
        elif ident == "3151":
            args = [values(n, 0, 9), values(4 * n)]
        elif ident in {"3154", "3176", "3221", "3262"}:
            args = [values(max(n, 3))]
        elif ident == "3164":
            args = [["prev" if rng.randrange(3) else str(v) for v in a]]
        elif ident == "3171":
            args = [values(n, 0, 9), values(k, 0, 9)]
        elif ident == "3195":
            args = [letters(n, "01")]
        elif ident == "3207":
            args = [letters(n), letters(k), letters(rng.randint(1, n))]
        elif ident in {"3213", "3225"}:
            args = [a, k]
        elif ident == "3220":
            args = [values(n, 0, 100)]
        elif ident == "3223":
            args = [letters(n), k]
        elif ident == "3227":
            d = max(2, min(n, 7))
            cells = list(range(1, d * d + 1))
            missing, duplicate = rng.sample(range(d * d), 2)
            cells[missing] = cells[duplicate]
            rng.shuffle(cells)
            args = [[cells[start : start + d] for start in range(0, d * d, d)]]
        else:
            raise ValueError(f"unregistered generator: {ident}")
        out.append(args)
    return out
