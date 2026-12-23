"""Тесты тренажёра дебютов (Этап 6): валидность данных, API и сохранение прогресса."""

from __future__ import annotations

import re
from pathlib import Path

import chess
import httpx
import pytest

from app.config import AppSettings
from app.db.session import DatabaseManager
from app.domains.openings.data import list_openings
from app.domains.openings.service import OpeningNotFoundError, OpeningsService
from app.main import create_app


class TestOpeningData:
    """Юнит-проверки целостности данных дебютов через python-chess."""

    def test_six_openings_with_expected_ids(self) -> None:
        openings = list_openings()
        assert len(openings) == 6
        ids = [o.id for o in openings]
        assert ids == [
            "italian",
            "spanish",
            "london",
            "sicilian",
            "french",
            "caro_kann",
        ]

    def test_every_line_is_legal_and_has_explanations(self) -> None:
        for opening in list_openings():
            board = chess.Board()
            assert len(opening.moves) >= 4, opening.id
            for mv in opening.moves:
                board.push_san(mv.san)  # бросает ValueError при некорректном SAN
                assert mv.explanation_ru.strip(), f"{opening.id}: пустое объяснение"
                assert mv.hint_ru.strip(), f"{opening.id}: пустая подсказка"

    def test_no_foreign_latin_words_in_russian_texts(self) -> None:
        """Гард инварианта #6 AGENTS.md: запрещены англоязычные/иноязычные слова и гибриды вне шахматной нотации."""
        san_token_re = re.compile(
            r"^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]|[KQRBN])$"
        )
        allowed_chess_terms = {"FIDE", "PGN", "FEN", "SAN", "UCI", "ECO", "Elo"}
        latin_word_re = re.compile(r"[A-Za-z]+")
        hybrid_script_re = re.compile(r"[А-Яа-яЁё][A-Za-z]|[A-Za-z][А-Яа-яЁё]")

        for opening in list_openings():
            texts = [
                opening.name_ru,
                opening.description_ru,
                *opening.ideas_ru,
                *(m.explanation_ru for m in opening.moves),
                *(m.hint_ru for m in opening.moves),
            ]
            for txt in texts:
                preview = f"{txt[:77]}..." if len(txt) > 80 else txt
                # Ни одного смешанного кириллическо-латинского слова (кроме русских букв фигур К/С/Л/Ф/Кр перед клеткой a-h)
                for match in hybrid_script_re.finditer(txt):
                    span_start = max(0, match.start() - 3)
                    span_end = min(len(txt), match.end() + 4)
                    snippet = txt[span_start:span_end]
                    assert re.search(r"(?:Кр|[КСЛФ])[a-h][1-8×x]?", snippet), (
                        f"Смешанная кириллица/латиница в '{opening.id}': {snippet!r} ({preview!r})"
                    )

                # Латинские последовательности >= 4 букв допускаются только для SAN-ходов и стандартных шахматных аббревиатур
                for word in latin_word_re.findall(txt):
                    if len(word) >= 4 and word not in allowed_chess_terms:
                        assert san_token_re.match(word), (
                            f"Постороннее латинское слово {word!r} в '{opening.id}': {preview!r}"
                        )


