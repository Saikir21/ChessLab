"""Конфигурация приложения ChessLab.

По умолчанию все серверы работают строго на loopback (127.0.0.1),
а пользовательские данные хранятся в ~/.local/share/chesslab/
с поддержкой переопределения через переменную окружения CHESSLAB_DATA_DIR.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_data_dir() -> Path:
    env_dir = os.environ.get("CHESSLAB_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    return (Path.home() / ".local" / "share" / "chesslab").resolve()


class AppSettings(BaseSettings):
    """Основные настройки запуска сервера."""

    model_config = SettingsConfigDict(
        env_prefix="CHESSLAB_",
        extra="ignore",
    )

    host: str = Field(default="127.0.0.1", description="Loopback-адрес сервера")
    port: int = Field(default=8000, description="Порт HTTP-сервера")
    data_dir: Path = Field(default_factory=_default_data_dir)
    stockfish_path: str | None = Field(default=None)
    stockfish_threads: int = Field(default=2, ge=1, le=8)
    stockfish_hash_mb: int = Field(default=64, ge=16, le=512)

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "bin").mkdir(parents=True, exist_ok=True)


@dataclass
class PersistedEngineConfig:
    """Локально сохраняемая конфигурация Stockfish в каталоге данных."""

    custom_path: str | None = None
    threads: int = 2
    hash_mb: int = 64


class EngineConfigStore:
    """Хранилище настроек движка в JSON внутри CHESSLAB_DATA_DIR."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._config_file = data_dir / "engine_config.json"

    def load(self, defaults: AppSettings) -> PersistedEngineConfig:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        base = PersistedEngineConfig(
            custom_path=defaults.stockfish_path,
            threads=defaults.stockfish_threads,
            hash_mb=defaults.stockfish_hash_mb,
        )
        if not self._config_file.exists():
            return base
        try:
            raw: dict[str, Any] = json.loads(self._config_file.read_text(encoding="utf-8"))
            custom_path = raw.get("custom_path", base.custom_path)
            if isinstance(custom_path, str):
                custom_path = custom_path.strip() or None
            threads = max(1, min(8, int(raw.get("threads", base.threads))))
            hash_mb = max(16, min(512, int(raw.get("hash_mb", base.hash_mb))))
            return PersistedEngineConfig(
                custom_path=custom_path,
                threads=threads,
                hash_mb=hash_mb,
            )
        except (OSError, ValueError, TypeError):
            return base

    def save(self, config: PersistedEngineConfig) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        tmp_path = self._config_file.with_suffix(".tmp")
        tmp_path.write_text(
            json.dumps(asdict(config), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        tmp_path.replace(self._config_file)


settings = AppSettings()
settings.ensure_dirs()
