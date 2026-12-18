import asyncio
from contextlib import asynccontextmanager
import os

import httpx
from nicegui import core, ui
from nicegui.testing import User


@asynccontextmanager
async def session(root):
    os.environ["NICEGUI_USER_SIMULATION"] = "true"
    ui.run(root, storage_secret="simulation")
    async with core.app.router.lifespan_context(core.app), httpx.AsyncClient(
        transport=httpx.ASGITransport(core.app), base_url="http://test",
    ) as client:
        yield User(client)


async def probe():
    rendered = 0
    completed = asyncio.get_running_loop().create_future()

    async def refresh():
        try:
            await ui.context.client.sub_pages_router.refresh()
        except RuntimeError:
            completed.set_result(False)
        else:
            completed.set_result(True)

    def page():
        nonlocal rendered
        rendered += 1
        with ui.card():
            ui.button('Refresh nested page', on_click=refresh)
            ui.label(f'Page version {rendered}')

    def root():
        ui.sub_pages({'/': page})

    try:
        async with session(root) as user:
            await user.open('/')
            await user.should_see('Page version 1')
            user.find('Refresh nested page').click()
            if not await asyncio.wait_for(completed, timeout=4):
                return False
            await user.should_see('Page version 2')
            return True
    except (RuntimeError, AssertionError, TimeoutError):
        return False
