"""Начальная схема SQLite ChessLab (Этап 4): профиль, история рейтинга, партии, ходы, настройки.

Revision ID: 0001_stage4_initial
Revises: None
Create Date: 2026-12-23
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001_stage4_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=120), nullable=False),
        sa.Column("value_json", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )

    op.create_table(
        "player_profile",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("display_name", sa.String(length=80), nullable=False),
        sa.Column("bot_rating_elo", sa.Integer(), nullable=False),
        sa.Column("puzzle_rating", sa.Integer(), nullable=False),
        sa.Column("puzzle_rd", sa.Float(), nullable=False),
        sa.Column("streak_days", sa.Integer(), nullable=False),
        sa.Column("last_active_date", sa.Date(), nullable=True),
        sa.Column("strengths_summary_json", sa.Text(), nullable=False),
        sa.Column("weaknesses_summary_json", sa.Text(), nullable=False),
        sa.Column("coach_notes_summary", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("id = 1", name="ck_player_profile_singleton"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "rating_history",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("rating_before", sa.Integer(), nullable=False),
        sa.Column("rating_after", sa.Integer(), nullable=False),
        sa.Column("reference_id", sa.Integer(), nullable=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_rating_history_cat_time",
        "rating_history",
        ["category", "recorded_at"],
    )

    op.create_table(
        "games",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("public_id", sa.String(length=36), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("external_game_url", sa.String(length=255), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("player_color", sa.String(length=16), nullable=False),
        sa.Column("opponent_name", sa.String(length=120), nullable=False),
        sa.Column("opponent_elo", sa.Integer(), nullable=True),
        sa.Column("bot_id", sa.String(length=32), nullable=True),
        sa.Column("is_rated", sa.Boolean(), nullable=False),
        sa.Column("time_control", sa.String(length=32), nullable=True),
        sa.Column("clock_state_json", sa.Text(), nullable=True),
        sa.Column("hints_used", sa.Integer(), nullable=False),
        sa.Column("takebacks_used", sa.Integer(), nullable=False),
        sa.Column("initial_fen", sa.Text(), nullable=False),
        sa.Column("current_fen", sa.Text(), nullable=False),
        sa.Column("result", sa.String(length=16), nullable=True),
        sa.Column("termination_reason", sa.String(length=64), nullable=True),
        sa.Column("eco_code", sa.String(length=16), nullable=True),
        sa.Column("opening_name_ru", sa.String(length=160), nullable=True),
        sa.Column("pgn_text", sa.Text(), nullable=False),
        sa.Column("is_favorite", sa.Boolean(), nullable=False),
        sa.Column("tags_json", sa.Text(), nullable=False),
        sa.Column("user_notes", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("external_game_url"),
    )
    op.create_index("ix_games_public_id", "games", ["public_id"], unique=True)
    op.create_index("idx_games_started_at", "games", ["started_at"])
    op.create_index("idx_games_eco_result", "games", ["eco_code", "result", "player_color"])
    op.create_index("idx_games_status", "games", ["status"])

    op.create_table(
        "game_moves",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("game_id", sa.Integer(), nullable=False),
        sa.Column("ply", sa.Integer(), nullable=False),
        sa.Column("move_uci", sa.String(length=12), nullable=False),
        sa.Column("move_san", sa.String(length=16), nullable=False),
        sa.Column("fen_before", sa.Text(), nullable=False),
        sa.Column("fen_after", sa.Text(), nullable=False),
        sa.Column("clock_remaining_ms", sa.Integer(), nullable=True),
        sa.Column("phase", sa.String(length=24), nullable=True),
        sa.Column("eval_cp", sa.Integer(), nullable=True),
        sa.Column("eval_mate", sa.Integer(), nullable=True),
        sa.Column("win_prob_white", sa.Float(), nullable=True),
        sa.Column("win_prob_delta", sa.Float(), nullable=True),
        sa.Column("classification", sa.String(length=24), nullable=True),
        sa.Column("best_move_uci", sa.String(length=12), nullable=True),
        sa.Column("best_move_san", sa.String(length=16), nullable=True),
        sa.Column("top_pv_json", sa.Text(), nullable=True),
        sa.Column("tactical_motifs_json", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["game_id"], ["games.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("game_id", "ply", name="uq_game_moves_game_ply"),
    )
    op.create_index("idx_game_moves_classification", "game_moves", ["classification", "phase"])


def downgrade() -> None:
    op.drop_index("idx_game_moves_classification", table_name="game_moves")
    op.drop_table("game_moves")
    op.drop_index("idx_games_status", table_name="games")
    op.drop_index("idx_games_eco_result", table_name="games")
    op.drop_index("idx_games_started_at", table_name="games")
    op.drop_index("ix_games_public_id", table_name="games")
    op.drop_table("games")
    op.drop_index("idx_rating_history_cat_time", table_name="rating_history")
    op.drop_table("rating_history")
    op.drop_table("player_profile")
    op.drop_table("app_settings")
