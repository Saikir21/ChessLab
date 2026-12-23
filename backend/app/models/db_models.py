"""ORM-модели SQLAlchemy 2.0 для схемы DATABASE.md (Этап 4)."""

from __future__ import annotations

import datetime as dt

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


class AppSettingModel(Base):
    """Ключ-значение конфигурация приложения (app_settings)."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value_json: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class PlayerProfileModel(Base):
    """Единственная запись профиля локального игрока (id = 1)."""

    __tablename__ = "player_profile"
    __table_args__ = (CheckConstraint("id = 1", name="ck_player_profile_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    display_name: Mapped[str] = mapped_column(String(80), nullable=False, default="Игрок")
    bot_rating_elo: Mapped[int] = mapped_column(Integer, nullable=False, default=450)
    puzzle_rating: Mapped[int] = mapped_column(Integer, nullable=False, default=450)
    puzzle_rd: Mapped[float] = mapped_column(Float, nullable=False, default=250.0)
    streak_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_active_date: Mapped[dt.date | None] = mapped_column(Date, nullable=True)
    strengths_summary_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    weaknesses_summary_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    coach_notes_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class RatingHistoryModel(Base):
    """Лог изменения рейтингов (rating_history)."""

    __tablename__ = "rating_history"
    __table_args__ = (Index("idx_rating_history_cat_time", "category", "recorded_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False)  # 'bot_play' | 'puzzles'
    rating_before: Mapped[int] = mapped_column(Integer, nullable=False)
    rating_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reference_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recorded_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class GameModel(Base):
    """Архив сыгранных, активных и импортированных партий (games)."""

    __tablename__ = "games"
    __table_args__ = (
        Index("idx_games_started_at", "started_at"),
        Index("idx_games_eco_result", "eco_code", "result", "player_color"),
        Index("idx_games_status", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="bot_match")
    external_game_url: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="in_progress")
    player_color: Mapped[str] = mapped_column(String(16), nullable=False, default="white")
    opponent_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Бот")
    opponent_elo: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bot_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_rated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    time_control: Mapped[str | None] = mapped_column(String(32), nullable=True)
    clock_state_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    hints_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    takebacks_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    initial_fen: Mapped[str] = mapped_column(Text, nullable=False)
    current_fen: Mapped[str] = mapped_column(Text, nullable=False)
    result: Mapped[str | None] = mapped_column(String(16), nullable=True, default="*")
    termination_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    eco_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    opening_name_ru: Mapped[str | None] = mapped_column(String(160), nullable=True)
    pgn_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_favorite: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    user_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    started_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    moves: Mapped[list[GameMoveModel]] = relationship(
        "GameMoveModel",
        back_populates="game",
        cascade="all, delete-orphan",
        order_by="GameMoveModel.ply",
    )


class GameMoveModel(Base):
    """Пошаговая структура ходов основной линии партии (game_moves)."""

    __tablename__ = "game_moves"
    __table_args__ = (
        UniqueConstraint("game_id", "ply", name="uq_game_moves_game_ply"),
        Index("idx_game_moves_classification", "classification", "phase"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("games.id", ondelete="CASCADE"), nullable=False
    )
    ply: Mapped[int] = mapped_column(Integer, nullable=False)
    move_uci: Mapped[str] = mapped_column(String(12), nullable=False)
    move_san: Mapped[str] = mapped_column(String(16), nullable=False)
    fen_before: Mapped[str] = mapped_column(Text, nullable=False)
    fen_after: Mapped[str] = mapped_column(Text, nullable=False)
    clock_remaining_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    phase: Mapped[str | None] = mapped_column(String(24), nullable=True)
    eval_cp: Mapped[int | None] = mapped_column(Integer, nullable=True)
    eval_mate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    win_prob_white: Mapped[float | None] = mapped_column(Float, nullable=True)
    win_prob_delta: Mapped[float | None] = mapped_column(Float, nullable=True)
    classification: Mapped[str | None] = mapped_column(String(24), nullable=True)
    best_move_uci: Mapped[str | None] = mapped_column(String(12), nullable=True)
    best_move_san: Mapped[str | None] = mapped_column(String(16), nullable=True)
    top_pv_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    tactical_motifs_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")

    game: Mapped[GameModel] = relationship("GameModel", back_populates="moves")


class OpeningProgressModel(Base):
    """Прогресс изучения каждого дебюта в тренажёре (opening_progress)."""

    __tablename__ = "opening_progress"

    opening_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    completed_plies: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
