"""Tests never inherit a real user's database or secret configuration."""

import pytest


@pytest.fixture(autouse=True)
def forbid_external_network(monkeypatch):
    import ipaddress
    import socket

    original = socket.socket.connect

    def guarded(self, address):
        host = address[0] if isinstance(address, tuple) else None
        if host is not None:
            try:
                local = ipaddress.ip_address(host).is_loopback
            except ValueError:
                local = host == "localhost"
            if not local:
                raise AssertionError(f"Test attempted an external network connection to {host}")
        return original(self, address)

    monkeypatch.setattr(socket.socket, "connect", guarded)


@pytest.fixture(autouse=True)
def isolated_user_home(tmp_path, monkeypatch):
    monkeypatch.setenv("MCP_MANAGER_HOME", str(tmp_path / "config-home"))
    for name in ("DATABASE_URL", "DATA_DIR", "SECRET_KEY", "HOST", "PORT", "PUBLIC_URL", "COOKIE_SECURE"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture(autouse=True)
def isolated_sse_shutdown(monkeypatch):
    # sse-starlette copies Uvicorn shutdown into a process-wide flag.
    # Each test starts its own server; a previous server's exit must not
    # immediately cancel the next test's SSE response.
    from sse_starlette.sse import AppStatus

    monkeypatch.setattr(AppStatus, "should_exit", False)
    # Multiple temporary Uvicorn servers can share one loop. The SSE library's
    # thread-wide watcher otherwise broadcasts one server's exit to the others.
    # Test clients close their own streams before fixture teardown.
    monkeypatch.setattr(AppStatus, "enable_automatic_graceful_drain", False)


@pytest.fixture(params=["sqlite"])
def db_backend(request):
    return request.param


@pytest.fixture
async def db_settings(db_backend, tmp_path):
    from mcp_manager.config import Settings

    yield Settings(data_dir=tmp_path / "matrix", database_url="", secret_key="isolated-matrix-key")


@pytest.fixture
async def dual_db(db_settings):
    from mcp_manager.database import Database

    db = Database(db_settings)
    try:
        await db.initialize()
        yield db
    finally:
        await db.close()


@pytest.fixture
async def db_app(db_settings):
    import asyncio

    import httpx
    from db_fixture import DbHarness

    from mcp_manager.app import create_app

    app = create_app(db_settings)
    ready, finished = asyncio.Event(), asyncio.Event()

    async def lifespan_owner():
        async with app.router.lifespan_context(app):
            ready.set()
            await finished.wait()

    owner = asyncio.create_task(lifespan_owner())
    waiter = asyncio.create_task(ready.wait())
    try:
        done, _ = await asyncio.wait({owner, waiter}, timeout=30, return_when=asyncio.FIRST_COMPLETED)
        if owner in done:
            await owner
            raise RuntimeError("Test application stopped during startup")
        if waiter not in done:
            raise TimeoutError("Test application did not start")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as web:
            response = await web.post(
                "/api/v1/auth/register", json={"username": "admin", "password": "password12345"}
            )
            assert response.status_code == 200
            response = await web.post(
                "/api/v1/auth/login", json={"username": "admin", "password": "password12345"}
            )
            assert response.status_code == 200
            web.headers["X-CSRF-Token"] = web.cookies["mcp_csrf"]
            yield DbHarness(db=app.state.db, app=app, web=web, actor=response.json())
    finally:
        waiter.cancel()
        finished.set()
        await asyncio.wait_for(owner, 30)
