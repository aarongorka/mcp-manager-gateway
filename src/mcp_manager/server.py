"""Uvicorn entry point."""

import uvicorn


def serve(app, *, host, port):
    uvicorn.run(app, host=host, port=port, workers=1, timeout_graceful_shutdown=10)
