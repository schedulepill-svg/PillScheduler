from datetime import datetime, timezone
import logging
import os
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx

from app.models import ReminderModel
from app.security import normalize_dt

logger = logging.getLogger(__name__)

DEFAULT_TIMEZONE = "Asia/Almaty"

STATUS_LABELS: dict[str, str] = {
    "waiting": "Ожидает отметки",
    "answered": "Выполнено",
    "expired": "Просрочено",
}


def _resolve_local_timezone() -> ZoneInfo:
    raw_tz = (os.getenv("LOCAL_TIMEZONE") or os.getenv("APP_TIMEZONE") or DEFAULT_TIMEZONE).strip()
    try:
        return ZoneInfo(raw_tz)
    except ZoneInfoNotFoundError:
        return ZoneInfo(DEFAULT_TIMEZONE)


def _format_local_datetime(dt: datetime) -> str:
    aware_utc = normalize_dt(dt).astimezone(timezone.utc)
    local_dt = aware_utc.astimezone(_resolve_local_timezone())
    return local_dt.strftime("%d.%m.%Y %H:%M")


async def send_telegram_message_with_reason(
    chat_id: int,
    text: str,
    reply_markup: dict[str, Any] | None = None,
) -> tuple[bool, str | None]:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False, "BOT_TOKEN is not configured"

    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text,
    }
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code == 200:
                return True, None
            try:
                err_desc = resp.json().get("description", f"HTTP {resp.status_code}")
            except Exception:
                err_desc = f"HTTP {resp.status_code}"
            logger.warning(
                "Telegram sendMessage failed: chat_id=%s status=%s body=%s",
                chat_id,
                resp.status_code,
                resp.text[:300],
            )
            return False, str(err_desc)
    except httpx.HTTPError as exc:
        logger.warning(
            "Telegram HTTP error: chat_id=%s error=%s",
            chat_id,
            type(exc).__name__,
        )
        return False, type(exc).__name__


async def send_telegram_message(
    chat_id: int,
    text: str,
    reply_markup: dict[str, Any] | None = None,
) -> bool:
    ok, _ = await send_telegram_message_with_reason(
        chat_id=chat_id,
        text=text,
        reply_markup=reply_markup,
    )
    return ok


def format_owner_report(
    r: ReminderModel,
    complaints: str | None = None,
) -> str:
    chosen = next(
        (b for b in r.branches if str(b.id) == r.selected_branch_id),
        None,
    )
    status_text = STATUS_LABELS.get(r.status, r.status)
    lines = [
        f"PillScheduler — отчёт по напоминанию: {r.title}",
        f"Получатель: {r.recipient_name} ({r.recipient_telegram_id})",
        f"Статус: {status_text}",
    ]
    if chosen:
        note = f" ({chosen.report_note})" if chosen.report_note else ""
        lines.append(f"Ветка: {chosen.label}{note}")
    if r.entered_value is not None:
        lines.append(f"Значение: {r.entered_value}")
    if complaints and complaints.strip():
        lines.append(f"Жалобы: {complaints.strip()}")
    if r.answered_at is not None:
        lines.append(f"Ответ получен: {_format_local_datetime(r.answered_at)}")
    lines.append(f"Дедлайн: {_format_local_datetime(r.deadline_at)}")
    return "\n".join(lines)
