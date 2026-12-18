"""Small application inputs derived from the two public issue statements."""

MODULE = "a_long_name_to_enforce.splitting_across.two_lines"
MISSING = "a_random_attribute"
ALIAS = "renamed_random_attribute"


def imported(name, alias, ignore=False):
    directive = "  # type: ignore[attr-defined]" if ignore else ""
    return f"from {MODULE} import ({directive}\n    {name} as {alias},\n)\n"


REPORTED = imported(MISSING, ALIAS, ignore=True)
RENAMED = imported(
    "missing_alternate_attribute", "alternate_local_binding", ignore=True
)
ADJACENT = REPORTED + "\nfrom other_module import unhandled_attribute\n"
PROGRAMS = {
    "reported": REPORTED,
    "renamed": RENAMED,
    "adjacent": ADJACENT,
    "valid": imported("available_attribute", ALIAS),
    "unignored": imported(MISSING, ALIAS),
}
BUTTONS = {"save": "publish", "delete": "discard", "inspect": 'check&"hold"'}
