"""Экспорт всех ORM-моделей для регистрации в Base.metadata и Alembic."""

from app.models.db_models import (
    AppSettingModel,
    GameModel,
    GameMoveModel,
    PlayerProfileModel,
    RatingHistoryModel,
    utcnow,
)

__all__ = [
    "AppSettingModel",
    "GameModel",
    "GameMoveModel",
    "PlayerProfileModel",
    "RatingHistoryModel",
    "utcnow",
]
