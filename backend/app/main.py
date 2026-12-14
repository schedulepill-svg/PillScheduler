from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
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


app = FastAPI(title="PillScheduler API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://pillscheduler.onrender.com",
        "http://localhost:5173",
    ],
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
