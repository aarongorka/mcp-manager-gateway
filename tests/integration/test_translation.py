"""Translation settings contracts."""

import httpx
import pytest

from mcp_manager.app import create_app
from mcp_manager.config import Settings
from mcp_manager.translation import DEFAULT_TRANSLATION_CONFIG, normalize_translation_config


def test_translation_normalization():
    config = normalize_translation_config(
        {
            "enabled": True,
            "local_language": "chinese_simplified",
            "target_language": "english",
            "service": "custom",
            "custom_host": "https://translate.example.com/",
            "sse_enabled": True,
            "ignore": {"class": ["notranslate"], "id": [], "tag": ["code"], "text": ["MCP"]},
            "terminology": [{"source": "网关", "target": "gateway"}],
            "url_control": True,
            "url_parameter": "language",
            "dynamic_content": True,
            "whole_page": True,
            "translate_local": False,
            "queue_enabled": True,
        }
    )
    assert config["custom_host"] == "https://translate.example.com"
    assert config["sse_enabled"] is True
    assert config["ignore"]["tag"] == ["code"]
    assert normalize_translation_config({}) == DEFAULT_TRANSLATION_CONFIG
    with pytest.raises(ValueError):
        normalize_translation_config({"service": "custom", "custom_host": "file:///tmp/translate"})


@pytest.mark.asyncio
async def test_translation_settings_are_public_to_signed_in_users_and_admin_validated(tmp_path):
    app = create_app(Settings(data_dir=tmp_path, database_url="", secret_key="translation-test"))
    del app.state.protocol
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as web,
    ):
        credentials = {"username": "admin", "password": "password12345"}
        await web.post("/api/v1/auth/register", json=credentials)
        await web.post("/api/v1/auth/login", json=credentials)
        web.headers["X-CSRF-Token"] = web.cookies["mcp_csrf"]

        initial = (await web.get("/api/v1/translation/settings")).json()
        assert initial == DEFAULT_TRANSLATION_CONFIG

        configured = dict(DEFAULT_TRANSLATION_CONFIG) | {
            "enabled": True,
            "target_language": "japanese",
            "ignore": {"class": ["notranslate"], "id": [], "tag": [], "text": []},
        }
        saved = await web.patch("/api/v1/settings", json={"translation_config": configured})
        assert saved.status_code == 200
        assert (await web.get("/api/v1/translation/settings")).json()["target_language"] == "japanese"

        invalid = dict(configured) | {"service": "custom", "custom_host": "javascript:alert(1)"}
        response = await web.patch("/api/v1/settings", json={"translation_config": invalid})
        assert response.status_code == 422
