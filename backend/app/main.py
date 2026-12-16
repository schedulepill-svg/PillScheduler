import asyncio
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import models as _models  # noqa: F401
from app.config import (
    API_ROUTE_PREFIX,
    API_TITLE,
    BOT_POLLING_TASK_NAME,
    DEFAULT_DEV_ORIGIN,
    DEFAULT_PAGES_ORIGIN,
    DEFAULT_TIMEZONE,
    DEFAULT_WEBAPP_URL,
    DROP_PENDING_UPDATES_ON_POLLING,
    HEALTH_ENDPOINT_PATH,
    HEALTH_OK_RESPONSE,
    HTML_CACHE_CONTROL,
    RUN_BOT_IN_API_DEFAULT,
    STATIC_ASSET_CACHE_CONTROL,
    TRUTHY_ENV_VALUES,
)
from app.db import Base, engine
from app.routers.contacts import router as contacts_router
from app.routers.cron import router as cron_router
from app.routers.reminders import router as reminders_router

logger = logging.getLogger(__name__)


async def _ensure_schema_columns() -> None:
    statements = [
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS kind VARCHAR(16) NOT NULL DEFAULT 'reminder'",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS remind_at TIMESTAMPTZ",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS repeat_mode VARCHAR(16) NOT NULL DEFAULT 'once'",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS repeat_until TIMESTAMPTZ",
        "UPDATE reminders SET remind_at = created_at WHERE remind_at IS NULL",
        "UPDATE reminders SET kind = 'reminder' WHERE kind IS NULL",
        "UPDATE reminders SET repeat_mode = 'once' WHERE repeat_mode IS NULL",
    ]
    async with engine.begin() as conn:
        for stmt in statements:
            await conn.execute(text(stmt))


async def _run_bot_polling(bot_token: str) -> None:
    try:
        from aiogram import Bot, Dispatcher
        from app.bot_contacts import router as contacts_bot_router
    except ImportError:
        logger.warning("aiogram or app.bot_contacts is not installed; skipping bot polling")
        return

    bot = Bot(token=bot_token)
    dp = Dispatcher()
    dp.include_router(contacts_bot_router)
    try:
        await bot.delete_webhook(drop_pending_updates=DROP_PENDING_UPDATES_ON_POLLING)
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("Bot polling stopped with error")
    finally:
        await bot.session.close()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    os.environ.setdefault("LOCAL_TIMEZONE", DEFAULT_TIMEZONE)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await _ensure_schema_columns()

    bot_task: asyncio.Task[None] | None = None
    run_bot_flag = (
        os.getenv("RUN_BOT_IN_API", RUN_BOT_IN_API_DEFAULT).strip().lower() in TRUTHY_ENV_VALUES
    )
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if run_bot_flag and bot_token:
        bot_task = asyncio.create_task(_run_bot_polling(bot_token), name=BOT_POLLING_TASK_NAME)
        logger.info("Started embedded bot polling task")
    elif run_bot_flag and not bot_token:
        logger.warning("BOT_TOKEN is not set; bot polling is not started")

    try:
        yield
    finally:
        if bot_task is not None:
            bot_task.cancel()
            try:
                await bot_task
            except asyncio.CancelledError:
                pass
        await engine.dispose()


def _get_allowed_origins() -> list[str]:
    raw_env = os.getenv("CORS_ORIGINS", "").strip()
    origins: list[str] = []

    if raw_env:
        for chunk in raw_env.split(","):
            cleaned = chunk.strip().strip("[]\"'").rstrip("/")
            if cleaned and cleaned not in origins:
                origins.append(cleaned)

    for fallback in (DEFAULT_WEBAPP_URL, DEFAULT_PAGES_ORIGIN, DEFAULT_DEV_ORIGIN):
        if fallback not in origins:
            origins.append(fallback)

    return origins


def _mount_frontend(app: FastAPI) -> None:
    docs_root = (Path(__file__).resolve().parents[2] / "docs").resolve()
    index_file = docs_root / "index.html"

    if not docs_root.is_dir():
        return

    assets_dir = docs_root / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def serve_spa(full_path: str) -> Response:
        normalized = full_path.lstrip("/")
        if normalized == API_ROUTE_PREFIX or normalized.startswith(f"{API_ROUTE_PREFIX}/"):
            raise HTTPException(status_code=404, detail="Not Found")

        if normalized:
            candidate = (docs_root / normalized).resolve()
            if candidate.is_file() and candidate.is_relative_to(docs_root):
                cache_control = (
                    HTML_CACHE_CONTROL
                    if candidate == index_file
                    else STATIC_ASSET_CACHE_CONTROL
                )
                return FileResponse(candidate, headers={"Cache-Control": cache_control})

        if not index_file.is_file():
            raise HTTPException(status_code=404, detail="Frontend bundle not found")

        return FileResponse(index_file, headers={"Cache-Control": HTML_CACHE_CONTROL})


def create_app() -> FastAPI:
    application = FastAPI(title=API_TITLE, lifespan=lifespan)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=_get_allowed_origins(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.get(HEALTH_ENDPOINT_PATH, tags=["health"])
    async def health_check() -> dict[str, str]:
        return dict(HEALTH_OK_RESPONSE)

    application.include_router(cron_router)
    application.include_router(contacts_router)
    application.include_router(reminders_router)

    _mount_frontend(application)
    return application


app = create_app()
