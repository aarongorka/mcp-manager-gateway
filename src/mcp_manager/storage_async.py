"""Join blocking storage work before propagating cancellation to its owner."""

import asyncio
import contextlib


async def join_task(task):
    """Wait through repeated cancellation; the caller retains cancellation ownership."""
    while not task.done():
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            continue
    return task.result()


async def run_blocking(function, /, *args, **kwargs):
    task = asyncio.create_task(asyncio.to_thread(function, *args, **kwargs))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        # Preserve the caller's cancellation after joining.
        with contextlib.suppress(Exception, asyncio.CancelledError):
            await join_task(task)
        raise
