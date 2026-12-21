"""Read the final scalar record from an archived JSON or Python dictionary answer."""
import ast
import json
import re
import sys
from pathlib import Path

from consensus import distinct, normalize

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mega-chart-transfer"))
from inputs import aligned_queries
from mega_release import FILES, release_tasks
from numeric_inputs import OPEN_FILES, PANELS

SCHEMAS = {
    "movie_info_parsing": "title star rating score duration year formats genres",
    "multilingual_movie_info_parsing": "title star rating score duration year genres",
    "stock_info_parsing": "name previous open bid ask day week volume avg cap beta PE EPS earning yield Ex target",
    "music_info_parsing": "title duration recent_time artist composer lyricist producer lyrics_3",
    "multilingual_game_info_parsing": "name rating refund developer publisher date genres features",
    "youtube_video_info_parsing": "title name likes comments views subscribers",
    "TV_show_info_parsing": "title season star rating score year episodes format genres",
    "weather_info_parsing": ("current_temp cloud high_low_temp wind_speed wind_gust wind_direction humidity "
                             "dew_point UV AQI visibility pressure sunrise sunset moonrise moonset phase_moon next_full_moon"),
    "game_info_parsing": "name rating price refund developer publisher date initial platform genres features",
    "hotel_booking_confirmation_parsing": "name address rating reviews check_in check_out length total tax cancell",
}
FIELDS = {task: names.split() for task, names in SCHEMAS.items()}
FINAL = re.compile(r"^[ \t]*(?:\*\*)?(?:final[ \t]+)?answer(?:\*\*)?[ \t]*:[ \t]*(?:\*\*)?", re.I | re.M)
FENCE = re.compile(r"^\s*```(?:json|python)?\s*\n(.*?)\n\s*```\s*$", re.I | re.S)


def parse(raw):
    tail = FINAL.split(raw)[-1].strip()
    # Accept a dictionary or fenced dictionary at the end of a response with a prose preamble.
    fence = re.search(r"(?:^|\n)[ \t]*(```(?:json|python)?[ \t]*\n[\s\S]*?\n[ \t]*```)[ \t]*$", tail, re.I)
    if fence:
        tail = FENCE.fullmatch(fence[1])[1].strip()
    else:
        start = re.search(r"(?:^|\n)[ \t]*(?=\{)", tail)
        if not start:
            return {}
        tail = tail[start.end():].strip()
    try:
        try:
            record = json.loads(tail, object_pairs_hook=distinct)
        except json.JSONDecodeError:
            node = ast.parse(tail, mode="eval").body
            if not isinstance(node, ast.Dict):
                return {}
            record = distinct([(ast.literal_eval(k), ast.literal_eval(v)) for k, v in zip(node.keys, node.values)])
        if isinstance(record, dict):
            return {k: v for k, v in record.items() if isinstance(k, str) and normalize(v) is not None}
    except (SyntaxError, ValueError, TypeError, RecursionError):
        pass
    return {}


def observations(cache, schemas=FIELDS):
    roster = {**FILES, **OPEN_FILES}
    tasks = {m: release_tasks(cache, m, schemas, files=roster) for m in roster}
    source = tasks[next(iter(tasks))]
    rows = []
    for task, idx, query, aligned in aligned_queries(tasks, schemas, allow_global_images=True):
        gold = query["correct_answer"]
        if set(gold) != set(schemas[task]) or any(not isinstance(v, str) for v in gold.values()):
            raise ValueError(f"unexpected target schema for {task}/{idx}")
        rows.append(dict(task=task, index=idx, images=[*source[task]["global_images"], *query["images"]], gold=gold,
                         records={m: parse(r["response"]) for m, r in aligned.items()}))
    return rows
