from sqlglot import parse_one
from sqlglot.errors import ParseError


async def probe():
    query = ("SELECT * FROM AI.FORECAST((SELECT num_trips, trip_date FROM citibike_trips), "
             "data_col => 'num_trips', timestamp_col => 'trip_date', horizon => 30)")
    try:
        tree = parse_one(query, dialect='bigquery')
        rendered = tree.sql(dialect='bigquery')
        return rendered == query and parse_one(rendered, dialect='bigquery') == tree
    except ParseError:
        return False
