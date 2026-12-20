"""Plan the required translations, or choose from generated candidates for one segment."""
import argparse
import json
from pathlib import Path

from witnesses import bounded_choice, plan


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("direction")
    parser.add_argument("--models", choices=("three", "four"), default="four")
    parser.add_argument("--translations", type=Path, help="JSON object mapping requested system names to translations")
    args = parser.parse_args()
    priors = json.loads(Path(__file__).with_name("prefix-priors.json").read_bytes())
    slopes = json.loads(Path(__file__).with_name("witness-slopes.json").read_bytes())
    models = plan(priors, slopes, args.direction, args.models)
    if args.translations is None:
        print(json.dumps({"request": models}))
        return
    try:
        texts = json.loads(args.translations.read_bytes())
        if (not isinstance(texts, dict) or set(texts) != set(models)
                or any(not isinstance(text, str) for text in texts.values())):
            raise ValueError("provide one translation string per requested system")
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    expected = priors["directions"].get(args.direction, priors["global"])
    print(json.dumps({"model": bounded_choice(models, expected, slopes[args.models], texts)}))


if __name__ == "__main__":
    main()
