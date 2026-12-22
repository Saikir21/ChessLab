"""Сервис архива партий, импорта/экспорта PGN и синхронизации публичного архива Chess.com."""

from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import re
import uuid
from typing import Any

import chess
import chess.pgn
import httpx
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.db.session import DatabaseManager
from app.domains.chess_rules.openings_eco import classify_game_phase, detect_opening
from app.domains.chess_rules.service import validate_fen_string
from app.models import GameModel, GameMoveModel, utcnow
from app.schemas.stage4 import (
    ArchiveGameDetailSchema,
    ArchiveGameMoveSchema,
    ArchiveGameSummarySchema,
    ArchiveListResponse,
    ImportGamesResponse,
    UpdateArchiveGameRequest,
)

CHESSCOM_ARCHIVES_URL = "https://api.chess.com/pub/player/{username}/games/archives"
CHESSCOM_USER_AGENT = "ChessLabLocalPersonalTrainer/0.4 (127.0.0.1; user-initiated archive import)"


def _parse_pgn_datetime(headers: chess.pgn.Headers) -> dt.datetime:
    raw_date = headers.get("UTCDate") or headers.get("Date") or ""
    raw_time = headers.get("UTCTime") or "12:00:00"
    m_date = re.match(r"^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$", raw_date.strip())
    if not m_date:
        return utcnow()
    try:
        year, month, day = int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3))
        m_time = re.match(r"^(\d{2}):(\d{2}):(\d{2})", raw_time.strip())
        if m_time:
            hh, mm, ss = int(m_time.group(1)), int(m_time.group(2)), int(m_time.group(3))
        else:
            hh, mm, ss = 12, 0, 0
        return dt.datetime(year, month, day, hh, mm, ss, tzinfo=dt.UTC)
    except ValueError:
        return utcnow()


def _infer_termination(headers: chess.pgn.Headers, board: chess.Board, result: str) -> str | None:
    term_hdr = (headers.get("Termination") or "").lower()
    if "time" in term_hdr or "время" in term_hdr:
        return "timeout"
    if "resign" in term_hdr or "сдал" in term_hdr:
        return "resignation"
    if board.is_checkmate():
        return "checkmate"
    if board.is_stalemate():
        return "stalemate"
    if board.is_insufficient_material():
        return "insufficient_material"
    if result in ("1-0", "0-1") and not board.is_game_over():
        return "resignation"
    if result == "1/2-1/2":
        return "draw"
    return None


def _parse_elo(val: str | None) -> int | None:
    if not val:
        return None
    val = val.strip()
    return int(val) if val.isdigit() else None


