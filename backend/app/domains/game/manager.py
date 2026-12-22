"""Менеджер игровых сессий ChessLab (Этапы 1–2).

Поддерживает:
- игру против компьютера (Stockfish) и свободную игру за обе стороны;
- выбор белого, чёрного или случайного цвета;
- автосохранение текущей активной партии в CHESSLAB_DATA_DIR/current_game.json;
- отмену хода (Takeback), сдачу, реванш, импорт произвольного FEN и экспорт PGN;
- немедленную отмену устаревших вычислений Stockfish при новой партии, отмене хода или смене позиции.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import random
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import chess

from app.domains.chess_rules.service import (
    build_move_record,
    calculate_material_and_captures,
    compute_legal_destinations,
    detect_game_termination,
    export_game_pgn,
    resolve_user_move,
    validate_fen_string,
)
from app.domains.engine.manager import DIFFICULTY_TITLES_RU, StockfishManager
from app.schemas.chess import (
    CreateGameRequest,
    DifficultyId,
    GameMode,
    GameResultSchema,
    GameStateSchema,
    GameStatus,
    ImportFenRequest,
    MakeMoveRequest,
    MoveRecordSchema,
    PieceColor,
)


@dataclass
class GameSession:
    game_id: str
    mode: GameMode
    player_color: PieceColor
    difficulty: DifficultyId
    initial_fen: str = chess.STARTING_FEN
    uci_moves: list[str] = field(default_factory=list)
    status: GameStatus = "active"
    manual_result: GameResultSchema | None = None
    version: int = 1
    started_date: dt.date = field(default_factory=dt.date.today)
    engine_task: asyncio.Task[Any] | None = field(default=None, repr=False)


class GameSessionManager:
    """Управляет текущей и недавними игровыми сессиями одного локального пользователя."""

    MIN_BOT_PACE_SECONDS = 0.24

    def __init__(self, data_dir: Path, engine_manager: StockfishManager) -> None:
        self._data_dir = data_dir
        self._state_file = data_dir / "current_game.json"
        self._engine = engine_manager
        self._sessions: dict[str, GameSession] = {}
        self._current_game_id: str | None = None
        self._load_persisted_session()

    def _load_persisted_session(self) -> None:
        if not self._state_file.exists():
            return
        try:
            raw = json.loads(self._state_file.read_text(encoding="utf-8"))
            valid, norm_fen, _ = validate_fen_string(raw.get("initial_fen", chess.STARTING_FEN))
            if not valid or not norm_fen:
                return
            board = chess.Board(norm_fen)
            uci_moves: list[str] = []
            for uci in raw.get("uci_moves", []):
                mv = chess.Move.from_uci(uci)
                if mv not in board.legal_moves:
                    return
                board.push(mv)
                uci_moves.append(uci)

            manual_res = None
            if raw.get("manual_result"):
                manual_res = GameResultSchema.model_validate(raw["manual_result"])

            session = GameSession(
                game_id=str(raw.get("game_id") or uuid.uuid4().hex[:12]),
                mode=raw.get("mode", "vs_computer"),
                player_color=raw.get("player_color", "white"),
                difficulty=raw.get("difficulty", "beginner"),
                initial_fen=norm_fen,
                uci_moves=uci_moves,
                status=raw.get("status", "active"),
                manual_result=manual_res,
                version=int(raw.get("version", 1)),
            )
            self._sessions[session.game_id] = session
            self._current_game_id = session.game_id
        except Exception:
            # Повреждённый временный файл не должен мешать запуску приложения
            return

    def _persist_session(self, session: GameSession) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        payload = {
            "game_id": session.game_id,
            "mode": session.mode,
            "player_color": session.player_color,
            "difficulty": session.difficulty,
            "initial_fen": session.initial_fen,
            "uci_moves": session.uci_moves,
            "status": session.status,
            "manual_result": (
                session.manual_result.model_dump() if session.manual_result else None
            ),
            "version": session.version,
        }
        tmp = self._state_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self._state_file)

    def _cancel_session_engine(self, session: GameSession | None) -> None:
        if session is None:
            return
        if session.engine_task is not None and not session.engine_task.done():
            session.engine_task.cancel()
        session.engine_task = None

    def get_current_game(self) -> GameStateSchema | None:
        if not self._current_game_id:
            return None
        session = self._sessions.get(self._current_game_id)
        if not session:
            return None
        return self._serialize(session)

    def get_game(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        return self._serialize(session)

    def _require_session(self, game_id: str) -> GameSession:
        session = self._sessions.get(game_id)
        if session is None:
            raise KeyError(f"Партия '{game_id}' не найдена.")
        return session

    def create_game(self, req: CreateGameRequest) -> GameStateSchema:
        # Отменяем любые вычисления предыдущей активной партии
        if self._current_game_id:
            self._cancel_session_engine(self._sessions.get(self._current_game_id))

        initial_fen = chess.STARTING_FEN
        if req.initial_fen:
            valid, norm_fen, err = validate_fen_string(req.initial_fen)
            if not valid or not norm_fen:
                raise ValueError(err or "Некорректная позиция FEN.")
            initial_fen = norm_fen

        if req.color == "random":
            resolved_color: PieceColor = random.choice(["white", "black"])
        else:
            resolved_color = req.color

        session = GameSession(
            game_id=uuid.uuid4().hex[:12],
            mode=req.mode,
            player_color=resolved_color,
            difficulty=req.difficulty,
            initial_fen=initial_fen,
        )
        # Ограничиваем размер кэша в памяти последними 15 сессиями
        if len(self._sessions) >= 15:
            oldest_key = next(iter(self._sessions))
            self._cancel_session_engine(self._sessions.pop(oldest_key, None))

        self._sessions[session.game_id] = session
        self._current_game_id = session.game_id
        state = self._serialize(session)
        self._persist_session(session)
        return state

    def import_fen(self, req: ImportFenRequest) -> GameStateSchema:
        return self.create_game(
            CreateGameRequest(
                mode=req.mode,
                color=req.color,
                difficulty=req.difficulty,
                initial_fen=req.fen,
            )
        )

    def rematch(self, game_id: str) -> GameStateSchema:
        prev = self._require_session(game_id)
        return self.create_game(
            CreateGameRequest(
                mode=prev.mode,
                color=prev.player_color,
                difficulty=prev.difficulty,
                initial_fen=prev.initial_fen,
            )
        )

    def make_player_move(self, game_id: str, req: MakeMoveRequest) -> GameStateSchema:
        session = self._require_session(game_id)
        if session.status != "active":
            raise ValueError("Партия уже завершена.")

        board = self._rebuild_board(session)
        turn_color: PieceColor = "white" if board.turn == chess.WHITE else "black"

        if session.mode == "vs_computer" and turn_color != session.player_color:
            raise ValueError("Сейчас очередь хода компьютера.")

        move = resolve_user_move(
            board=board,
            from_square_name=req.from_square,
            to_square_name=req.to_square,
            promotion=req.promotion,
        )
        session.uci_moves.append(move.uci())
        session.version += 1
        state = self._serialize(session)
        self._persist_session(session)
        return state

    async def make_engine_move(
        self,
        game_id: str,
        expected_version: int | None = None,
    ) -> GameStateSchema:
        session = self._require_session(game_id)
        if session.mode != "vs_computer":
            return self._serialize(session)
        if session.status != "active":
            return self._serialize(session)

        if expected_version is not None and session.version != expected_version:
            return self._serialize(session)

        board = self._rebuild_board(session)
        turn_color: PieceColor = "white" if board.turn == chess.WHITE else "black"
        if turn_color == session.player_color:
            return self._serialize(session)

        self._cancel_session_engine(session)
        captured_version = session.version

        async def _compute() -> chess.Move:
            started = time.monotonic()
            chosen_move = await self._engine.select_bot_move(
                board=board.copy(),
                difficulty=session.difficulty,
            )
            elapsed = time.monotonic() - started
            if elapsed < self.MIN_BOT_PACE_SECONDS:
                await asyncio.sleep(self.MIN_BOT_PACE_SECONDS - elapsed)
            return chosen_move

        task = asyncio.create_task(_compute())
        session.engine_task = task
        try:
            move = await task
        finally:
            if session.engine_task is task:
                session.engine_task = None

        # Защита от гонок: если во время размышлений пользователь отменил ход, сдался или начал новую партию
        if session.version != captured_version or session.status != "active":
            return self._serialize(session)

        verify_board = self._rebuild_board(session)
        if move not in verify_board.legal_moves:
            raise RuntimeError("Движок предложил недопустимый для текущей позиции ход.")

        session.uci_moves.append(move.uci())
        session.version += 1
        state = self._serialize(session)
        self._persist_session(session)
        return state

    def undo_move(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        self._cancel_session_engine(session)

        if not session.uci_moves:
            raise ValueError("В партии ещё не сделано ни одного хода.")

        if session.mode == "free_play":
            session.uci_moves.pop()
        else:
            # В игре против компьютера возвращаем очередь хода игроку:
            # если последний ход сделал компьютер — откатываем пару ходов (компьютера и игрока),
            # но не откатываем самый первый ход партии, если компьютер играет белыми и на доске всего 1 полуход.
            board_before_undo = self._rebuild_board(session)
            current_turn: PieceColor = (
                "white" if board_before_undo.turn == chess.WHITE else "black"
            )
            if current_turn == session.player_color and len(session.uci_moves) >= 2:
                session.uci_moves.pop()
                session.uci_moves.pop()
            elif (
                current_turn == session.player_color
                and len(session.uci_moves) == 1
                and session.player_color == "black"
            ):
                # Белые (компьютер) только сделали 1-й ход — откатывать нечего
                raise ValueError("Вы ещё не сделали ни одного собственного хода.")
            else:
                # Игрок сходил, а компьютер ещё думал (или игрок поставил мат своим последним ходом)
                session.uci_moves.pop()

        session.status = "active"
        session.manual_result = None
        session.version += 1
        state = self._serialize(session)
        self._persist_session(session)
        return state

    def resign(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        if session.status != "active":
            return self._serialize(session)

        self._cancel_session_engine(session)
        board = self._rebuild_board(session)

        if session.mode == "vs_computer":
            resigning_color = session.player_color
        else:
            resigning_color = "white" if board.turn == chess.WHITE else "black"

        winner: PieceColor = "black" if resigning_color == "white" else "white"
        result_pgn = "0-1" if winner == "black" else "1-0"
        winner_ru = "Победа чёрных" if winner == "black" else "Победа белых"
        resigned_ru = "Белые сдались" if resigning_color == "white" else "Чёрные сдались"

        session.status = "finished"
        session.manual_result = GameResultSchema(
            result_pgn=result_pgn,  # type: ignore[arg-type]
            winner=winner,
            reason_code="resignation",
            reason_ru=resigned_ru,
            title_ru=winner_ru,
        )
        session.version += 1
        state = self._serialize(session)
        self._persist_session(session)
        return state

    @staticmethod
    def _rebuild_board(session: GameSession) -> chess.Board:
        board = chess.Board(session.initial_fen)
        for uci in session.uci_moves:
            board.push(chess.Move.from_uci(uci))
        return board

    def _serialize(self, session: GameSession) -> GameStateSchema:
        board = chess.Board(session.initial_fen)
        move_records: list[MoveRecordSchema] = []
        for idx, uci in enumerate(session.uci_moves, start=1):
            mv = chess.Move.from_uci(uci)
            move_records.append(build_move_record(board, mv, ply=idx))

        auto_result, draw_warning = detect_game_termination(board)
        result = session.manual_result or auto_result
        if result is not None:
            session.status = "finished"

        turn_color: PieceColor = "white" if board.turn == chess.WHITE else "black"
        is_check = board.is_check()
        check_sq: str | None = None
        if is_check:
            king_sq = board.king(board.turn)
            if king_sq is not None:
                check_sq = chess.square_name(king_sq)

        if session.status == "active":
            legal_dests, promotion_dests = compute_legal_destinations(board)
        else:
            legal_dests, promotion_dests = {}, []

        last_move: tuple[str, str] | None = None
        if move_records:
            last = move_records[-1]
            last_move = (last.from_square, last.to_square)

        diff_title = DIFFICULTY_TITLES_RU.get(session.difficulty, "Учебный")
        opponent_name = (
            f"Stockfish · {diff_title}"
            if session.mode == "vs_computer"
            else "Свободная партия (оба цвета)"
        )
        if session.mode == "vs_computer":
            white_name = "Игрок" if session.player_color == "white" else opponent_name
            black_name = "Игрок" if session.player_color == "black" else opponent_name
        else:
            white_name = "Белые"
            black_name = "Чёрные"

        pgn_result = result.result_pgn if result is not None else "*"
        pgn_text = export_game_pgn(
            initial_fen=session.initial_fen,
            uci_moves=session.uci_moves,
            white_name=white_name,
            black_name=black_name,
            result_pgn=pgn_result,
            started_date=session.started_date,
        )

        material = calculate_material_and_captures(
            initial_fen=session.initial_fen,
            uci_moves=session.uci_moves,
        )

        awaiting_engine = (
            session.status == "active"
            and session.mode == "vs_computer"
            and turn_color != session.player_color
        )

        if session.mode == "free_play":
            can_undo = len(session.uci_moves) > 0
        else:
            if session.player_color == "black" and len(session.uci_moves) <= 1 and turn_color == "black":
                can_undo = False
            else:
                can_undo = len(session.uci_moves) > 0

        return GameStateSchema(
            game_id=session.game_id,
            version=session.version,
            mode=session.mode,
            player_color=session.player_color,
            difficulty=session.difficulty,
            difficulty_title_ru=diff_title,
            opponent_name_ru=opponent_name,
            status=session.status,
            initial_fen=session.initial_fen,
            fen=board.fen(),
            turn=turn_color,
            ply_count=len(move_records),
            fullmove_number=board.fullmove_number,
            is_check=is_check,
            check_square=check_sq,
            last_move=last_move,
            legal_dests=legal_dests,
            promotion_dests=promotion_dests,
            moves=move_records,
            material=material,
            result=result,
            pgn=pgn_text,
            awaiting_engine=awaiting_engine,
            can_undo=can_undo,
            draw_warning_ru=draw_warning,
        )
