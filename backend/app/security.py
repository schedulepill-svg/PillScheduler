from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from urllib.parse import parse_qsl
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Header, HTTPException

DEFAULT_MAX_AGE_SECONDS = 86400
DEFAULT_TIMEZONE = "Asia/Almaty"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_local_timezone() -> ZoneInfo:
    raw_tz = (os.getenv("LOCAL_TIMEZONE") or os.getenv("APP_TIMEZONE") or DEFAULT_TIMEZONE).strip()
    try:
        return ZoneInfo(raw_tz)
    except ZoneInfoNotFoundError:
        return ZoneInfo(DEFAULT_TIMEZONE)


def to_local_dt(dt: datetime) -> datetime:
    return normalize_dt(dt).astimezone(get_local_timezone())


def _max_age_seconds() -> int:
    raw = os.getenv("INIT_DATA_MAX_AGE_SECONDS", "").strip()
    if not raw:
        return DEFAULT_MAX_AGE_SECONDS
    try:
        value = int(raw)
        return value if value > 0 else DEFAULT_MAX_AGE_SECONDS
    except ValueError:
        return DEFAULT_MAX_AGE_SECONDS


def _verify_init_data(init_data: str, bot_token: str) -> int | None:
    pairs = parse_qsl(init_data, keep_blank_values=True)
    if not pairs:
        return None

    received_hash: str | None = None
    filtered_pairs: list[tuple[str, str]] = []
    data_map: dict[str, str] = {}

    for k, v in pairs:
        if k == "hash":
            received_hash = v
        else:
            filtered_pairs.append((k, v))
            data_map[k] = v

    if not received_hash:
        return None

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(filtered_pairs))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    computed_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(computed_hash, received_hash):
        return None

    raw_auth_date = data_map.get("auth_date")
    if raw_auth_date:
        try:
            auth_ts = int(raw_auth_date)
            now_ts = int(utcnow().timestamp())
            if auth_ts > now_ts + 60:
                return None
            if now_ts - auth_ts > _max_age_seconds():
                return None
        except ValueError:
            return None

    raw_user = data_map.get("user")
    if not raw_user:
        return None

    try:
        user_obj = json.loads(raw_user)
        uid = user_obj.get("id")
        return int(uid) if uid is not None else None
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


async def verify_telegram_user(
    x_telegram_init_data: str | None = Header(default=None),
    x_bot_token: str | None = Header(default=None),
) -> int | None:
    strict = os.getenv("STRICT_INIT_DATA", "").strip() == "1"
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    cleaned_init_data = (x_telegram_init_data or "").strip()

    if not cleaned_init_data:
        if x_bot_token and bot_token and hmac.compare_digest(x_bot_token.strip(), bot_token):
            return None
        if strict:
            raise HTTPException(status_code=401, detail="Missing X-Telegram-Init-Data")
        return None

    if not bot_token:
        raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")

    tg_id = _verify_init_data(cleaned_init_data, bot_token)
    if tg_id is None:
        raise HTTPException(status_code=401, detail="Invalid or expired Telegram initData")
    return tg_id
