"""Схемы API тренажёра дебютов (раздел «Дебюты», этап 6)."""

from __future__ import annotations

import datetime as dt

from pydantic import BaseModel, Field


class OpeningListItemSchema(BaseModel):
    """Краткое описание дебюта для списка."""

    id: str
    name_ru: str
    eco: str
    description_ru: str
    ideas_ru: list[str] = Field(default_factory=list)
    move_count: int
    completed_plies: int = 0
    is_completed: bool = False


class OpeningMoveSchema(BaseModel):
    """Один ход основной линии с объяснением и подсказкой."""

    ply: int
    san: str
    from_square: str
    to_square: str
    explanation_ru: str
    hint_ru: str


class OpeningDetailSchema(BaseModel):
    """Полное описание дебюта: метаданные, линия ходов и прогресс."""

    id: str
    name_ru: str
    eco: str
    description_ru: str
    ideas_ru: list[str] = Field(default_factory=list)
    moves: list[OpeningMoveSchema] = Field(default_factory=list)
    # FEN начальной позиции и FEN после каждого полухода линии (для доски фронтенда).
    initial_fen: str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    fens: list[str] = Field(default_factory=list)
    completed_plies: int = 0
    is_completed: bool = False


class OpeningProgressSchema(BaseModel):
    """Сохранённый прогресс по дебюту."""

    opening_id: str
    completed_plies: int
    is_completed: bool
    attempts: int
    updated_at: dt.datetime


class CheckOpeningMoveRequest(BaseModel):
    """Запрос проверки хода тренажёра: номер полухода (1-based) и SAN-ход игрока."""

    ply: int = Field(ge=1)
    san: str = Field(min_length=1, max_length=16)


class CheckOpeningMoveBySquaresRequest(BaseModel):
    """Запрос проверки хода по клеткам доски (интерактивный тренажёр).

    Доска Chessground возвращает исходную и целевую клетки; backend через
    python-chess преобразует их в SAN и проверяет соответствие линии дебюта.
    """

    ply: int = Field(ge=1)
    from_square: str = Field(min_length=2, max_length=2)
    to_square: str = Field(min_length=2, max_length=2)
    promotion: str | None = Field(default=None, min_length=1, max_length=1)


class CheckOpeningMoveResponse(BaseModel):
    """Результат проверки хода."""

    correct: bool
    message_ru: str
    expected_san: str | None = None
    hint_ru: str
    explanation_ru: str | None = None
    completed_plies: int
    is_finished: bool


class SaveOpeningProgressRequest(BaseModel):
    """Запрос ручного сохранения прогресса (например, после демонстрации)."""

    completed_plies: int = Field(ge=0)
