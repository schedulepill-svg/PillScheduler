from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import models as _models  # noqa: F401
from app.db import Base, engine
from app.routers.contacts import router as contacts_router
from app.routers.cron import router as cron_router
from app.routers.reminders import router as reminders_router

DEFAULT_WEBAPP_ORIGIN = "https://pillscheduler.onrender.com"


async def _ensure_schema_columns() -> None:
    statements = [
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS remind_at TIMESTAMPTZ",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ",
        "UPDATE reminders SET remind_at = created_at WHERE remind_at IS NULL",
    ]
    async with engine.begin() as conn:
        for stmt in statements:
            await conn.execute(text(stmt))


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await _ensure_schema_columns()
    yield
    await engine.dispose()


def _get_allowed_origins() -> list[str]:
    env_origins = os.getenv("CORS_ORIGINS", "").strip()
    if env_origins:
        return [o.strip().rstrip("/") for o in env_origins.split(",") if o.strip()]
    return [
        DEFAULT_WEBAPP_ORIGIN,
        "http://localhost:5173",
    ]


app = FastAPI(title="PillScheduler API", lifespan=lifespan)


@app.middleware("http")
async def log_preflight_origin(request: Request, call_next):
    if request.method == "OPTIONS":
        print(
            f"[CORS-DEBUG] path={request.url.path} "
            f"origin={request.headers.get('origin')} "
            f"acrm={request.headers.get('access-control-request-method')}",
            flush=True,
        )
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health", tags=["health"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(cron_router)
app.include_router(contacts_router)
app.include_router(reminders_router)

docs_dir = Path(__file__).resolve().parents[2] / "docs"
docs_root = docs_dir.resolve()
index_file = docs_root / "index.html"

if docs_root.is_dir():
    assets_dir = docs_root / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        normalized = full_path.lstrip("/")
        if normalized == "api" or normalized.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")

        if normalized:
            candidate = (docs_root / normalized).resolve()
            if candidate.is_file() and candidate.is_relative_to(docs_root):
                headers = (
                    {"Cache-Control": "no-cache"}
                    if candidate == index_file
                    else {"Cache-Control": "public, max-age=31536000, immutable"}
                )
                return FileResponse(candidate, headers=headers)

        if not index_file.is_file():
            raise HTTPException(status_code=404, detail="Frontend bundle not found")

        return FileResponse(index_file, headers={"Cache-Control": "no-cache"})
