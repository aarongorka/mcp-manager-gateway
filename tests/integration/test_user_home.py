from pathlib import Path

from mcp_manager.config import Settings


def test_default_home_ignores_launch_directory_and_loads_user_dotenv(tmp_path, monkeypatch):
    home = tmp_path / "user-home"
    home.mkdir()
    (home / ".env").write_text("PORT=9123\nDATABASE_URL=sqlite://personal.sqlite\n", encoding="utf-8")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / ".env").write_text("PORT=9999\n", encoding="utf-8")
    monkeypatch.setenv("MCP_MANAGER_HOME", str(home))
    monkeypatch.chdir(elsewhere)
    settings = Settings(secret_key="test-key")
    assert settings.data_dir == home
    assert settings.port == 9123
    assert settings.database_url == "sqlite+aiosqlite:///" + (home / "personal.sqlite").as_posix()
    assert not (elsewhere / "mcp-manager.sqlite").exists()


def test_environment_overrides_user_dotenv_and_data_dir_is_home_relative(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("PORT=9123\nDATA_DIR=storage\n", encoding="utf-8")
    monkeypatch.setenv("MCP_MANAGER_HOME", str(tmp_path))
    monkeypatch.setenv("PORT", "9456")
    settings = Settings(secret_key="test-key")
    assert settings.port == 9456
    assert settings.data_dir == tmp_path / "storage"


def test_xdg_directories_are_used(tmp_path, monkeypatch):
    monkeypatch.delenv("MCP_MANAGER_HOME", raising=False)
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "data"))
    settings = Settings(secret_key="test-key")
    assert settings.home_dir == tmp_path / "config" / "mcp-manager"
    assert settings.data_dir == tmp_path / "data" / "mcp-manager"


def test_xdg_falls_back_to_home_and_ignores_relative_values(tmp_path, monkeypatch):
    monkeypatch.delenv("MCP_MANAGER_HOME", raising=False)
    monkeypatch.setenv("XDG_CONFIG_HOME", "relative")
    monkeypatch.delenv("XDG_DATA_HOME", raising=False)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    settings = Settings(secret_key="test-key")
    assert settings.home_dir == tmp_path / ".config" / "mcp-manager"
    assert settings.data_dir == tmp_path / ".local" / "share" / "mcp-manager"
