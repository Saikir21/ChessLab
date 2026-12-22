"""Профили ботов: характер игры и параметры ослабления Stockfish.

Рейтинги Elo намеренно не указываются: сила задаётся относительным уровнем 1–6,
монотонность которого подтверждается калибровочными тестами.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.schemas.chess import BotProfileSchema, BotStyle, DifficultyId

STYLE_TITLES_RU: dict[BotStyle, str] = {
    "cautious": "Осторожный",
    "positional": "Позиционный",
    "aggressive": "Атакующий",
    "balanced": "Универсальный",
}


@dataclass(frozen=True)
class BotProfile:
    id: str
    name_ru: str
    style: BotStyle
    level: int
    strength_ru: str
    description_ru: str
    # Параметры поиска кандидатов
    multipv: int
    nodes: int
    think_time: float
    # Параметры «человеческого» выбора
    temperature: float  # cp; 0 — всегда лучший ход
    blunder_chance: float
    max_blunder_loss: int  # максимальная потеря (cp) при случайном промахе
    style_weight: float  # масштаб стилевых бонусов (cp)

    def to_schema(self) -> BotProfileSchema:
        return BotProfileSchema(
            id=self.id,
            name_ru=self.name_ru,
            style=self.style,
            style_ru=STYLE_TITLES_RU[self.style],
            level=self.level,
            strength_ru=self.strength_ru,
            description_ru=self.description_ru,
        )


BOT_PROFILES: list[BotProfile] = [
    BotProfile(
        id="petya",
        name_ru="Петя",
        style="cautious",
        level=1,
        strength_ru="Новичок",
        description_ru="Играет осторожно, бережёт фигуры, но часто не замечает тактику соперника. "
        "Отличный первый спарринг-партнёр.",
        multipv=12,
        nodes=80,
        think_time=0.08,
        temperature=220.0,
        blunder_chance=0.26,
        max_blunder_loss=700,
        style_weight=60.0,
    ),
    BotProfile(
        id="anya",
        name_ru="Аня",
        style="aggressive",
        level=2,
        strength_ru="Начинающий",
        description_ru="Любит шахи и взятия, смело атакует короля и иногда жертвует лишнее.",
        multipv=10,
        nodes=200,
        think_time=0.1,
        temperature=140.0,
        blunder_chance=0.16,
        max_blunder_loss=500,
        style_weight=70.0,
    ),
    BotProfile(
        id="misha",
        name_ru="Миша",
        style="positional",
        level=3,
        strength_ru="Любитель",
        description_ru="Спокойно развивает фигуры, рокирует и борется за центр. Реже ошибается.",
        multipv=8,
        nodes=500,
        think_time=0.14,
        temperature=80.0,
        blunder_chance=0.08,
        max_blunder_loss=350,
        style_weight=45.0,
    ),
    BotProfile(
        id="olga",
        name_ru="Ольга",
        style="aggressive",
        level=4,
        strength_ru="Уверенный любитель",
        description_ru="Острая тактическая игра: наказывает за незащищённые фигуры и ищет атаку.",
        multipv=6,
        nodes=1500,
        think_time=0.2,
        temperature=40.0,
        blunder_chance=0.04,
        max_blunder_loss=220,
        style_weight=30.0,
    ),
    BotProfile(
        id="viktor",
        name_ru="Виктор",
        style="positional",
        level=5,
        strength_ru="Клубный игрок",
        description_ru="Позиционный клубный шахматист: точный расчёт и редкие неточности.",
        multipv=4,
        nodes=6000,
        think_time=0.3,
        temperature=15.0,
        blunder_chance=0.01,
        max_blunder_loss=120,
        style_weight=12.0,
    ),
    BotProfile(
        id="stockfish",
        name_ru="Stockfish",
        style="balanced",
        level=6,
        strength_ru="Максимум",
        description_ru="Полная сила движка без искусственного ослабления.",
        multipv=1,
        nodes=400_000,
        think_time=0.6,
        temperature=0.0,
        blunder_chance=0.0,
        max_blunder_loss=0,
        style_weight=0.0,
    ),
]

BOTS_BY_ID: dict[str, BotProfile] = {b.id: b for b in BOT_PROFILES}

# Совместимость с API Этапов 1–2 (поле difficulty)
DIFFICULTY_TO_BOT: dict[DifficultyId, str] = {
    "beginner": "petya",
    "amateur": "misha",
    "club": "viktor",
    "strong": "viktor",
    "maximum": "stockfish",
}

DEFAULT_BOT_ID = "petya"


def resolve_bot(bot_id: str | None, difficulty: DifficultyId | None = None) -> BotProfile:
    if bot_id:
        bot = BOTS_BY_ID.get(bot_id)
        if bot is None:
            raise ValueError(f"Бот '{bot_id}' не найден.")
        return bot
    if difficulty:
        return BOTS_BY_ID[DIFFICULTY_TO_BOT[difficulty]]
    return BOTS_BY_ID[DEFAULT_BOT_ID]
