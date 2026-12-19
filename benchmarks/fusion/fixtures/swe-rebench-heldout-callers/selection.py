"""Choose a repair from public caller observations before loading the grades."""


def accepted(cases):
    return bool(cases) and all(
        checks and all(value is True for value in checks.values()) for checks in cases.values()
    )


def choices(public):
    rows = []
    for family, other in (("O", "S"), ("S", "O")):
        for index in range(5):
            primary = family + str(index)
            for peer_kind, peer_family in (("same", family), ("cross", other)):
                peer = peer_family + str((index + 1) % 5)
                attempted = not accepted(public[primary])
                selected = peer if attempted and accepted(public[peer]) else primary
                rows.append({
                    "primary": primary,
                    "peer": peer,
                    "kind": peer_kind,
                    "attempted": attempted,
                    "selected": selected,
                })
    return rows
