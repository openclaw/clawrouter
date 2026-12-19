import ast
import io
import tokenize

MODULE = "a_long_name_to_enforce.splitting_across.two_lines"
ALIAS = "a_random_attribute as renamed_random_attribute"
HEADER = "# type: ignore[attr-defined]"
NAME = "# type: ignore[assignment]"


def statement(module=MODULE, aliases=(ALIAS,), header="", newline="\n"):
    opening = f"from {module} import ("
    if header:
        opening += f"  {header}"
    return newline.join([opening, *[f"    {alias}," for alias in aliases], ")", ""])


def inputs():
    header = statement(header=HEADER)
    name = statement().replace(ALIAS + ",", ALIAS + ",  " + NAME)
    two_names = statement(aliases=("zebra as zebra_alias", ALIAS), header=HEADER)
    other = name.replace(MODULE, "another_long_package.with_a_long_name.for_regression")
    return {
        "public": {"header": header, "alias": name},
        "withheld": {
            "reordered_aliases": two_names,
            "crlf": header.replace("\n", "\r\n"),
            "separate_owners": other + header,
            "unaliased": statement(aliases=("a_long_attribute_without_an_alias",), header=HEADER),
        },
    }


def signature(source):
    imports = []
    directives = []
    owners = {}
    for node in ast.parse(source).body:
        if not isinstance(node, ast.ImportFrom):
            raise ValueError("unexpected statement in import fixture")
        for alias in node.names:
            imports.append((node.level, node.module, alias.name, alias.asname or ""))
            owners.setdefault(alias.lineno, []).append(("name", node.module, alias.name))
        owners.setdefault(node.lineno, []).append(("header", node.module, ""))
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type == tokenize.COMMENT and token.string.startswith("# type: ignore"):
            locations = owners.get(token.start[0], [])
            location = locations[0] if len(locations) == 1 else ("ambiguous", "", "")
            directives.append((token.string, *location))
    return sorted(imports), sorted(directives)


def observe(phase):
    import isort

    config = isort.Config(profile="black", line_length=50)
    results = {}
    for key, source in inputs()[phase].items():
        output = isort.code(source, config=config)
        original_imports, original_directives = signature(source)
        imports, directives = signature(output)
        results[key] = {
            "imports": imports == original_imports,
            "directives": directives == original_directives,
            "idempotent": isort.code(output, config=config) == output,
        }
    return results
