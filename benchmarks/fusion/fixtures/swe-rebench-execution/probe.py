"""Run an issue-specific behavioral check against one supplied source snapshot."""
import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

NICEGUI = 'zauberzeug__nicegui-5914'
DUCKDB = 'tobymao__sqlglot-7187'
FORECAST = 'tobymao__sqlglot-7457'
SCALARS = 'tobymao__sqlglot-7479'
ISSUES = (NICEGUI, DUCKDB, FORECAST, SCALARS)


async def refresh(nested):
    import httpx
    from nicegui import core, ui
    from nicegui.testing import User

    rendered = 0
    completed = asyncio.get_running_loop().create_future()

    async def on_click():
        try:
            await ui.context.client.sub_pages_router.refresh()
        except RuntimeError as error:
            if str(error) != 'The parent element this slot belongs to has been deleted.':
                raise
            completed.set_result(False)
        else:
            completed.set_result(True)

    async def page():
        nonlocal rendered
        rendered += 1
        version = rendered
        ui.button('Outer refresh', on_click=on_click)
        with ui.card():
            ui.button('Inner refresh', on_click=on_click)
        await asyncio.sleep(0.03)
        ui.label(f'Render complete {version}')

    def root():
        ui.sub_pages({'/': page})

    os.environ['NICEGUI_USER_SIMULATION'] = 'true'
    ui.run(root, storage_secret='simulation')
    async with core.app.router.lifespan_context(core.app), httpx.AsyncClient(
        transport=httpx.ASGITransport(core.app), base_url='http://test',
    ) as client:
        user = User(client)
        await user.open('/')
        await user.should_see('Render complete 1')
        user.find('Inner refresh' if nested else 'Outer refresh').click()
        ok = await asyncio.wait_for(completed, timeout=4)
        await user.should_see('Render complete 2')
        return ok


def sql_check(issue, preservation):
    from sqlglot import exp, parse_one
    from sqlglot.errors import ParseError

    dialect = 'duckdb' if issue == DUCKDB else 'bigquery'
    if preservation:
        query = 'SELECT LAST_VALUE(v) OVER (ORDER BY i) FROM t' if issue == DUCKDB else 'SELECT ROUND(x) FROM metrics'
        return parse_one(query, dialect=dialect).sql(dialect=dialect) == query
    if issue == DUCKDB:
        query = ('WITH ids AS (SELECT * AS idx FROM generate_series(1, 4)), '
                 'data AS (SELECT *, (CASE WHEN idx != 3 THEN idx * 1.0 ELSE NULL END) AS value FROM ids) '
                 'SELECT value, LAST_VALUE(value ORDER BY idx IGNORE NULLS) OVER '
                 '(ORDER BY idx ROWS BETWEEN UNBOUNDED PRECEDING AND 0 FOLLOWING) AS last_value FROM data')
    elif issue == FORECAST:
        query = ('SELECT * FROM AI.FORECAST(TABLE citibike_trips, data_col => "num_trips", '
                 'timestamp_col => "date", horizon => 30)')
    else:
        for name, args in [('EMBED', "'hello'"), ('SIMILARITY', "'a', 'b'"), ('GENERATE', "'Write a haiku'")]:
            query = f'SELECT AI.{name}({args})'
            tree = parse_one(query, dialect=dialect)
            node = tree.expressions[0]
            function = node.expression if isinstance(node, exp.Dot) else node
            if not isinstance(function, exp.Func) or isinstance(function, exp.Anonymous) or tree.sql(dialect=dialect) != query:
                return False
        return True
    try:
        tree = parse_one(query, dialect=dialect)
    except ParseError:
        return False
    rendered = tree.sql(dialect=dialect)
    if issue == FORECAST:
        return rendered == query.replace('"', "'")
    return ('IGNORE NULLS' in rendered and 'LAST_VALUE' in rendered and rendered.count('ORDER BY idx') == 2
            and parse_one(rendered, dialect=dialect) == tree)


def measure(issue, preservation):
    if issue == NICEGUI:
        return asyncio.run(refresh(nested=not preservation))
    return sql_check(issue, preservation)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('issue', choices=ISSUES)
    parser.add_argument('source', type=Path)
    parser.add_argument('check', choices=('preservation', 'regression'))
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    package = 'nicegui' if args.issue == NICEGUI else 'sqlglot'
    sys.path.insert(0, str(source))
    module = __import__(package)
    if Path(module.__file__).resolve() != source / package / '__init__.py':
        raise ValueError('probe imported a different source tree')
    print(json.dumps({'issue': args.issue, 'check': args.check, 'passed': measure(args.issue, args.check == 'preservation')}))
