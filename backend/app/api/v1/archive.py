"""API архива партий, статистики и резервного копирования."""

from __future__ import annotations

import datetime as dt
import io
import json
import uuid

import chess
import chess.pgn
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel

from app.domains.archive.store import GameArchive
from app.domains.chess_rules.service import build_move_record
from app.domains.game.manager import GameSessionManager
from app.schemas.chess import GameStateSchema, MoveRecordSchema

archive_router = APIRouter(prefix="/api/v1")


class ArchiveItem(BaseModel):
    game_id: str
    source: str
    created_at: str
    updated_at: str
    mode: str
    player_color: str
    difficulty: str
    status: str
    result_pgn: str
    reason_ru: str | None = None
    white: str
    black: str
    ply_count: int


class ArchiveDetail(ArchiveItem):
    initial_fen: str
    moves: list[MoveRecordSchema]
    pgn: str


class ImportPgnRequest(BaseModel):
    pgn: str


class ImportPgnResponse(BaseModel):
    imported: int
    skipped: int


class StatsResponse(BaseModel):
    total_games: int
    finished_games: int
    wins: int
    draws: int
    losses: int
    unfinished: int
    avg_plies: float
    by_difficulty: dict[str, dict[str, int]]


class BackupResponse(BaseModel):
    path: str
    size_bytes: int


def _archive(request: Request) -> GameArchive:
    return request.app.state.archive


def _item(row: dict) -> ArchiveItem:
    return ArchiveItem(**{k: row[k] for k in ArchiveItem.model_fields})


@archive_router.get("/archive", response_model=list[ArchiveItem])
async def list_archive(request: Request) -> list[ArchiveItem]:
    return [_item(r) for r in _archive(request).list()]


@archive_router.get("/archive/export", response_class=PlainTextResponse)
async def export_all(request: Request) -> PlainTextResponse:
    return PlainTextResponse(
        _archive(request).all_pgn(),
        media_type="application/x-chess-pgn",
        headers={"Content-Disposition": 'attachment; filename="chesslab_archive.pgn"'},
    )


@archive_router.post("/archive/import-pgn", response_model=ImportPgnResponse)
async def import_pgn(payload: ImportPgnRequest, request: Request) -> ImportPgnResponse:
    archive = _archive(request)
    stream = io.StringIO(payload.pgn)
    imported = skipped = 0
    while True:
        try:
            game = chess.pgn.read_game(stream)
        except Exception:
            skipped += 1
            break
        if game is None:
            break
        try:
            board = game.board()
            initial_fen = board.fen()
            ucis: list[str] = []
            for mv in game.mainline_moves():
                if mv not in board.legal_moves:
                    raise ValueError
                ucis.append(mv.uci())
                board.push(mv)
            if not ucis:
                skipped += 1
                continue
            result = game.headers.get("Result", "*")
            if result not in ("1-0", "0-1", "1/2-1/2"):
                result = "*"
            gid = uuid.uuid4().hex[:12]
            game.headers["Result"] = result
            pgn_text = str(game).strip()
            archive.upsert(
                game_id=gid,
                source="imported",
                mode="imported",
                player_color="white",
                difficulty="beginner",
                status="finished",
                result_pgn=result,
                reason_ru="Импортировано из PGN",
                white=game.headers.get("White", "?"),
                black=game.headers.get("Black", "?"),
                ply_count=len(ucis),
                initial_fen=initial_fen,
                payload={"game_id": gid, "initial_fen": initial_fen, "uci_moves": ucis,
                         "status": "finished", "mode": "free_play"},
                pgn=pgn_text,
            )
            imported += 1
        except ValueError:
            skipped += 1
    return ImportPgnResponse(imported=imported, skipped=skipped)


@archive_router.get("/archive/{game_id}", response_model=ArchiveDetail)
async def archive_detail(game_id: str, request: Request) -> ArchiveDetail:
    row = _archive(request).get(game_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Партия не найдена.")
    payload = json.loads(row["payload"])
    board = chess.Board(row["initial_fen"])
    moves: list[MoveRecordSchema] = []
    for i, uci in enumerate(payload.get("uci_moves", []), start=1):
        mv = chess.Move.from_uci(uci)
        moves.append(build_move_record(board, mv, ply=i))
    return ArchiveDetail(**_item(row).model_dump(), initial_fen=row["initial_fen"],
                         moves=moves, pgn=row["pgn"])


@archive_router.get("/archive/{game_id}/pgn", response_class=PlainTextResponse)
async def archive_pgn(game_id: str, request: Request) -> PlainTextResponse:
    row = _archive(request).get(game_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Партия не найдена.")
    return PlainTextResponse(
        row["pgn"] + "\n",
        media_type="application/x-chess-pgn",
        headers={"Content-Disposition": f'attachment; filename="chesslab_{game_id}.pgn"'},
    )


@archive_router.delete("/archive/{game_id}")
async def archive_delete(game_id: str, request: Request) -> dict[str, bool]:
    mgr: GameSessionManager = request.app.state.game_manager
    mgr.forget(game_id)
    if not _archive(request).delete(game_id):
        raise HTTPException(status_code=404, detail="Партия не найдена.")
    return {"ok": True}


@archive_router.post("/archive/{game_id}/resume", response_model=GameStateSchema)
async def archive_resume(game_id: str, request: Request) -> GameStateSchema:
    mgr: GameSessionManager = request.app.state.game_manager
    try:
        return mgr.resume_game(game_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@archive_router.get("/stats", response_model=StatsResponse)
async def stats(request: Request) -> StatsResponse:
    wins = draws = losses = unfinished = finished = 0
    plies = 0
    by_diff: dict[str, dict[str, int]] = {}
    rows = [r for r in _archive(request).list() if r["source"] == "played" and r["mode"] == "vs_computer"]
    for r in rows:
        plies += r["ply_count"]
        if r["status"] != "finished":
            unfinished += 1
            continue
        finished += 1
        d = by_diff.setdefault(r["difficulty"], {"wins": 0, "draws": 0, "losses": 0})
        res = r["result_pgn"]
        if res == "1/2-1/2":
            draws += 1
            d["draws"] += 1
        elif (res == "1-0") == (r["player_color"] == "white") and res in ("1-0", "0-1"):
            wins += 1
            d["wins"] += 1
        else:
            losses += 1
            d["losses"] += 1
    return StatsResponse(
        total_games=len(rows), finished_games=finished, wins=wins, draws=draws,
        losses=losses, unfinished=unfinished,
        avg_plies=round(plies / len(rows), 1) if rows else 0.0, by_difficulty=by_diff,
    )


def _backup_path(request: Request):
    stamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    return request.app.state.settings.data_dir / "backups" / f"chesslab_{stamp}.db"


@archive_router.post("/backup", response_model=BackupResponse)
async def create_backup(request: Request) -> BackupResponse:
    target = _archive(request).backup(_backup_path(request))
    return BackupResponse(path=str(target), size_bytes=target.stat().st_size)


@archive_router.get("/backup/download")
async def download_backup(request: Request) -> FileResponse:
    target = _archive(request).backup(_backup_path(request))
    return FileResponse(target, media_type="application/octet-stream", filename=target.name)
