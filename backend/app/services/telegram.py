import logging
import os
from typing import Any

import httpx

from app.config import (
    DEFAULT_WEBAPP_URL,
    STATUS_LABELS,
    TELEGRAM_SEND_TIMEOUT_SECONDS,
)
from app.models import ReminderBranchModel, ReminderModel
from app.utils.dates import format_local_date, format_local_datetime

logger = logging.getLogger(__name__)

_NO_PERMISSION_MARKERS = (
    "initiate conversation",
    "blocked by the user",
    "bot was blocked",
    "chat not found",
    "user is deactivated",
)


def resolve_webapp_url() -> str:
    raw = (os.getenv("WEBAPP_URL") or DEFAULT_WEBAPP_URL).strip()
    return raw.rstrip("/")


def is_no_permission_error(err_desc: str | None) -> bool:
    if not err_desc:
        return False
    lowered = err_desc.lower()
    return any(marker in lowered for marker in _NO_PERMISSION_MARKERS)


def _resolve_branch(r: ReminderModel) -> ReminderBranchModel | None:
    if r.selected_branch_id is not None:
        by_id = next((b for b in r.branches if str(b.id) == str(r.selected_branch_id)), None)
        if by_id is not None:
            return by_id

    if r.entered_value is not None:
        val = float(r.entered_value)
        for b in sorted(r.branches, key=lambda item: item.sort_order):
            min_ok = b.min_value is None or val >= float(b.min_value)
            max_ok = b.max_value is None or val <= float(b.max_value)
            if min_ok and max_ok and (b.min_value is not None or b.max_value is not None):
                return b

    return None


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
        async with httpx.AsyncClient(timeout=TELEGRAM_SEND_TIMEOUT_SECONDS) as client:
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


async def send_reminder_prompt(reminder: ReminderModel) -> tuple[bool, str | None]:
    kind = getattr(reminder, "kind", "reminder")
    repeat_mode = getattr(reminder, "repeat_mode", "once")
    repeat_until = getattr(reminder, "repeat_until", None)

    period_line = ""
    if repeat_until is not None:
        period_line = f"\nПовторять до {format_local_date(repeat_until)} включительно"

    if kind == "schedule":
        freq_text = "ежедневно" if repeat_mode == "daily" else "разово"
        text = (
            f"График приёма ({freq_text}): {reminder.title}\n"
            f"Время: {format_local_datetime(reminder.remind_at or reminder.deadline_at)}"
            f"{period_line}\n"
            f"Подтверждение действия не требуется — только просмотр."
        )
        reply_markup: dict[str, Any] | None = None
    else:
        webapp_url = resolve_webapp_url()
        sep = "&" if "?" in webapp_url else "?"
        target_url = f"{webapp_url}{sep}reminder_id={reminder.id}"

        reply_markup = {
            "inline_keyboard": [
                [{"text": "Открыть", "web_app": {"url": target_url}}]
            ]
        }
        deadline_str = format_local_datetime(reminder.deadline_at)
        text = (
            f"Напоминание: {reminder.title}\n"
            f"Отметьте выполнение до {deadline_str}{period_line}"
        )

    return await send_telegram_message_with_reason(
        chat_id=reminder.recipient_telegram_id,
        text=text,
        reply_markup=reply_markup,
    )


async def notify_owner_delivery_failed(
    reminder: ReminderModel, err_desc: str | None
) -> None:
    if is_no_permission_error(err_desc):
        reason = (
            "у получателя нет открытого диалога с ботом (/start) "
            "или бот заблокирован/не найден"
        )
    else:
        reason = f"ошибка доставки Telegram ({err_desc or 'неизвестная ошибка'})"

    msg = (
        f"⚠️ Не удалось отправить «{reminder.title}» "
        f"получателю {reminder.recipient_name} (ID: {reminder.recipient_telegram_id}).\n"
        f"Причина: {reason}."
    )
    await send_telegram_message(reminder.owner_telegram_id, msg)


async def notify_owner_expired(reminder: ReminderModel) -> None:
    deadline_str = format_local_datetime(reminder.deadline_at)
    msg = (
        f"⏰ Дедлайн прошёл — задание не выполнено: «{reminder.title}»\n"
        f"Получатель: {reminder.recipient_name} ({reminder.recipient_telegram_id})\n"
        f"Дедлайн был: {deadline_str}"
    )
    await send_telegram_message(reminder.owner_telegram_id, msg)


def format_owner_report(
    r: ReminderModel,
    complaints: str | None = None,
) -> str:
    chosen = _resolve_branch(r)
    status_text = STATUS_LABELS.get(r.status, r.status)
    kind = getattr(r, "kind", "reminder")
    header_prefix = "графику приёма" if kind == "schedule" else "напоминанию"
    lines = [
        f"PillScheduler — отчёт по {header_prefix}: {r.title}",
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
        lines.append(f"Ответ получен: {format_local_datetime(r.answered_at)}")
    if kind != "schedule":
        lines.append(f"Дедлайн: {format_local_datetime(r.deadline_at)}")
    return "\n".join(lines)
