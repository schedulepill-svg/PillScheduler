from collections.abc import AsyncGenerator
import os
import ssl
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import (
    ASYNC_PG_SCHEME,
    DB_DISABLE_STATEMENT_CACHE_FLAG,
    DB_MAX_OVERFLOW,
    DB_POOL_RECYCLE_SECONDS,
    DB_POOL_SIZE,
    DB_SSL_DEFAULT,
    DB_SSL_VERIFY_DEFAULT,
    POSTGRES_IGNORED_QUERY_PARAMS,
    STATEMENT_CACHE_DISABLED_SIZE,
)


def _build_async_database_url() -> str:
    raw = os.getenv("DATABASE_URL", "").strip()
    if not raw:
        raise RuntimeError("DATABASE_URL is not set")

    if raw.startswith("postgres://"):
        raw = ASYNC_PG_SCHEME + raw[len("postgres://") :]
    elif raw.startswith("postgresql://"):
        raw = ASYNC_PG_SCHEME + raw[len("postgresql://") :]

    parts = urlsplit(raw)
    filtered_query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in POSTGRES_IGNORED_QUERY_PARAMS
    ]
    new_query = urlencode(filtered_query)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, parts.fragment))


def _engine_connect_args() -> dict[str, object]:
    args: dict[str, object] = {}
    if os.getenv("DB_DISABLE_STATEMENT_CACHE", "").strip() == DB_DISABLE_STATEMENT_CACHE_FLAG:
        args["statement_cache_size"] = STATEMENT_CACHE_DISABLED_SIZE

    if os.getenv("DB_SSL", DB_SSL_DEFAULT).strip() == DB_SSL_DEFAULT:
        ctx = ssl.create_default_context()
        if os.getenv("DB_SSL_VERIFY", DB_SSL_VERIFY_DEFAULT).strip() != DB_SSL_DEFAULT:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        args["ssl"] = ctx

    return args


engine = create_async_engine(
    _build_async_database_url(),
    pool_pre_ping=True,
    pool_size=DB_POOL_SIZE,
    max_overflow=DB_MAX_OVERFLOW,
    pool_recycle=DB_POOL_RECYCLE_SECONDS,
    connect_args=_engine_connect_args(),
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    session = SessionLocal()
    try:
        yield session
    finally:
        await session.close()
