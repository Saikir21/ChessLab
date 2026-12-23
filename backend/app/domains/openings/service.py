"""Домен «Дебюты»: список дебютов, проверка ходов и сохранение прогресса."""

from __future__ import annotations

import chess
from sqlalchemy import select

from app.db.session import DatabaseManager
from app.domains.openings.data import Opening, get_opening, list_openings
from app.models import OpeningProgressModel, utcnow
from app.schemas.openings import (
    CheckOpeningMoveBySquaresRequest,
    CheckOpeningMoveRequest,
    CheckOpeningMoveResponse,
    OpeningDetailSchema,
    OpeningListItemSchema,
    OpeningMoveSchema,
    OpeningProgressSchema,
    SaveOpeningProgressRequest,
)


class OpeningNotFoundError(KeyError):
    """Дебют с указанным идентификатором отсутствует в базе тренажёра."""


class OpeningsService:
    """Сервис тренажёра дебютов: данные, проверка ходов через python-chess, прогресс."""

    def __init__(self, db: DatabaseManager) -> None:
        self._db = db
        # Кэш FEN-позиций после каждого полухода: {opening_id: [fen_after_ply1, ...]}
        self._positions: dict[str, list[str]] = {}
        for opening in list_openings():
            board = chess.Board()
            fens: list[str] = []
            for mv in opening.moves:
                board.push_san(mv.san)
                fens.append(board.fen())
            self._positions[opening.id] = fens

    # ------------------------------------------------------------------
    # Чтение
    # ------------------------------------------------------------------
    def list_openings(self) -> list[OpeningListItemSchema]:
        progress = self._all_progress()
        items: list[OpeningListItemSchema] = []
        for opening in list_openings():
            prog = progress.get(opening.id)
            items.append(
                OpeningListItemSchema(
                    id=opening.id,
                    name_ru=opening.name_ru,
                    eco=opening.eco,
                    description_ru=opening.description_ru,
                    ideas_ru=list(opening.ideas_ru),
                    move_count=len(opening.moves),
                    completed_plies=prog.completed_plies if prog else 0,
                    is_completed=bool(prog and prog.is_completed),
                )
            )
        return items

    def get_opening_detail(self, opening_id: str) -> OpeningDetailSchema:
        opening = self._require(opening_id)
        prog = self._get_progress(opening_id)
        board = chess.Board()
        moves_schema: list[OpeningMoveSchema] = []
        for idx, mv in enumerate(opening.moves, start=1):
            move = board.parse_san(mv.san)
            moves_schema.append(
                OpeningMoveSchema(
                    ply=idx,
                    san=mv.san,
                    from_square=chess.square_name(move.from_square),
                    to_square=chess.square_name(move.to_square),
                    explanation_ru=mv.explanation_ru,
                    hint_ru=mv.hint_ru,
                )
            )
            board.push(move)
        return OpeningDetailSchema(
            id=opening.id,
            name_ru=opening.name_ru,
            eco=opening.eco,
            description_ru=opening.description_ru,
            ideas_ru=list(opening.ideas_ru),
            moves=moves_schema,
            initial_fen=chess.Board().fen(),
            fens=list(self._positions[opening_id]),
            completed_plies=prog.completed_plies if prog else 0,
            is_completed=bool(prog and prog.is_completed),
        )

    # ------------------------------------------------------------------
    # Проверка хода и прогресс
    # ------------------------------------------------------------------
    def check_move(
        self, opening_id: str, payload: CheckOpeningMoveRequest
    ) -> CheckOpeningMoveResponse:
        opening = self._require(opening_id)
        total = len(opening.moves)
        if payload.ply < 1 or payload.ply > total:
            raise ValueError(f"Номер полухода должен быть от 1 до {total} для дебюта {opening_id}.")

        fen_before = (
            self._positions[opening_id][payload.ply - 2]
            if payload.ply >= 2
            else (chess.Board().fen())
        )
        board = chess.Board(fen_before)
        expected = opening.moves[payload.ply - 1]

        try:
            move = board.parse_san(payload.san.strip())
        except ValueError:
            return CheckOpeningMoveResponse(
                correct=False,
                message_ru=(f"Ход «{payload.san}» некорректен в этой позиции. {expected.hint_ru}"),
                expected_san=expected.san,
                hint_ru=expected.hint_ru,
                explanation_ru=None,
                completed_plies=payload.ply - 1,
                is_finished=False,
            )

        correct = board.san(move) == expected.san
        completed_plies = payload.ply if correct else payload.ply - 1
        is_finished = correct and payload.ply == total

        if correct:
            message_ru = "Верно! " + expected.explanation_ru
        else:
            message_ru = f"Не совпадает: в линии ожидается {expected.san}. {expected.hint_ru}"

        self._save_progress(opening_id, completed_plies, finished=is_finished)

        return CheckOpeningMoveResponse(
            correct=correct,
            message_ru=message_ru,
            expected_san=None if correct else expected.san,
            hint_ru=expected.hint_ru,
            explanation_ru=expected.explanation_ru if correct else None,
            completed_plies=completed_plies,
            is_finished=is_finished,
        )

    def check_move_by_squares(
        self, opening_id: str, payload: CheckOpeningMoveBySquaresRequest
    ) -> CheckOpeningMoveResponse:
        """Проверка хода, заданного клетками доски (from/to), через python-chess.

        Доска Chessground передаёт исходную и целевую клетки; здесь они преобразуются
        в допустимый ход python-chess, а затем в SAN для сверки с линией дебюта.
        """
        opening = self._require(opening_id)
        total = len(opening.moves)
        if payload.ply < 1 or payload.ply > total:
            raise ValueError(f"Номер полухода должен быть от 1 до {total} для дебюта {opening_id}.")

        fen_before = (
            self._positions[opening_id][payload.ply - 2]
            if payload.ply >= 2
            else (chess.Board().fen())
        )
        board = chess.Board(fen_before)
        expected = opening.moves[payload.ply - 1]

        try:
            from_sq = chess.parse_square(payload.from_square)
            to_sq = chess.parse_square(payload.to_square)
        except ValueError:
            return CheckOpeningMoveResponse(
                correct=False,
                message_ru=f"Клетка «{payload.from_square}»–«{payload.to_square}» не распознана.",
                expected_san=expected.san,
                hint_ru=expected.hint_ru,
                explanation_ru=None,
                completed_plies=payload.ply - 1,
                is_finished=False,
            )

        promotion_piece: int | None = None
        if payload.promotion:
            promotion_piece = {
                "q": chess.QUEEN,
                "r": chess.ROOK,
                "b": chess.BISHOP,
                "n": chess.KNIGHT,
            }.get(payload.promotion.lower())
            if promotion_piece is None:
                return CheckOpeningMoveResponse(
                    correct=False,
                    message_ru="Неизвестная фигура для превращения пешки.",
                    expected_san=expected.san,
                    hint_ru=expected.hint_ru,
                    explanation_ru=None,
                    completed_plies=payload.ply - 1,
                    is_finished=False,
                )

        move = chess.Move(from_sq, to_sq, promotion=promotion_piece)
        if move not in board.legal_moves:
            return CheckOpeningMoveResponse(
                correct=False,
                message_ru=(
                    f"Ход {payload.from_square}–{payload.to_square} не легален в этой позиции. "
                    f"{expected.hint_ru}"
                ),
                expected_san=expected.san,
                hint_ru=expected.hint_ru,
                explanation_ru=None,
                completed_plies=payload.ply - 1,
                is_finished=False,
            )

        return self.check_move(
            opening_id, CheckOpeningMoveRequest(ply=payload.ply, san=board.san(move))
        )

    def save_progress(
        self, opening_id: str, payload: SaveOpeningProgressRequest
    ) -> OpeningProgressSchema:
        opening = self._require(opening_id)
        total = len(opening.moves)
        if payload.completed_plies < 0 or payload.completed_plies > total:
            raise ValueError(f"Прогресс должен быть от 0 до {total} для дебюта {opening_id}.")
        self._save_progress(
            opening_id,
            payload.completed_plies,
            finished=payload.completed_plies == total,
        )
        return self._progress_schema(opening_id)

    # ------------------------------------------------------------------
    # Внутренние хелперы
    # ------------------------------------------------------------------
    @staticmethod
    def _require(opening_id: str) -> Opening:
        opening = get_opening(opening_id)
        if opening is None:
            raise OpeningNotFoundError(f"Дебют «{opening_id}» не найден.")
        return opening

    def _all_progress(self) -> dict[str, OpeningProgressModel]:
        with self._db.session() as sess:
            rows = sess.scalars(select(OpeningProgressModel)).all()
            return {row.opening_id: row for row in rows}

    def _get_progress(self, opening_id: str) -> OpeningProgressModel | None:
        with self._db.session() as sess:
            return sess.scalar(
                select(OpeningProgressModel).where(OpeningProgressModel.opening_id == opening_id)
            )

    def _save_progress(self, opening_id: str, completed_plies: int, finished: bool) -> None:
        with self._db.session() as sess:
            row = sess.scalar(
                select(OpeningProgressModel).where(OpeningProgressModel.opening_id == opening_id)
            )
            now = utcnow()
            if row is None:
                row = OpeningProgressModel(
                    opening_id=opening_id,
                    completed_plies=completed_plies,
                    is_completed=finished,
                    attempts=1 if finished else 0,
                    created_at=now,
                    updated_at=now,
                )
                sess.add(row)
            else:
                if completed_plies > row.completed_plies:
                    row.completed_plies = completed_plies
                if finished:
                    row.is_completed = True
                    row.attempts += 1
                row.updated_at = now
            sess.commit()

    def _progress_schema(self, opening_id: str) -> OpeningProgressSchema:
        prog = self._get_progress(opening_id)
        return OpeningProgressSchema(
            opening_id=opening_id,
            completed_plies=prog.completed_plies if prog else 0,
            is_completed=bool(prog and prog.is_completed),
            attempts=prog.attempts if prog else 0,
            updated_at=prog.updated_at if prog else utcnow(),
        )
