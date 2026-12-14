import os

import httpx

from app.models import ReminderModel


async def send_telegram_message(chat_id: int, text: str) -> bool:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json={"chat_id": chat_id, "text": text})
            return resp.status_code == 200
    except httpx.HTTPError:
        return False


def format_owner_report(r: ReminderModel) -> str:
    chosen = next((b for b in r.branches if str(b.id) == r.selected_branch_id), None)
    lines = [
        f"PillScheduler — отчёт по напоминанию: {r.title}",
        f"Получатель: {r.recipient_name} ({r.recipient_telegram_id})",
        f"Статус: {r.status}",
    ]
    if chosen:
        lines.append(f"Ветка: {chosen.label} ({chosen.report_note})")
    if r.entered_value is not None:
        lines.append(f"Значение: {r.entered_value}")
    if r.answered_at is not None:
        lines.append(f"Ответ получен: {r.answered_at.isoformat()}")
    lines.append(f"Дедлайн: {r.deadline_at.isoformat()}")
    return "\n".join(lines)