class TestOpeningsService:
    """Юнит-тесты доменного сервиса без HTTP."""

    def test_check_move_correct_and_wrong(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        svc = OpeningsService(db)
        try:
            first = list_openings()[0]
            ok = svc.check_move(first.id, _req(ply=1, san=first.moves[0].san))
            assert ok.correct and ok.is_finished is False
            assert ok.completed_plies == 1

            bad = svc.check_move(first.id, _req(ply=2, san="a4"))
            assert bad.correct is False
            assert bad.expected_san is not None
        finally:
            db.close()

    def test_unknown_opening_raises(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        svc = OpeningsService(db)
        try:
            with pytest.raises(OpeningNotFoundError):
                svc.get_opening_detail("no-such-opening")
        finally:
            db.close()

    def test_progress_saved_and_never_regresses(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        svc = OpeningsService(db)
        try:
            opening = list_openings()[0]
            svc.save_progress(opening.id, _save_req(4))
            svc.save_progress(opening.id, _save_req(2))
            detail = svc.get_opening_detail(opening.id)
            assert detail.completed_plies == 4
        finally:
            db.close()

    def test_detail_includes_fen_positions(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        svc = OpeningsService(db)
        try:
            opening = list_openings()[0]
            detail = svc.get_opening_detail(opening.id)
            assert len(detail.fens) == len(opening.moves)
            # FEN после каждого полухода должен быть валиден и чередовать ходы:
            # после чётного числа полуходов ход белых, после нечётного — чёрных.
            for idx, fen in enumerate(detail.fens):
                board = chess.Board(fen)
                expected_turn = chess.BLACK if idx % 2 == 0 else chess.WHITE
                assert board.turn == expected_turn
        finally:
            db.close()

    def test_check_move_by_squares_correct_and_illegal(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        svc = OpeningsService(db)
        try:
            first = list_openings()[0]
            # Первый ход Итальянской — e2–e4 (e4).
            ok = svc.check_move_by_squares(first.id, _sq_req(ply=1, frm="e2", to="e4"))
            assert ok.correct and ok.completed_plies == 1

            # Нелегальный ход в начальной позиции (король на e1 не ходит на e3).
            bad = svc.check_move_by_squares(first.id, _sq_req(ply=1, frm="e1", to="e3"))
            assert bad.correct is False
            assert bad.expected_san is not None
        finally:
            db.close()


def _req(ply: int, san: str):
    from app.schemas.openings import CheckOpeningMoveRequest

    return CheckOpeningMoveRequest(ply=ply, san=san)


def _sq_req(ply: int, frm: str, to: str):
    from app.schemas.openings import CheckOpeningMoveBySquaresRequest

    return CheckOpeningMoveBySquaresRequest(ply=ply, from_square=frm, to_square=to)


def _save_req(completed_plies: int):
    from app.schemas.openings import SaveOpeningProgressRequest

    return SaveOpeningProgressRequest(completed_plies=completed_plies)


class TestOpeningsApi:
    """Интеграционные тесты HTTP-эндпоинтов /api/v1/openings."""

    @pytest.mark.asyncio
    async def test_openings_api_end_to_end(self, tmp_path: Path) -> None:
        cfg = AppSettings(data_dir=tmp_path)
        app = create_app(cfg)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client,
        ):
            # Список дебютов
            resp = await client.get("/api/v1/openings")
            assert resp.status_code == 200
            items = resp.json()
            assert len(items) == 6
            assert all(item["completed_plies"] == 0 for item in items)

            # Детали дебюта
            resp = await client.get("/api/v1/openings/italian")
            assert resp.status_code == 200
            detail = resp.json()
            assert detail["name_ru"]
            assert len(detail["moves"]) >= 4

            # Несуществующий дебют -> 404
            resp = await client.get("/api/v1/openings/nope")
            assert resp.status_code == 404

            # Проверка правильного хода
            first_san = detail["moves"][0]["san"]
            resp = await client.post(
                "/api/v1/openings/italian/check", json={"ply": 1, "san": first_san}
            )
            assert resp.status_code == 200
            result = resp.json()
            assert result["correct"] is True
            assert result["completed_plies"] == 1

            # Прогресс отразился в списке
            resp = await client.get("/api/v1/openings")
            italian = next(i for i in resp.json() if i["id"] == "italian")
            assert italian["completed_plies"] == 1

            # Ручное сохранение прогресса и повторный запрос после «перезапуска»
            resp = await client.post(
                "/api/v1/openings/italian/progress", json={"completed_plies": 3}
            )
            assert resp.status_code == 200
            assert resp.json()["completed_plies"] == 3

            # Некорректный SAN -> correct=false с подсказкой
            resp = await client.post(
                "/api/v1/openings/italian/check", json={"ply": 1, "san": "Zz9"}
            )
            assert resp.status_code == 200
            assert resp.json()["correct"] is False
            assert resp.json()["hint_ru"]

            # Выход за границы линии -> 400
            resp = await client.post(
                "/api/v1/openings/italian/check", json={"ply": 99, "san": "e4"}
            )
            assert resp.status_code == 400

    @pytest.mark.asyncio
    async def test_check_square_endpoint(self, tmp_path: Path) -> None:
        cfg = AppSettings(data_dir=tmp_path)
        app = create_app(cfg)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client,
        ):
            # Правильный ход по клеткам: e2–e4 (Итальянская, полуход 1).
            resp = await client.post(
                "/api/v1/openings/italian/check-square",
                json={"ply": 1, "from_square": "e2", "to_square": "e4"},
            )
            assert resp.status_code == 200
            result = resp.json()
            assert result["correct"] is True
            assert result["completed_plies"] == 1

            # Нелегальный ход по клеткам -> correct=false с подсказкой.
            resp = await client.post(
                "/api/v1/openings/italian/check-square",
                json={"ply": 1, "from_square": "e1", "to_square": "e3"},
            )
            assert resp.status_code == 200
            assert resp.json()["correct"] is False
            assert resp.json()["hint_ru"]

            # Несуществующий дебют -> 404.
            resp = await client.post(
                "/api/v1/openings/nope/check-square",
                json={"ply": 1, "from_square": "e2", "to_square": "e4"},
            )
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_legal_moves_endpoint(self, tmp_path: Path) -> None:
        cfg = AppSettings(data_dir=tmp_path)
        app = create_app(cfg)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client,
        ):
            resp = await client.post("/api/v1/chess/legal-moves", json={"fen": chess.STARTING_FEN})
            assert resp.status_code == 200
            data = resp.json()
            assert data["valid"] is True
            assert data["turn"] == "white"
            assert "e2" in data["legal_dests"]
            assert set(data["legal_dests"]["e2"]) == {"e3", "e4"}

            resp = await client.post("/api/v1/chess/legal-moves", json={"fen": "bad fen"})
            assert resp.status_code == 200
            assert resp.json()["valid"] is False
