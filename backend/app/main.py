"""Точка входа сервера FastAPI для локальной шахматной платформы ChessLab."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_router
from app.config import AppSettings
from app.config import settings as default_settings
from app.db.session import DatabaseManager
from app.domains.archive.service import ArchiveService
from app.domains.backup.service import BackupService
from app.domains.engine.manager import StockfishManager
from app.domains.game.manager import GameSessionManager
from app.domains.openings.service import OpeningsService
from app.domains.profile_stats.service import ProfileStatsService

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


def create_app(custom_settings: AppSettings | None = None) -> FastAPI:
    cfg = custom_settings or default_settings
    cfg.ensure_dirs()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db_mgr = DatabaseManager(cfg.data_dir)
        db_mgr.initialize()

        stats_svc = ProfileStatsService(db_mgr)
        archive_svc = ArchiveService(db_mgr)
        openings_svc = OpeningsService(db_mgr)

        engine_mgr = StockfishManager(cfg)
        await engine_mgr.initialize()

        game_mgr = GameSessionManager(
            data_dir=cfg.data_dir,
            engine_manager=engine_mgr,
            db=db_mgr,
            stats_service=stats_svc,
        )
        backup_svc = BackupService(
            db=db_mgr,
            archive_svc=archive_svc,
            stats_svc=stats_svc,
            on_after_restore=game_mgr.reload_from_db,
        )

        app.state.settings = cfg
        app.state.db_manager = db_mgr
        app.state.stats_service = stats_svc
        app.state.archive_service = archive_svc
        app.state.openings_service = openings_svc
        app.state.backup_service = backup_svc
        app.state.engine_manager = engine_mgr
        app.state.game_manager = game_mgr
        try:
            yield
        finally:
            await engine_mgr.aclose()
            db_mgr.close()

    app = FastAPI(
        title="ChessLab Local API",
        version="0.4.0",
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    # Разрешаем CORS исключительно для локального loopback-интерфейса разработки
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^http://(127\.0\.0\.1|localhost)(:\d+)?$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    app.include_router(api_router)

    # Раздача собранного SPA-фронтенда в режиме запуска одной командой (./start.sh)
    if FRONTEND_DIST.is_dir() and (FRONTEND_DIST / "index.html").is_file():
        assets_dir = FRONTEND_DIST / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path:
                candidate = (FRONTEND_DIST / full_path).resolve()
                if candidate.is_relative_to(FRONTEND_DIST.resolve()) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


app = create_app()
