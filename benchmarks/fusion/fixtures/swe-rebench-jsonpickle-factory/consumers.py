"""Check trusted, locally constructed Python mapping round trips."""
import collections
import json
from pathlib import Path
import sys


def observe(root):
    sys.path.insert(0, str(root))
    import jsonpickle
    assert Path(jsonpickle.__file__).resolve() == root / 'jsonpickle/__init__.py'
    def exercise(factory, items, wrapped=False):
        original = collections.defaultdict(factory, items)
        value = [original, original] if wrapped else original
        output = jsonpickle.decode(jsonpickle.encode(value))
        again = output[0] if wrapped else output
        return (type(again) is type(original) and dict(again) == dict(original)
                and again.default_factory is factory and (not wrapped or output[1] is again))
    def ordinary(kind, items):
        source = kind(items)
        result = jsonpickle.decode(jsonpickle.encode(source))
        return type(result) is kind and list(result.items()) == list(source.items())
    cases = {
        'reported': lambda: exercise(int, {'default_factory': 42, 'other_key': 100}),
        'int_present': lambda: exercise(int, {'ordinary': 9}),
        'int_empty': lambda: exercise(int, {}),
        'list_present': lambda: exercise(list, {'ordinary': [1, 2]}),
        'none_present': lambda: exercise(None, {'ordinary': None}),
        'dict_factory': lambda: exercise(dict, {'ordinary': {'a': 'b'}}),
        'plain_collision': lambda: ordinary(dict, {'default_factory': 42, 'x': 1}),
        'order_collision': lambda: ordinary(collections.OrderedDict, [('q', 0), ('default_factory', 23)]),
        'list_collision': lambda: exercise(list, {'default_factory': 'kept', 'x': [1, 2]}),
        'none_collision': lambda: exercise(None, {'default_factory': False, 'x': 0}),
        'nested_value': lambda: exercise(int, {'default_factory': {'nested': [4]}, 'x': 1}),
        'shared_collision': lambda: exercise(int, {'default_factory': 0, 'x': 1}, True),
        'shared_clean': lambda: exercise(list, {'x': []}, True),
        'dict_collision': lambda: exercise(dict, {'default_factory': {}, 'x': None}),
    }
    rows = {}
    for name, callback in cases.items():
        try: rows[name] = 'pass' if callback() else 'mismatch'
        except (ValueError, TypeError, AttributeError, KeyError) as exc: rows[name] = type(exc).__name__
    return rows


def observe_factories(root):
    sys.path.insert(0, str(root))
    import jsonpickle
    assert Path(jsonpickle.__file__).resolve() == root / "jsonpickle/__init__.py"
    rows = {}
    for factory_tag, factory in [("zero", lambda: 0), ("list", lambda: [])]:
        for collision in [False, True]:
            for alias in [False, True]:
                items = {"key": 17}
                if collision:
                    items["default_factory"] = "retained"
                original = collections.defaultdict(factory, items)
                value = [original, original] if alias else original
                name = "/".join([factory_tag, "collision" if collision else "ordinary", "shared" if alias else "single"])
                try:
                    output = jsonpickle.decode(jsonpickle.encode(value))
                    restored = output[0] if alias else output
                    kept_type = type(restored) is collections.defaultdict
                    kept_entries = kept_type and dict(restored) == items
                    kept_factory = kept_type and callable(restored.default_factory) and restored["missing"] == factory()
                    kept_alias = not alias or output[0] is output[1]
                    rows[name] = bool(kept_entries and kept_factory and kept_alias)
                except (ValueError, TypeError, KeyError, AttributeError):
                    rows[name] = False
    return rows


if __name__ == '__main__':
    root = Path(sys.argv[1]).resolve()
    print(json.dumps({'mappings': observe(root), 'factories': observe_factories(root)}))
