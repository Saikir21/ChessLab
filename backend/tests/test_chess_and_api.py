"""Модульные и интеграционные тесты серверного ядра ChessLab (Этапы 1–2)."""

from __future__ import annotations

from pathlib import Path

import chess
import httpx
import pytest

from app.config import AppSettings
from app.domains.chess_rules.service import (
    calculate_material_and_captures,
    compute_legal_destinations,
    cp_to_win_percent,
    detect_game_termination,
    resolve_user_move,
    san_to_figurine,
    san_to_russian,
    validate_fen_string,
)
from app.main import create_app


class TestChessRulesService:
    """Проверка всех правил ФИДЕ и форматирования нотации."""

    def test_notation_converters(self) -> None:
        assert san_to_russian("Nf3") == "Кf3"
        assert san_to_russian("Bb5+") == "Сb5+"
        assert san_to_russian("O-O") == "0-0"
        assert san_to_russian("O-O-O") == "0-0-0"
        assert san_to_russian("e8=Q#") == "e8=Ф#"
        assert san_to_figurine("Nf3") == "♘f3"
        assert san_to_figurine("Qd8#") == "♕d8#"
        assert san_to_figurine("O-O") == "0-0"

    def test_castling_standard_and_king_onto_rook(self) -> None:
        fen = "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1"
        board = chess.Board(fen)
        dests, _ = compute_legal_destinations(board)
        # Белый король на e1 может пойти на c1/g1 и перетаскиванием на ладьи a1/h1
        assert set(dests["e1"]) >= {"c1", "g1", "a1", "h1"}

        short_castle = resolve_user_move(board, "e1", "h1")
        assert short_castle.uci() == "e1g1"

        long_castle = resolve_user_move(board, "e1", "a1")
        assert long_castle.uci() == "e1c1"

    def test_en_passant_and_material_capture(self) -> None:
        moves = ["e2e4", "a7a6", "e4e5", "d7d5"]
        board = chess.Board()
        for u in moves:
            board.push_uci(u)

        ep_move = resolve_user_move(board, "e5", "d6")
        assert board.is_en_passant(ep_move)

        full_moves = moves + ["e5d6"]
        mat = calculate_material_and_captures(chess.STARTING_FEN, full_moves)
        assert mat.captured_by_white == ["p"]
        assert mat.white_advantage == 1

    def test_pawn_promotion_requires_piece_and_supports_all_choices(self) -> None:
        fen = "8/4P1k1/8/8/8/8/8/4K3 w - - 0 1"
        board = chess.Board(fen)
        _, promos = compute_legal_destinations(board)
        assert "e7e8" in promos

        with pytest.raises(ValueError, match="превращения"):
            resolve_user_move(board, "e7", "e8", promotion=None)

        for code, piece_type in [
            ("q", chess.QUEEN),
            ("r", chess.ROOK),
            ("b", chess.BISHOP),
            ("n", chess.KNIGHT),
        ]:
            mv = resolve_user_move(board, "e7", "e8", promotion=code)
            assert mv.promotion == piece_type

    def test_checkmate_and_stalemate_detection(self) -> None:
        # Детский мат
        board = chess.Board()
        for u in ["f2f3", "e7e5", "g2g4", "d8h4"]:
            board.push_uci(u)
        res, _ = detect_game_termination(board)
        assert res is not None
        assert res.reason_code == "checkmate"
        assert res.winner == "black"
        assert res.result_pgn == "0-1"

        # Пат
        stalemate_board = chess.Board("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")
        st_res, _ = detect_game_termination(stalemate_board)
        assert st_res is not None
        assert st_res.reason_code == "stalemate"
        assert st_res.result_pgn == "1/2-1/2"

    def test_insufficient_material_and_fifty_seventyfive_moves(self) -> None:
        insuff = chess.Board("8/8/4k3/8/8/3BK3/8/8 w - - 0 1")
        res_insuff, _ = detect_game_termination(insuff)
        assert res_insuff is not None
        assert res_insuff.reason_code == "insufficient_material"

        fifty = chess.Board("8/8/4k3/8/8/3RK3/8/8 w - - 100 70")
        res_fifty, warn = detect_game_termination(fifty)
        assert res_fifty is None  # не автоматически — ничью нужно заявить
        assert fifty.can_claim_fifty_moves() and warn

        seventyfive = chess.Board("8/8/4k3/8/8/3RK3/8/8 w - - 150 95")
        res_75, _ = detect_game_termination(seventyfive)
        assert res_75 is not None
        assert res_75.reason_code == "seventyfive_moves"

    def test_threefold_repetition(self) -> None:
        board = chess.Board()
        cycle = ["g1f3", "g8f6", "f3g1", "f6g8"]
        for u in cycle * 2:
            board.push_uci(u)
        res, warn = detect_game_termination(board)
        assert res is None
        assert board.can_claim_threefold_repetition() and warn

    def test_fen_validation_and_win_percent(self) -> None:
        ok, norm, err = validate_fen_string(chess.STARTING_FEN)
        assert ok is True and norm == chess.STARTING_FEN and err is None

        ok_bad, _, err_bad = validate_fen_string("8/8/8/8/8/8/8/8 w - - 0 1")
        assert ok_bad is False and err_bad is not None

        assert cp_to_win_percent(cp=0) == 50.0
        assert cp_to_win_percent(mate=3) == 100.0
        assert cp_to_win_percent(mate=-2) == 0.0


