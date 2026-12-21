"""Predetermined legal inputs for the disjoint executable-agreement panel."""

import random

CONFIRM = [
    "2999",
    "3000",
    "3018",
    "3019",
    "3032",
    "3034",
    "3044",
    "3045",
    "3046",
    "3055",
    "3081",
    "3226",
    "3228",
    "3230",
    "3231",
    "3233",
    "3235",
    "3236",
    "3245",
    "3251",
    "3252",
    "3263",
    "3265",
    "3267",
    "3269",
    "3292",
    "3297",
    "3298",
    "3306",
    "3309",
    "3311",
    "3312",
]


def confirmation_inputs(ident):
    rng = random.Random("livecodebench-behavior-transfer-v1/" + ident)
    out = []
    for i in range(24):
        n = (1, 2, 3, 4, 6, 8, 12, 17)[i % 8]
        form = i % 5

        def nums(length, lo=1, hi=9, *, form=form):
            if form == 0:
                return [lo] * length
            if form == 1:
                return [lo + j % (hi - lo + 1) for j in range(length)]
            if form == 2:
                return [hi if j % 2 else lo for j in range(length)]
            a = [rng.randint(lo, hi) for _ in range(length)]
            return sorted(a, reverse=True) if form == 3 else a

        def letters(length, alphabet="abcde"):
            return "".join(alphabet[j] for j in nums(length, 0, len(alphabet) - 1))

        k = rng.randint(1, n)
        if ident == "2999":
            args = [letters(4), letters(4)]
        elif ident == "3000":
            args = [nums(n), rng.randrange(n)]
        elif ident == "3018":
            args = [letters(n), letters(k)]
        elif ident == "3019":
            args = [letters(n, "LR_")]
        elif ident == "3032":
            args = [nums(n, 0, n - 1), rng.randint(1, 24)]
        elif ident == "3034":
            args = [
                [sorted((rng.randint(1, 20), rng.randint(1, 20))) for _ in range(n)]
            ]
        elif ident == "3044":
            arr = list(range(1, k + 1)) + nums(n - k, 1, n)
            rng.shuffle(arr)
            args = [arr, k]
        elif ident == "3045":
            a = rng.sample(range(1, 101), n)
            if i % 2:
                a.sort()
                a = a[k:] + a[:k]
            args = [a]
        elif ident == "3046":
            args = [str(rng.randint(1, 9)) + letters(n - 1, "0123456789")]
        elif ident == "3055":
            s = list(letters(n, "01"))
            s[rng.randrange(n)] = "1"
            args = ["".join(s)]
        elif ident == "3081":
            args = [sorted(nums(n))]
        elif ident == "3226":
            args = [nums(2 * n)]
        elif ident == "3228":
            args = [nums(2 * n), nums(2 * n)]
        elif ident in {"3230", "3267"}:
            args = [letters(max(3, n) if ident == "3267" else n)]
        elif ident == "3231":
            target = rng.randint(1, 30)
            args = [nums(n, 1, target), target]
        elif ident == "3233":
            args = [letters(n), rng.randint(1, 5)]
        elif ident == "3235":
            alphabet = "abcd"
            pairs = [rng.sample(alphabet, 2) for _ in range(n)]
            args = [
                letters(n, alphabet),
                letters(n, alphabet),
                [p[0] for p in pairs],
                [p[1] for p in pairs],
                nums(n),
            ]
        elif ident in {"3236", "3252", "3298"}:
            args = [nums(n)]
        elif ident == "3245":
            args = [letters(n), letters(min(3, k)), letters(1), k]
        elif ident == "3251":
            args = [[nums(2, 1, 20) for _ in range(n)]]
        elif ident == "3263":
            args = [nums(max(3, n))]
        elif ident == "3265":
            args = [nums(max(2, n), -9, 9), rng.randint(1, 5)]
        elif ident == "3269":
            size = max(2, n)
            args = [nums(size), nums(rng.randint(1, size - 1), -1, 1)]
        elif ident == "3292":
            args = [nums(n, 0, 8), nums(n + k, 1, n)]
        elif ident == "3297":
            args = [letters(n), k]
        elif ident == "3306":
            args = [nums(n), [nums(2, 0, n - 1) for _ in range(k)]]
        elif ident == "3309":
            args = [[letters(rng.randint(1, 7)) for _ in range(n)]]
        elif ident == "3311":
            args = [[rng.choice((-1, 1)) * v for v in nums(n, 1, 10)]]
        elif ident == "3312":
            args = [letters(n, "aAbBcC")]
        else:
            raise ValueError(f"unregistered confirmation generator: {ident}")
        out.append(args)
    return out
