"""Локальный архив партий в SQLite (CHESSLAB_DATA_DIR/chesslab.db)."""

from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    game_id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'played',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    mode TEXT NOT NULL,
    player_color TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    status TEXT NOT NULL,
    result_pgn TEXT NOT NULL DEFAULT '*',
    reason_ru TEXT,
    white TEXT NOT NULL,
    black TEXT NOT NULL,
    ply_count INTEGER NOT NULL DEFAULT 0,
    initial_fen TEXT NOT NULL,
    payload TEXT NOT NULL,
    pgn TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_updated ON games(updated_at DESC);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
"""

SUMMARY_COLS = (
    "game_id, source, created_at, updated_at, mode, player_color, difficulty, "
    "status, result_pgn, reason_ru, white, black, ply_count"
)


def _now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


class GameArchive:
    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._path = data_dir / "chesslab.db"
        self._lock = threading.Lock()
        data_dir.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(self._path, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        with self._lock:
            self._db.executescript(SCHEMA)
            self._db.commit()

    @property
    def path(self) -> Path:
        return self._path

    def upsert(
        self,
        *,
        game_id: str,
        source: str,
        mode: str,
        player_color: str,
        difficulty: str,
        status: str,
        result_pgn: str,
        reason_ru: str | None,
        white: str,
        black: str,
        ply_count: int,
        initial_fen: str,
        payload: dict[str, Any],
        pgn: str,
        is_current: bool = False,
    ) -> None:
        now = _now()
        with self._lock:
            self._db.execute(
                """INSERT INTO games (game_id, source, created_at, updated_at, mode, player_color,
                   difficulty, status, result_pgn, reason_ru, white, black, ply_count,
                   initial_fen, payload, pgn)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(game_id) DO UPDATE SET updated_at=excluded.updated_at,
                   status=excluded.status, result_pgn=excluded.result_pgn,
                   reason_ru=excluded.reason_ru, white=excluded.white, black=excluded.black,
                   ply_count=excluded.ply_count, payload=excluded.payload, pgn=excluded.pgn""",
                (game_id, source, now, now, mode, player_color, difficulty, status,
                 result_pgn, reason_ru, white, black, ply_count, initial_fen,
                 json.dumps(payload, ensure_ascii=False), pgn),
            )
            if is_current:
                self._db.execute(
                    "INSERT INTO meta(key,value) VALUES('current_game_id',?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (game_id,),
                )
            self._db.commit()

    def set_current(self, game_id: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO meta(key,value) VALUES('current_game_id',?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (game_id,),
            )
            self._db.commit()

    def current_payload(self) -> dict[str, Any] | None:
        with self._lock:
            row = self._db.execute(
                "SELECT g.payload FROM meta m JOIN games g ON g.game_id=m.value "
                "WHERE m.key='current_game_id'"
            ).fetchone()
        return json.loads(row["payload"]) if row else None

    def get(self, game_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._db.execute("SELECT * FROM games WHERE game_id=?", (game_id,)).fetchone()
        return dict(row) if row else None

    def list(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._db.execute(
                f"SELECT {SUMMARY_COLS} FROM games WHERE ply_count>0 ORDER BY updated_at DESC, rowid DESC"
            ).fetchall()
        return [dict(r) for r in rows]

    def delete(self, game_id: str) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM games WHERE game_id=?", (game_id,))
            self._db.execute("DELETE FROM meta WHERE key='current_game_id' AND value=?", (game_id,))
            self._db.commit()
        return cur.rowcount > 0

    def all_pgn(self) -> str:
        with self._lock:
            rows = self._db.execute(
                "SELECT pgn FROM games WHERE ply_count>0 ORDER BY created_at, rowid"
            ).fetchall()
        return "\n\n".join(r["pgn"] for r in rows) + ("\n" if rows else "")

    def backup(self, target: Path) -> Path:
        target.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            dest = sqlite3.connect(target)
            try:
                self._db.backup(dest)
            finally:
                dest.close()
        return target