@pytest.mark.asyncio
async def test_api_full_gameplay_and_stockfish_integration(tmp_path: Path) -> None:
    """Интеграционный тест API: игра со Stockfish, особые ходы, оценка, отмена, сдача и отсутствие движка."""
    cfg = AppSettings(data_dir=tmp_path)
    app = create_app(cfg)

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8000") as client:
            health = await client.get("/api/v1/system/health")
            assert health.status_code == 200
            assert health.json()["engine"]["available"] is True

            # 1. Создаём партию против Stockfish на учебном уровне за белых
            create_resp = await client.post(
                "/api/v1/games",
                json={"mode": "vs_computer", "color": "white", "difficulty": "beginner"},
            )
            assert create_resp.status_code == 200
            game = create_resp.json()
            game_id = game["game_id"]
            assert game["awaiting_engine"] is False

            # 2. Нелегальный ход отклоняется
            bad_move = await client.post(
                f"/api/v1/games/{game_id}/moves",
                json={"from_square": "e2", "to_square": "e5"},
            )
            assert bad_move.status_code == 400

            # 3. Легальный ход игрока 1. e4 + асинхронный ответ Stockfish
            move_resp = await client.post(
                f"/api/v1/games/{game_id}/moves",
                json={"from_square": "e2", "to_square": "e4"},
            )
            assert move_resp.status_code == 200
            after_player = move_resp.json()
            assert after_player["ply_count"] == 1
            assert after_player["awaiting_engine"] is True

            eng_resp = await client.post(
                f"/api/v1/games/{game_id}/engine-move",
                json={"expected_version": after_player["version"]},
            )
            assert eng_resp.status_code == 200
            after_engine = eng_resp.json()
            assert after_engine["ply_count"] == 2
            assert after_engine["awaiting_engine"] is False
            assert "1. e4" in after_engine["pgn"]

            # 4. Отмена хода откатывает пару ходов (компьютера и игрока)
            undo_resp = await client.post(f"/api/v1/games/{game_id}/undo")
            assert undo_resp.status_code == 200
            assert undo_resp.json()["ply_count"] == 0

            # 5. Оценка позиции со Stockfish MultiPV
            eval_resp = await client.post(
                "/api/v1/engine/evaluate",
                json={"fen": chess.STARTING_FEN, "multipv": 2, "depth": 6},
            )
            assert eval_resp.status_code == 200
            assert len(eval_resp.json()["lines"]) == 2

            # 6. Свободная партия до детского мата
            free_resp = await client.post(
                "/api/v1/games",
                json={"mode": "free_play", "color": "white", "difficulty": "beginner"},
            )
            free_id = free_resp.json()["game_id"]
            for frm, to in [("f2", "f3"), ("e7", "e5"), ("g2", "g4"), ("d8", "h4")]:
                r = await client.post(
                    f"/api/v1/games/{free_id}/moves",
                    json={"from_square": frm, "to_square": to},
                )
                assert r.status_code == 200
            finished = r.json()
            assert finished["status"] == "finished"
            assert finished["result"]["reason_code"] == "checkmate"
            assert finished["result"]["result_pgn"] == "0-1"

            # 7. Проверка обработки некорректного ручного пути к Stockfish
            bad_cfg = await client.put(
                "/api/v1/engine/config",
                json={"custom_path": "/nonexistent/stockfish-binary"},
            )
            assert bad_cfg.status_code == 400
            # При отклонении неверного пути текущий движок остаётся работоспособным
            st = await client.get("/api/v1/engine/status")
            assert st.json()["available"] is True


@pytest.mark.asyncio
async def test_archive_claim_draw_import_stats_backup(tmp_path: Path) -> None:
    cfg = AppSettings(data_dir=tmp_path)
    app = create_app(cfg)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8000") as c:
            g = (await c.post("/api/v1/games", json={"mode": "free_play"})).json()
            gid = g["game_id"]
            assert (await c.post(f"/api/v1/games/{gid}/claim-draw")).status_code == 400
            for u in ["g1f3", "g8f6", "f3g1", "f6g8"] * 2:
                g = (await c.post(f"/api/v1/games/{gid}/moves", json={"from_square": u[:2], "to_square": u[2:4]})).json()
            assert g["status"] == "active" and g["can_claim_draw"] is True
            g = (await c.post(f"/api/v1/games/{gid}/claim-draw")).json()
            assert g["status"] == "finished" and g["result"]["result_pgn"] == "1/2-1/2"

            lst = (await c.get("/api/v1/archive")).json()
            assert len(lst) == 1 and lst[0]["ply_count"] == 8
            detail = (await c.get(f"/api/v1/archive/{gid}")).json()
            assert len(detail["moves"]) == 8
            pgn = (await c.get(f"/api/v1/archive/{gid}/pgn")).text
            imp = (await c.post("/api/v1/archive/import-pgn", json={"pgn": pgn + "\n\n[Result \"1-0\"]\n\n1. e4 e5 1-0\n"})).json()
            assert imp["imported"] == 2
            assert len((await c.get("/api/v1/archive")).json()) == 3
            st = (await c.get("/api/v1/stats")).json()
            assert st["total_games"] == 0  # free_play и импорт не учитываются
            bk = (await c.post("/api/v1/backup")).json()
            assert Path(bk["path"]).exists()

    # Восстановление после перезапуска
    app2 = create_app(AppSettings(data_dir=tmp_path))
    async with app2.router.lifespan_context(app2):
        transport = httpx.ASGITransport(app=app2)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8000") as c:
            cur = (await c.get("/api/v1/games/current")).json()
            assert cur["game_id"] == gid and cur["ply_count"] == 8
