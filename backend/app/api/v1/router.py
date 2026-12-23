"""HTTP API маршруты ChessLab v1 (Этапы 1–4): слоистая изоляция без бизнес-логики в роутере."""

from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path

import chess
from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse

from app.db.session import DatabaseManager
from app.domains.archive.service import ArchiveService
from app.domains.backup.service import BackupService
from app.domains.bots.profiles import BOT_PROFILES
from app.domains.chess_rules.service import compute_legal_destinations, validate_fen_string
from app.domains.engine.manager import EngineUnavailableError, StockfishManager
from app.domains.game.manager import GameSessionManager
from app.domains.openings.service import OpeningNotFoundError, OpeningsService
from app.domains.profile_stats.service import ProfileStatsService
from app.schemas.chess import (
    BotProfileSchema,
    CreateGameRequest,
    DifficultyPresetSchema,
    EngineMoveRequest,
    EngineStatusSchema,
    EvaluatePositionRequest,
    EvaluatePositionResponse,
    GameStateSchema,
    HintSchema,
    ImportFenRequest,
    LegalMovesRequest,
    LegalMovesResponse,
    MakeMoveRequest,
    UpdateEngineConfigRequest,
    ValidateFenRequest,
    ValidateFenResponse,
)
from app.schemas.openings import (
    CheckOpeningMoveBySquaresRequest,
    CheckOpeningMoveRequest,
    CheckOpeningMoveResponse,
    OpeningDetailSchema,
    OpeningListItemSchema,
    OpeningProgressSchema,
    SaveOpeningProgressRequest,
)
from app.schemas.stage4 import (
    ArchiveGameDetailSchema,
    ArchiveListResponse,
    BackupCreateResponse,
    BackupInfoSchema,
    BackupRestoreRequest,
    BackupRestoreResponse,
    ImportChessComRequest,
    ImportGamesResponse,
    ImportPgnRequest,
    PlayerProfileSchema,
    StatsOverviewResponse,
    UpdateArchiveGameRequest,
)

api_router = APIRouter(prefix="/api/v1")


def _engine_mgr(request: Request) -> StockfishManager:
    return request.app.state.engine_manager


def _game_mgr(request: Request) -> GameSessionManager:
    return request.app.state.game_manager


def _db_mgr(request: Request) -> DatabaseManager:
    return request.app.state.db_manager


def _archive_svc(request: Request) -> ArchiveService:
    return request.app.state.archive_service


def _stats_svc(request: Request) -> ProfileStatsService:
    return request.app.state.stats_service


def _backup_svc(request: Request) -> BackupService:
    return request.app.state.backup_service


def _openings_svc(request: Request) -> OpeningsService:
    return request.app.state.openings_service


