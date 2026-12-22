"""Профиль игрока, расчёт локального рейтинга Elo и статистика партий (Этап 4)."""

from __future__ import annotations

import datetime as dt

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.db.session import DatabaseManager
from app.models import GameModel, PlayerProfileModel, RatingHistoryModel, utcnow
from app.schemas.stage4 import (
    ColorPerformanceSchema,
    DailyActivityPointSchema,
    OpeningStatItemSchema,
    PlayerProfileSchema,
    RatingHistoryPointSchema,
    StatsOverviewResponse,
)

# Внутренние калибровочные опорные рейтинги уровней ботов только для формулы Elo игрока
BOT_LEVEL_REFERENCE_ELO: dict[int, int] = {
    1: 400,
    2: 600,
    3: 900,
    4: 1200,
    5: 1550,
    6: 2200,
}

K_FACTOR_BOT_PLAY = 32


def compute_elo_change(player_rating: int, opponent_rating: int, score: float) -> int:
    """Возвращает изменение рейтинга Elo (score: 1.0 победа, 0.5 ничья, 0.0 поражение)."""
    expected = 1.0 / (1.0 + 10.0 ** ((opponent_rating - player_rating) / 400.0))
    delta = round(K_FACTOR_BOT_PLAY * (score - expected))
    new_rating = max(100, player_rating + delta)
    return new_rating - player_rating


def _touch_streak(profile: PlayerProfileModel, today: dt.date) -> None:
    if profile.last_active_date == today:
        return
    if profile.last_active_date == today - dt.timedelta(days=1):
        profile.streak_days += 1
    else:
        profile.streak_days = max(1, profile.streak_days if profile.last_active_date is None else 1)
    profile.last_active_date = today
    profile.updated_at = utcnow()


def _calc_perf(games: list[GameModel], color_filter: str | None = None) -> ColorPerformanceSchema:
    wins = 0
    draws = 0
    losses = 0
    counted = 0

    for g in games:
        if g.status != "completed" or g.result not in ("1-0", "0-1", "1/2-1/2"):
            continue
        if g.player_color not in ("white", "black"):
            continue
        if color_filter and g.player_color != color_filter:
            continue

        counted += 1
        if g.result == "1/2-1/2":
            draws += 1
        elif (g.player_color == "white" and g.result == "1-0") or (
            g.player_color == "black" and g.result == "0-1"
        ):
            wins += 1
        else:
            losses += 1

    win_rate = round((wins / counted) * 100.0, 1) if counted > 0 else 0.0
    return ColorPerformanceSchema(
        games=counted,
        wins=wins,
        draws=draws,
        losses=losses,
        win_rate_pct=win_rate,
    )