class ArchiveService:
    """Чтение, фильтрация, редактирование заметок/тегов и импорт/экспорт PGN/Chess.com."""

    def __init__(self, db: DatabaseManager) -> None:
        self._db = db

    @staticmethod
    def _to_summary(model: GameModel, ply_count: int | None = None) -> ArchiveGameSummarySchema:
        try:
            tags = json.loads(model.tags_json) if model.tags_json else []
            if not isinstance(tags, list):
                tags = []
        except ValueError:
            tags = []

        actual_plies = len(model.moves) if ply_count is None else ply_count
        return ArchiveGameSummarySchema(
            id=model.id,
            public_id=model.public_id,
            source=model.source,
            external_game_url=model.external_game_url,
            status=model.status,
            player_color=model.player_color,
            opponent_name=model.opponent_name,
            opponent_elo=model.opponent_elo,
            bot_id=model.bot_id,
            is_rated=model.is_rated,
            time_control=model.time_control,
            result=model.result,
            termination_reason=model.termination_reason,
            eco_code=model.eco_code,
            opening_name_ru=model.opening_name_ru,
            ply_count=actual_plies,
            is_favorite=model.is_favorite,
            tags=[str(t) for t in tags],
            user_notes=model.user_notes or "",
            started_at=model.started_at,
            finished_at=model.finished_at,
        )

    def list_games(
        self,
        *,
        search: str | None = None,
        source: str | None = None,
        color: str | None = None,
        outcome: str | None = None,
        favorites_only: bool = False,
        tag: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> ArchiveListResponse:
        with self._db.session() as sess:
            stmt = select(GameModel).options(selectinload(GameModel.moves))

            if source and source != "all":
                stmt = stmt.where(GameModel.source == source)
            if color and color in ("white", "black", "both"):
                stmt = stmt.where(GameModel.player_color == color)
            if favorites_only:
                stmt = stmt.where(GameModel.is_favorite.is_(True))
            if search and search.strip():
                q = f"%{search.strip()}%"
                stmt = stmt.where(
                    or_(
                        GameModel.opponent_name.ilike(q),
                        GameModel.opening_name_ru.ilike(q),
                        GameModel.eco_code.ilike(q),
                        GameModel.user_notes.ilike(q),
                        GameModel.tags_json.ilike(q),
                    )
                )

            stmt = stmt.order_by(desc(GameModel.started_at), desc(GameModel.id))
            all_matching = list(sess.scalars(stmt).all())

            # Фильтры outcome (win/loss/draw) и точного тега применяем чисто в Python
            filtered: list[GameModel] = []
            for g in all_matching:
                if outcome and outcome != "all":
                    if outcome == "draw" and g.result != "1/2-1/2":
                        continue
                    if outcome == "win":
                        is_win = (g.player_color == "white" and g.result == "1-0") or (
                            g.player_color == "black" and g.result == "0-1"
                        )
                        if not is_win:
                            continue
                    if outcome == "loss":
                        is_loss = (g.player_color == "white" and g.result == "0-1") or (
                            g.player_color == "black" and g.result == "1-0"
                        )
                        if not is_loss:
                            continue

                if tag and tag.strip():
                    try:
                        g_tags = json.loads(g.tags_json) if g.tags_json else []
                    except ValueError:
                        g_tags = []
                    if tag.strip().lower() not in [str(x).lower() for x in g_tags]:
                        continue

                filtered.append(g)

            total = len(filtered)
            page = filtered[offset : offset + limit]
            return ArchiveListResponse(
                total=total,
                items=[self._to_summary(m) for m in page],
            )

    def get_game_detail(self, game_db_id: int) -> ArchiveGameDetailSchema:
        with self._db.session() as sess:
            model = sess.scalar(
                select(GameModel)
                .options(selectinload(GameModel.moves))
                .where(GameModel.id == game_db_id)
            )
            if model is None:
                raise KeyError(f"Партия #{game_db_id} не найдена в архиве.")
            summary = self._to_summary(model)
            return ArchiveGameDetailSchema(
                **summary.model_dump(),
                initial_fen=model.initial_fen,
                current_fen=model.current_fen,
                pgn_text=model.pgn_text,
                moves=[
                    ArchiveGameMoveSchema(
                        ply=mv.ply,
                        move_uci=mv.move_uci,
                        move_san=mv.move_san,
                        fen_before=mv.fen_before,
                        fen_after=mv.fen_after,
                        clock_remaining_ms=mv.clock_remaining_ms,
                        phase=mv.phase,
                    )
                    for mv in model.moves
                ],
            )

    def update_game_metadata(
        self,
        game_db_id: int,
        payload: UpdateArchiveGameRequest,
    ) -> ArchiveGameDetailSchema:
        with self._db.session() as sess:
            model = sess.scalar(
                select(GameModel)
                .options(selectinload(GameModel.moves))
                .where(GameModel.id == game_db_id)
            )
            if model is None:
                raise KeyError(f"Партия #{game_db_id} не найдена в архиве.")

            if payload.is_favorite is not None:
                model.is_favorite = payload.is_favorite
            if payload.tags is not None:
                clean_tags: list[str] = []
                for raw_t in payload.tags:
                    t = raw_t.strip()
                    if t and t not in clean_tags:
                        clean_tags.append(t[:40])
                model.tags_json = json.dumps(clean_tags, ensure_ascii=False)
            if payload.user_notes is not None:
                model.user_notes = payload.user_notes.strip()[:4000]

            sess.commit()
        return self.get_game_detail(game_db_id)

    def delete_game(self, game_db_id: int) -> None:
        with self._db.session() as sess:
            model = sess.get(GameModel, game_db_id)
            if model is None:
                raise KeyError(f"Партия #{game_db_id} не найдена в архиве.")
            sess.delete(model)
            sess.commit()

    def export_games_pgn(self, game_ids: list[int] | None = None) -> str:
        with self._db.session() as sess:
            stmt = select(GameModel).order_by(desc(GameModel.started_at), desc(GameModel.id))
            if game_ids:
                stmt = stmt.where(GameModel.id.in_(game_ids))
            rows = list(sess.scalars(stmt).all())

        chunks = [g.pgn_text.strip() for g in rows if g.pgn_text and g.pgn_text.strip()]
        return ("\n\n".join(chunks) + "\n") if chunks else ""

    def count_games(self) -> int:
        with self._db.session() as sess:
            return int(sess.scalar(select(func.count()).select_from(GameModel)) or 0)

    def import_pgn_batch(
        self,
        pgn_text: str,
        *,
        source: str = "pgn_import",
        default_player_name: str | None = None,
        extra_tags: list[str] | None = None,
        external_url_override: str | None = None,
        time_control_override: str | None = None,
    ) -> ImportGamesResponse:
        """Разбирает один или несколько PGN-блоков, сохраняя партии и все полуходы без дубликатов."""
        stream = io.StringIO(pgn_text.strip())
        imported_ids: list[int] = []
        skipped = 0
        failed = 0

        player_hint = (default_player_name or "").strip().lower()

        with self._db.session() as sess:
            while True:
                try:
                    parsed = chess.pgn.read_game(stream)
                except Exception:
                    failed += 1
                    break
                if parsed is None:
                    break
                if parsed.errors:
                    failed += 1
                    continue

                record = self._ingest_single_pgn_game(
                    sess=sess,
                    parsed=parsed,
                    source=source,
                    player_hint=player_hint,
                    extra_tags=extra_tags or [],
                    external_url_override=external_url_override,
                    time_control_override=time_control_override,
                )
                if record == "duplicate":
                    skipped += 1
                elif record == "invalid":
                    failed += 1
                elif isinstance(record, int):
                    imported_ids.append(record)

            sess.commit()

        if imported_ids:
            msg = f"Импортировано партий: {len(imported_ids)}"
            if skipped:
                msg += f", пропущено дубликатов: {skipped}"
        elif skipped:
            msg = f"Все партии уже есть в архиве (пропущено дубликатов: {skipped})."
        else:
            msg = "Не удалось распознать корректные партии в PGN."

        return ImportGamesResponse(
            imported_count=len(imported_ids),
            skipped_duplicates=skipped,
            failed_count=failed,
            message_ru=msg,
            imported_ids=imported_ids,
        )

    def _ingest_single_pgn_game(
        self,
        *,
        sess: Session,
        parsed: chess.pgn.Game,
        source: str,
        player_hint: str,
        extra_tags: list[str],
        external_url_override: str | None,
        time_control_override: str | None,
    ) -> int | str:
        headers = parsed.headers
        fen_hdr = headers.get("FEN")
        if fen_hdr:
            ok, norm_fen, _ = validate_fen_string(fen_hdr)
            if not ok or not norm_fen:
                return "invalid"
            initial_fen = norm_fen
        else:
            initial_fen = chess.STARTING_FEN

        board = chess.Board(initial_fen)
        move_models: list[GameMoveModel] = []
        uci_list: list[str] = []

        for ply_idx, move in enumerate(parsed.mainline_moves(), start=1):
            if move not in board.legal_moves:
                return "invalid"
            fen_before = board.fen()
            san = board.san(move)
            board.push(move)
            fen_after = board.fen()
            uci = move.uci()
            uci_list.append(uci)
            move_models.append(
                GameMoveModel(
                    ply=ply_idx,
                    move_uci=uci,
                    move_san=san,
                    fen_before=fen_before,
                    fen_after=fen_after,
                    phase=classify_game_phase(board, ply_idx),
                    tactical_motifs_json="[]",
                )
            )

        # Пустой PGN без заголовков и без ходов пропускаем
        if not uci_list and len(headers) <= 1:
            return "invalid"

        white_name = (headers.get("White") or "Белые").strip()
        black_name = (headers.get("Black") or "Чёрные").strip()
        white_elo = _parse_elo(headers.get("WhiteElo"))
        black_elo = _parse_elo(headers.get("BlackElo"))

        # Определяем цвет игрока (по username из Chess.com/подсказки или 'Игрок' / 'Sainkir')
        candidates_self = {player_hint, "игрок", "вы", "sainkir"} - {""}
        w_low, b_low = white_name.lower(), black_name.lower()
        if w_low in candidates_self and b_low not in candidates_self:
            player_color = "white"
            opponent_name = black_name
            opponent_elo = black_elo
        elif b_low in candidates_self and w_low not in candidates_self:
            player_color = "black"
            opponent_name = white_name
            opponent_elo = white_elo
        else:
            player_color = "both"
            opponent_name = f"{white_name} — {black_name}"
            opponent_elo = black_elo or white_elo

        raw_result = (headers.get("Result") or "*").strip()
        result = raw_result if raw_result in ("1-0", "0-1", "1/2-1/2", "*") else "*"
        status = (
            "completed"
            if result in ("1-0", "0-1", "1/2-1/2") or board.is_game_over()
            else "in_progress"
        )

        # Идентификатор дедупликации (Link / Site URL или SHA-256 от метаданных + ходов)
        link_url = (
            external_url_override
            or headers.get("Link")
            or (headers.get("Site") if (headers.get("Site") or "").startswith("http") else None)
        )
        if not link_url:
            fingerprint = "|".join(
                [
                    white_name,
                    black_name,
                    headers.get("Date") or "",
                    headers.get("UTCTime") or "",
                    initial_fen,
                    " ".join(uci_list),
                    result,
                ]
            )
            digest = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()[:24]
            link_url = f"pgn-sha256:{digest}"

        exists = sess.scalar(select(GameModel.id).where(GameModel.external_game_url == link_url))
        if exists is not None:
            return "duplicate"

        eco_hdr = (headers.get("ECO") or "").strip() or None
        detected_eco, detected_name_ru = detect_opening(initial_fen, uci_list)
        eco_code = eco_hdr or detected_eco
        opening_ru = detected_name_ru

        started_at = _parse_pgn_datetime(headers)
        finished_at = started_at if status == "completed" else None
        tc = time_control_override or (headers.get("TimeControl") or "").strip() or None
        if tc == "-":
            tc = None

        exporter = chess.pgn.StringExporter(headers=True, variations=False, comments=True)
        clean_pgn = parsed.accept(exporter).strip()

        tags_clean: list[str] = []
        for t in extra_tags:
            ts = t.strip()
            if ts and ts not in tags_clean:
                tags_clean.append(ts[:40])

        game_row = GameModel(
            public_id=uuid.uuid4().hex[:16],
            source=source,
            external_game_url=link_url,
            status=status,
            player_color=player_color,
            opponent_name=opponent_name,
            opponent_elo=opponent_elo,
            is_rated=False,
            time_control=tc,
            initial_fen=initial_fen,
            current_fen=board.fen(),
            result=result,
            termination_reason=_infer_termination(headers, board, result),
            eco_code=eco_code,
            opening_name_ru=opening_ru,
            pgn_text=clean_pgn,
            is_favorite=False,
            tags_json=json.dumps(tags_clean, ensure_ascii=False),
            user_notes="",
            started_at=started_at,
            finished_at=finished_at,
            moves=move_models,
        )
        sess.add(game_row)
        sess.flush()
        return game_row.id

    async def import_from_chesscom(
        self,
        username: str = "Sainkir",
        max_archives: int = 6,
        http_client: httpx.AsyncClient | None = None,
    ) -> ImportGamesResponse:
        """Загружает партии пользователя из официального публичного Chess.com Published-Data API."""
        clean_user = username.strip()
        if not re.match(r"^[A-Za-z0-9_-]{2,60}$", clean_user):
            raise ValueError("Некорректное имя пользователя Chess.com.")

        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(
            timeout=httpx.Timeout(connect=6.0, read=15.0, write=10.0, pool=5.0),
            headers={"User-Agent": CHESSCOM_USER_AGENT, "Accept": "application/json"},
            follow_redirects=True,
        )
        try:
            arch_url = CHESSCOM_ARCHIVES_URL.format(username=clean_user.lower())
            resp = await client.get(arch_url)
            if resp.status_code == 404:
                raise ValueError(f"Профиль Chess.com '{clean_user}' не найден.")
            if resp.status_code >= 400:
                raise ValueError(
                    f"Сервер Chess.com вернул ошибку HTTP {resp.status_code} при запросе списка архивов."
                )

            data: dict[str, Any] = resp.json()
            archive_urls: list[str] = list(data.get("archives") or [])
            if not archive_urls:
                return ImportGamesResponse(
                    imported_count=0,
                    skipped_duplicates=0,
                    failed_count=0,
                    message_ru=f"В профиле Chess.com '{clean_user}' пока нет доступных архивов партий.",
                )

            selected_urls = archive_urls[-max_archives:]
            total_imported_ids: list[int] = []
            total_skipped = 0
            total_failed = 0

            with self._db.session() as sess:
                for month_url in reversed(selected_urls):
                    m_resp = await client.get(month_url)
                    if m_resp.status_code >= 400:
                        total_failed += 1
                        continue
                    month_payload: dict[str, Any] = m_resp.json()
                    games_list: list[dict[str, Any]] = list(month_payload.get("games") or [])

                    for item in games_list:
                        if item.get("rules", "chess") != "chess":
                            continue
                        pgn_str = item.get("pgn")
                        if not isinstance(pgn_str, str) or not pgn_str.strip():
                            total_failed += 1
                            continue
                        parsed = chess.pgn.read_game(io.StringIO(pgn_str))
                        if parsed is None:
                            total_failed += 1
                            continue

                        time_class = str(item.get("time_class") or "").strip()
                        tags = ["Chess.com"]
                        if time_class:
                            tags.append(time_class)

                        ext_url = str(item.get("url") or "").strip() or None
                        tc_val = str(item.get("time_control") or "").strip() or None

                        outcome = self._ingest_single_pgn_game(
                            sess=sess,
                            parsed=parsed,
                            source="chesscom_import",
                            player_hint=clean_user.lower(),
                            extra_tags=tags,
                            external_url_override=ext_url,
                            time_control_override=tc_val,
                        )
                        if outcome == "duplicate":
                            total_skipped += 1
                        elif outcome == "invalid":
                            total_failed += 1
                        elif isinstance(outcome, int):
                            total_imported_ids.append(outcome)

                sess.commit()

            msg = (
                f"Chess.com ({clean_user}): загружено новых партий — {len(total_imported_ids)}, "
                f"пропущено уже сохранённых — {total_skipped}."
            )
            return ImportGamesResponse(
                imported_count=len(total_imported_ids),
                skipped_duplicates=total_skipped,
                failed_count=total_failed,
                message_ru=msg,
                imported_ids=total_imported_ids,
            )
        except httpx.RequestError as exc:
            raise ValueError(f"Не удалось подключиться к публичному API Chess.com: {exc}") from exc
        finally:
            if owns_client:
                await client.aclose()
