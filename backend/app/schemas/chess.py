"""Pydantic-схемы API для партий, ходов, FEN/PGN и движка Stockfish."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

GameMode = Literal["vs_computer", "free_play"]
PlayerColorChoice = Literal["white", "black", "random"]
PieceColor = Literal["white", "black"]
DifficultyId = Literal["beginner", "amateur", "club", "strong", "maximum"]
GameStatus = Literal["active", "finished"]
PlayMode = Literal["training", "rated"]
BotStyle = Literal["cautious", "positional", "aggressive", "balanced"]


class BotProfileSchema(BaseModel):
    id: str
    name_ru: str
    style: BotStyle
    style_ru: str
    level: int
    strength_ru: str
    description_ru: str


class TimeControlSchema(BaseModel):
    initial_seconds: int = Field(default=0, ge=0, le=3 * 3600)
    increment_seconds: int = Field(default=0, ge=0, le=180)


class ClockStateSchema(BaseModel):
    initial_ms: int
    increment_ms: int
    white_ms: int
    black_ms: int
    running: PieceColor | None = None


class BlunderWarningSchema(BaseModel):
    move_san: str
    severity: Literal["mate", "material"]
    message_ru: str
    threat_uci: str | None = None
    squares: list[str] = Field(default_factory=list)


class HintSchema(BaseModel):
    uci: str
    from_square: str
    to_square: str
    san_ru: str
    explanation_ru: str
    source: Literal["engine", "heuristic"]
    hints_used: int


class DifficultyPresetSchema(BaseModel):
    id: DifficultyId
    title_ru: str
    subtitle_ru: str
    description_ru: str


class MoveRecordSchema(BaseModel):
    ply: int
    move_number: int
    color: PieceColor
    uci: str
    san: str
    san_ru: str
    san_figurine: str
    from_square: str
    to_square: str
    fen_after: str
    is_capture: bool
    is_check: bool
    check_square: str | None = None
    is_checkmate: bool
    is_castling: bool
    promotion: str | None = None


class MaterialStateSchema(BaseModel):
    captured_by_white: list[str] = Field(
        default_factory=list,
        description="Символы фигур чёрных ('p','n','b','r','q'), взятых белыми",
    )
    captured_by_black: list[str] = Field(
        default_factory=list,
        description="Символы фигур белых ('P','N','B','R','Q'), взятых чёрными",
    )
    white_advantage: int = Field(
        default=0,
        description="Материальный перевес белых в пешках (>0 в пользу белых, <0 в пользу чёрных)",
    )


class GameResultSchema(BaseModel):
    result_pgn: Literal["1-0", "0-1", "1/2-1/2", "*"]
    winner: PieceColor | None = None
    reason_code: str
    reason_ru: str
    title_ru: str


class GameStateSchema(BaseModel):
    game_id: str
    version: int
    mode: GameMode
    player_color: PieceColor
    difficulty: DifficultyId
    difficulty_title_ru: str
    opponent_name_ru: str
    status: GameStatus
    initial_fen: str
    fen: str
    turn: PieceColor
    ply_count: int
    fullmove_number: int
    is_check: bool
    check_square: str | None = None
    last_move: tuple[str, str] | None = None
    legal_dests: dict[str, list[str]]
    promotion_dests: list[str] = Field(
        default_factory=list,
        description="Пары 'from+to' (например 'e7e8'), требующие выбора фигуры превращения",
    )
    moves: list[MoveRecordSchema]
    material: MaterialStateSchema
    result: GameResultSchema | None = None
    pgn: str
    awaiting_engine: bool = False
    can_undo: bool = False
    draw_warning_ru: str | None = None
    play_mode: PlayMode = "training"
    bot: BotProfileSchema | None = None
    time_control: TimeControlSchema | None = None
    clock: ClockStateSchema | None = None
    blunder_warning: BlunderWarningSchema | None = None
    hints_used: int = 0
    takebacks_used: int = 0
    rating_delta: int | None = None
    player_rating_after: int | None = None
    eco_code: str | None = None
    opening_name_ru: str | None = None
    archive_game_id: int | None = None


class CreateGameRequest(BaseModel):
    mode: GameMode = "vs_computer"
    color: PlayerColorChoice = "white"
    difficulty: DifficultyId = "beginner"
    initial_fen: str | None = None
    bot_id: str | None = None
    play_mode: PlayMode = "training"
    time_control: TimeControlSchema | None = None


class MakeMoveRequest(BaseModel):
    from_square: str = Field(..., min_length=2, max_length=2)
    to_square: str = Field(..., min_length=2, max_length=2)
    promotion: Literal["q", "r", "b", "n"] | None = None


class EngineMoveRequest(BaseModel):
    expected_version: int | None = None


class ImportFenRequest(BaseModel):
    fen: str
    mode: GameMode = "free_play"
    color: PlayerColorChoice = "white"
    difficulty: DifficultyId = "beginner"


class ValidateFenRequest(BaseModel):
    fen: str


class ValidateFenResponse(BaseModel):
    valid: bool
    normalized_fen: str | None = None
    error_ru: str | None = None


class LegalMovesRequest(BaseModel):
    fen: str


class LegalMovesResponse(BaseModel):
    valid: bool
    turn: PieceColor | None = None
    legal_dests: dict[str, list[str]] = Field(default_factory=dict)
    is_check: bool = False
    error_ru: str | None = None


class EngineStatusSchema(BaseModel):
    available: bool
    engine_name: str | None = None
    resolved_path: str | None = None
    custom_path: str | None = None
    threads: int
    hash_mb: int
    error_ru: str | None = None
    install_hint_ru: str = "В Kubuntu установите пакет командой: sudo apt install stockfish"


class UpdateEngineConfigRequest(BaseModel):
    custom_path: str | None = None
    threads: int | None = Field(default=None, ge=1, le=8)
    hash_mb: int | None = Field(default=None, ge=16, le=512)


class EngineLineSchema(BaseModel):
    multipv: int
    eval_cp: int | None = None
    eval_mate: int | None = None
    win_percent_white: float
    pv_uci: list[str]
    pv_san: list[str]
    pv_figurine: list[str]
    pv_ru: list[str]


class EvaluatePositionRequest(BaseModel):
    fen: str
    multipv: int = Field(default=3, ge=1, le=3)
    depth: int = Field(default=12, ge=4, le=18)


class EvaluatePositionResponse(BaseModel):
    fen: str
    engine_name: str
    eval_cp: int | None = None
    eval_mate: int | None = None
    win_percent_white: float
    lines: list[EngineLineSchema]
