from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from urllib.parse import parse_qsl

from fastapi import Header, HTTPException


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _verify_init_data(init_data: str, bot_token: str) -> int | None:
    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        return None
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    computed_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(computed_hash, received_hash):
        return None
    raw_user = pairs.get("user")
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
) -> int | None:
    strict = os.getenv("STRICT_INIT_DATA", "").strip() == "1"
    bot_token = os.getenv("BOT_TOKEN", "").strip()

    if not x_telegram_init_data:
        if strict:
            raise HTTPException(status_code=401, detail="Missing X-Telegram-Init-Data")
        return None

    if not bot_token:
        if strict:
            raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")
        return None

    tg_id = _verify_init_data(x_telegram_init_data, bot_token)
    if tg_id is None:
        raise HTTPException(status_code=401, detail="Invalid Telegram initData signature")
    return tg_id
