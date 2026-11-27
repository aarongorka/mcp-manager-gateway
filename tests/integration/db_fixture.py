"""Test harness around an in-process application backed by SQLite."""

from dataclasses import dataclass

import httpx

from mcp_manager.database import Database


@dataclass
class DbHarness:
    db: Database
    app: object
    web: httpx.AsyncClient
    actor: object
