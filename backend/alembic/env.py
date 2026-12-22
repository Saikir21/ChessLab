"""Alembic environment с обязательным render_as_batch=True для SQLite."""

from __future__ import annotations

from sqlalchemy import engine_from_config, pool

import app.models  # noqa: F401 — регистрирует все модели в Base.metadata
from alembic import context
from app.config import settings
from app.db.base import Base

config = context.config

if not config.get_main_option("sqlalchemy.url"):
    db_file = settings.data_dir / "chesslab.db"
    config.set_main_option("sqlalchemy.url", f"sqlite:///{db_file}")

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        render_as_batch=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = config.attributes.get("connection", None)
    if connectable is None:
        engine = engine_from_config(
            config.get_section(config.config_ini_section, {}),
            prefix="sqlalchemy.",
            poolclass=pool.NullPool,
        )
        with engine.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                render_as_batch=True,
            )
            with context.begin_transaction():
                context.run_migrations()
        engine.dispose()
    else:
        context.configure(
            connection=connectable,
            target_metadata=target_metadata,
            render_as_batch=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
