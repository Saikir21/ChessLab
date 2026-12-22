"""Инициализация SQLite (WAL, foreign_keys=ON), миграций Alembic и сессий SQLAlchemy 2.0."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from alembic.config import Config as AlembicConfig
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.models import PlayerProfileModel, utcnow

BACKEND_ROOT = Path(__file__).resolve().parents[2]


def _configure_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode = WAL;")
        cursor.execute("PRAGMA synchronous = NORMAL;")
        cursor.execute("PRAGMA foreign_keys = ON;")
        cursor.execute("PRAGMA busy_timeout = 5000;")
        cursor.execute("PRAGMA temp_store = MEMORY;")
        cursor.execute("PRAGMA cache_size = -32000;")
        cursor.close()


class DatabaseManager:
    """Управляет движком SQLite, применением миграций Alembic и выдачей транзакционных сессий."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "chesslab.db"
        self.engine = self._build_engine(self.db_path)
        self._session_factory = sessionmaker(
            bind=self.engine,
            autoflush=False,
            expire_on_commit=False,
        )

    @staticmethod
    def _build_engine(db_path: Path) -> Engine:
        engine = create_engine(
            f"sqlite:///{db_path}",
            connect_args={"check_same_thread": False},
            future=True,
        )
        event.listen(engine, "connect", _configure_sqlite_pragmas)
        return engine

    def _alembic_config(self) -> AlembicConfig:
        cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{self.db_path}")
        return cfg

    def get_current_revision(self) -> str | None:
        with self.engine.connect() as conn:
            ctx = MigrationContext.configure(conn)
            return ctx.get_current_revision()

    def get_head_revision(self) -> str | None:
        script = ScriptDirectory.from_config(self._alembic_config())
        return script.get_current_head()

    def initialize(self) -> None:
        """Создаёт страховочный снимок перед миграцией (если БД уже есть и устарела) и накатывает Alembic."""
        cfg = self._alembic_config()
        head_rev = self.get_head_revision()
        current_rev = self.get_current_revision() if self.db_path.exists() else None

        if self.db_path.exists() and current_rev is not None and current_rev != head_rev:
            pre_mig_path = self.data_dir / "chesslab.pre-migration.db"
            with (
                sqlite3.connect(self.db_path) as src,
                sqlite3.connect(pre_mig_path) as dst,
            ):
                src.backup(dst)

        with self.engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")

        self._ensure_singleton_profile()

    def _ensure_singleton_profile(self) -> None:
        with self.session() as session:
            existing = session.get(PlayerProfileModel, 1)
            if existing is None:
                session.add(
                    PlayerProfileModel(
                        id=1,
                        display_name="Игрок",
                        bot_rating_elo=450,
                        puzzle_rating=450,
                        puzzle_rd=250.0,
                        streak_days=0,
                        updated_at=utcnow(),
                    )
                )
                session.commit()

    @contextmanager
    def session(self) -> Iterator[Session]:
        sess = self._session_factory()
        try:
            yield sess
        except Exception:
            sess.rollback()
            raise
        finally:
            sess.close()

    def reload_engine(self) -> None:
        """Переоткрывает соединение с БД после атомарного восстановления из резервной копии."""
        self.engine.dispose()
        self.engine = self._build_engine(self.db_path)
        self._session_factory = sessionmaker(
            bind=self.engine,
            autoflush=False,
            expire_on_commit=False,
        )
        self.initialize()

    def check_health(self) -> dict[str, object]:
        with self.engine.connect() as conn:
            journal = str(conn.exec_driver_sql("PRAGMA journal_mode;").scalar() or "")
            fk = int(conn.exec_driver_sql("PRAGMA foreign_keys;").scalar() or 0)
        with self.session() as sess:
            profile = sess.scalar(select(PlayerProfileModel).where(PlayerProfileModel.id == 1))
            rating = profile.bot_rating_elo if profile else 450
        return {
            "available": True,
            "db_path": str(self.db_path),
            "journal_mode": journal.lower(),
            "foreign_keys": bool(fk),
            "revision": self.get_current_revision(),
            "player_rating": rating,
        }

    def close(self) -> None:
        self.engine.dispose()
