"""Точка входа сервера FastAPI для локальной шахматной платформы ChessLab."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_router
from app.api.v1.archive import archive_router
from app.config import AppSettings, settings as default_settings
from app.domains.engine.manager import StockfishManager
from app.domains.archive.store import GameArchive
from app.domains.game.manager import GameSessionManager

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


def create_app(custom_settings: AppSettings | None = None) -> FastAPI:
    cfg = custom_settings or default_settings
    cfg.ensure_dirs()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        engine_mgr = StockfishManager(cfg)
        await engine_mgr.initialize()
        archive = GameArchive(cfg.data_dir)
        app.state.archive = archive
        game_mgr = GameSessionManager(
            data_dir=cfg.data_dir, engine_manager=engine_mgr, archive=archive
        )

        app.state.settings = cfg
        app.state.engine_manager = engine_mgr
        app.state.game_manager = game_mgr
        try:
            yield
        finally:
            await engine_mgr.aclose()

    app = FastAPI(
        title="ChessLab Local API",
        version="0.2.0",
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    # Разрешаем CORS исключительно для локального loopback-интерфейса разработки
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^http://(127\.0\.0\.1|localhost)(:\d+)?$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    app.include_router(api_router)
    app.include_router(archive_router)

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
