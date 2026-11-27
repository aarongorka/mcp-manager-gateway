import json

import httpx
import pytest

from mcp_manager.runtime import ServerSpec
from mcp_manager.transports import RestConnection


@pytest.mark.asyncio
async def test_rest_preserves_types_and_maps_response():
    def handle(request):
        assert request.url.path == "/items/hello%20world" or request.url.path == "/items/hello world"
        assert json.loads(request.content) == {"active": True, "count": 3}
        return httpx.Response(200, json={"result": {"id": 9, "ok": True}})

    config = {
        "tools": [
            {
                "name": "create",
                "inputSchema": {"type": "object"},
                "request": {
                    "method": "POST",
                    "url": "https://example.test/items/{name}",
                    "json": {"active": "{active}", "count": "{count}"},
                },
                "response": {"pointer": "/result"},
            }
        ]
    }
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        result = await RestConnection(config, client).call(
            "create", {"name": "hello world", "active": True, "count": 3}
        )
    assert result["structuredContent"] == {"id": 9, "ok": True}
    assert not result.get("isError", False)


@pytest.mark.asyncio
async def test_rest_http_error_is_tool_error():
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(409, json={"error": "conflict"}))
    ) as client:
        connection = RestConnection(
            {"tools": [{"name": "x", "request": {"url": "https://example.test/x"}}]}, client
        )
        result = await connection.call("x", {})
        assert result["isError"] is True


@pytest.mark.asyncio
async def test_stdio_uses_posix_transport(monkeypatch):
    from mcp_manager import posix_transport, transports

    wrapped_source = object()
    client_sources = []

    received_budgets = []

    def wrap_source(source, *, max_message_bytes):
        received_budgets.append(max_message_bytes)
        return wrapped_source

    class FakeClient:
        def __init__(self, source, **kwargs):
            client_sources.append(source)

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return False

    monkeypatch.setattr(posix_transport, "posix_stdio", wrap_source)
    monkeypatch.setattr(transports, "Client", FakeClient)
    spec = ServerSpec(
        id="android", transport="stdio", config={"command": "ignored", "discovery_max_message_bytes": 12345}
    )

    async with transports.connect(spec):
        pass

    assert client_sources == [wrapped_source]
    assert received_budgets == [12345]
