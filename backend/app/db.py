from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row
from app.config import settings


def _normalize_dsn(url: str) -> str:
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    return url


@contextmanager
def get_conn():
    conn = psycopg.connect(
        _normalize_dsn(settings.database_url),
        row_factory=dict_row,
        autocommit=False,
        prepare_threshold=None,
    )
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
