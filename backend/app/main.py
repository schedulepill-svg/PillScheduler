from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import models as _models  # noqa: F401
from app.db import Base, engine
from app.routers.contacts import router as contacts_router
from app.routers.cron import router as cron_router
from app.routers.reminders import router as reminders_router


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
        "https://pillscheduler.onrender.com",
        "http://localhost:5173",
    ]


app = FastAPI(title="PillScheduler API", lifespan=lifespan)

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
if docs_dir.is_dir():
    assets_dir = docs_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (docs_dir / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(docs_dir.resolve())):
            return FileResponse(candidate)
        return FileResponse(docs_dir / "index.html")