# ---------------------------------------------------------------------------
# Система и движок Stockfish
# ---------------------------------------------------------------------------
@api_router.get("/system/health")
async def get_system_health(request: Request) -> dict[str, object]:
    engine_status = _engine_mgr(request).get_status()
    return {
        "status": "ok",
        "app": "ChessLab",
        "version": "0.4.0",
        "loopback_only": True,
        "data_dir": str(request.app.state.settings.data_dir),
        "database": _db_mgr(request).check_health(),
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


@api_router.get("/bots", response_model=list[BotProfileSchema])
async def get_bot_profiles() -> list[BotProfileSchema]:
    return [b.to_schema() for b in BOT_PROFILES]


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


@api_router.post("/chess/legal-moves", response_model=LegalMovesResponse)
async def legal_moves_endpoint(payload: LegalMovesRequest) -> LegalMovesResponse:
    """Легальные ходы из FEN для интерактивной доски (тренажёр дебютов и др.)."""
    valid, norm_fen, err = validate_fen_string(payload.fen)
    if not valid or norm_fen is None:
        return LegalMovesResponse(valid=False, error_ru=err)
    board = chess.Board(norm_fen)
    dests, _ = compute_legal_destinations(board)
    return LegalMovesResponse(
        valid=True,
        turn="white" if board.turn == chess.WHITE else "black",
        legal_dests=dests,
        is_check=board.is_check(),
    )


# ---------------------------------------------------------------------------
# Игровые сессии, часы и подсказки (Этапы 1–3)
# ---------------------------------------------------------------------------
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
        try:
            game = _game_mgr(request).get_game(game_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if game.mode == "vs_computer":
            raise HTTPException(status_code=503, detail="Движок Stockfish недоступен.")
    try:
        return _game_mgr(request).rematch(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/flag", response_model=GameStateSchema)
async def claim_clock_flag(game_id: str, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).claim_flag(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/games/{game_id}/hint", response_model=HintSchema)
async def request_game_hint(game_id: str, request: Request) -> HintSchema:
    try:
        return await _game_mgr(request).get_hint(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Архив партий, импорт PGN и Chess.com (Этап 4)
# ---------------------------------------------------------------------------
@api_router.get("/archive/games", response_model=ArchiveListResponse)
async def list_archive_games(
    request: Request,
    search: str | None = None,
    source: str | None = None,
    color: str | None = None,
    outcome: str | None = None,
    favorites_only: bool = False,
    tag: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> ArchiveListResponse:
    return _archive_svc(request).list_games(
        search=search,
        source=source,
        color=color,
        outcome=outcome,
        favorites_only=favorites_only,
        tag=tag,
        limit=limit,
        offset=offset,
    )


@api_router.get("/archive/export.pgn", response_class=PlainTextResponse)
async def export_archive_pgn(
    request: Request,
    ids: str | None = Query(default=None, description="Список ID через запятую"),
) -> PlainTextResponse:
    parsed_ids: list[int] | None = None
    if ids:
        parsed_ids = [int(x.strip()) for x in ids.split(",") if x.strip().isdigit()]
    content = _archive_svc(request).export_games_pgn(parsed_ids)
    return PlainTextResponse(
        content=content,
        media_type="application/x-chess-pgn; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="chesslab-games.pgn"'},
    )


@api_router.get("/archive/games/{archive_id}", response_model=ArchiveGameDetailSchema)
async def get_archive_game(archive_id: int, request: Request) -> ArchiveGameDetailSchema:
    try:
        return _archive_svc(request).get_game_detail(archive_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.patch("/archive/games/{archive_id}", response_model=ArchiveGameDetailSchema)
async def update_archive_game(
    archive_id: int,
    payload: UpdateArchiveGameRequest,
    request: Request,
) -> ArchiveGameDetailSchema:
    try:
        return _archive_svc(request).update_game_metadata(archive_id, payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.delete("/archive/games/{archive_id}")
async def delete_archive_game(archive_id: int, request: Request) -> dict[str, bool]:
    try:
        _archive_svc(request).delete_game(archive_id)
        return {"deleted": True}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/archive/games/{archive_id}/open", response_model=GameStateSchema)
async def open_archive_game_on_board(archive_id: int, request: Request) -> GameStateSchema:
    try:
        return _game_mgr(request).load_archive_game_onto_board(archive_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/archive/import/pgn", response_model=ImportGamesResponse)
async def import_pgn_games(payload: ImportPgnRequest, request: Request) -> ImportGamesResponse:
    return _archive_svc(request).import_pgn_batch(
        payload.pgn_text,
        source="pgn_import",
        default_player_name=payload.default_player_name,
        extra_tags=payload.tags,
    )


@api_router.post("/archive/import/chesscom", response_model=ImportGamesResponse)
async def import_chesscom_games(
    payload: ImportChessComRequest,
    request: Request,
) -> ImportGamesResponse:
    try:
        return await _archive_svc(request).import_from_chesscom(
            username=payload.username,
            max_archives=payload.max_archives,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Профиль игрока и Статистика (Этап 4)
# ---------------------------------------------------------------------------
@api_router.get("/profile", response_model=PlayerProfileSchema)
async def get_player_profile(request: Request) -> PlayerProfileSchema:
    return _stats_svc(request).get_profile()


@api_router.get("/stats/overview", response_model=StatsOverviewResponse)
async def get_stats_overview(request: Request) -> StatsOverviewResponse:
    return _stats_svc(request).get_stats_overview()


# ---------------------------------------------------------------------------
# Тренажёр дебютов (Этап 6)
# ---------------------------------------------------------------------------
@api_router.get("/openings", response_model=list[OpeningListItemSchema])
async def list_openings(request: Request) -> list[OpeningListItemSchema]:
    return _openings_svc(request).list_openings()


@api_router.get("/openings/{opening_id}", response_model=OpeningDetailSchema)
async def get_opening_detail(opening_id: str, request: Request) -> OpeningDetailSchema:
    try:
        return _openings_svc(request).get_opening_detail(opening_id)
    except OpeningNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/openings/{opening_id}/check", response_model=CheckOpeningMoveResponse)
async def check_opening_move(
    opening_id: str,
    payload: CheckOpeningMoveRequest,
    request: Request,
) -> CheckOpeningMoveResponse:
    try:
        return _openings_svc(request).check_move(opening_id, payload)
    except OpeningNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/openings/{opening_id}/check-square", response_model=CheckOpeningMoveResponse)
async def check_opening_move_by_squares(
    opening_id: str,
    payload: CheckOpeningMoveBySquaresRequest,
    request: Request,
) -> CheckOpeningMoveResponse:
    """Проверка хода тренажёра по клеткам доски (from/to) для интерактивной игры."""
    try:
        return _openings_svc(request).check_move_by_squares(opening_id, payload)
    except OpeningNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@api_router.post("/openings/{opening_id}/progress", response_model=OpeningProgressSchema)
async def save_opening_progress(
    opening_id: str,
    payload: SaveOpeningProgressRequest,
    request: Request,
) -> OpeningProgressSchema:
    try:
        return _openings_svc(request).save_progress(opening_id, payload)
    except OpeningNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Резервное копирование и восстановление SQLite (Этап 4)
# ---------------------------------------------------------------------------
@api_router.get("/system/backups", response_model=list[BackupInfoSchema])
async def list_system_backups(request: Request) -> list[BackupInfoSchema]:
    return _backup_svc(request).list_backups()


@api_router.post("/system/backups", response_model=BackupCreateResponse)
async def create_system_backup(request: Request) -> BackupCreateResponse:
    info = _backup_svc(request).create_backup()
    return BackupCreateResponse(
        backup=info,
        message_ru=f"Резервная копия {info.filename} успешно создана.",
    )


@api_router.get("/system/backups/{filename}")
async def download_system_backup(filename: str, request: Request) -> FileResponse:
    try:
        path = _backup_svc(request).resolve_backup_file(filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return FileResponse(path, media_type="application/gzip", filename=path.name)


@api_router.post("/system/backups/restore", response_model=BackupRestoreResponse)
async def restore_system_backup(
    payload: BackupRestoreRequest,
    request: Request,
) -> BackupRestoreResponse:
    try:
        return _backup_svc(request).restore_backup_by_name(payload.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@api_router.post("/system/backups/restore-upload", response_model=BackupRestoreResponse)
async def restore_uploaded_backup(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
) -> BackupRestoreResponse:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Загруженный файл пуст.")
    with tempfile.NamedTemporaryFile(
        prefix="chesslab-upload-", suffix=".tar.gz", delete=False
    ) as tf:
        tf.write(raw_bytes)
        tmp_path = Path(tf.name)
    try:
        res = _backup_svc(request).restore_from_archive_path(tmp_path)
        res.restored_filename = file.filename or tmp_path.name
        return res
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        tmp_path.unlink(missing_ok=True)
