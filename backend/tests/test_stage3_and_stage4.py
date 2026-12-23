"""Модульные и интеграционные тесты Этапов 3 и 4: боты, часы, SQLite, PGN/Chess.com, статистика, бэкапы."""

from __future__ import annotations

import json
import tarfile
from pathlib import Path

import chess
import httpx
import pytest

from app.config import AppSettings
from app.db.session import DatabaseManager
from app.domains.archive.service import ArchiveService
from app.domains.bots.profiles import BOT_PROFILES, BOTS_BY_ID
from app.domains.bots.selector import BotMoveSelector, Candidate, expected_cp_loss, style_bonus
from app.domains.game.clock import ChessClock
from app.domains.training.safety import detect_blunder, heuristic_hint
from app.main import create_app

SAMPLE_MULTI_PGN = """[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.10"]
[Round "-"]
[White "Sainkir"]
[Black "OpponentOne"]
[Result "1-0"]
[WhiteElo "455"]
[BlackElo "440"]
[TimeControl "600"]
[Link "https://www.chess.com/game/live/100001"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0

[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.11"]
[Round "-"]
[White "OpponentTwo"]
[Black "Sainkir"]
[Result "0-1"]
[WhiteElo "470"]
[BlackElo "465"]
[TimeControl "600+5"]
[Link "https://www.chess.com/game/live/100002"]

1. f3 e5 2. g4 Qh4# 0-1
"""


class TestStage3BotsClocksAndTraining:
    """Калибровка ботов, шахматные часы Фишера и тренировочный детектор зевков/подсказок."""

    def test_bot_strength_monotonic_calibration(self) -> None:
        """Калибровочный тест DoD Этапа 3: средняя потеря сантипешек строго убывает с ростом уровня бота."""
        board = chess.Board("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3")
        candidates: list[Candidate] = [
            (chess.Move.from_uci("c2c3"), 45),
            (chess.Move.from_uci("d2d3"), 38),
            (chess.Move.from_uci("e1g1"), 32),
            (chess.Move.from_uci("b1c3"), 20),
            (chess.Move.from_uci("h2h3"), -5),
            (chess.Move.from_uci("a2a3"), -20),
            (chess.Move.from_uci("g2g4"), -95),
            (chess.Move.from_uci("e1e2"), -160),
            (chess.Move.from_uci("c4f7"), -290),
            (chess.Move.from_uci("f3e5"), -340),
        ]

        losses = [
            expected_cp_loss(profile, board, candidates, trials=900, seed=42)
            for profile in sorted(BOT_PROFILES, key=lambda b: b.level)
        ]
        # Уровень 1 (Петя) ошибается заметно чаще уровня 2, ..., уровень 6 (Stockfish) имеет потерю 0
        for earlier, later in zip(losses, losses[1:], strict=False):
            assert earlier > later
        assert losses[-1] == 0.0

    def test_bot_always_takes_mate_in_one_and_respects_styles(self) -> None:
        mate_board = chess.Board(
            "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
        )
        mate_move = chess.Move.from_uci("h5f7")
        cands: list[Candidate] = [
            (mate_move, 9999),
            (chess.Move.from_uci("d2d3"), 10),
        ]
        for profile in BOT_PROFILES:
            chosen = BotMoveSelector(profile).choose(mate_board, cands)
            assert chosen == mate_move

        # Атакующий бот получает положительный бонус за шах/взятие, осторожный штрафует подставу фигуры
        tactical_board = chess.Board(
            "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3"
        )
        sac_check = chess.Move.from_uci("c4f7")
        assert style_bonus(tactical_board, sac_check, BOTS_BY_ID["anya"]) > 0
        assert style_bonus(tactical_board, sac_check, BOTS_BY_ID["petya"]) < 0

    def test_fischer_chess_clock_increment_and_flag(self) -> None:
        clk = ChessClock.create(initial_seconds=10, increment_seconds=5)
        # До первого хода часы стоят
        assert clk.remaining("white", now=100.0) == 10_000
        assert clk.press("white", now=100.0) is True
        # Белые получили +5 с за ход, пошли часы чёрных
        assert clk.remaining("white", now=103.0) == 15_000
        assert clk.remaining("black", now=103.0) == 7_000
        # Просрочка времени чёрных
        assert clk.flagged(now=111.0) == "black"
        assert clk.press("black", now=111.0) is False

    def test_blunder_detector_and_engine_free_heuristic_hint(self) -> None:
        # 1. Одноходовый зевок мата (1. f3 e5 2. g4?? -> Qh4#)
        b_mate = chess.Board()
        b_mate.push_uci("f2f3")
        b_mate.push_uci("e7e5")
        warn_mate = detect_blunder(b_mate, chess.Move.from_uci("g2g4"))
        assert warn_mate is not None
        assert warn_mate.severity == "mate"
        assert warn_mate.threat_uci == "d8h4"

        # 2. Одноходовая подстава ферзя под пешку c7 / коня b8 (Qg4? в позиции с d7-d5)
        b_hang = chess.Board("rnbqkbnr/ppp2ppp/8/3pp3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3")
        warn_mat = detect_blunder(b_hang, chess.Move.from_uci("d1g4"))
        assert warn_mat is not None
        assert warn_mat.severity == "material"

        # 3. Эвристическая подсказка без Stockfish находит мат в 1 ход
        mate_in_1_board = chess.Board(
            "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
        )
        hint_mv, hint_txt = heuristic_hint(mate_in_1_board)
        assert hint_mv.uci() == "h5f7"
        assert "мат" in hint_txt.lower()


