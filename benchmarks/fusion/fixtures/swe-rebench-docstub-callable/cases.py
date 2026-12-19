"""Callable workloads fixed before the first writer request."""

PUBLIC = [
    "Callable[[float, int], str]",
    "dict[str, list[int]]",
    "tuple[int, ...]",
    "int | str",
]
# Three distinct standard-library modules and four annotations in CPython 3.12.16.
CALLERS = [
    "Callable[[str], Any]",
    "Callable[..., Any]",
    "Callable[[bytes], object]",
    "Callable[[WSGIEnvironment, StartResponse], Iterable[bytes]]",
]
HIDDEN = [
    "Callable[[], None]",
    "list[Callable[[bytes], int]]",
    "Callable[[Callable[[str], int]], bytes]",
    "Callable[[list[int], str | bytes], tuple[int, ...]]",
    "Callable[[int], Callable[[bytes], bool]]",
    "typing.Callable[[str], bytes]",
    "collections.abc.Callable[..., dict[str, list[float]]]",
    "tuple[Callable[[], bytes], ...]",
    "Callable[[int], None] | None",
    "dict[str, Callable[[float, int], str]]",
    "[bytes, int]",
    "list[[str]]",
]
FIXED = ["Callable[[], str]", "Callable[..., bytes]", "[float, int]"]

# Native Docstub language. Each desugared expectation is a Python typing expression.
NATURAL = {
    "Callable[[int or str], list of bytes]": "Callable[[int | str], list[bytes]]",
    "Callable[[list of int], bytes], optional": "Callable[[list[int]], bytes]",
    "list of (Callable[[int], str])": "list[Callable[[int], str]]",
    "Callable[[tuple of (float, ...)], str or None]": "Callable[[tuple[float, ...]], str | None]",
}
