"""Keep existing label positions when lexical evidence supports a wider menu."""


def lexical_width(ranking, winners):
    return 12 if set(winners).intersection(ranking[8:12]) else 8


def menu_ids(presentation, ranking, width):
    first, extra = set(ranking[:8]), set(ranking[8:width])
    return [v for v in presentation if v in first] + [
        v for v in presentation if v in extra
    ]
