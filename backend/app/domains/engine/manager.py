"""Асинхронный менеджер UCI-движка Stockfish.

Обеспечивает:
- автоматический поиск бинарного файла Stockfish в Kubuntu/Linux и ручное переопределение пути;
- ограничение потребления CPU (Threads) и ОЗУ (Hash);
- неблокирующий асинхронный выбор ходов и оценку позиции (MultiPV);
- мгновенную отмену устаревших вычислений при смене позиции, отмене хода или новой партии;
- предварительные уровни сложности (включая действительно слабый учебный режим для уровня ~450 Elo без выдуманных рейтингов);
- корректное завершение дочерних процессов при остановке сервера.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import random
import shutil
from pathlib import Path

import chess
import chess.engine

from app.config import AppSettings, EngineConfigStore, PersistedEngineConfig
from app.domains.bots.profiles import BotProfile
from app.domains.bots.selector import BotMoveSelector
from app.domains.chess_rules.service import (
    cp_to_win_percent,
    san_to_figurine,
    san_to_russian,
)
from app.schemas.chess import (
    DifficultyId,
    DifficultyPresetSchema,
    EngineLineSchema,
    EngineStatusSchema,
    EvaluatePositionResponse,
)


class EngineUnavailableError(RuntimeError):
    """Выбрасывается, когда исполняемый файл Stockfish не найден или неисправен."""


DIFFICULTY_PRESETS: list[DifficultyPresetSchema] = [
    DifficultyPresetSchema(
        id="beginner",
        title_ru="Учебный",
        subtitle_ru="Мягкий старт",
        description_ru="Допускает естественные тактические промахи и не видит длинных комбинаций. Подходит для спокойной практики на начальном уровне.",
    ),
    DifficultyPresetSchema(
        id="amateur",
        title_ru="Любитель",
        subtitle_ru="Базовый спарринг",
        description_ru="Развивает фигуры и замечает простые одноходовые угрозы, но периодически ошибается в тактике.",
    ),
    DifficultyPresetSchema(
        id="club",
        title_ru="Клубный",
        subtitle_ru="Ограниченный Stockfish",
        description_ru="Уверенно контролирует тактику в 2–3 хода и наказывает за незащищённые фигуры.",
    ),
    DifficultyPresetSchema(
        id="strong",
        title_ru="Сильный",
        subtitle_ru="Продвинутый расчёт",
        description_ru="Высокая позиционная и тактическая точность с минимальным количеством неточностей.",
    ),
    DifficultyPresetSchema(
        id="maximum",
        title_ru="Максимум",
        subtitle_ru="Полная сила Stockfish",
        description_ru="Игра без искусственного ослабления движка.",
    ),
]

DIFFICULTY_TITLES_RU: dict[DifficultyId, str] = {p.id: p.title_ru for p in DIFFICULTY_PRESETS}


class StockfishManager:
    """Управляет жизненным циклом и UCI-запросами к процессам Stockfish."""

    def __init__(self, settings: AppSettings) -> None:
        self._settings = settings
        self._store = EngineConfigStore(settings.data_dir)
        self._config: PersistedEngineConfig = self._store.load(settings)

        self._bot_engine: chess.engine.UciProtocol | None = None
        self._eval_engine: chess.engine.UciProtocol | None = None
        self._engine_name: str | None = None
        self._resolved_path: str | None = None
        self._last_error_ru: str | None = None

        self._bot_lock = asyncio.Lock()
        self._eval_lock = asyncio.Lock()
        self._active_eval_task: asyncio.Task[EvaluatePositionResponse] | None = None

    def get_presets(self) -> list[DifficultyPresetSchema]:
        return DIFFICULTY_PRESETS

    def _discover_binary(self) -> str | None:
        candidates: list[Path] = []
        if self._config.custom_path:
            candidates.append(Path(self._config.custom_path).expanduser())

        candidates.append(self._settings.data_dir / "bin" / "stockfish")

        which_path = shutil.which("stockfish")
        if which_path:
            candidates.append(Path(which_path))

        candidates.extend(
            [
                Path("/usr/games/stockfish"),
                Path("/usr/bin/stockfish"),
                Path("/usr/local/bin/stockfish"),
            ]
        )

        # Если задан custom_path, но он невалиден — не маскируем ошибку тихим откатом, а проверяем явно
        if self._config.custom_path:
            custom = Path(self._config.custom_path).expanduser()
            if custom.is_file() and os.access(custom, os.X_OK):
                return str(custom.resolve())
            self._last_error_ru = (
                f"Указанный вручную путь недоступен или не является исполняемым файлом: {custom}"
            )
            return None

        for path in candidates:
            if path.is_file() and os.access(path, os.X_OK):
                return str(path.resolve())

        self._last_error_ru = "Исполняемый файл Stockfish не обнаружен в системе."
        return None

    async def _spawn_uci_engine(self, binary_path: str) -> chess.engine.UciProtocol:
        try:
            _, engine = await asyncio.wait_for(
                chess.engine.popen_uci(binary_path),
                timeout=4.0,
            )
            options: dict[str, int | str | bool] = {}
            if "Threads" in engine.options:
                options["Threads"] = self._config.threads
            if "Hash" in engine.options:
                options["Hash"] = self._config.hash_mb
            if options:
                await engine.configure(options)
            return engine
        except TimeoutError as exc:
            raise EngineUnavailableError(
                "Превышено время ожидания ответа UCI от процесса Stockfish."
            ) from exc
        except (OSError, chess.engine.EngineError) as exc:
            raise EngineUnavailableError(
                f"Не удалось запустить UCI-движок Stockfish ({binary_path}): {exc}"
            ) from exc

    async def initialize(self) -> EngineStatusSchema:
        """Пробует инициализировать движок при старте приложения (без фатального падения при отсутствии)."""
        await self.aclose()
        binary = self._discover_binary()
        if not binary:
            return self.get_status()
        try:
            self._bot_engine = await self._spawn_uci_engine(binary)
            self._resolved_path = binary
            self._engine_name = self._bot_engine.id.get("name", "Stockfish")
            self._last_error_ru = None
        except EngineUnavailableError as exc:
            self._bot_engine = None
            self._resolved_path = None
            self._engine_name = None
            self._last_error_ru = str(exc)
        return self.get_status()

    def get_status(self) -> EngineStatusSchema:
        return EngineStatusSchema(
            available=self._bot_engine is not None and self._resolved_path is not None,
            engine_name=self._engine_name,
            resolved_path=self._resolved_path,
            custom_path=self._config.custom_path,
            threads=self._config.threads,
            hash_mb=self._config.hash_mb,
            error_ru=None if self._bot_engine is not None else self._last_error_ru,
        )

    async def update_config(
        self,
        custom_path: str | None = None,
        threads: int | None = None,
        hash_mb: int | None = None,
        update_custom_path: bool = False,
    ) -> EngineStatusSchema:
        """Обновляет путь или лимиты ресурсов Stockfish, проверяет запуск и сохраняет настройки."""
        new_cfg = PersistedEngineConfig(
            custom_path=(
                (custom_path.strip() or None)
                if update_custom_path and custom_path is not None
                else (None if update_custom_path else self._config.custom_path)
            ),
            threads=threads if threads is not None else self._config.threads,
            hash_mb=hash_mb if hash_mb is not None else self._config.hash_mb,
        )

        # Если передан новый пользовательский путь — проверяем его до сохранения
        if new_cfg.custom_path:
            candidate = Path(new_cfg.custom_path).expanduser()
            if not candidate.is_file() or not os.access(candidate, os.X_OK):
                raise ValueError(
                    f"Файл '{candidate}' не существует или не имеет прав на выполнение."
                )
            probe = await self._spawn_uci_engine(str(candidate.resolve()))
            await self._safe_quit(probe)

        self._config = new_cfg
        self._store.save(self._config)
        return await self.initialize()

    async def _ensure_bot_engine(self) -> chess.engine.UciProtocol:
        if self._bot_engine is not None:
            # Проверяем, не завершился ли дочерний процесс аварийно
            returncode = getattr(self._bot_engine, "returncode", None)
            if returncode is None or not returncode.done():
                return self._bot_engine
            self._bot_engine = None

        binary = self._discover_binary()
        if not binary:
            raise EngineUnavailableError(
                self._last_error_ru or "Движок Stockfish не найден в системе."
            )
        self._bot_engine = await self._spawn_uci_engine(binary)
        self._resolved_path = binary
        self._engine_name = self._bot_engine.id.get("name", "Stockfish")
        self._last_error_ru = None
        return self._bot_engine

    async def _ensure_eval_engine(self) -> chess.engine.UciProtocol:
        if self._eval_engine is not None:
            returncode = getattr(self._eval_engine, "returncode", None)
            if returncode is None or not returncode.done():
                return self._eval_engine
            self._eval_engine = None

        binary = self._discover_binary()
        if not binary:
            raise EngineUnavailableError(
                self._last_error_ru or "Движок Stockfish не найден в системе."
            )
        self._eval_engine = await self._spawn_uci_engine(binary)
        return self._eval_engine

    async def analyse_candidates(
        self,
        board: chess.Board,
        multipv: int,
        nodes: int,
        think_time: float,
    ) -> list[tuple[chess.Move, int]]:
        """Возвращает кандидатов MultiPV: (ход, оценка в cp с точки зрения стороны хода)."""
        legal_count = board.legal_moves.count()
        if legal_count == 0:
            return []
        async with self._bot_lock:
            engine = await self._ensure_bot_engine()
            try:
                opts: dict[str, int | bool] = {}
                if "UCI_LimitStrength" in engine.options:
                    opts["UCI_LimitStrength"] = False
                if "Skill Level" in engine.options:
                    opts["Skill Level"] = 20
                if opts:
                    await engine.configure(opts)
                infos = await engine.analyse(
                    board,
                    chess.engine.Limit(nodes=nodes, time=think_time),
                    multipv=max(1, min(multipv, legal_count)),
                )
            except chess.engine.EngineTerminatedError as exc:
                self._bot_engine = None
                raise EngineUnavailableError(
                    "Процесс Stockfish неожиданно завершился. Повторите ход."
                ) from exc

        candidates: list[tuple[chess.Move, int]] = []
        seen: set[chess.Move] = set()
        for info in infos if isinstance(infos, list) else [infos]:
            pv = info.get("pv")
            score_obj = info.get("score")
            if not pv or score_obj is None or pv[0] in seen or pv[0] not in board.legal_moves:
                continue
            cp = score_obj.pov(board.turn).score(mate_score=10000)
            candidates.append((pv[0], 0 if cp is None else cp))
            seen.add(pv[0])
        return candidates

    async def select_bot_move(
        self,
        board: chess.Board,
        profile: BotProfile,
        rng: random.Random | None = None,
    ) -> chess.Move:
        """Асинхронно выбирает ход бота: кандидаты Stockfish + BotMoveSelector."""
        legal_moves = list(board.legal_moves)
        if not legal_moves:
            raise ValueError("В позиции нет допустимых ходов.")
        if len(legal_moves) == 1:
            return legal_moves[0]
        candidates = await self.analyse_candidates(
            board, profile.multipv, profile.nodes, profile.think_time
        )
        return BotMoveSelector(profile, rng).choose(board, candidates)

    async def quick_best_move(
        self, board: chess.Board, think_time: float = 0.3
    ) -> chess.Move | None:
        """Лучший ход полной силы для подсказки (слот оценки, без отмены панели анализа)."""
        if board.legal_moves.count() == 0:
            return None
        async with self._eval_lock:
            engine = await self._ensure_eval_engine()
            try:
                opts: dict[str, int | bool] = {}
                if "UCI_LimitStrength" in engine.options:
                    opts["UCI_LimitStrength"] = False
                if "Skill Level" in engine.options:
                    opts["Skill Level"] = 20
                if opts:
                    await engine.configure(opts)
                res = await engine.play(board, chess.engine.Limit(time=think_time, depth=14))
            except chess.engine.EngineTerminatedError as exc:
                self._eval_engine = None
                raise EngineUnavailableError("Процесс Stockfish неожиданно завершился.") from exc
        if res.move is None or res.move not in board.legal_moves:
            return None
        return res.move

    async def evaluate_position(
        self,
        fen: str,
        multipv: int = 3,
        depth: int = 12,
    ) -> EvaluatePositionResponse:
        """Оценивает позицию с MultiPV, автоматически отменяя предыдущий незавершённый запрос оценки."""
        if self._active_eval_task is not None and not self._active_eval_task.done():
            self._active_eval_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):  # noqa: BLE001
                await self._active_eval_task

        task = asyncio.create_task(self._run_evaluation(fen=fen, multipv=multipv, depth=depth))
        self._active_eval_task = task
        return await task

    async def _run_evaluation(
        self,
        fen: str,
        multipv: int,
        depth: int,
    ) -> EvaluatePositionResponse:
        board = chess.Board(fen)
        if board.is_game_over(claim_draw=True):
            outcome = board.outcome(claim_draw=True)
            mate_val: int | None = None
            cp_val: int | None = 0
            if outcome and outcome.termination == chess.Termination.CHECKMATE:
                mate_val = 0
                cp_val = None
                win_pct = 100.0 if outcome.winner == chess.WHITE else 0.0
            else:
                win_pct = 50.0
            return EvaluatePositionResponse(
                fen=board.fen(),
                engine_name=self._engine_name or "Stockfish",
                eval_cp=cp_val,
                eval_mate=mate_val,
                win_percent_white=win_pct,
                lines=[],
            )

        async with self._eval_lock:
            engine = await self._ensure_eval_engine()
            opts: dict[str, int | bool] = {}
            if "UCI_LimitStrength" in engine.options:
                opts["UCI_LimitStrength"] = False
            if "Skill Level" in engine.options:
                opts["Skill Level"] = 20
            if opts:
                await engine.configure(opts)

            legal_count = board.legal_moves.count()
            actual_multipv = max(1, min(multipv, legal_count))
            infos = await engine.analyse(
                board,
                chess.engine.Limit(depth=depth, time=0.65),
                multipv=actual_multipv,
            )
            if not isinstance(infos, list):
                infos = [infos]

            lines: list[EngineLineSchema] = []
            for idx, info in enumerate(infos, start=1):
                score_obj = info.get("score")
                if score_obj is None:
                    continue
                white_pov = score_obj.white()
                mate = white_pov.mate()
                cp = None if mate is not None else white_pov.score()
                win_pct = cp_to_win_percent(cp=cp, mate=mate)

                pv_moves = info.get("pv", [])[:6]
                sim_board = board.copy(stack=False)
                pv_uci: list[str] = []
                pv_san: list[str] = []
                pv_fig: list[str] = []
                pv_ru: list[str] = []
                for mv in pv_moves:
                    if mv not in sim_board.legal_moves:
                        break
                    san = sim_board.san(mv)
                    pv_uci.append(mv.uci())
                    pv_san.append(san)
                    pv_fig.append(san_to_figurine(san))
                    pv_ru.append(san_to_russian(san))
                    sim_board.push(mv)

                lines.append(
                    EngineLineSchema(
                        multipv=idx,
                        eval_cp=cp,
                        eval_mate=mate,
                        win_percent_white=win_pct,
                        pv_uci=pv_uci,
                        pv_san=pv_san,
                        pv_figurine=pv_fig,
                        pv_ru=pv_ru,
                    )
                )

            top_cp = lines[0].eval_cp if lines else 0
            top_mate = lines[0].eval_mate if lines else None
            top_win = lines[0].win_percent_white if lines else 50.0

            return EvaluatePositionResponse(
                fen=board.fen(),
                engine_name=self._engine_name or "Stockfish",
                eval_cp=top_cp,
                eval_mate=top_mate,
                win_percent_white=top_win,
                lines=lines,
            )

    @staticmethod
    async def _safe_quit(engine: chess.engine.UciProtocol | None) -> None:
        if engine is None:
            return
        try:
            await asyncio.wait_for(engine.quit(), timeout=1.5)
        except Exception:  # noqa: BLE001 — процесс мог уже завершиться любым способом
            transport = getattr(engine, "transport", None)
            if transport is not None:
                transport.close()

    async def aclose(self) -> None:
        """Корректно завершает все дочерние процессы Stockfish."""
        if self._active_eval_task is not None and not self._active_eval_task.done():
            self._active_eval_task.cancel()
        bot, ev = self._bot_engine, self._eval_engine
        self._bot_engine = None
        self._eval_engine = None
        await asyncio.gather(self._safe_quit(bot), self._safe_quit(ev), return_exceptions=True)
