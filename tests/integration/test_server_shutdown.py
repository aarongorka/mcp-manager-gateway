"""The server must give connections a finite shutdown deadline."""

import sys

import pytest
import uvicorn

from mcp_manager import cli


@pytest.mark.parametrize("command", [[], ["serve"]])
def test_cli_gives_connections_a_finite_shutdown_deadline(tmp_path, monkeypatch, command):
    observed = {}

    def run(app, **kwargs):
        observed.update(kwargs)

    monkeypatch.setattr(uvicorn, "run", run)
    monkeypatch.delenv("MCP_MANAGER_HOME", raising=False)
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "data"))
    monkeypatch.setattr(sys, "argv", ["mmg", *command])
    cli.main()
    assert 0 < observed.get("timeout_graceful_shutdown", float("inf")) <= 30
