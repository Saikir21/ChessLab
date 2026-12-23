"""Таблица прогресса тренажёра дебютов (opening_progress).

Revision ID: 0002_openings_progress
Revises: 0001_stage4_initial
Create Date: 2026-12-23
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_openings_progress"
down_revision: str | None = "0001_stage4_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "opening_progress",
        sa.Column("opening_id", sa.String(length=32), nullable=False),
        sa.Column("completed_plies", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_completed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("opening_id"),
    )


def downgrade() -> None:
    op.drop_table("opening_progress")
