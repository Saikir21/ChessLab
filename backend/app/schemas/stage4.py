"""Схемы API для Этапа 4: Архив партий, импорт PGN и Chess.com, Статистика, Профиль и Бэкапы."""

from __future__ import annotations

import datetime as dt
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.chess import PieceColor

GameSourceType = Literal[
    "bot_match",
    "opening_sparring",
    "chesscom_import",
    "pgn_import",
    "custom_position",
]


class PlayerProfileSchema(BaseModel):
    display_name: str
    bot_rating_elo: int
    puzzle_rating: int
    streak_days: int
    last_active_date: dt.date | None = None
    updated_at: dt.datetime


class RatingHistoryPointSchema(BaseModel):
    id: int
    category: str
    rating_before: int
    rating_after: int
    delta: int
    reference_id: int | None = None
    recorded_at: dt.datetime


class ArchiveGameSummarySchema(BaseModel):
    id: int
    public_id: str
    source: str
    external_game_url: str | None = None
    status: str
    player_color: str
    opponent_name: str
    opponent_elo: int | None = None
    bot_id: str | None = None
    is_rated: bool
    time_control: str | None = None
    result: str | None = None
    termination_reason: str | None = None
    eco_code: str | None = None
    opening_name_ru: str | None = None
    ply_count: int = 0
    is_favorite: bool
    tags: list[str] = Field(default_factory=list)
    user_notes: str = ""
    started_at: dt.datetime
    finished_at: dt.datetime | None = None


class ArchiveGameMoveSchema(BaseModel):
    ply: int
    move_uci: str
    move_san: str
    fen_before: str
    fen_after: str
    clock_remaining_ms: int | None = None
    phase: str | None = None


class ArchiveGameDetailSchema(ArchiveGameSummarySchema):
    initial_fen: str
    current_fen: str
    pgn_text: str
    moves: list[ArchiveGameMoveSchema] = Field(default_factory=list)


class ArchiveListResponse(BaseModel):
    total: int
    items: list[ArchiveGameSummarySchema]


class UpdateArchiveGameRequest(BaseModel):
    is_favorite: bool | None = None
    tags: list[str] | None = None
    user_notes: str | None = None


class ImportPgnRequest(BaseModel):
    pgn_text: str = Field(..., min_length=2)
    default_player_name: str | None = None
    tags: list[str] = Field(default_factory=list)


class ImportChessComRequest(BaseModel):
    username: str = Field(default="Sainkir", min_length=2, max_length=60)
    max_archives: int = Field(default=6, ge=1, le=60)


class ImportGamesResponse(BaseModel):
    imported_count: int
    skipped_duplicates: int
    failed_count: int
    message_ru: str
    imported_ids: list[int] = Field(default_factory=list)


class ColorPerformanceSchema(BaseModel):
    games: int = 0
    wins: int = 0
    draws: int = 0
    losses: int = 0
    win_rate_pct: float = 0.0


class OpeningStatItemSchema(BaseModel):
    eco_code: str
    opening_name_ru: str
    games: int
    wins: int
    draws: int
    losses: int
    win_rate_pct: float


class DailyActivityPointSchema(BaseModel):
    date: str
    games_count: int


class StatsOverviewResponse(BaseModel):
    profile: PlayerProfileSchema
    total_games: int
    completed_games: int
    in_progress_games: int
    rated_games: int
    imported_games: int
    overall: ColorPerformanceSchema
    as_white: ColorPerformanceSchema
    as_black: ColorPerformanceSchema
    rating_history: list[RatingHistoryPointSchema]
    top_openings: list[OpeningStatItemSchema]
    recent_activity: list[DailyActivityPointSchema]


class BackupInfoSchema(BaseModel):
    filename: str
    created_at: str
    size_bytes: int
    games_count: int | None = None
    alembic_revision: str | None = None


class BackupCreateResponse(BaseModel):
    backup: BackupInfoSchema
    message_ru: str


class BackupRestoreRequest(BaseModel):
    filename: str = Field(..., min_length=5, max_length=160)


class BackupRestoreResponse(BaseModel):
    restored_filename: str
    games_count: int
    player_rating: int
    message_ru: str


class ActiveColorHint(BaseModel):
    color: PieceColor