class ProfileStatsService:
    """Сервис чтения профиля, начисления рейтинга и агрегации статистики."""

    def __init__(self, db: DatabaseManager) -> None:
        self._db = db

    @staticmethod
    def _ensure_profile(sess: Session) -> PlayerProfileModel:
        profile = sess.get(PlayerProfileModel, 1)
        if profile is None:
            profile = PlayerProfileModel(
                id=1,
                display_name="Игрок",
                bot_rating_elo=450,
                puzzle_rating=450,
                puzzle_rd=250.0,
                streak_days=0,
                updated_at=utcnow(),
            )
            sess.add(profile)
            sess.flush()
        return profile

    def get_profile(self) -> PlayerProfileSchema:
        with self._db.session() as sess:
            p = self._ensure_profile(sess)
            return PlayerProfileSchema(
                display_name=p.display_name,
                bot_rating_elo=p.bot_rating_elo,
                puzzle_rating=p.puzzle_rating,
                streak_days=p.streak_days,
                last_active_date=p.last_active_date,
                updated_at=p.updated_at,
            )

    def record_activity(self, active_date: dt.date | None = None) -> None:
        today = active_date or dt.date.today()
        with self._db.session() as sess:
            profile = self._ensure_profile(sess)
            _touch_streak(profile, today)
            sess.commit()

    def apply_rated_bot_result(
        self,
        sess: Session,
        game_db_id: int,
        player_color: str,
        result_pgn: str,
        bot_level: int,
    ) -> tuple[int, int]:
        """Начисляет рейтинг за завершённую рейтинговую партию против бота (идемпотентно по reference_id)."""
        existing = sess.scalar(
            select(RatingHistoryModel).where(
                RatingHistoryModel.category == "bot_play",
                RatingHistoryModel.reference_id == game_db_id,
            )
        )
        profile = self._ensure_profile(sess)
        if existing is not None:
            return existing.rating_after - existing.rating_before, existing.rating_after

        if result_pgn == "1/2-1/2":
            score = 0.5
        elif (player_color == "white" and result_pgn == "1-0") or (
            player_color == "black" and result_pgn == "0-1"
        ):
            score = 1.0
        elif result_pgn in ("1-0", "0-1"):
            score = 0.0
        else:
            return 0, profile.bot_rating_elo

        opp_elo = BOT_LEVEL_REFERENCE_ELO.get(bot_level, 600)
        before = profile.bot_rating_elo
        delta = compute_elo_change(before, opp_elo, score)
        after = before + delta

        profile.bot_rating_elo = after
        _touch_streak(profile, dt.date.today())
        profile.updated_at = utcnow()

        sess.add(
            RatingHistoryModel(
                category="bot_play",
                rating_before=before,
                rating_after=after,
                reference_id=game_db_id,
                recorded_at=utcnow(),
            )
        )
        return delta, after

    def get_stats_overview(self) -> StatsOverviewResponse:
        with self._db.session() as sess:
            p = self._ensure_profile(sess)
            profile_schema = PlayerProfileSchema(
                display_name=p.display_name,
                bot_rating_elo=p.bot_rating_elo,
                puzzle_rating=p.puzzle_rating,
                streak_days=p.streak_days,
                last_active_date=p.last_active_date,
                updated_at=p.updated_at,
            )

            all_games = list(
                sess.scalars(select(GameModel).order_by(desc(GameModel.started_at))).all()
            )

            total_games = len(all_games)
            completed_games = sum(1 for g in all_games if g.status == "completed")
            in_progress_games = sum(1 for g in all_games if g.status == "in_progress")
            rated_games = sum(1 for g in all_games if g.is_rated and g.status == "completed")
            imported_games = sum(
                1 for g in all_games if g.source in ("pgn_import", "chesscom_import")
            )

            overall = _calc_perf(all_games)
            as_white = _calc_perf(all_games, "white")
            as_black = _calc_perf(all_games, "black")

            history_rows = list(
                sess.scalars(
                    select(RatingHistoryModel)
                    .where(RatingHistoryModel.category == "bot_play")
                    .order_by(RatingHistoryModel.recorded_at.asc(), RatingHistoryModel.id.asc())
                ).all()
            )
            rating_history = [
                RatingHistoryPointSchema(
                    id=r.id,
                    category=r.category,
                    rating_before=r.rating_before,
                    rating_after=r.rating_after,
                    delta=r.rating_after - r.rating_before,
                    reference_id=r.reference_id,
                    recorded_at=r.recorded_at,
                )
                for r in history_rows[-100:]
            ]

            # Агрегация дебютов
            openings_acc: dict[tuple[str, str], list[GameModel]] = {}
            for g in all_games:
                if g.status != "completed" or not g.eco_code:
                    continue
                key = (g.eco_code, g.opening_name_ru or g.eco_code)
                openings_acc.setdefault(key, []).append(g)

            top_openings: list[OpeningStatItemSchema] = []
            for (eco, name_ru), g_list in sorted(
                openings_acc.items(), key=lambda kv: len(kv[1]), reverse=True
            )[:10]:
                perf = _calc_perf(g_list)
                count_all = len(g_list)
                top_openings.append(
                    OpeningStatItemSchema(
                        eco_code=eco,
                        opening_name_ru=name_ru,
                        games=count_all,
                        wins=perf.wins,
                        draws=perf.draws,
                        losses=perf.losses,
                        win_rate_pct=perf.win_rate_pct,
                    )
                )

            # Активность за последние 14 дней
            today = dt.date.today()
            counts_by_day: dict[str, int] = {
                (today - dt.timedelta(days=offset)).isoformat(): 0 for offset in range(13, -1, -1)
            }
            for g in all_games:
                day_iso = g.started_at.date().isoformat()
                if day_iso in counts_by_day:
                    counts_by_day[day_iso] += 1

            recent_activity = [
                DailyActivityPointSchema(date=d, games_count=cnt)
                for d, cnt in counts_by_day.items()
            ]

            return StatsOverviewResponse(
                profile=profile_schema,
                total_games=total_games,
                completed_games=completed_games,
                in_progress_games=in_progress_games,
                rated_games=rated_games,
                imported_games=imported_games,
                overall=overall,
                as_white=as_white,
                as_black=as_black,
                rating_history=rating_history,
                top_openings=top_openings,
                recent_activity=recent_activity,
            )
