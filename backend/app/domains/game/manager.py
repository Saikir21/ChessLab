"""Менеджер игровых сессий ChessLab (Этапы 1–4).

Поддерживает:
- игру против калиброванной линейки ботов (Stockfish + BotMoveSelector) и свободную игру;
- выбор белого, чёрного или случайного цвета;
- полное автосохранение всех партий, полуходов и остатка часов в SQLite (таблицы games и game_moves);
- восстановление активной партии (включая часы, режим, подсказки и позицию) после перезапуска сервера или бэкапа;
- автоматический расчёт локального рейтинга Elo и запись в rating_history для рейтинговых матчей с ботами;
- тренировочный режим (возврат хода, двухступенчатые подсказки, предупреждение о зевке) и рейтинговый режим;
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
import chess.engine
from sqlalchemy import desc, select
from sqlalchemy.orm import selectinload

from app.db.session import DatabaseManager
from app.domains.bots.profiles import BOTS_BY_ID, BotProfile, resolve_bot
from app.domains.chess_rules.openings_eco import classify_game_phase, detect_opening
from app.domains.chess_rules.service import (
    build_move_record,
    calculate_material_and_captures,
    compute_legal_destinations,
    detect_game_termination,
    export_game_pgn,
    resolve_user_move,
    san_to_russian,
    validate_fen_string,
)
from app.domains.engine.manager import EngineUnavailableError, StockfishManager
from app.domains.game.clock import ChessClock
from app.domains.profile_stats.service import BOT_LEVEL_REFERENCE_ELO, ProfileStatsService
from app.domains.training.safety import detect_blunder, heuristic_hint
from app.models import AppSettingModel, GameModel, GameMoveModel, utcnow
from app.schemas.chess import (
    BlunderWarningSchema,
    CreateGameRequest,
    DifficultyId,
    GameMode,
    GameResultSchema,
    GameStateSchema,
    GameStatus,
    HintSchema,
    ImportFenRequest,
    MakeMoveRequest,
    MoveRecordSchema,
    PieceColor,
    PlayMode,
    TimeControlSchema,
)

FLAG_GRACE_MS = 300
CURRENT_GAME_SETTING_KEY = "game.current_public_id"


def _format_tc_string(tc: TimeControlSchema | None) -> str | None:
    if tc is None or tc.initial_seconds <= 0:
        return None
    return f"{tc.initial_seconds}+{tc.increment_seconds}"


def _parse_tc_string(tc_str: str | None) -> TimeControlSchema | None:
    if not tc_str or tc_str == "unlimited":
        return None
    if "+" in tc_str:
        parts = tc_str.split("+", 1)
        if parts[0].isdigit() and parts[1].isdigit():
            init_s = int(parts[0])
            inc_s = int(parts[1])
            if init_s > 0:
                return TimeControlSchema(initial_seconds=init_s, increment_seconds=inc_s)
    elif tc_str.isdigit() and int(tc_str) > 0:
        return TimeControlSchema(initial_seconds=int(tc_str), increment_seconds=0)
    return None


def _reconstruct_manual_result(
    result_pgn: str | None,
    reason_code: str | None,
) -> GameResultSchema | None:
    if not result_pgn or result_pgn == "*" or not reason_code:
        return None
    if reason_code == "resignation":
        winner: PieceColor = "white" if result_pgn == "1-0" else "black"
        return GameResultSchema(
            result_pgn=result_pgn,  # type: ignore[arg-type]
            winner=winner,
            reason_code="resignation",
            reason_ru="Чёрные сдались" if winner == "white" else "Белые сдались",
            title_ru="Победа белых" if winner == "white" else "Победа чёрных",
        )
    if reason_code == "timeout":
        winner = "white" if result_pgn == "1-0" else "black"
        return GameResultSchema(
            result_pgn=result_pgn,  # type: ignore[arg-type]
            winner=winner,
            reason_code="timeout",
            reason_ru="Время чёрных истекло" if winner == "white" else "Время белых истекло",
            title_ru="Победа белых" if winner == "white" else "Победа чёрных",
        )
    if reason_code == "timeout_vs_insufficient_material":
        return GameResultSchema(
            result_pgn="1/2-1/2",
            winner=None,
            reason_code="timeout_vs_insufficient_material",
            reason_ru="Время истекло, но у соперника недостаточно материала для мата",
            title_ru="Ничья",
        )
    if reason_code == "agreed_draw":
        return GameResultSchema(
            result_pgn="1/2-1/2",
            winner=None,
            reason_code="agreed_draw",
            reason_ru="Ничья зафиксирована игроком",
            title_ru="Ничья",
        )
    return None


@dataclass
class GameSession:
    game_id: str
    mode: GameMode
    player_color: PieceColor
    difficulty: DifficultyId
    initial_fen: str = chess.STARTING_FEN
    uci_moves: list[str] = field(default_factory=list)
    move_clocks_ms: list[int | None] = field(default_factory=list)
    status: GameStatus = "active"
    manual_result: GameResultSchema | None = None
    version: int = 1
    started_at: dt.datetime = field(default_factory=utcnow)
    started_date: dt.date = field(default_factory=dt.date.today)
    bot_id: str = "petya"
    play_mode: PlayMode = "training"
    time_control: TimeControlSchema | None = None
    clock: ChessClock | None = None
    blunder_warning: BlunderWarningSchema | None = None
    hints_used: int = 0
    takebacks_used: int = 0
    db_id: int | None = None
    rating_delta: int | None = None
    player_rating_after: int | None = None
    engine_task: asyncio.Task[Any] | None = field(default=None, repr=False)


class GameSessionManager:
    """Управляет текущей и недавними игровыми сессиями с автосохранением в SQLite."""

    MIN_BOT_PACE_SECONDS = 0.22

    def __init__(
        self,
        data_dir: Path,
        engine_manager: StockfishManager,
        db: DatabaseManager | None = None,
        stats_service: ProfileStatsService | None = None,
    ) -> None:
        self._data_dir = data_dir
        self._legacy_state_file = data_dir / "current_game.json"
        self._engine = engine_manager
        self._db = db or DatabaseManager(data_dir)
        if db is None:
            self._db.initialize()
        self._stats = stats_service or ProfileStatsService(self._db)
        self._sessions: dict[str, GameSession] = {}
        self._current_game_id: str | None = None
        self.reload_from_db()

    def reload_from_db(self) -> None:
        """Сбрасывает кэш в памяти и восстанавливает актуальную партию из SQLite (или мигрирует current_game.json)."""
        for sess in self._sessions.values():
            self._cancel_session_engine(sess)
        self._sessions.clear()
        self._current_game_id = None

        with self._db.session() as db_sess:
            cur_setting = db_sess.get(AppSettingModel, CURRENT_GAME_SETTING_KEY)
            target_public_id: str | None = None
            if cur_setting is not None:
                try:
                    val = json.loads(cur_setting.value_json)
                    if isinstance(val, str) and val:
                        target_public_id = val
                except ValueError:
                    target_public_id = None

            model: GameModel | None = None
            if target_public_id:
                model = db_sess.scalar(
                    select(GameModel)
                    .options(selectinload(GameModel.moves))
                    .where(GameModel.public_id == target_public_id)
                )

            if model is None:
                # Ищем последнюю незавершённую партию против бота/на свободной доске
                model = db_sess.scalar(
                    select(GameModel)
                    .options(selectinload(GameModel.moves))
                    .where(
                        GameModel.status == "in_progress",
                        GameModel.source.in_(("bot_match", "custom_position")),
                    )
                    .order_by(desc(GameModel.started_at), desc(GameModel.id))
                )

            if model is not None:
                loaded = self._session_from_db_model(model)
                if loaded is not None:
                    self._sessions[loaded.game_id] = loaded
                    self._current_game_id = loaded.game_id
                    return

        # Однократная миграция legacy current_game.json (если он остался от Этапа 2/3)
        self._migrate_legacy_json_if_present()

    def _session_from_db_model(self, model: GameModel) -> GameSession | None:
        valid, norm_fen, _ = validate_fen_string(model.initial_fen)
        if not valid or not norm_fen:
            return None

        board = chess.Board(norm_fen)
        uci_moves: list[str] = []
        move_clocks: list[int | None] = []
        for mv_row in sorted(model.moves, key=lambda m: m.ply):
            mv = chess.Move.from_uci(mv_row.move_uci)
            if mv not in board.legal_moves:
                return None
            board.push(mv)
            uci_moves.append(mv_row.move_uci)
            move_clocks.append(mv_row.clock_remaining_ms)

        mode: GameMode = "free_play" if model.player_color == "both" else "vs_computer"
        p_color: PieceColor = "black" if model.player_color == "black" else "white"
        bot_id = model.bot_id if model.bot_id in BOTS_BY_ID else "petya"
        play_mode: PlayMode = "rated" if model.is_rated else "training"
        tc = _parse_tc_string(model.time_control)

        clock: ChessClock | None = None
        if model.clock_state_json:
            try:
                raw_clk = json.loads(model.clock_state_json)
                if isinstance(raw_clk, dict):
                    clock = ChessClock.from_dict(raw_clk)
            except (ValueError, KeyError, TypeError):
                clock = None
        elif tc is not None:
            clock = ChessClock.create(tc.initial_seconds, tc.increment_seconds)

        status: GameStatus = "finished" if model.status == "completed" else "active"
        if status == "finished" and clock is not None:
            clock.stop()

        manual_res = _reconstruct_manual_result(model.result, model.termination_reason)
        started_dt = model.started_at
        if started_dt.tzinfo is None:
            started_dt = started_dt.replace(tzinfo=dt.UTC)

        return GameSession(
            game_id=model.public_id,
            mode=mode,
            player_color=p_color,
            difficulty="beginner",
            initial_fen=norm_fen,
            uci_moves=uci_moves,
            move_clocks_ms=move_clocks,
            status=status,
            manual_result=manual_res,
            version=max(1, len(uci_moves) + 1),
            started_at=started_dt,
            started_date=started_dt.date(),
            bot_id=bot_id,
            play_mode=play_mode,
            time_control=tc,
            clock=clock,
            hints_used=model.hints_used,
            takebacks_used=model.takebacks_used,
            db_id=model.id,
        )

    def _migrate_legacy_json_if_present(self) -> None:
        if not self._legacy_state_file.exists():
            return
        try:
            raw = json.loads(self._legacy_state_file.read_text(encoding="utf-8"))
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

            manual_res = (
                GameResultSchema.model_validate(raw["manual_result"])
                if raw.get("manual_result")
                else None
            )
            bot_id = str(raw.get("bot_id") or resolve_bot(None, raw.get("difficulty")).id)
            if bot_id not in BOTS_BY_ID:
                bot_id = "petya"

            session = GameSession(
                game_id=str(raw.get("game_id") or uuid.uuid4().hex[:12]),
                mode=raw.get("mode", "vs_computer"),
                player_color=raw.get("player_color", "white"),
                difficulty=raw.get("difficulty", "beginner"),
                initial_fen=norm_fen,
                uci_moves=uci_moves,
                move_clocks_ms=[None] * len(uci_moves),
                status=raw.get("status", "active"),
                manual_result=manual_res,
                version=int(raw.get("version", 1)),
                bot_id=bot_id,
                play_mode=raw.get("play_mode", "training"),
                hints_used=int(raw.get("hints_used", 0)),
                takebacks_used=int(raw.get("takebacks_used", 0)),
            )
            if raw.get("time_control"):
                session.time_control = TimeControlSchema.model_validate(raw["time_control"])
            if raw.get("clock"):
                session.clock = ChessClock.from_dict(raw["clock"])

            self._sessions[session.game_id] = session
            self._current_game_id = session.game_id
            self._persist_session(session)
            self._legacy_state_file.unlink(missing_ok=True)
        except Exception:  # noqa: BLE001
            return

    def _persist_session(self, session: GameSession, set_as_current: bool = True) -> None:
        """Синхронизирует состояние игровой сессии, все полуходы, часы и рейтинг в SQLite."""
        board = chess.Board(session.initial_fen)
        built_moves: list[tuple[int, str, str, str, str, int | None, str]] = []
        for idx, uci in enumerate(session.uci_moves, start=1):
            fen_before = board.fen()
            mv = chess.Move.from_uci(uci)
            san = board.san(mv)
            board.push(mv)
            fen_after = board.fen()
            clk_ms = (
                session.move_clocks_ms[idx - 1] if idx - 1 < len(session.move_clocks_ms) else None
            )
            phase = classify_game_phase(board, idx)
            built_moves.append((idx, uci, san, fen_before, fen_after, clk_ms, phase))

        auto_result, _ = detect_game_termination(board)
        final_result = session.manual_result or auto_result
        if final_result is not None:
            session.status = "finished"
            if session.clock is not None and session.clock.running is not None:
                session.clock.stop()

        bot = self.get_bot(session)
        opponent_name = (
            f"{bot.name_ru} · {bot.strength_ru}"
            if session.mode == "vs_computer"
            else "Свободная партия (оба цвета)"
        )
        if session.mode == "vs_computer":
            white_name = "Игрок" if session.player_color == "white" else opponent_name
            black_name = "Игрок" if session.player_color == "black" else opponent_name
        else:
            white_name = "Белые"
            black_name = "Чёрные"

        pgn_res_str = final_result.result_pgn if final_result is not None else "*"
        pgn_text = export_game_pgn(
            initial_fen=session.initial_fen,
            uci_moves=session.uci_moves,
            white_name=white_name,
            black_name=black_name,
            result_pgn=pgn_res_str,
            started_date=session.started_date,
        )
        eco_code, opening_ru = detect_opening(session.initial_fen, session.uci_moves)

        db_source = (
            "custom_position"
            if session.mode == "free_play" or session.initial_fen != chess.STARTING_FEN
            else "bot_match"
        )
        db_status = "completed" if session.status == "finished" else "in_progress"
        db_player_color = "both" if session.mode == "free_play" else session.player_color
        db_opp_elo = (
            BOT_LEVEL_REFERENCE_ELO.get(bot.level) if session.mode == "vs_computer" else None
        )
        clock_json = (
            json.dumps(session.clock.to_dict(), ensure_ascii=False)
            if session.clock is not None
            else None
        )

        with self._db.session() as db_sess:
            row: GameModel | None = None
            if session.db_id is not None:
                row = db_sess.scalar(
                    select(GameModel)
                    .options(selectinload(GameModel.moves))
                    .where(GameModel.id == session.db_id)
                )
            if row is None:
                row = db_sess.scalar(
                    select(GameModel)
                    .options(selectinload(GameModel.moves))
                    .where(GameModel.public_id == session.game_id)
                )

            if row is None:
                row = GameModel(
                    public_id=session.game_id,
                    source=db_source,
                    status=db_status,
                    player_color=db_player_color,
                    opponent_name=opponent_name,
                    opponent_elo=db_opp_elo,
                    bot_id=bot.id if session.mode == "vs_computer" else None,
                    is_rated=(session.play_mode == "rated" and session.mode == "vs_computer"),
                    time_control=_format_tc_string(session.time_control),
                    clock_state_json=clock_json,
                    hints_used=session.hints_used,
                    takebacks_used=session.takebacks_used,
                    initial_fen=session.initial_fen,
                    current_fen=board.fen(),
                    result=pgn_res_str,
                    termination_reason=final_result.reason_code if final_result else None,
                    eco_code=eco_code,
                    opening_name_ru=opening_ru,
                    pgn_text=pgn_text,
                    started_at=session.started_at,
                    finished_at=utcnow() if db_status == "completed" else None,
                )
                db_sess.add(row)
                db_sess.flush()
            else:
                was_completed = row.status == "completed"
                row.status = db_status
                row.clock_state_json = clock_json
                row.hints_used = session.hints_used
                row.takebacks_used = session.takebacks_used
                row.current_fen = board.fen()
                row.result = pgn_res_str
                row.termination_reason = final_result.reason_code if final_result else None
                row.eco_code = eco_code
                row.opening_name_ru = opening_ru
                row.pgn_text = pgn_text
                if db_status == "completed" and not was_completed:
                    row.finished_at = utcnow()
                elif db_status != "completed":
                    row.finished_at = None

            session.db_id = row.id

            # Синхронизируем game_moves (поддерживает и добавление хода, и откат Takeback)
            existing_by_ply = {m.ply: m for m in list(row.moves)}
            target_len = len(built_moves)
            for ply_key, old_mv in list(existing_by_ply.items()):
                if ply_key > target_len:
                    row.moves.remove(old_mv)
                    db_sess.delete(old_mv)
            db_sess.flush()

            for ply_idx, uci, san, fen_b, fen_a, clk_ms, phase in built_moves:
                cur_mv = existing_by_ply.get(ply_idx)
                if cur_mv is None:
                    row.moves.append(
                        GameMoveModel(
                            ply=ply_idx,
                            move_uci=uci,
                            move_san=san,
                            fen_before=fen_b,
                            fen_after=fen_a,
                            clock_remaining_ms=clk_ms,
                            phase=phase,
                            tactical_motifs_json="[]",
                        )
                    )
                elif cur_mv.move_uci != uci:
                    cur_mv.move_uci = uci
                    cur_mv.move_san = san
                    cur_mv.fen_before = fen_b
                    cur_mv.fen_after = fen_a
                    cur_mv.clock_remaining_ms = clk_ms
                    cur_mv.phase = phase

            # Если завершилась рейтинговая партия против бота (с хотя бы 2 полуходами) — пересчитываем рейтинг
            if (
                db_status == "completed"
                and session.mode == "vs_computer"
                and session.play_mode == "rated"
                and final_result is not None
                and final_result.result_pgn in ("1-0", "0-1", "1/2-1/2")
                and len(built_moves) >= 2
            ):
                delta, new_elo = self._stats.apply_rated_bot_result(
                    sess=db_sess,
                    game_db_id=row.id,
                    player_color=session.player_color,
                    result_pgn=final_result.result_pgn,
                    bot_level=bot.level,
                )
                session.rating_delta = delta
                session.player_rating_after = new_elo

            if set_as_current:
                cur_row = db_sess.get(AppSettingModel, CURRENT_GAME_SETTING_KEY)
                encoded_id = json.dumps(session.game_id)
                if cur_row is None:
                    db_sess.add(
                        AppSettingModel(
                            key=CURRENT_GAME_SETTING_KEY,
                            value_json=encoded_id,
                            updated_at=utcnow(),
                        )
                    )
                else:
                    cur_row.value_json = encoded_id
                    cur_row.updated_at = utcnow()

            db_sess.commit()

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
        self._apply_flag_if_needed(session)
        return self._serialize(session)

    def get_game(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        self._apply_flag_if_needed(session)
        return self._serialize(session)

    def load_archive_game_onto_board(self, archive_db_id: int) -> GameStateSchema:
        """Загружает любую партию из архива SQLite на игровую доску для просмотра или продолжения."""
        if self._current_game_id:
            self._cancel_session_engine(self._sessions.get(self._current_game_id))

        with self._db.session() as db_sess:
            model = db_sess.scalar(
                select(GameModel)
                .options(selectinload(GameModel.moves))
                .where(GameModel.id == archive_db_id)
            )
            if model is None:
                raise KeyError(f"Партия #{archive_db_id} не найдена в архиве.")
            loaded = self._session_from_db_model(model)
            if loaded is None:
                raise ValueError("Не удалось разобрать сохранённую партию.")

            cur_row = db_sess.get(AppSettingModel, CURRENT_GAME_SETTING_KEY)
            encoded = json.dumps(loaded.game_id)
            if cur_row is None:
                db_sess.add(
                    AppSettingModel(
                        key=CURRENT_GAME_SETTING_KEY,
                        value_json=encoded,
                        updated_at=utcnow(),
                    )
                )
            else:
                cur_row.value_json = encoded
                cur_row.updated_at = utcnow()
            db_sess.commit()

        self._sessions[loaded.game_id] = loaded
        self._current_game_id = loaded.game_id
        return self._serialize(loaded)

    def get_bot(self, session: GameSession) -> BotProfile:
        return BOTS_BY_ID[session.bot_id]

    # ------------------------------------------------------------------ часы
    def _apply_flag_if_needed(self, session: GameSession, grace_ms: int = 0) -> bool:
        """Завершает партию по просрочке времени. Возвращает True, если флаг упал."""
        clock = session.clock
        if clock is None or session.status != "active" or clock.running is None:
            return False
        flagged = clock.running
        if clock.remaining(flagged) > grace_ms:
            return False
        self._cancel_session_engine(session)
        clock.stop()
        clock._set(flagged, 0)
        board = self._rebuild_board(session)
        winner: PieceColor = "black" if flagged == "white" else "white"
        winner_chess = chess.WHITE if winner == "white" else chess.BLACK
        flagged_ru = "белых" if flagged == "white" else "чёрных"
        if board.has_insufficient_material(winner_chess):
            session.manual_result = GameResultSchema(
                result_pgn="1/2-1/2",
                winner=None,
                reason_code="timeout_vs_insufficient_material",
                reason_ru=f"Время {flagged_ru} истекло, но у соперника недостаточно материала для мата",
                title_ru="Ничья",
            )
        else:
            session.manual_result = GameResultSchema(
                result_pgn="1-0" if winner == "white" else "0-1",
                winner=winner,
                reason_code="timeout",
                reason_ru=f"Время {flagged_ru} истекло",
                title_ru="Победа белых" if winner == "white" else "Победа чёрных",
            )
        session.status = "finished"
        session.version += 1
        self._persist_session(session)
        return True

    def claim_flag(self, game_id: str) -> GameStateSchema:
        """Клиент сообщает об истечении времени; сервер проверяет по своим часам."""
        session = self._require_session(game_id)
        self._apply_flag_if_needed(session, grace_ms=FLAG_GRACE_MS)
        return self._serialize(session)

    def _press_clock(self, session: GameSession, mover: PieceColor) -> int | None:
        if session.clock is None:
            return None
        session.clock.press(mover)
        return session.clock.remaining(mover)

    # -------------------------------------------------------------- подсказки
    async def get_hint(self, game_id: str) -> HintSchema:
        session = self._require_session(game_id)
        self._apply_flag_if_needed(session)
        if session.status != "active":
            raise ValueError("Партия уже завершена.")
        if session.play_mode == "rated":
            raise ValueError("В рейтинговой партии подсказки недоступны.")
        board = self._rebuild_board(session)
        turn_color: PieceColor = "white" if board.turn == chess.WHITE else "black"
        if session.mode == "vs_computer" and turn_color != session.player_color:
            raise ValueError("Подсказка доступна только в ваш ход.")

        captured_version = session.version
        move: chess.Move | None = None
        source: str = "engine"
        explanation = ""
        try:
            move = await asyncio.wait_for(self._engine.quick_best_move(board.copy()), timeout=3.0)
        except (TimeoutError, EngineUnavailableError, chess.engine.EngineError):
            move = None
        # Обязательная проверка python-chess: ход должен быть допустим в текущей позиции
        if move is not None and move in board.legal_moves:
            explanation = "Лучший ход по оценке Stockfish."
        else:
            move, explanation = heuristic_hint(board)
            source = "heuristic"
        if session.version != captured_version:
            raise ValueError("Позиция изменилась — запросите подсказку ещё раз.")

        session.hints_used += 1
        self._persist_session(session)
        san = board.san(move)
        return HintSchema(
            uci=move.uci(),
            from_square=chess.square_name(move.from_square),
            to_square=chess.square_name(move.to_square),
            san_ru=san_to_russian(san),
            explanation_ru=explanation,
            source=source,  # type: ignore[arg-type]
            hints_used=session.hints_used,
        )

    def _require_session(self, game_id: str) -> GameSession:
        session = self._sessions.get(game_id)
        if session is not None:
            return session
        with self._db.session() as db_sess:
            model = db_sess.scalar(
                select(GameModel)
                .options(selectinload(GameModel.moves))
                .where(GameModel.public_id == game_id)
            )
            if model is not None:
                loaded = self._session_from_db_model(model)
                if loaded is not None:
                    self._sessions[loaded.game_id] = loaded
                    return loaded
        raise KeyError(f"Партия '{game_id}' не найдена.")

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

        bot = resolve_bot(req.bot_id, req.difficulty if req.bot_id is None else None)
        play_mode: PlayMode = req.play_mode if req.mode == "vs_computer" else "training"
        tc = req.time_control
        clock = None
        if tc is not None and tc.initial_seconds > 0:
            clock = ChessClock.create(tc.initial_seconds, tc.increment_seconds)
        else:
            tc = None

        now_dt = utcnow()
        session = GameSession(
            game_id=uuid.uuid4().hex[:12],
            mode=req.mode,
            player_color=resolved_color,
            difficulty=req.difficulty,
            initial_fen=initial_fen,
            started_at=now_dt,
            started_date=now_dt.date(),
            bot_id=bot.id,
            play_mode=play_mode,
            time_control=tc,
            clock=clock,
        )
        if len(self._sessions) >= 15:
            oldest_key = next(iter(self._sessions))
            self._cancel_session_engine(self._sessions.pop(oldest_key, None))

        self._sessions[session.game_id] = session
        self._current_game_id = session.game_id
        self._stats.record_activity(now_dt.date())
        self._persist_session(session)
        return self._serialize(session)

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
        next_color: PieceColor = "black" if prev.player_color == "white" else "white"
        return self.create_game(
            CreateGameRequest(
                mode=prev.mode,
                color=next_color if prev.mode == "vs_computer" else prev.player_color,
                difficulty=prev.difficulty,
                initial_fen=prev.initial_fen,
                bot_id=prev.bot_id,
                play_mode=prev.play_mode,
                time_control=prev.time_control,
            )
        )

    def make_player_move(self, game_id: str, req: MakeMoveRequest) -> GameStateSchema:
        session = self._require_session(game_id)
        if self._apply_flag_if_needed(session):
            return self._serialize(session)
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
        if session.play_mode == "training" and session.mode == "vs_computer":
            session.blunder_warning = detect_blunder(board, move)
        else:
            session.blunder_warning = None

        rem_ms = self._press_clock(session, turn_color)
        session.uci_moves.append(move.uci())
        session.move_clocks_ms.append(rem_ms)
        session.version += 1
        self._persist_session(session)
        return self._serialize(session)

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
                profile=self.get_bot(session),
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

        if session.version != captured_version or session.status != "active":
            return self._serialize(session)
        if self._apply_flag_if_needed(session):
            return self._serialize(session)

        verify_board = self._rebuild_board(session)
        if move not in verify_board.legal_moves:
            raise RuntimeError("Движок предложил недопустимый для текущей позиции ход.")

        rem_ms = self._press_clock(session, turn_color)
        session.uci_moves.append(move.uci())
        session.move_clocks_ms.append(rem_ms)
        session.version += 1
        self._persist_session(session)
        return self._serialize(session)

    def undo_move(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        if session.play_mode == "rated":
            raise ValueError("В рейтинговой партии возврат хода недоступен.")
        if session.manual_result is not None and session.manual_result.reason_code.startswith(
            "timeout"
        ):
            raise ValueError("Время истекло — возврат хода невозможен.")
        self._cancel_session_engine(session)

        if not session.uci_moves:
            raise ValueError("В партии ещё не сделано ни одного хода.")

        if session.mode == "free_play":
            session.uci_moves.pop()
            if session.move_clocks_ms:
                session.move_clocks_ms.pop()
        else:
            board_before_undo = self._rebuild_board(session)
            current_turn: PieceColor = "white" if board_before_undo.turn == chess.WHITE else "black"
            if current_turn == session.player_color and len(session.uci_moves) >= 2:
                session.uci_moves.pop()
                session.uci_moves.pop()
                session.move_clocks_ms = session.move_clocks_ms[: len(session.uci_moves)]
            elif (
                current_turn == session.player_color
                and len(session.uci_moves) == 1
                and session.player_color == "black"
            ):
                raise ValueError("Вы ещё не сделали ни одного собственного хода.")
            else:
                session.uci_moves.pop()
                session.move_clocks_ms = session.move_clocks_ms[: len(session.uci_moves)]

        session.status = "active"
        session.manual_result = None
        session.blunder_warning = None
        session.takebacks_used += 1
        if session.clock is not None:
            session.clock.stop()
            if session.uci_moves:
                after = self._rebuild_board(session)
                session.clock.start("white" if after.turn == chess.WHITE else "black")
        session.version += 1
        self._persist_session(session)
        return self._serialize(session)

    def resign(self, game_id: str) -> GameStateSchema:
        session = self._require_session(game_id)
        if session.status != "active":
            return self._serialize(session)

        self._cancel_session_engine(session)
        if session.clock is not None:
            session.clock.stop()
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
        self._persist_session(session)
        return self._serialize(session)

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
            if session.clock is not None and session.clock.running is not None:
                session.clock.stop()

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

        bot = self.get_bot(session)
        diff_title = bot.strength_ru
        opponent_name = (
            f"{bot.name_ru} · {bot.strength_ru}"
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
        eco_code, opening_ru = detect_opening(session.initial_fen, session.uci_moves)

        awaiting_engine = (
            session.status == "active"
            and session.mode == "vs_computer"
            and turn_color != session.player_color
        )

        if session.mode == "free_play":
            can_undo = len(session.uci_moves) > 0
        else:
            if (
                session.player_color == "black"
                and len(session.uci_moves) <= 1
                and turn_color == "black"
            ):
                can_undo = False
            else:
                can_undo = len(session.uci_moves) > 0

        if session.play_mode == "rated" or (
            result is not None and result.reason_code.startswith("timeout")
        ):
            can_undo = False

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
            play_mode=session.play_mode,
            bot=bot.to_schema() if session.mode == "vs_computer" else None,
            time_control=session.time_control,
            clock=session.clock.to_schema() if session.clock else None,
            blunder_warning=session.blunder_warning if session.status == "active" else None,
            hints_used=session.hints_used,
            takebacks_used=session.takebacks_used,
            rating_delta=session.rating_delta,
            player_rating_after=session.player_rating_after,
            eco_code=eco_code,
            opening_name_ru=opening_ru,
            archive_game_id=session.db_id,
        )
