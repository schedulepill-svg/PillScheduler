import os
from typing import Any

import httpx

from app.models import ReminderModel
from app.security import normalize_dt


async def send_telegram_message(
    chat_id: int,
    text: str,
    reply_markup: dict[str, Any] | None = None,
) -> bool:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False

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
            return resp.status_code == 200
    except httpx.HTTPError:
        return False


def format_owner_report(
    r: ReminderModel,
    complaints: str | None = None,
) -> str:
    chosen = next(
        (b for b in r.branches if str(b.id) == r.selected_branch_id),
        None,
    )
    lines = [
        f"PillScheduler — отчёт по напоминанию: {r.title}",
        f"Получатель: {r.recipient_name} ({r.recipient_telegram_id})",
        f"Статус: {r.status}",
    ]
    if chosen:
        note = f" ({chosen.report_note})" if chosen.report_note else ""
        lines.append(f"Ветка: {chosen.label}{note}")
    if r.entered_value is not None:
        lines.append(f"Значение: {r.entered_value}")
    if complaints and complaints.strip():
        lines.append(f"Жалобы: {complaints.strip()}")
    if r.answered_at is not None:
        lines.append(f"Ответ получен: {normalize_dt(r.answered_at).isoformat()}")
    lines.append(f"Дедлайн: {normalize_dt(r.deadline_at).isoformat()}")
    return "\n".join(lines)