class TestStage4DatabaseArchiveChessComAndBackup:
    """Тесты SQLite WAL + Alembic, автосохранения, рейтинга, импорта Chess.com/PGN и бэкапа."""

    def test_sqlite_pragmas_and_alembic_head(self, tmp_path: Path) -> None:
        db = DatabaseManager(tmp_path)
        db.initialize()
        health = db.check_health()
        assert health["journal_mode"] == "wal"
        assert health["foreign_keys"] is True
        assert health["revision"] == "0002_openings_progress"
        assert health["player_rating"] == 450
        db.close()

    @pytest.mark.asyncio
    async def test_chesscom_mock_sync_and_deduplication(self, tmp_path: Path) -> None:
        """Проверка импорта из публичного формата Chess.com Published-Data API (профиль Sainkir) без дублей."""
        db = DatabaseManager(tmp_path)
        db.initialize()
        archive_svc = ArchiveService(db)

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.endswith("/player/sainkir/games/archives"):
                return httpx.Response(
                    200,
                    json={
                        "archives": [
                            "https://api.chess.com/pub/player/sainkir/games/2026/10",
                            "https://api.chess.com/pub/player/sainkir/games/2026/11",
                        ]
                    },
                )
            if request.url.path.endswith("/2026/11"):
                return httpx.Response(
                    200,
                    json={
                        "games": [
                            {
                                "url": "https://www.chess.com/game/live/99001",
                                "pgn": SAMPLE_MULTI_PGN.strip().split("\n\n[Event")[0],
                                "time_control": "600",
                                "time_class": "rapid",
                                "rules": "chess",
                            }
                        ]
                    },
                )
            return httpx.Response(200, json={"games": []})

        mock_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        try:
            first = await archive_svc.import_from_chesscom(
                username="Sainkir", max_archives=2, http_client=mock_client
            )
            assert first.imported_count == 1
            assert first.skipped_duplicates == 0

            # Повторный импорт не создаёт дубликат
            second = await archive_svc.import_from_chesscom(
                username="Sainkir", max_archives=2, http_client=mock_client
            )
            assert second.imported_count == 0
            assert second.skipped_duplicates == 1

            listed = archive_svc.list_games(source="chesscom_import")
            assert listed.total == 1
            item = listed.items[0]
            assert item.player_color == "white"
            assert item.opponent_name == "OpponentOne"
            assert item.eco_code == "C20"
            assert item.result == "1-0"
        finally:
            await mock_client.aclose()
            db.close()

    @pytest.mark.asyncio
    async def test_api_stage3_stage4_end_to_end_persistence_rating_and_backup(
        self, tmp_path: Path
    ) -> None:
        """Полный интеграционный цикл Этапов 3–4:
        1. Список ботов, рейтинговая партия с часами, запрет подсказок/отката в рейтинговой игре.
        2. Перезапуск приложения -> восстановление активной партии и часов из SQLite.
        3. Завершение рейтинговой партии -> обновление рейтинга и rating_history.
        4. Импорт PGN без дублей, редактирование тегов/заметок/избранного, экспорт .pgn, статистика.
        5. Создание резервной копии sqlite3.backup() -> удаление данных -> атомарное восстановление.
        """
        cfg = AppSettings(data_dir=tmp_path)
        app1 = create_app(cfg)

        async with (
            app1.router.lifespan_context(app1),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app1), base_url="http://127.0.0.1:8000"
            ) as client,
        ):
            bots_resp = await client.get("/api/v1/bots")
            assert bots_resp.status_code == 200
            bots = bots_resp.json()
            assert len(bots) >= 6
            assert bots[0]["id"] == "petya"

            # Создаём рейтинговую партию против бота «Петя» с контролем 10+5
            create_resp = await client.post(
                "/api/v1/games",
                json={
                    "mode": "vs_computer",
                    "color": "white",
                    "bot_id": "petya",
                    "play_mode": "rated",
                    "time_control": {"initial_seconds": 600, "increment_seconds": 5},
                },
            )
            assert create_resp.status_code == 200
            created = create_resp.json()
            game_id = created["game_id"]
            assert created["play_mode"] == "rated"
            assert created["clock"]["white_ms"] == 600_000

            # Делаем 1. e4 и получаем ответ бота
            m1 = await client.post(
                f"/api/v1/games/{game_id}/moves",
                json={"from_square": "e2", "to_square": "e4"},
            )
            assert m1.status_code == 200
            assert m1.json()["clock"]["white_ms"] == 605_000

            e1 = await client.post(
                f"/api/v1/games/{game_id}/engine-move",
                json={"expected_version": m1.json()["version"]},
            )
            assert e1.status_code == 200
            assert e1.json()["ply_count"] == 2

            # В рейтинговой партии подсказки и отмена хода запрещены
            hint_rated = await client.post(f"/api/v1/games/{game_id}/hint")
            assert hint_rated.status_code == 400
            undo_rated = await client.post(f"/api/v1/games/{game_id}/undo")
            assert undo_rated.status_code == 400

        # --- Эмуляция полного перезапуска сервера на том же CHESSLAB_DATA_DIR ---
        app2 = create_app(cfg)
        async with (
            app2.router.lifespan_context(app2),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app2), base_url="http://127.0.0.1:8000"
            ) as client,
        ):
            resumed = await client.get("/api/v1/games/current")
            assert resumed.status_code == 200
            resumed_data = resumed.json()
            assert resumed_data["game_id"] == game_id
            assert resumed_data["ply_count"] == 2
            assert resumed_data["clock"] is not None
            assert resumed_data["play_mode"] == "rated"

            # Сдаёмся в рейтинговой партии -> рейтинг должен обновиться и записаться в rating_history
            resigned = await client.post(f"/api/v1/games/{game_id}/resign")
            assert resigned.status_code == 200
            res_json = resigned.json()
            assert res_json["status"] == "finished"
            assert res_json["rating_delta"] is not None
            assert res_json["rating_delta"] < 0
            rating_after_loss = res_json["player_rating_after"]
            assert rating_after_loss < 450

            # Проверяем тренировочную партию и подсказку при отключённом движке (Graceful Degradation)
            train_resp = await client.post(
                "/api/v1/games",
                json={
                    "mode": "free_play",
                    "color": "white",
                    "play_mode": "training",
                },
            )
            train_id = train_resp.json()["game_id"]
            hint_ok = await client.post(f"/api/v1/games/{train_id}/hint")
            assert hint_ok.status_code == 200
            assert len(hint_ok.json()["uci"]) >= 4

            # Импорт 2 партий из PGN + проверка дедупликации
            imp1 = await client.post(
                "/api/v1/archive/import/pgn",
                json={
                    "pgn_text": SAMPLE_MULTI_PGN,
                    "default_player_name": "Sainkir",
                    "tags": ["рапид"],
                },
            )
            assert imp1.status_code == 200
            assert imp1.json()["imported_count"] == 2

            imp2 = await client.post(
                "/api/v1/archive/import/pgn",
                json={"pgn_text": SAMPLE_MULTI_PGN, "default_player_name": "Sainkir"},
            )
            assert imp2.json()["imported_count"] == 0
            assert imp2.json()["skipped_duplicates"] == 2

            imported_id = imp1.json()["imported_ids"][0]
            upd = await client.patch(
                f"/api/v1/archive/games/{imported_id}",
                json={
                    "is_favorite": True,
                    "tags": ["дебют", "итальянская"],
                    "user_notes": "Хорошая быстрая атака на f7",
                },
            )
            assert upd.status_code == 200
            assert upd.json()["is_favorite"] is True
            assert "итальянская" in upd.json()["tags"]

            fav_list = await client.get("/api/v1/archive/games?favorites_only=true")
            assert fav_list.json()["total"] == 1

            exported_pgn = await client.get("/api/v1/archive/export.pgn")
            assert exported_pgn.status_code == 200
            assert "OpponentOne" in exported_pgn.text

            stats = await client.get("/api/v1/stats/overview")
            assert stats.status_code == 200
            stats_data = stats.json()
            assert stats_data["profile"]["bot_rating_elo"] == rating_after_loss
            assert len(stats_data["rating_history"]) == 1
            assert stats_data["completed_games"] >= 3

            # --- Резервное копирование и восстановление ---
            total_before_backup = (await client.get("/api/v1/archive/games")).json()["total"]
            bkp_resp = await client.post("/api/v1/system/backups")
            assert bkp_resp.status_code == 200
            bkp_filename = bkp_resp.json()["backup"]["filename"]

            # Проверяем структуру созданного tar.gz архива
            bkp_path = tmp_path / "backups" / bkp_filename
            assert bkp_path.is_file()
            with tarfile.open(bkp_path, "r:gz") as tar:
                names = set(tar.getnames())
                assert {"manifest.json", "chesslab.db", "all_games.pgn"} <= names
                manifest_obj = json.loads(
                    tar.extractfile("manifest.json").read().decode("utf-8")  # type: ignore[union-attr]
                )
                assert manifest_obj["games_count"] == total_before_backup

            # Удаляем избранную партию из рабочей БД
            del_resp = await client.delete(f"/api/v1/archive/games/{imported_id}")
            assert del_resp.status_code == 200
            assert (await client.get("/api/v1/archive/games")).json()[
                "total"
            ] == total_before_backup - 1

            # Восстанавливаем БД из бэкапа и убеждаемся, что удалённая партия и заметки вернулись
            restore_resp = await client.post(
                "/api/v1/system/backups/restore",
                json={"filename": bkp_filename},
            )
            assert restore_resp.status_code == 200
            assert restore_resp.json()["games_count"] == total_before_backup
            assert restore_resp.json()["player_rating"] == rating_after_loss

            restored_detail = await client.get(f"/api/v1/archive/games/{imported_id}")
            assert restored_detail.status_code == 200
            assert restored_detail.json()["user_notes"] == "Хорошая быстрая атака на f7"
