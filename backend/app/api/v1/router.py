"""HTTP API маршруты ChessLab v1."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Request

from app.domains.chess_rules.service import validate_fen_string
from app.domains.engine.manager import EngineUnavailableError, StockfishManager
from app.domains.game.manager import GameSessionManager
from app.schemas.chess import (
    CreateGameRequest,
    DifficultyPresetSchema,
    EngineMoveRequest,
    EngineStatusSchema,
    EvaluatePositionRequest,
    EvaluatePositionResponse,
    GameStateSchema,
    ImportFenRequest,
    MakeMoveRequest,
    UpdateEngineConfigRequest,
    ValidateFenRequest,
    ValidateFenResponse,
)

api_router = APIRouter(prefix="/api/v1")


def _engine_mgr(request: Request) -> StockfishManager:
    return request.app.state.engine_manager


def _game_mgr(request: Request) -> GameSessionManager:
    return request.app.state.game_manager


@api_router.get("/system/health")
async def get_system_health(request: Request) -> dict[str, object]:
    engine_status = _engine_mgr(request).get_status()
    return {
        "status": "ok",
        "app": "ChessLab",
        "version": "0.2.0",
        "loopback_only": True,
        "data_dir": str(request.app.state.settings.data_dir),
        "engine": engine_status.model_dump(),
        "llm": {
            "configured": False,
            "status_ru": "Не подключена (этап 7)",
        },
    }


@api_router.get("/engine/status", response_model=EngineStatusSchema)
async def get_engine_status(request: Request) -> EngineStatusSchema:
    return _engine_mgr(request).get_status()


@api_router.get("/engine/presets", response_model=list[DifficultyPresetSchema])
async def get_engine_presets(request: Request) -> list[DifficultyPresetSchema]:
    return _engine_mgr(request).get_presets()


@api_router.put("/engine/config", response_model=EngineStatusSchema)
async def update_engine_config(
    payload: UpdateEngineConfigRequest,
    request: Request,
) -> EngineStatusSchema:
    fields_set = payload.model_fields_set
    try:
        return await _engine_mgr(request).update_config(
            custom_path=payload.custom_path,
            threads=payload.threads,
            hash_mb=payload.hash_mb,
            update_custom_path="custom_path" in fields_set,
        )
    except (ValueError, EngineUnavailableError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/engine/evaluate", response_model=EvaluatePositionResponse)
async def evaluate_position(
    payload: EvaluatePositionRequest,
    request: Request,
) -> EvaluatePositionResponse:
    valid, norm_fen, err = validate_fen_string(payload.fen)
    if not valid or not norm_fen:
        raise HTTPException(status_code=400, detail=err or "Некорректная строка FEN.")
    try:
        return await _engine_mgr(request).evaluate_position(
            fen=norm_fen,
            multipv=payload.multipv,
            depth=payload.depth,
        )
    except asyncio.CancelledError as exc:
        raise HTTPException(status_code=499, detail="Оценка отменена новым запросом.") from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@api_router.post("/chess/validate-fen", response_model=ValidateFenResponse)
async def validate_fen_endpoint(payload: ValidateFenRequest) -> ValidateFenResponse:
    valid, norm_fen, err = validate_fen_string(payload.fen)
    return ValidateFenResponse(valid=valid, normalized_fen=norm_fen, error_ru=err)


@api_router.get("/games/current", response_model=GameStateSchema | None)
async def get_current_game(request: Request) -> GameStateSchema | None:
    return _game_mgr(request).get_current_game()


@api_router.post("/games", response_model=GameStateSchema)
async def create_new_game(payload: CreateGameRequest, request: Request) -> GameStateSchema:
    if payload.mode == "vs_computer" and not _engine_mgr(request).get_status().available:
        raise HTTPException(
            status_code=503,
            detail="Движок Stockfish не найден. Укажите путь к Stockfish в настройках или выберите свободную игру за обе стороны.",
        )
    try:
        return _game_mgr(request).create_game(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/games/import-fen", response_model=GameStateSchema)
async def import_fen_game(payload: ImportFenRequest, request: Request) -> GameStateSchema:
    if payload.mode == "vs_computer" and not _engine_mgr(request).get_status().available:
        raise HTTPException(
            status_code=503,
            detail="Движок Stockfish недоступен. Для игры против компьютера настройте путь к движку.",
        )
    try:
        return _game_mgr(request).import_fen(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.get("/games/{game_id}", response_model=GameStateSchema)
async def get_game_by_id(game_id: str, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).get_game(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/moves", response_model=GameStateSchema)
async def make_move(
    game_id: str,
    payload: MakeMoveRequest,
    request: Request,
) -> GameStateSchema:
    try:
        return _game_mgr(request).make_player_move(game_id, payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/engine-move", response_model=GameStateSchema)
async def make_engine_move(
    game_id: str,
    request: Request,
    payload: EngineMoveRequest | None = None,
) -> GameStateSchema:
    expected_version = payload.expected_version if payload else None
    try:
        return await _game_mgr(request).make_engine_move(
            game_id=game_id,
            expected_version=expected_version,
        )
    except asyncio.CancelledError as exc:
        raise HTTPException(status_code=499, detail="Вычисление хода компьютера отменено.") from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/undo", response_model=GameStateSchema)
async def undo_move(game_id: str, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).undo_move(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/resign", response_model=GameStateSchema)
async def resign_game(game_id: str, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).resign(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/rematch", response_model=GameStateSchema)
async def rematch_game(game_id: str, request: Request) -> GameStateSchema:
    if not _engine_mgr(request).get_status().available:
        game = _game_mgr(request).get_game(game_id)
        if game.mode == "vs_computer":
            raise HTTPException(status_code=503, detail="Движок Stockfish недоступен.")
    try:
        return _game_mgr(request).rematch(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/claim-draw", response_model=GameStateSchema)
async def claim_draw(game_id: str, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).claim_draw(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
